import { appDB } from "@/db/appDatabase";
import { MYSELF_ID } from "@/faker/wechat/user";
import {
	agentPriority,
	claimAgentJob,
	releaseAgentJob,
	startAgentSession,
} from "@/services/agentJobs";
import { StaleAgentContext, executeAgentRequest } from "@/services/agentRequest";
import { type Away, awayBlocked, finishAway, readAway, reserveAway } from "@/services/away";
import { readLife } from "@/services/characterLife";
import { chatFileKind } from "@/services/chatAttachments";
import { decodeChatSticker } from "@/services/chatStickers";
import { sharedPostCue } from "@/services/circleStore";
import { type PeerExchange, peerSnapshot } from "@/services/peerConversation";
import { describeSharedPhoto } from "@/services/photoContext";
import { type PublicTurn, composePublicTurn, exchangeFor, targetOf } from "@/services/publicScene";
import { type RoleAction, offerActions, takeAction } from "@/services/roleActions";
import { groupTone, sceneEvents, sharedMomentContext } from "@/services/sceneReports";
import { customPair } from "@/services/sceneWorld";
import {
	groupContactMemoryId,
	groupLineMemoryId,
	ignoredContactMemory,
	recallContactMemory,
} from "@/stateV2/contactMemory";
import { primaryAccount } from "@/stateV2/identity";
import { withheldOriginals } from "@/stateV2/memoryLayers";
import { getModeValueSnapshot, modeAtom } from "@/stateV2/mode";
import { roleplayMemoryBudget } from "@/stateV2/modelBudget";
import { allProfilesAtom, getProfileValueSnapshot } from "@/stateV2/profile";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { mainStore } from "@/stateV2/store";
import { groupUnreadCountAtom } from "@/stateV2/unreadCount";
import { worldNow } from "@/stateV2/world";
import { liveQuery } from "dexie";
import { messageBubbles } from "../../../../../shared/characterVoice";
import {
	agentAutomaticWindowOpen,
	agentAutomationSettingsAtom,
	claimAutomationAttempt,
	localRuntime,
} from "../characters/agentAutomation";
import { canRunAgent } from "../characters/agentWorkspace";
import { localSettings } from "../characters/automationPreferences";
import { characterContext, isCharacterAwake } from "../characters/card";
import { availableAttempts } from "../characters/dailyUsage";

import {
	decodeGroupTurn,
	eventRenderer,
	groupIndexContext,
	groupProfileName,
	groupPromptVersion,
	groupTurnContext,
	indexBatchSize,
	projectGroupMemories,
	selectGroupSpeaker,
} from "./groupContext";
import {
	type GroupRoom,
	type GroupTrace,
	claimGroupWork,
	finishGroupIndex,
	finishGroupTurn,
	nextGroupFollowUp,
	participants,
	readGroupEvents,
	readGroupEventsAt,
	readGroupMemories,
	readGroupMemorySources,
	readGroupRooms,
	turnIsCurrent,
} from "./groupState";

type Task = "turn" | "index";
type ClaimedWork = NonNullable<Awaited<ReturnType<typeof claimGroupWork>>>;

const canWork = () => !document.hidden && navigator.onLine && getModeValueSnapshot() === "preview";
const inWindow = (room: GroupRoom, task: Task) =>
	(task === "turn" && room.plan.kind === "user") || agentAutomaticWindowOpen();

function members(room: GroupRoom) {
	return room.memberIds.flatMap((id) => {
		const profile = getProfileValueSnapshot(id);
		return profile &&
			canRunAgent(profile) &&
			(room.plan.kind === "user" || isCharacterAwake(profile.roleplay))
			? [profile]
			: [];
	});
}

function startTrace({ room, lease }: ClaimedWork, kind: GroupTrace["kind"]): GroupTrace {
	return {
		id: lease.token,
		roomId: room.id,
		kind,
		at: worldNow(),
		elapsed: 0,
		promptVersion: groupPromptVersion,
		sourceSeqs: [],
		memoryRevisions: [],
		result: "failed",
	};
}

function comparable(text: string) {
	return text
		.normalize("NFKC")
		.replace(/[\p{P}\p{Z}\s]+/gu, "")
		.toLowerCase();
}

async function currentGroupExchange(room: GroupRoom, actor: string) {
	if (
		room.circle ||
		room.plan.kind === "opening" ||
		!room.head ||
		worldNow() - room.lastAt > 15 * 60000
	)
		return;
	for (const observed of await sceneEvents(actor)) {
		if (observed.kind !== "group" || observed.source !== room.id) continue;
		const related = exchangeFor(observed, worldNow());
		if (
			!related ||
			related.members[0] !== actor ||
			targetOf(related) !== room.head ||
			(related.step === "reaction" && room.plan.responding)
		)
			continue;
		if (observed.to === actor) return related;
		const fresh = (await sceneEvents(observed.to)).find(
			(e) => e.reply === observed.reply && e.from === actor,
		);
		if (fresh) return exchangeFor(fresh, worldNow());
	}
}

export async function chosenGroupTurn(
	room: GroupRoom,
	actor: string,
	signal: AbortSignal,
	valid: () => Promise<boolean>,
	enabled: () => boolean,
	postId?: string,
) {
	if (!(await valid())) return false;
	const work = await claimGroupWork(room, "turn", actor);
	if (!work) return false;
	await speak(work, signal, () => enabled() && canWork() && inWindow(room, "turn"), {
		valid,
		postId,
	});
	return (await appDB.traces.get(work.lease.token))?.result === "published";
}

async function speak(
	work: ClaimedWork,
	signal: AbortSignal,
	allowed: () => boolean,
	choice?: { valid: () => Promise<boolean>; postId?: string },
) {
	const { room, lease } = work;
	const started = Date.now();
	const trace = startTrace(work, room.plan.kind);
	let privateExchange: PeerExchange | undefined;
	let publicTurn: PublicTurn | undefined;
	let claimSeq: number | undefined;
	let speaker:
		| {
				operation?: RoleAction;
				id: string;
				name: string;
				text: string;
				sticker?: string;
				status?: string;
				previousStatus?: string;
		  }
		| undefined;
	try {
		const [descending, memories] = await Promise.all([
			room.head ? readGroupEvents(room.id, 1, room.head).reverse().limit(18).toArray() : [],
			readGroupMemories(room.id),
		]);
		signal.throwIfAborted();
		const recent = descending.reverse();
		const followUp = room.plan.chosen ? undefined : nextGroupFollowUp(room, memories, worldNow());
		const replyTo = room.plan.kind === "user" ? recent.at(-1)?.replyTo : undefined;
		const sourceSeq = followUp?.sourceSeqs.at(-1);
		const relatedSeq = replyTo ?? sourceSeq;
		const related = relatedSeq
			? recent.find(({ seq }) => seq === relatedSeq) ??
				(await readGroupEventsAt(room.id, [relatedSeq]))[0]
			: undefined;
		signal.throwIfAborted();
		const selectedQuote = replyTo ? related : undefined;
		const automatic = !choice && room.plan.kind !== "user";
		const runtime = automatic ? await localRuntime() : undefined;
		const settings = localSettings();
		const roster = members(room).filter(
			(p) => !runtime || availableAttempts(settings, runtime, worldNow(), p.id) > 0,
		);
		const lives = await Promise.all(roster.map((member) => readLife(member.id)));
		const available = roster.filter((_, i) => (lives[i]?.current.busyUntil ?? 0) <= worldNow());
		const profile = selectGroupSpeaker(
			room,
			recent,
			room.plan.chosen || room.plan.responding
				? available.filter((p) => p.id === (room.plan.chosen ?? room.plan.responding))
				: available,
			related?.actorId,
		);
		trace.result = "passed";
		const exchange =
			profile && !followUp && agentAutomaticWindowOpen() && isCharacterAwake(profile.roleplay)
				? await currentGroupExchange(room, profile.id)
				: undefined;
		const latestUser =
			room.plan.kind === "opening"
				? undefined
				: recent
						.slice(-4)
						.reverse()
						.find((line) => line.actorId === MYSELF_ID);
		const readMoment = async () =>
			choice
				? sharedPostCue(participants(room), choice.postId)
				: profile && latestUser && !room.circle && worldNow() - latestUser.at < 15 * 60000
					? sharedMomentContext(profile.id, room.memberIds, latestUser.text, worldNow())
					: undefined;
		const moment = await readMoment();
		if (profile && exchange) {
			trace.actorId = profile.id;
			trace.model = resolveRoleplayModel(mainStore.get(apiSettingsAtom), profile.id)?.model;
			trace.sourceSeqs = [
				...(exchange.scene.sequences ?? []),
				...[exchange.scene.reaction, exchange.scene.answer].flatMap((result) =>
					result?.publication?.seq ? [result.publication.seq] : [],
				),
			];
			if (automatic && !(await claimAutomationAttempt(profile.id))) throw new StaleAgentContext();
			const turn = await composePublicTurn(
				exchange,
				signal,
				async () =>
					allowed() &&
					agentAutomaticWindowOpen() &&
					isCharacterAwake(profile.roleplay) &&
					moment === (await readMoment()) &&
					!!turnIsCurrent(await appDB.rooms.get(room.id), room.revision, lease),
				{
					群名: room.name,
					群内关系: room.behaviors?.[profile.id]?.relationship,
					相关评论: moment,
					回复位置: "当前群里，接住刚才的最后一句话",
					你在群里的称呼: room.aliases?.[profile.id] || profile.nickname,
				},
			);
			if (
				turn &&
				(!turn.text ||
					!recent.slice(-8).some((event) => comparable(event.text) === comparable(turn.text)))
			) {
				trace.usage = turn.usage;
				publicTurn = turn;
				if (turn.text) {
					trace.result = "published";
					speaker = { id: profile.id, name: groupProfileName(profile), text: turn.text };
				}
			}
		} else if (profile && !room.plan.responding) {
			const ignored = await ignoredContactMemory(profile.id);
			const joined = room.joinedAfter?.[profile.id] ?? 0;
			const visible = (e: (typeof recent)[number]) =>
				e.seq > joined && !ignored.has(groupLineMemoryId(room.id, e.seq));
			const current = recent.filter(visible);
			const quoted = selectedQuote && visible(selectedQuote) ? selectedQuote : undefined;
			signal.throwIfAborted();
			const availableMemories = await readGroupMemorySources(
				memories.filter(
					({ id, sourceSeqs }) =>
						!ignored.has(groupContactMemoryId(room.id, id)) &&
						sourceSeqs.every(
							(seq) => seq > joined && !ignored.has(groupLineMemoryId(room.id, seq)),
						),
				),
			);
			const config = resolveRoleplayModel(mainStore.get(apiSettingsAtom), profile.id);
			const privateContacts =
				!choice &&
				!room.circle &&
				!followUp &&
				room.head > 0 &&
				room.plan.spokenIds.length === 0 &&
				profile.id !== primaryAccount
					? available
							.filter(
								(peer) =>
									peer.id !== profile.id &&
									peer.id !== primaryAccount &&
									(!customPair(profile, peer) || profile.roleplay?.scenePeers?.[peer.id]?.chat),
							)
							.map((peer) => ({ id: peer.id, name: peer.nickname }))
					: [];
			const gift = choice
				? undefined
				: current
						.slice(-3)
						.reverse()
						.find(
							(event) =>
								event.card?.kind === "redPacket" &&
								event.actorId !== profile.id &&
								event.at + 86_400_000 > worldNow() &&
								event.card.claims.length < event.card.shares &&
								!event.card.claims.some((claim) => claim.user === profile.id),
						);
			const imageEvent = quoted?.attachment ? quoted : current.at(-1);
			const image = imageEvent?.attachment;
			const observation =
				image && chatFileKind(image) === "image"
					? await describeSharedPhoto(config, image.id, signal, profile.id)
					: undefined;
			const readTone = () => groupTone(profile.id, participants(room), worldNow(), room.aliases);
			const tone = await readTone();
			const context = groupTurnContext(room, profile, current, availableMemories, worldNow(), {
				tone: [tone, moment].filter(Boolean).join("\n") || undefined,
				quoted,
				followUp,
				privateContacts,
				claimableGift: gift && { seq: gift.seq, sender: gift.actorName, note: gift.text },
				visualObservation:
					imageEvent && observation ? { seq: imageEvent.seq, description: observation } : undefined,
				model: config,
			});
			const extra = await recallContactMemory(
				profile.id,
				{ kind: "group", roomId: room.id },
				current
					.slice(-4)
					.map(({ text }) => text)
					.join("\n"),
				{
					omit: new Set([
						...memories.map((memory) => groupContactMemoryId(room.id, memory.id)),
						...recent.map((event) => groupLineMemoryId(room.id, event.seq)),
						...(quoted ? [groupLineMemoryId(room.id, quoted.seq)] : []),
					]),
					limit: 1,
					tokens: Math.min(550, roleplayMemoryBudget(context.request, config)),
				},
			);
			signal.throwIfAborted();
			if (extra.memories.length) context.request.memories = extra.memories;
			if (context.followUp?.scheduledFor) {
				trace.followUp = {
					id: context.followUp.id,
					revision: context.followUp.revision,
					date: context.followUp.scheduledFor,
				};
			}
			trace.actorId = profile.id;
			trace.model = config?.model;
			trace.sourceSeqs = context.sourceSeqs;
			trace.memoryRevisions = context.memoryRevisions.map(({ id, revision }) => ({ id, revision }));
			trace.contactMemoryRefs = extra.recall.refs.map(({ ref }) => ref);
			const catalog = await offerActions(context.request, profile.id, room.id);
			if (automatic && !(await claimAutomationAttempt(profile.id))) throw new StaleAgentContext();
			const { text, usage } = await executeAgentRequest(config, context.request, signal, {
				recall: extra.recall,
				validate: async () => {
					const ignored = await ignoredContactMemory(profile.id);
					return (
						(!choice || (await choice.valid())) &&
						tone === (await readTone()) &&
						moment === (await readMoment()) &&
						trace.sourceSeqs.every((seq) => !ignored.has(groupLineMemoryId(room.id, seq))) &&
						trace.memoryRevisions.every(({ id }) => !ignored.has(groupContactMemoryId(room.id, id)))
					);
				},
			});
			trace.usage = usage;
			const result = decodeGroupTurn(text);
			if ("claimGift" in result && result.claimGift) claimSeq = gift?.seq;
			if (
				result.action === "private" &&
				privateContacts.some((peer) => peer.id === result.recipientId)
			) {
				const recipient = getProfileValueSnapshot(result.recipientId);
				if (recipient?.roleplay?.enabled) {
					const readPeer = async () => {
						const participantsHere = [profile.id, recipient.id];
						const since = Math.max(...participantsHere.map((id) => room.joinedAfter?.[id] ?? 0));
						const candidates = [
							...(quoted ? [quoted] : []),
							...current.slice(-4).filter((e) => e.seq !== quoted?.seq),
						].filter((e) => e.seq > since && e.at <= worldNow());
						const [chat, hidden] = await Promise.all([
							peerSnapshot(profile.id, recipient.id, []),
							withheldOriginals(
								participantsHere,
								candidates.map((e) => groupLineMemoryId(room.id, e.seq)),
							),
						]);
						const shared = candidates.filter((e) => !hidden.has(groupLineMemoryId(room.id, e.seq)));
						const render = eventRenderer(room, shared);
						const lines = shared
							.map((e) => render(e))
							.map(({ speaker, member, seq, replyingTo, promisor, text }) => ({
								promisor,
								speaker,
								member,
								seq,
								replyingTo,
								text: text.slice(0, 120),
							}));
						return { ...chat, linesInGroup: lines };
					};
					const history = await readPeer();
					privateExchange = {
						sender: profile.id,
						recipient: recipient.id,
						text: result.text,
						tail: history.tail,
					};
					const messages = history.lines.slice(-6).map((l) => ({
						role: l.actor === profile.id ? ("user" as const) : ("assistant" as const),
						content: l.text,
					}));
					messages.push({ role: "user", content: result.text });
					const recipientModel = resolveRoleplayModel(mainStore.get(apiSettingsAtom), recipient.id);
					try {
						if (!(await claimAutomationAttempt(recipient.id))) throw new StaleAgentContext();
						const answer = await executeAgentRequest(
							recipientModel,
							{
								name: recipient.nickname,
								partner: {
									name: profile.nickname,
									relationship: recipient.roleplay.relationships?.[profile.id]?.slice(0, 400),
								},
								purpose: "reply",
								...characterContext(
									recipient.roleplay,
									recipient.nickname,
									profile.nickname,
									messages.map((item) => item.content),
									history.linesInGroup.length
										? `你们都在群「${room.name}」中。你是成员${participants(room).indexOf(recipient.id) + 1}，正在私聊的${profile.nickname}是成员${participants(room).indexOf(profile.id) + 1}。以下是先前群内原话，replyingTo 为引用对象。\n${JSON.stringify(history.linesInGroup)}`
										: undefined,
								),
								messages,
								outputLimit: 220,
							},
							signal,
							{
								actorId: recipient.id,
								peer: true,
								validate: async () =>
									!!turnIsCurrent(await appDB.rooms.get(room.id), room.revision, lease) &&
									JSON.stringify(history) === JSON.stringify(await readPeer()),
							},
						);
						const reply = messageBubbles(decodeChatSticker(answer.text).text).join("\n");
						if (reply && reply.length <= 500) privateExchange.reply = reply;
					} catch {
						signal.throwIfAborted();
					}
				}
			}
			if (result.action === "speak") {
				const parsed = takeAction(result.text, catalog);
				const { text, sticker, status } = decodeChatSticker(parsed.text, context.request.stickers);
				const canSendSticker =
					getProfileValueSnapshot(profile.id)?.roleplay?.stickersEnabled !== false;
				const selectedSticker = canSendSticker ? sticker : undefined;
				if (
					(messageBubbles(text).length || selectedSticker) &&
					(!text || !recent.slice(-8).some((event) => comparable(event.text) === comparable(text)))
				) {
					speaker = {
						operation: claimSeq ? undefined : parsed.action,
						id: profile.id,
						name: groupProfileName(profile),
						text,
						sticker: selectedSticker,
						status,
						previousStatus: profile.status,
					};
					trace.result = "published";
				}
			}
		}
	} catch (error) {
		trace.result =
			signal.reason === "interrupted" || error instanceof StaleAgentContext
				? "superseded"
				: "failed";
	}
	trace.elapsed = Date.now() - started;
	await finishGroupTurn(
		room,
		lease,
		trace,
		() =>
			allowed() &&
			signal.reason !== "interrupted" &&
			trace.result !== "superseded" &&
			(!trace.actorId || canRunAgent(getProfileValueSnapshot(trace.actorId))),
		speaker,
		privateExchange,
		claimSeq,
		publicTurn,
	);
}

async function index(work: ClaimedWork, signal: AbortSignal, allowed: () => boolean) {
	const { room, lease } = work;
	const started = Date.now();
	const trace = startTrace(work, "memory");
	const until = Math.min(room.head, room.index.through + indexBatchSize);
	let through = room.index.through;
	let changes: ReturnType<typeof projectGroupMemories> = [];
	try {
		const [batch, memories] = await Promise.all([
			readGroupEvents(room.id, Math.max(1, room.index.through - 1), until).toArray(),
			readGroupMemories(room.id),
		]);
		signal.throwIfAborted();
		const context = groupIndexContext(room, batch, memories);
		through = context.through;
		const settings = mainStore.get(apiSettingsAtom);
		const config =
			resolveRoleplayModel(settings) ?? resolveRoleplayModel(settings, members(room)[0]?.id);
		trace.model = config?.model;
		trace.sourceSeqs = context.visibleEvents.map(({ seq }) => seq);
		trace.memoryRevisions = context.memoryRevisions.map(({ id, revision }) => ({ id, revision }));
		const { text, usage } = await executeAgentRequest(config, context.request, signal);
		trace.usage = usage;
		signal.throwIfAborted();
		changes = projectGroupMemories(
			room,
			context.visibleEvents,
			memories,
			new Set(context.memoryRevisions.map(({ id }) => id)),
			text,
		);
		trace.result = "indexed";
	} catch {
		trace.result = signal.reason === "interrupted" ? "superseded" : "failed";
	}
	trace.elapsed = Date.now() - started;
	await finishGroupIndex(room, lease, trace, through, changes, allowed);
}

function chooseWork(rooms: GroupRoom[], now: number, windowOpen: boolean, away: Away | null) {
	if (away?.replay) return;
	return rooms
		.flatMap((room) => {
			const available =
				room.enabled && (!room.circle || room.plan.kind === "user") && members(room).length > 0;
			if (
				!available ||
				(room.plan.kind === "opening" && awayBlocked(away, room.plan.at, now, room.minutes))
			)
				return [];
			const work: { room: GroupRoom; task: Task; priority: number; at: number }[] = [];
			const indexDue = windowOpen && room.head > room.index.through && room.index.at <= now;
			const turnDue =
				room.plan.at <= now &&
				(windowOpen || room.plan.kind === "user") &&
				(room.turnLease?.until ?? 0) <= Date.now();
			if (indexDue && (room.index.lease?.until ?? 0) <= Date.now()) {
				work.push({ room, task: "index", priority: agentPriority.index, at: room.index.at });
			}
			if (turnDue && !(room.plan.kind === "opening" && indexDue && room.index.failures === 0)) {
				const priority =
					room.plan.kind === "user"
						? agentPriority.reply
						: room.plan.kind === "reply"
							? agentPriority.continuation
							: agentPriority.background;
				work.push({ room, task: "turn", priority, at: room.plan.at });
			}
			return work;
		})
		.sort((a, b) => a.priority - b.priority || a.at - b.at)[0];
}

export function startGroupRuntime() {
	let rooms: GroupRoom[] = [];
	let away: Away | null = null;
	const awaySubscription = liveQuery(readAway).subscribe((value) => {
		away = value;
	});
	let stopped = false;
	let claiming = false;
	let active: { work: ClaimedWork; task: Task; controller: AbortController } | undefined;

	const checkActive = () => {
		if (!active) return;
		const { work, task, controller } = active;
		const room = rooms.find(({ id }) => id === work.room.id);
		const current =
			task === "turn"
				? turnIsCurrent(room, work.room.revision, work.lease)
				: room?.enabled && room.index.lease?.token === work.lease.token;
		if (!current || !canWork() || !inWindow(work.room, task)) controller.abort("interrupted");
	};

	const start = async (candidate: NonNullable<ReturnType<typeof chooseWork>>) => {
		claiming = true;
		const { task } = candidate;
		let lease: Awaited<ReturnType<typeof claimAgentJob>>;
		try {
			if ((await readAway())?.replay) return;
			lease = await claimAgentJob(candidate.priority, 50_000);
			if (!lease) return;
			const token =
				task === "turn" && candidate.room.plan.kind === "opening"
					? await reserveAway(candidate.at, "group", candidate.room.id, candidate.room.minutes)
					: "";
			if (token === null) return;
			const work = await claimGroupWork(candidate.room, task);
			if (!work) {
				await finishAway(token, "skipped");
				return;
			}
			const { controller, close } = startAgentSession(32_000, { lease });
			active = { work, task, controller };
			const allowed = () => !stopped && canWork() && inWindow(work.room, task);
			if (!allowed()) controller.abort("interrupted");
			try {
				await (task === "turn" ? speak : index)(work, controller.signal, allowed);
			} finally {
				close();
				if (token) {
					const trace = await appDB.traces.get(work.lease.token);
					await finishAway(
						token,
						trace?.result === "failed"
							? "failed"
							: trace?.result === "private" || trace?.result === "published"
								? "published"
								: "skipped",
					);
				}
			}
		} catch {
			return;
		} finally {
			if (lease) await releaseAgentJob(lease).catch(() => {});
			active = undefined;
			claiming = false;
		}
	};

	const wake = () => {
		if (stopped || !canWork()) return;
		const now = worldNow();
		const candidate = chooseWork(rooms, now, agentAutomaticWindowOpen(), away);
		if (!candidate) return;
		if (
			active &&
			(active.task === "index" || active.work.room.plan.kind !== "user") &&
			candidate.task === "turn" &&
			candidate.room.plan.kind === "user"
		) {
			active.controller.abort("interrupted");
		}
		if (!claiming) void start(candidate);
	};

	const subscription = liveQuery(readGroupRooms).subscribe({
		next: (value) => {
			rooms = value;
			mainStore.set(
				groupUnreadCountAtom,
				rooms.reduce(
					(total, room) => total + (room.mutedByAccount?.[MYSELF_ID] ? 0 : room.unread ?? 0),
					0,
				),
			);
			checkActive();
			wake();
		},
		error: () => {
			rooms = [];
			mainStore.set(groupUnreadCountAtom, 0);
		},
	});
	const unsubscribers = [
		mainStore.sub(allProfilesAtom, wake),
		mainStore.sub(apiSettingsAtom, wake),
		mainStore.sub(modeAtom, checkActive),
		mainStore.sub(agentAutomationSettingsAtom, checkActive),
	];
	const timer = window.setInterval(wake, 1500);
	window.addEventListener("online", wake);
	document.addEventListener("visibilitychange", wake);
	return () => {
		stopped = true;
		awaySubscription.unsubscribe();
		active?.controller.abort("interrupted");
		window.clearInterval(timer);
		subscription.unsubscribe();
		unsubscribers.forEach((unsubscribe) => unsubscribe());
		window.removeEventListener("online", wake);
		document.removeEventListener("visibilitychange", wake);
	};
}
