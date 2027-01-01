import { blocksAutomaticContact } from "@/services/companion";
import { appDB } from "@/db/appDatabase";
import { executeAgentRequest } from "@/services/agentRequest";
import { readLife } from "@/services/characterLife";
import { sharedPostCue } from "@/services/circleStore";
import { circleConnection, isOwnedCircle, sharedPosts } from "@/services/circleStore";
import type {
	Acquaintance,
	MomentResponse,
	MomentSighting,
	SharedMoment,
} from "@/services/meetings";
import { socialIdle } from "@/services/socialStory";

import { rememberVisit } from "@/services/momentSightings";
import { peerSnapshot, savePeerExchange } from "@/services/peerConversation";
import {
	applyMomentDecision,
	continuingPost,
	momentChoices,
	momentDecision,
	momentForReply,
} from "@/services/peerMomentActions";
import {
	type PeerTurn,
	nextPeerTurn,
	observedMoment,
	previousReactions,
	readResponse,
	recordReaction,
} from "@/services/peerReactions";
import { canTellTogether, meetingMemory, peerMark } from "@/services/peerStories";
import { peerViews, sceneEvents } from "@/services/sceneReports";
import { customPair, sameTimeline } from "@/services/sceneWorld";
import {
	type StoryMark,
	decodeSocialTurn,
	nextPeerTime,
	nextStoryTime,
	remember,
	socialObject,
	storyContext,
} from "@/services/socialStory";
import { castTie } from "@/services/starterTies";
import { syncConnection } from "@/services/worldBonds";
import { flushDatabaseWrites, publishDurableSnapshot } from "@/stateV2/databaseAtom";
import { accountKey, activeAccount, primaryAccount } from "@/stateV2/identity";
import { type IStateFeed, type TStateFeedLst, storedMoment } from "@/stateV2/moments";
import { getProfileValueSnapshot, updateProfiles } from "@/stateV2/profile";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { mainStore } from "@/stateV2/store";
import { worldNow } from "@/stateV2/world";
import { nanoid } from "nanoid";
import { changeGroup } from "../group/groupManagement";
import { canManageRoom, participants, readGroupRooms } from "../group/groupState";
import { characterContext, isCharacterAwake } from "./card";

type Invite = { room: string; sender: string; recipient: string };
export type Bond = {
	origin?: string;
	met?: Acquaintance;
	sharedMoments?: SharedMoment[];
	sightings?: MomentSighting[];
	marks?: StoryMark[];
	responding?: boolean;
	nextSpeaker?: string;
	suggest?: boolean;
	invite?: Invite;
	id: string;
	members: [string, string];
	note: string;
	minutes: number;
	enabled: boolean;
	next: number;
	turns: number;
	version: string;
};
export const bondKey = accountKey("peerBonds");
const key = bondKey;
export async function readBonds() {
	return ((await appDB.state.get(key))?.value ?? []) as Bond[];
}
export function saveBond(
	members: [string, string],
	note: string,
	minutes: number,
	enabled: boolean,
	remove = false,
	existingId?: string,
	suggest = false,
) {
	return updateProfiles(async (profiles) => {
		const [a, b] = members.map((id) => profiles.find((p) => p.id === id));
		const custom = customPair(a, b);
		if (
			custom &&
			!remove &&
			(!sameTimeline(a?.roleplay, b?.roleplay) ||
				!note.trim() ||
				a?.roleplay?.sceneIdentity?.owner !== activeAccount)
		)
			return { profiles, result: false };
		const write = async () => {
			if (
				new Set(members).size !== 2 ||
				members.some(
					(id) => id === activeAccount || id === primaryAccount || !getProfileValueSnapshot(id),
				) ||
				![60, 360, 1440].includes(minutes)
			)
				return false;
			const bonds = await readBonds();
			const id = JSON.stringify([...members].sort());
			const current = bonds.find((b) => b.id === id);
			if (existingId !== current?.id) return false;
			const next = bonds.filter((b) => b.id !== id);
			if (remove && current?.origin) {
				const room = await appDB.rooms.get(current.origin);
				if (isOwnedCircle(room)) {
					room.circle.excluded = [...new Set([...(room.circle.excluded ?? []), id])];
					room.revision++;
					await appDB.rooms.put(room);
				}
			}
			if (!remove)
				next.push({
					id,
					marks: current?.marks,
					origin: current?.origin,
					met: current?.met,
					sharedMoments: current?.sharedMoments,
					sightings: current?.sightings,
					suggest,
					invite: suggest && enabled ? current?.invite : undefined,
					members: current?.members ?? members,
					note: note.trim().slice(0, 350),
					minutes,
					enabled,
					responding: current?.responding,
					nextSpeaker: current?.nextSpeaker,
					turns: current?.turns ?? 0,
					version: nanoid(),
					next: current?.enabled && enabled ? current.next : worldNow(),
				});
			await appDB.state.put({ key, value: next });
			return true;
		};
		const result = await write();
		if (!result || !custom || !a || !b) return { profiles, result };
		const updated = syncConnection(
			profiles,
			members,
			remove
				? null
				: {
						label: note,
						chat: enabled,
						view: a.roleplay?.scenePeers?.[b.id]?.view ?? "",
						other: b.roleplay?.scenePeers?.[a.id]?.view ?? "",
					},
			worldNow(),
		);
		return { profiles: updated, result };
	}, true);
}
export function pairInWorld(members: string[]) {
	const [a, b] = members.map(getProfileValueSnapshot);
	return (
		!customPair(a, b) || !!(a?.roleplay?.sceneIdentity?.owner === activeAccount && castTie(a, b)&&a.roleplay.scenePeers?.[b!.id]?.chat&&b?.roleplay?.scenePeers?.[a.id]?.chat)
	);
}
export const pairReady = (bond: Bond, now: number, sender = pairActors(bond)[0]) =>
	bond.enabled &&
	pairInWorld(bond.members) &&
	bond.members.every((id) => {
		const p = getProfileValueSnapshot(id);
		return (
			id !== activeAccount &&
			id !== primaryAccount &&
			p?.roleplay?.enabled &&
			p.roleplay.persona.trim() &&
			!blocksAutomaticContact(id,now)&& (id !== sender || isCharacterAwake(p.roleplay, now,id))
		);
	});
function advancePeer(
	current: Bond,
	bond: PeerTurn,
	at: number,
	mark?: StoryMark,
	invite?: Invite,
	response?: MomentResponse,
	tail?: string | null,
) {
	if (bond.review && !mark) {
		const pending = current.sharedMoments?.find((m) => m.id === bond.review && !m.response);
		if (!pending) return false;
		if (response) recordReaction(current, bond, response.at, undefined, response);
		else pending.reviewAt = at;
	} else {
		if (mark) recordReaction(current, bond, mark.at, mark.id, response, tail);
		current.next = nextStoryTime(current.marks ?? [], at);
		current.nextSpeaker = pairActors(bond)[1];
		if (mark) {
			current.turns++;
			current.marks = remember(current.marks, mark);
			current.responding = !bond.responding && mark.shift !== "distance";
			current.next = nextPeerTime(current.marks, current.minutes, current.responding, mark.at);
		} else current.responding = false;
		if (invite) current.invite = invite;
	}
	current.version = nanoid();
	return true;
}
export async function schedulePeer(bond: PeerTurn, at: number) {
	return appDB.transaction("rw", appDB.state, async () => {
		const bonds = await readBonds();
		const current = bonds.find((b) => b.version === bond.version);
		if (!current || !advancePeer(current, bond, at)) return false;
		await appDB.state.put({ key, value: bonds });
		return true;
	});
}
export function pairActors(bond: Bond) {
	return (bond.nextSpeaker ? bond.nextSpeaker === bond.members[1] : bond.turns % 2)
		? [bond.members[1], bond.members[0]]
		: bond.members;
}
const availableRooms = async (sender: string, recipient: string) =>
	(await readGroupRooms()).filter(
		(r) =>
			r.enabled &&
			canManageRoom(r) &&
			r.memberIds.includes(sender) &&
			!r.memberIds.includes(recipient),
	);
export async function decideInvite(bond: Bond, approve: boolean) {
	const invite = bond.invite;
	if (!invite || !(await readBonds()).some((b) => b.version === bond.version)) return false;
	if (approve) {
		const rooms = await availableRooms(invite.sender, invite.recipient);
		if (
			!rooms.some((r) => r.id === invite.room) ||
			(await changeGroup(invite.room, { kind: "invite", member: invite.recipient })) !== "ok"
		)
			return false;
	}
	return appDB.transaction("rw", appDB.state, async () => {
		const bonds = await readBonds();
		const current = bonds.find((b) => b.id === bond.id);
		if (!current || current.invite?.room !== invite.room) return false;
		current.invite = undefined;
		current.version = nanoid();
		await appDB.state.put({ key, value: bonds });
		return true;
	});
}
export async function runPeer(
	job: PeerTurn,
	signal: AbortSignal,
	allowed: () => Promise<boolean>,
	occurredAt?: number,
	postId?: string,
) {
	const now = () => occurredAt ?? worldNow();
	const bond = job.review || job.perception ? job : await nextPeerTurn(job, now());
	const [sender, recipient] = pairActors(bond);
	const profile = getProfileValueSnapshot(sender);
	const peer = getProfileValueSnapshot(recipient);
	if (!profile?.roleplay || !peer?.roleplay || bond.next > now()) return false;
	const { perceptionContext, perceptionTask, settlePerception } = await import(
		"@/services/momentPerception"
	);
	const snapshot = async () => {
		const chat = await peerSnapshot(
			sender,
			recipient,
			(bond.marks ?? []).map((m) => m.id),
		);
		const perception = bond.review
			? undefined
			: await perceptionContext(bond, sender, chat.tail, now(), bond.perception);
		const seen: IStateFeed[] = [];
		const posts = await sharedPosts(bond.members, undefined, occurredAt, seen);
		return {
			chat,
			perception,
			seen: seen
				.filter((p) => p.userId === recipient)
				.map((p) => ({ id: p.id, at: p.sendTimestamp })),
			continued: bond.review ? undefined : await continuingPost(bond, sender, chat.tail, now()),
			observed: await observedMoment(bond, sender, now()),
			target:
				bond.review || perception?.focus ? undefined : await momentForReply(bond, sender, now()),
			history: await previousReactions(bond, sender, now()),
			met: await meetingMemory(bond, now(), "peer"),
			together: await canTellTogether(bond),
			cue: await sharedPostCue(bond.members, postId),
			room: await circleConnection(sender, recipient),
			posts,
			views: peerViews(await sceneEvents(sender, now(), true), sender, recipient, now()),
		};
	};
	const source = await snapshot();
	const focus = source.perception?.focus;
	if ((bond.review && !source.observed) || (bond.perception && !focus)) return false;
	const names = new Map([
		[sender, profile.nickname],
		[recipient, peer.nickname],
	]);
	const { context, open, outcomes } = storyContext(
		(bond.marks ?? []).map((m) =>
			m.actor !== sender &&
			(bond.sightings?.some((s) => s.notice?.question === m.id || s.notice?.answer === m.id) ||
				bond.sharedMoments?.some(
					(p) =>
						p.response?.message === m.id ||
						p.response?.reply === m.id ||
						p.response?.followUp?.message === m.id ||
						p.response?.followUp?.reply === m.id,
				))
				? { ...m, shift: undefined, lasting: undefined }
				: m,
		),
		source.chat.lines,
		sender,
		names,
		now(),
	);
	const messages = source.chat.lines
		.filter((m) => m.at <= now() && now() - m.at < 7 * 86400000)
		.slice(-12)
		.map((m) => ({
			role: m.actor === sender ? ("assistant" as const) : ("user" as const),
			content: m.text,
		}));
	const rooms =
		bond.suggest && !bond.invite ? (await availableRooms(sender, recipient)).slice(0, 6) : [];
	const model = resolveRoleplayModel(mainStore.get(apiSettingsAtom), sender);
	const valid = async () =>
		getProfileValueSnapshot(sender) === profile &&
		getProfileValueSnapshot(recipient) === peer &&
		pairReady(bond, now()) &&
		(await originActive(bond)) &&
		JSON.stringify(await snapshot()) === JSON.stringify(source) &&
		(await allowed()) &&
		(await readBonds()).some((b) => b.version === bond.version) &&
		((await readLife(sender))?.current.busyUntil ?? 0) <= now();
	const { text } = await executeAgentRequest(
		model,
		{
			name: profile.nickname,
			purpose: "social",
			...characterContext(
				profile.roleplay,
				profile.nickname,
				peer.nickname,
				messages.map((m) => m.content),
				sameTimeline(profile.roleplay, peer.roleplay)
					? "你正与同伴私聊，遵循你们原有的关系和之后的变化。"
					: undefined,
			),
			messages: [
				...messages,
				{
					role: "user",
					content: JSON.stringify({
						对方: peer.nickname,
						...context,
						共同群聊: source.room,
						两人可见的动态: source.posts,
						刚看到: source.cue,
						刚看到对方发的朋友圈: source.observed,
						这次留意的变化: focus?.context,
						你私下记得的变化: source.perception?.history && {
							经历: source.perception.history,
							分寸: "你过去的猜想不等于事实。结合后来实际发生的事，没必要反复追问。",
						},
						处理自己发的动态: source.target && momentChoices(source.target),
						再谈那条动态: source.continued
							? {
									现在的配文: source.continued.caption,
									选择: "刚才发帖人答复了你。若你仍在意、这次还要继续和对方商量如何处理这条动态，才在 speak 中附 continueMoment:true。换话题或就此打住都不用填。",
								}
							: undefined,
						以前因动态有过的经历: source.history,
						相处分寸: source.history
							? "各自只知道说出口的部分。结合后来对方怎么做、你现在怎么看来判断，不必重提旧事，别把道歉当作已经和好。"
							: undefined,
						可申请邀请: rooms.length ? rooms.map((r, i) => [i + 1, r.name]) : undefined,
						邀请规则: rooms.length
							? "合适时可在 JSON 带上 invite 群编号申请管理员确认，不得假设已经入群。"
							: undefined,
						双方关系: bond.note,
						初识: source.met,
						一起做的事: source.together
							? '你们有自己的生活。聊得来可以顺势约对方一起做点什么，接着上回的事也行。接受对方的提议用 accept，真的一起做完了才用 finish，带 thread。你自己想发朋友圈时，可在 finish 附 share:"both" 和 detail，摘出本条原话里一个日常物件或活动（连续2至24字，不含人名）。提议时想留个日常细节也可附上。你自己拿捏分寸，无从知道对方会怎么想。别公开私事。'
							: undefined,
						私下相处后你对对方的看法: source.views.length ? source.views : undefined,
						你对对方的看法:
							profile.roleplay.scenePeers?.[recipient]?.view ||
							profile.roleplay.relationships?.[recipient]?.slice(0, 400),
						任务: focus
							? perceptionTask(focus.phase)
							: source.observed
								? "你刚刷到这条动态。结合你自己的性格、此刻的情绪、配文的分寸和你们之前的相处，决定有没有话想私下跟对方说。可能觉得有趣、无所谓、被冒犯，也可能会错意。想说就用 speak 私聊，别复述动态或解释自己的心理。没有想说的就 pass，不用找别的话题。两种决定都可以用 view 留下一句自己的看法，只有影响深远才附 lasting。只有在原话里明确表达了以后发动态的偏好才附 preference，ask 先问我，omit 不要点名，fine 可以提及。不替对方决定如何处理。"
								: source.target
									? "自己决定是否调整刚才谈到的动态。别替对方接受结果，别借此另起话题。"
									: "只给对方发私聊，接着最近的原话或之前没做完的事自然聊。不允许另开私聊。",
					}),
				},
			],
			outputLimit: 420,
		},
		signal,
		{ actorId: sender, peer: true, validate: valid, occurredAt },
	);
	const decision = momentDecision(text, source.target);
	if (!decision) return false;
	const continuing =
		source.continued && socialObject(text)?.continueMoment === true ? source.continued : undefined;
	const readOnly =
		source.together &&
		source.seen.length > 0 &&
		!source.target &&
		socialObject(text)?.action === "pass";
	const response = bond.review || focus || readOnly ? readResponse(text, now()) : undefined;
	if (focus && !response) return false;
	const turn = decodeSocialTurn(text, sender, [recipient], open, now());
	if (
		!response?.silent &&
		!decision.silent &&
		(!turn || turn.whisper || messages.some((m) => m.content === turn.text))
	)
		return false;
	if (!(await valid())) return false;
	const room = turn && rooms[turn.invite - 1];
	const token = nanoid();
	if (source.target || focus) await flushDatabaseWrites();
	let feeds: TStateFeedLst | undefined;
	const sent = await appDB.transaction(
		"rw",
		[appDB.state, appDB.messages, appDB.ignored, appDB.rooms, appDB.leases],
		async () => {
			const bonds = await readBonds();
			const current = bonds.find((b) => b.version === bond.version);
			if (
				!current ||
				signal.aborted ||
				!(await allowed()) ||
				!(await originActive(bond)) ||
				(continuing &&
					JSON.stringify(await continuingPost(current, sender, source.chat.tail, now())) !==
						JSON.stringify(continuing)) ||
				(!bond.review &&
					JSON.stringify(
						await perceptionContext(current, sender, source.chat.tail, now(), bond.perception),
					) !== JSON.stringify(source.perception)) ||
				(!bond.review &&
					!focus &&
					JSON.stringify(await momentForReply(current, sender, now())) !==
						JSON.stringify(source.target)) ||
				JSON.stringify(await observedMoment(bond, sender, now())) !==
					JSON.stringify(source.observed) ||
				JSON.stringify(await previousReactions(bond, sender, now())) !==
					JSON.stringify(source.history) ||
				JSON.stringify(
					await peerSnapshot(
						sender,
						recipient,
						(bond.marks ?? []).map((m) => m.id),
					),
				) !== JSON.stringify(source.chat)
			)
				return false;
			const sentAt = now();
			if (source.together)
				for (const seen of source.seen) {
					const p = await storedMoment(seen.id, sender);
					if (!p || p.userId !== recipient || p.sendTimestamp !== seen.at || p.audience)
						return false;
					rememberVisit(current, p, sender, sentAt, "read");
				}
			if (source.target && decision.op) {
				feeds = await applyMomentDecision(
					current,
					sender,
					source.target,
					decision.op,
					sentAt,
					bonds,
				);
			}
			const silent = response?.silent || decision.silent;
			if (!silent) {
				if (
					!turn ||
					!(await savePeerExchange(
						{ sender, recipient, text: turn.text, tail: source.chat.tail },
						token,
						sentAt,
					))
				) {
					if (source.target) throw Error("Stale peer message");
					return false;
				}
			}
			const mark =
				turn && !silent
					? { ...peerMark(turn, `peer:${token}`, outcomes, names, source.together), at: sentAt }
					: undefined;
			if (focus && response)
				settlePerception(current, focus, sentAt, response.response, mark?.id, bond.perception);
			if (continuing && mark) {
				const prior = current.sharedMoments?.find((m) => m.id === continuing.id)?.response;
				if (!prior || !prior.reply || !prior.resolution) throw Error("Stale follow-up");
				prior.followUp = { message: mark.id, at: sentAt };
			}
			if (
				!advancePeer(
					current,
					bond,
					socialIdle,
					mark,
					room ? { room: room.id, sender, recipient } : undefined,
					response?.response,
					source.chat.tail,
				)
			)
				throw Error("Stale peer turn");
			if (signal.aborted || !(await allowed())) throw Error("Peer turn interrupted");
			await appDB.state.put({ key: bondKey, value: bonds });
			if (feeds) await appDB.state.put({ key: "feedList", value: feeds });
			return !!mark || !!feeds;
		},
	);
	if (sent && feeds) publishDurableSnapshot("feedList", feeds);
	return sent;
}

export async function originActive(bond: Bond) {
	if (!pairInWorld(bond.members)) return false;
	if (!bond.origin) return true;
	const r = await appDB.rooms.get(bond.origin);
	return (
		isOwnedCircle(r) &&
		r.enabled &&
		r.circle.sideChats &&
		bond.members.every((id) => participants(r).includes(id))
	);
}
