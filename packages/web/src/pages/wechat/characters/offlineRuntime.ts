import { appDB } from "@/db/appDatabase";
import {
	agentPriority,
	claimAgentJob,
	ownsAgentJob,
	releaseAgentJob,
	startAgentSession,
} from "@/services/agentJobs";
import { executeAgentRequest } from "@/services/agentRequest";
import { recordUsage } from "@/services/agentUsage";
import { type Away, awayKey, awayLimit, readAway } from "@/services/away";
import { readLife, rememberRest, storeRoutine } from "@/services/characterLife";
import { plainChatContent } from "@/services/chatStickers";
import { isOwnedCircle } from "@/services/circleStore";
import { storyOpportunity } from "@/services/circleStories";
import { keepThinking, takeContactDecision } from "@/services/contactWatch";
import { conversationTopic } from "@/services/conversationTopic";
import { localDay, parseRoutine } from "@/services/dailyRoutine";
import { acknowledge, collectLife, readDevice } from "@/services/hostedLife";
import { postMomentComment, setMomentLike } from "@/services/moments";
import { nextPeerTurn } from "@/services/peerReactions";
import { rememberOccasion } from "@/services/reminiscence";
import { socialIdle } from "@/services/socialStory";
import { liveCall, readCalls, receiveCall } from "@/services/virtualCalls";
import { ignoredContactMemory, thoughtTopic } from "@/stateV2/contactMemory";
import { activeAccount } from "@/stateV2/identity";
import { getModeValueSnapshot } from "@/stateV2/mode";
import { storedMoment } from "@/stateV2/moments";
import { getProfileValueSnapshot } from "@/stateV2/profile";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { mainStore } from "@/stateV2/store";
import { clockStamp, pausedWorld, worldNow } from "@/stateV2/world";
import {
	type LifeResult,
	type LifeTask,
	lifeDecision,
	lifeHorizon,
	lifeRequest,
} from "../../../../../shared/offlineLife";
import { buildCharacterRequest, privateMessages } from "../conversation/roleplay";
import { participants } from "../group/groupState";
import {
	type AgentActivity,
	type Runtime,
	agentAttemptsToday,
	localDay as agentDay,
	recentlyRepeated,
	runtimeKey,
} from "./agentAutomation";
import {
	canRunAgent,
	contactSituation,
	createAgentComment,
	createAgentDraft,
	offlineCommentTarget,
	publishAgentComment,
	publishAgentDraft,
	skipAgentTurn,
} from "./agentWorkspace";
import { getAgentChannel, localSettings } from "./automationPreferences";
import { isCharacterAwake } from "./card";
import { runCircle, scheduleCircle } from "./circleRuntime";
import { availableAttempts, countAttempt } from "./dailyUsage";
import { memoryOccasion } from "./eventTriggers";
import {
	hostedMeeting,
	hostedOperation,
	hostedRoom,
	publishDialogue,
	publishHostedGroup,
} from "./hostedSocial";
import { publicSource } from "./hostedThoughts";
import { schedulePeer } from "./independentSocial";
import { originActive, pairActors, pairReady, readBonds, runPeer } from "./independentSocial";
import { runMeeting } from "./meetingJob";
import { type LifeSlot, makeLifeTask, openForChat, planLife } from "./offlinePlan";

const minute = 60000;
const messageId = (id: string) => `agent-auto-${id}`;
type Work = { slot: LifeSlot; result?: LifeResult; ringAt?: number };
const validWindow = (a: Away, b: Away | null) => b?.replay && b.from === a.from && b.to === a.to;
const quota = (a: Away) => Math.min(a.limit ?? 3, awayLimit());

async function accountDelivery(revision: string, plans: Work[], now: number) {
	await appDB.transaction("rw", appDB.state, async () => {
		const saved = await appDB.state.get(runtimeKey);
		const current = (saved?.value ?? {
			day: "",
			attempts: 0,
			lastAttempt: 0,
			activity: [],
			slots: {},
		}) as Runtime;
		if (current.hostedRevision === revision) return;
		if (!agentAttemptsToday(current, now)) current.catchUp = 0;
		for (const { slot, result } of plans) {
			if (!result || result.uncharged || agentDay(slot.at) !== agentDay(now)) continue;
			Object.assign(current, countAttempt(current, now, slot.actor));
			current.lastAttempt = Math.max(current.lastAttempt, slot.at);
		}
		current.hostedRevision = revision;
		await appDB.state.put({ key: runtimeKey, value: current });
	});
}
async function reserve(away: Away, work: Work) {
	const { slot: s, result } = work;
	return appDB.transaction("rw", appDB.state, async () => {
		const current = await readAway();
		if (
			!current ||
			!validWindow(away, current) ||
			(!s.template && current.attempts.length >= quota(current)) ||
			current.attempts.some((a) => a.slot === s.slot || a.id === s.id)
		)
			return false;
		const settings = localSettings();
		const now = worldNow();
		const saved = await appDB.state.get(runtimeKey);
		const runtime = (saved?.value ?? {
			day: "",
			attempts: 0,
			lastAttempt: 0,
			activity: [],
			slots: {},
		}) as Runtime;
		const attempts = agentAttemptsToday(runtime, now);
		if (settings.paused || (!result && !availableAttempts(settings, runtime, now, s.actor)))
			return false;
		current.attempts.push({
			id: s.id,
			actor: s.kind === "group" ? s.room! : s.actor,
			at: s.at,
			kind: s.kind,
			result: "started",
			slot: s.slot,
			source: result ? "hosted" : "local",
		});

		if (
			s.kind !== "dialogue" &&
			s.kind !== "group" &&
			s.kind !== "meeting" &&
			s.kind !== "peer" &&
			s.kind !== "circle" &&
			s.kind !== "routine"
		) {
			const channel = getAgentChannel(settings, s.actor, s.kind);
			if (!channel.enabled || channel.scheduleId !== s.schedule) return false;
		}
		await appDB.state.bulkPut([
			{ key: awayKey, value: current },
			{
				key: runtimeKey,
				value: result
					? runtime
					: {
							...runtime,
							...countAttempt(runtime, now, s.actor),
							lastAttempt: now,
							catchUp: attempts ? runtime.catchUp : 0,
						},
			},
		]);
		return true;
	});
}
async function finish(away: Away, slot: LifeSlot, result: AgentActivity["result"]) {
	await appDB.transaction("rw", appDB.state, async () => {
		const current = await readAway();
		const row = await appDB.state.get(runtimeKey);
		const event = current?.attempts.find((a) => a.id === slot.id);
		if (!current || !validWindow(away, current) || !event || !row) return;
		event.result = result;
		if (slot.call) event.kind = "call";
		event.item =
			result === "published"
				? slot.kind === "comment"
					? slot.publicPost ?? messageId(slot.dialogue?.post ?? slot.parent!)
					: messageId(slot.id)
				: undefined;
		const runtime = row.value as Runtime;
		if (slot.kind === "routine") {
			runtime.routines = {
				...runtime.routines,
				[slot.actor]: { day: slot.schedule, state: result === "published" ? "done" : "failed" },
			};
			await appDB.state.bulkPut([{ key: awayKey, value: current }, row]);
			return;
		}
		const social =
			slot.kind === "dialogue" ||
			slot.kind === "group" ||
			slot.kind === "meeting" ||
			slot.kind === "circle" ||
			slot.kind === "peer";
		const activity: AgentActivity = {
			id: messageId(slot.id),
			at: slot.at,
			characterId: slot.actor,
			action: slot.kind === "comment" || slot.kind === "moment" ? slot.kind : "initiative",
			meeting:
				slot.kind === "meeting"
					? { peer: slot.peer!, stage: slot.answering ? "answer" : "ask" }
					: undefined,
			result,
			trigger: slot.reminiscence
				? "reminiscence"
				: slot.call
					? "call"
					: social
						? slot.kind === "group"
							? "circle"
							: slot.kind === "meeting" || slot.kind === "dialogue"
								? "peer"
								: slot.kind
						: "offline",
			liked: slot.liked ?? slot.dialogue?.liked,
			targetCommentId: slot.dialogue?.reply && messageId(slot.dialogue.reply),
			targetFeedId:
				slot.kind === "comment"
					? slot.publicPost ?? messageId(slot.dialogue?.post ?? slot.parent!)
					: undefined,
		};
		if (slot.dialogue && result === "skipped") {
			const key = JSON.stringify([
				slot.actor,
				"comment",
				activity.targetFeedId,
				activity.targetCommentId,
			]);
			runtime.seen = [key, ...(runtime.seen ?? [])].slice(0, 128);
		}
		runtime.activity = [activity, ...runtime.activity].slice(0, 40);
		await appDB.state.bulkPut([{ key: awayKey, value: current }, row]);
	});
}

function threadTarget(s: LifeSlot) {
	const thread = s.dialogue!;
	return offlineCommentTarget(
		messageId(thread.post),
		s.actor,
		s.at,
		thread.reply && messageId(thread.reply),
	);
}

async function eligible(s: LifeSlot) {
	const settings = localSettings();
	const p = getProfileValueSnapshot(s.actor);
	if (
		!canRunAgent(p) ||
		settings.paused ||
		!isCharacterAwake(p?.roleplay, s.at) ||
		((await readLife(s.actor))?.current.busyUntil ?? 0) > s.at
	)
		return false;
	if (s.kind === "routine")
		return (
			!!settings.characters[s.actor]?.daily &&
			localDay(s.at) === s.schedule &&
			!(await readLife(s.actor))?.days?.some((d) => d.day === s.schedule)
		);
	if (s.kind === "dialogue" || s.kind === "group" || s.kind === "meeting") {
		const device = await readDevice();
		if (
			!device?.hostedSocial ||
			!device.slots?.some((slot) => slot.id === (s.template ?? s.id)) ||
			(s.momentMeeting && !device.publicMoments)
		)
			return false;
		if (s.kind === "dialogue") return true;
		return s.kind === "group" ? !!(await hostedRoom(s)) : !!(await hostedMeeting(s));
	}
	if (s.kind === "circle") {
		const room = s.room && (await appDB.rooms.get(s.room));
		return (
			!!room &&
			isOwnedCircle(room) &&
			room.enabled &&
			(s.parent
				? room.circle.marks.at(-1)?.id === messageId(s.parent) &&
					room.revision === (s.version ?? 0) + 1
				: room.revision === s.version) &&
			participants(room).includes(s.actor) &&
			room.circle.next <= s.at
		);
	}
	if (s.kind === "peer") {
		const bond = (await readBonds()).find((b) => b.version === s.schedule);
		if (!bond || !pairReady(bond, s.at, s.actor) || !(await originActive(bond))) return false;
		const turn = await nextPeerTurn(bond, s.at);
		return turn.next <= s.at && pairActors(turn)[0] === s.actor;
	}
	const channel = getAgentChannel(settings, s.actor, s.kind);
	if (!channel.enabled || channel.scheduleId !== s.schedule) return false;
	if (s.publicPost) {
		const comment = getAgentChannel(settings, s.actor, "comment");
		if (!comment.enabled || !(await readDevice())?.publicMoments) return false;
		const post = await publicSource(s.actor, s.publicPost, s.at);
		if (!post || post.original !== s.original || (!s.previous && post.context !== s.publicContext))
			return false;
		if (s.kind === "comment") return s.waiting || (s.liked ? !post.liked : !post.commented);
	}
	if (s.kind === "initiative")
		return (await openForChat(s.actor, s.at, !!s.template))?.tail === s.tail;
	if (s.kind === "comment") {
		if (s.dialogue) return !!(await threadTarget(s));
		const post = await storedMoment(messageId(s.parent!), s.actor);
		return (
			!!post &&
			!post.audience &&
			post.sendTimestamp < s.at &&
			!(await ignoredContactMemory(s.actor)).has(`moment:${post.id}`) &&
			(s.waiting || !post.comments?.some((c) => c.fromUserId === s.actor))
		);
	}
	return true;
}

async function deliver(
	work: Work,
	tasks: LifeTask[],
	done: LifeResult[],
	signal: AbortSignal,
	allowed: () => Promise<boolean>,
) {
	const { slot: s, result: hosted } = work;
	const { actor, at, kind } = s;
	const id = messageId(s.id);
	if (kind === "peer") {
		const bond = (await readBonds()).find((b) => b.version === s.schedule);
		if (!bond) return false;
		const turn = await nextPeerTurn(bond, at);
		const sent = await runPeer(turn, signal, allowed, at);
		if (!sent && (await allowed())) await schedulePeer(turn, socialIdle);
		return sent;
	}
	if (kind === "comment" && s.dialogue && !hosted) {
		const target = await threadTarget(s);
		if (!target) return false;
		const draft = await createAgentComment(actor, target, signal, at);
		if (!(await allowed()) || !(await eligible(s))) return false;
		s.dialogue.liked = draft.liked;
		return publishAgentComment({ ...draft, id }, target, () => !signal.aborted, at);
	}
	const task = tasks.find((t) => t.id === s.id);
	const request = task && lifeRequest(task, tasks, done);
	const profile = getProfileValueSnapshot(actor);
	if (!profile?.roleplay) return false;
	const model = resolveRoleplayModel(mainStore.get(apiSettingsAtom), actor);
	let text = hosted?.text.trim() ?? "";
	if (hosted) {
		await recordUsage(
			{
				actor,
				at,
				task: kind,
				model: `server / ${hosted.model ?? "—"}`,
				elapsed: hosted.elapsed ?? 0,
				result: hosted.failed ? "failed" : "completed",
			},
			hosted,
		);
		if (hosted.failed) throw Error("generation");
	}
	if (kind === "dialogue" || kind === "group" || kind === "meeting") {
		const device = await readDevice();
		if (
			!hosted ||
			!device?.hostedSocial ||
			!(await allowed()) ||
			!(await eligible(s)) ||
			!text ||
			text === skipAgentTurn
		)
			return false;
		if (kind === "dialogue") return publishDialogue(s, hosted, device, signal);
		if (kind === "group") return publishHostedGroup(s, hosted, device, signal);
		const job = await hostedMeeting(s);
		return !!job && runMeeting(job, signal, allowed, { at, id, text });
	}
	if (!request) return false;
	const history =
		kind === "initiative" ? (await openForChat(actor, at, !!s.template))?.history : undefined;
	if (kind === "initiative" && !history) return false;
	const revisit = async (sent: boolean, minutes?: number) => {
		if (
			!s.contact ||
			s.call ||
			(kind !== "initiative" && kind !== "moment" && kind !== "comment") ||
			minutes === undefined
		)
			return;
		await keepThinking(
			s.contact,
			s.contact.occasion,
			s.contact.thought,
			sent
				? {
						action:
							kind === "comment"
								? s.liked
									? "like"
									: "comment"
								: kind === "moment"
									? "moment"
									: "send",
						at,
					}
				: undefined,
			minutes,
			at,
		);
	};
	if (s.contact && !s.previous && !(await takeContactDecision(s.contact, s.contact.next)))
		return false;
	if (!hosted && (kind === "initiative" || kind === "moment") && !s.parent) {
		const current = async () => {
			const log = await readLife(actor);
			return log && memoryOccasion(actor, log, at);
		};
		const memory = await current();
		if (s.reminiscence && s.reminiscence !== memory?.key) return false;
		if (memory === null) return false;
		if (memory) {
			if (memory.route !== kind) return false;
			s.reminiscence = memory.key;
			const draft = await createAgentDraft(
				actor,
				memory.scene,
				kind,
				signal,
				true,
				memory.focus,
				undefined,
				memory.recollection,
				memory.topic,
				kind === "initiative"
					? s.contact ?? {
							id: actor,
							at,
							next: { at, through: at, seen: [] },
							occasion: { kind: "reminiscence", at, key: memory.key, focus: memory.focus },
						}
					: undefined,
			);
			if (!(await allowed()) || !(await eligible(s)) || (await current())?.key !== memory.key)
				return false;
			if (
				draft.text.trim() === skipAgentTurn ||
				recentlyRepeated({ action: kind, characterId: actor }, draft.text, history ?? [])
			) {
				if (draft.waiting) {
					await revisit(false, draft.reconsiderInMinutes);
					await rememberRest(actor, at, draft.restMinutes);
				}
				await rememberOccasion(actor, memory.recollection);
				return false;
			}
			const sent = await publishAgentDraft(
				{ ...draft, id },
				() => !signal.aborted,
				s.tail,
				undefined,
				at,
			);
			if (sent) await revisit(true, draft.reconsiderInMinutes);
			if (sent)
				await rememberOccasion(
					actor,
					memory.recollection,
					kind === "moment" ? { id, text: draft.text } : undefined,
				);
			return sent;
		}
	}
	const story =
		kind === "initiative" || kind === "moment"
			? (await storyOpportunity(actor, kind, 0, at, !hosted))?.story
			: undefined;
	if (!hosted) {
		if (kind === "circle" || kind === "routine")
			text = (
				await executeAgentRequest(model, request, signal, {
					actorId: actor,
					peer: kind === "circle",
					task: kind,
					validate: allowed,
					occurredAt: at,
				})
			).text.trim();
		else {
			const chat = history && (await privateMessages(actor, history));
			const recent =
				chat?.filtered
					.filter(
						(m) => !m.at || (m.at <= at && (kind === "initiative" || at - m.at < 7 * 86400000)),
					)
					.slice(-6) ?? [];
			const focus = s.contact?.occasion?.focus;
			if (s.contact)
				request.messages = [
					{
						role: "user",
						content: contactSituation(
							s.contact,
							at,
							recent.at(-1)?.at,
							false,
							request.messages[0].content,
							profile.roleplay.activeHours,
						),
					},
				];
			const prepared = await buildCharacterRequest(
				profile,
				profile.roleplay,
				[...recent.map(({ role, content }) => ({ role, content })), ...request.messages],
				kind,
				{
					model,
					asOf: at,
					focus,
					publicThread: !!story && "pair" in story,
					query:
						kind === "initiative"
							? [
									focus && (await thoughtTopic(actor, focus)),
									conversationTopic(recent),
									s.contact?.occasion?.topic,
									task?.context,
								]
									.filter(Boolean)
									.join("\n")
							: undefined,
					omit: new Set(recent.map((m) => `direct:${m.id}`).filter((k) => k !== focus)),
				},
			);
			if (focus && !prepared.recall.refs.some((r) => r.ref.id === focus)) return false;
			prepared.request.contactDecision = request.contactDecision;
			prepared.recall.recent = chat?.check;
			text = (
				await executeAgentRequest(model, prepared.request, signal, {
					recall: prepared.recall,
					topic: prepared.topic,
					story,
					occurredAt: at,
					validate: allowed,
					trace: true,
					traceId: id,
				})
			).text.trim();
		}
	}
	const outcome = hosted ?? lifeDecision(request, text);
	text = outcome.text;
	if (!(await allowed()) || !(await eligible(s))) return false;
	if (!text || text.includes(skipAgentTurn)) {
		if (text === skipAgentTurn) {
			await revisit(false, outcome.reconsiderInMinutes);
			await rememberRest(actor, at, outcome.restMinutes);
			if (hosted) done.push(hosted);
		}
		if (kind === "circle" && s.room) {
			const r = await appDB.rooms.get(s.room);
			if (isOwnedCircle(r))
				await scheduleCircle(
					{
						circleId: r.id,
						speaker: actor,
						members: participants(r),
						minutes: r.minutes,
						next: r.circle.next,
						revision: r.revision,
					},
					socialIdle,
				);
		}
		return false;
	}
	if (kind === "routine") {
		const sent = await storeRoutine(
			actor,
			parseRoutine(text, at),
			() => !signal.aborted && !!localSettings().characters[actor]?.daily,
			at,
		);
		if (sent) done.push({ id: s.id, text });
		return sent;
	}
	if (kind === "circle" && s.room) {
		const r = await appDB.rooms.get(s.room);
		if (!isOwnedCircle(r)) return false;
		const job = {
			circleId: r.id,
			speaker: actor,
			members: participants(r),
			minutes: r.minutes,
			next: r.circle.next,
			revision: r.revision,
		};
		const sent = await runCircle(job, signal, allowed, {
			text,
			at,
			id,
			parent: s.parent ? messageId(s.parent) : undefined,
		});
		if (sent) done.push({ id: s.id, text });
		else if (await allowed()) await scheduleCircle(job, socialIdle);
		return sent;
	}
	if (kind === "comment" && s.liked && s.publicPost && hosted?.liked) {
		const sent = await setMomentLike(
			s.publicPost,
			actor,
			true,
			(p) => p.userId === activeAccount && !p.audience && !signal.aborted,
			undefined,
			at,
		);
		if (sent) await revisit(true, outcome.reconsiderInMinutes);
		return sent;
	}
	if (kind === "circle" || text.length > 600 || /^[\[{]/.test(text) || text.includes("[状态:"))
		return false;
	if (kind === "comment") {
		if (text.length > 160 || (!s.parent && !s.publicPost)) return false;
		const sent = await postMomentComment(
			s.publicPost ?? messageId(s.parent!),
			{ id, fromUserId: actor, sendTimestamp: at, generated: true, text: plainChatContent(text) },
			(p) =>
				(!s.publicPost || p.userId === activeAccount) &&
				!p.audience &&
				!p.comments?.some((c) => c.fromUserId === actor) &&
				!signal.aborted,
			hosted ? undefined : id,
		);
		if (sent) await revisit(true, outcome.reconsiderInMinutes);
		return sent;
	}
	if (recentlyRepeated({ action: kind, characterId: actor }, text, history ?? [])) return false;
	if (s.call && kind === "initiative" && hosted) {
		const push = (await readDevice())?.push;
		if (!push || push.expired) return false;
		return receiveCall(s.id, actor, work.ringAt ?? s.at, text, s.video);
	}
	const sent = await publishAgentDraft(
		{
			characterId: actor,
			action: kind,
			id,
			text,
			story,
			recallRunId: hosted ? undefined : id,
			operation:
				hosted?.command && kind === "initiative"
					? hostedOperation(s, hosted, (await readDevice()) ?? {})
					: undefined,
		},
		() => !signal.aborted,
		s.tail,
		undefined,
		at,
	);
	if (sent) {
		done.push({ id: s.id, text });
		await revisit(true, outcome.reconsiderInMinutes);
	}
	return sent;
}

export async function resumeLife(lifetime: AbortSignal) {
	if (!navigator.locks) return replayLife(lifetime);
	return navigator.locks.request(
		`small-iphone-${appDB.name}-replay`,
		{ signal: lifetime },
		(lock) => replayLife(lifetime, lock ?? undefined),
	);
}
async function replayLife(lifetime: AbortSignal, lock?: Lock) {
	const lease = await claimAgentJob(
		(await readDevice())?.continuous ? agentPriority.continuation : agentPriority.background,
		2 * minute,
		lock,
	);
	if (!lease) return;
	let left = false;
	const leave = () => {
		left = true;
		void releaseAgentJob(lease).catch(() => {});
	};
	window.addEventListener("pagehide", leave, { once: true });
	const stamp = clockStamp();
	const canRun = () =>
		!left &&
		!document.hidden &&
		!lifetime.aborted &&
		navigator.onLine &&
		getModeValueSnapshot() === "preview" &&
		!pausedWorld() &&
		stamp === clockStamp();
	try {
		const away = await readAway();
		if (!away?.replay || !canRun()) return;
		const device = await readDevice();
		const plans: Work[] = [];
		let received = false;
		if (device?.revision)
			try {
				const cloud = await collectLife(device);
				received = true;
				plans.push(
					...cloud.filter((w) =>
						w.slot.template
							? w.slot.at <= worldNow()
							: w.slot.at <= away.to && w.slot.at > away.from - 2 * minute,
					),
				);
			} catch {
				if (device.continuous) return;
			}
		if (received && device?.revision && plans.length)
			await accountDelivery(device.revision, plans, worldNow());
		const continuous = !!(received && device?.continuous);
		const seen = new Map(plans.map((p) => [p.slot.slot, p.slot.id]));
		const ids = new Map<string, string>();
		const start = Math.max(away.from, away.to - lifeHorizon);
		for (const slot of continuous ? [] : await planLife(start, away.to)) {
			if (
				slot.kind === "initiative" &&
				plans.some((w) => w.result && w.slot.actor === slot.actor && w.slot.follow)
			)
				continue;
			const existing = seen.get(slot.slot);
			if (existing) {
				ids.set(slot.id, existing);
				continue;
			}
			if (slot.parent) slot.parent = ids.get(slot.parent) ?? slot.parent;
			plans.push({ slot });
		}
		const tasks: LifeTask[] = [];
		const done: LifeResult[] = [];
		const delivered = new Map<string, LifeTask>();
		const keyFor = (actor: string, kind: string, peer?: string, room?: number) =>
			kind === "group"
				? `room:${room}`
				: kind === "dialogue"
					? JSON.stringify([actor, peer].sort())
					: `${kind}:${actor}`;
		const remember = (task?: LifeTask) => {
			if (task && !task.call)
				delivered.set(keyFor(task.actor, task.kind, task.lane?.peer, task.lane?.room), task);
		};
		for (const work of plans) {
			const { slot } = work;
			if (!canRun() || !(await ownsAgentJob(lease))) return;
			if (localSettings().paused || quota(away) === 0) break;
			if ((await readCalls()).records.some(liveCall)) return;
			if (work.result?.uncharged) continue;
			if (slot.previous && !done.some((d) => d.id === slot.previous)) continue;
			if (
				away.attempts.some(
					(a) =>
						a.id === slot.id &&
						(a.result === "published" ||
							(a.result === "skipped" && work.result?.text === skipAgentTurn)),
				)
			) {
				if (work.result) done.push(work.result);
				const task = await makeLifeTask(slot, start);
				if (task) tasks.push(task);
				if (work.result?.text !== skipAgentTurn) remember(task);
				continue;
			}
			if (slot.template && work.result) {
				if (work.result.failed || work.result.text === skipAgentTurn) {
					if (await reserve(away, work)) {
						if (!work.result.failed)
							await rememberRest(slot.actor, slot.at, work.result.restMinutes);
						await recordUsage(
							{
								actor: slot.actor,
								at: slot.at,
								task: slot.kind === "peer" ? "dialogue" : slot.kind,
								model: `server / ${work.result.model ?? "—"}`,
								elapsed: work.result.elapsed ?? 0,
								result: work.result.failed ? "failed" : "completed",
							},
							work.result,
						);
						await finish(away, slot, work.result.failed ? "failed" : "skipped");
					}
					continue;
				}
				const prev = delivered.get(keyFor(slot.actor, slot.kind, slot.peer, slot.lane?.room));
				if (slot.kind === "initiative") {
					if (prev) {
						const chat = await openForChat(slot.actor, slot.at, true);
						if (
							!chat ||
							![messageId(prev.id), `${messageId(prev.id)}:wechat`].includes(chat.tail ?? "")
						)
							continue;
						slot.tail = chat.tail;
					}
				}
				if (slot.kind === "group" && slot.version !== undefined) {
					const before = prev;
					if (before) {
						const { groupMessageById } = await import("@/db/messageRepository");
						const row = await groupMessageById(messageId(before.id));
						if (row?.kind !== "group" || row.roomId !== slot.room) continue;
						const card = await groupMessageById(`${messageId(before.id)}:wechat`);
						const head = row.seq + Number(!!card);
						const original = Number(slot.schedule);
						if (slot.parent) {
							if (before.id !== slot.parent) continue;
							slot.version += row.seq - 1 - original;
							slot.schedule = String(row.seq - 1);
						} else {
							slot.version += head - original;
							slot.schedule = String(head);
						}
					}
				}
				if (slot.kind === "dialogue") {
					if (prev) {
						slot.parent = prev.id;
						slot.answering = true;
					}
				}
			}
			if (!(await eligible(slot))) continue;
			if (slot.parent && !done.some((d) => d.id === slot.parent) && work.result) continue;
			const task = await makeLifeTask(slot, start);
			if (task) tasks.push(task);
			if (
				!(slot.template && away.attempts.some((a) => a.id === slot.id && a.result === "started")) &&
				!(await reserve(away, work))
			)
				continue;
			const session = startAgentSession(40000, { lease, lifetime });
			const allowed = async () =>
				canRun() &&
				!session.controller.signal.aborted &&
				!localSettings().paused &&
				awayLimit() > 0 &&
				(await ownsAgentJob(lease)) &&
				!!validWindow(away, await readAway());
			let result: AgentActivity["result"] = "skipped";
			try {
				if (
					(await allowed()) &&
					!(await readCalls()).records.some(liveCall) &&
					(await deliver(work, tasks, done, session.controller.signal, allowed))
				)
					result = "published";
			} catch {
				result = "failed";
			} finally {
				session.close();
				if (result === "published") remember(task);
				if (result === "published" && work.result && !done.some((d) => d.id === slot.id))
					done.push(work.result);
				if (!slot.template || result === "published" || (canRun() && (await ownsAgentJob(lease))))
					await finish(away, slot, result);
			}
		}
		if (!canRun() || !(await ownsAgentJob(lease))) return;
		if (continuous) await (await import("@/services/groupCards")).settleExpiredGroupGifts();
		if (received && device) {
			try {
				await acknowledge(device);
			} catch {
				if (continuous) return;
			}
		}
		await appDB.transaction("rw", appDB.state, async () => {
			const current = await readAway();
			if (!current || !validWindow(away, current)) return;
			current.replay = false;
			for (const e of current.attempts) if (e.result === "started") e.result = "failed";
			await appDB.state.put({ key: awayKey, value: current });
		});
		window.dispatchEvent(new Event("life-change"));
	} finally {
		window.removeEventListener("pagehide", leave);
		await releaseAgentJob(lease);
	}
}
