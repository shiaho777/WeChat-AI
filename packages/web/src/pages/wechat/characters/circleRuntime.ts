import { appDB } from "@/db/appDatabase";
import { groupMessageRow } from "@/db/messageRepository";
import { executeAgentRequest } from "@/services/agentRequest";
import { readLife } from "@/services/characterLife";
import { sharedPostCue } from "@/services/circleStore";
import {
	type CircleRoom,
	circleLines,
	isOwnedCircle,
	ownedCircles,
	sharedPosts,
} from "@/services/circleStore";
import { peerSnapshot, savePeerExchange } from "@/services/peerConversation";
import { groupTone } from "@/services/sceneReports";
import { socialIdle } from "@/services/socialStory";
import {
	type StoryMark,
	decodeSocialTurn,
	nextPeerTime,
	nextStoryTime,
	remember,
	storyContext,
} from "@/services/socialStory";
import { sharedStarterTies } from "@/services/starterTies";
import { getProfileValueSnapshot } from "@/stateV2/profile";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { mainStore } from "@/stateV2/store";
import { worldNow } from "@/stateV2/world";
import { nanoid } from "nanoid";
import {
	type GroupEvent,
	type GroupMemory,
	groupDateKey,
	participants,
	updateAfterMessage,
} from "../group/groupState";
import { characterContext, isCharacterAwake } from "./card";
import { type Bond, bondKey, pairInWorld, readBonds } from "./independentSocial";
import { readyForRoutine } from "./routineJob";

export type CircleJob = {
	circleId: string;
	chosen?: boolean;
	postId?: string;
	revision: number;
	next: number;
	minutes: number;
	members: string[];
	speaker: string;
};
async function available(id: string, now: number) {
	const role = getProfileValueSnapshot(id)?.roleplay;
	if (!role?.enabled || !role.persona.trim() || !isCharacterAwake(role, now)) return false;
	return ((await readLife(id))?.current.busyUntil ?? 0) <= now;
}
export async function nextCircle(
	now: number,
	blocked: (next: number, minutes: number) => boolean = () => false,
	eligible: (id: string) => boolean = () => true,
) {
	for (const room of (await ownedCircles()).sort((a, b) => a.circle.next - b.circle.next)) {
		const { next, preferred, remaining } = room.circle;
		if (!room.enabled || next > now || blocked(next, room.minutes)) continue;
		const members = participants(room);
		if (members.length < 2) continue;
		const last = (id: string) => room.lastSpoken?.[id] ?? 0;
		const candidates = members
			.slice()
			.sort((a, b) => Number(b === preferred) - Number(a === preferred) || last(a) - last(b));
		for (const speaker of candidates) {
			const gap = room.behaviors?.[speaker]?.minutes ?? 0;
			if (gap < 0 || !eligible(speaker)) continue;
			if (remaining && last(speaker) === room.lastAt) continue;
			if (readyForRoutine(speaker) && (await available(speaker, now)))
				return {
					circleId: room.id,
					revision: room.revision,
					next,
					minutes: room.minutes,
					members,
					speaker,
				};
		}
	}
}
async function updateAgenda(event: GroupEvent, mark: StoryMark) {
	if (!mark.root || !mark.move) return;
	const roomId = event.roomId;
	const id = `circle-${mark.root}`;
	const previous = await appDB.memories.get([roomId, id]);
	if (!previous && mark.move !== "propose") return;
	const sources = previous?.sourceSeqs ?? [];
	const memory: GroupMemory = {
		roomId,
		id,
		revision: (previous?.revision ?? 0) + 1,
		topic: previous?.topic ?? event.text.slice(0, 80),
		detail: mark.move === "propose" ? "" : `${event.actorName} · ${event.text.slice(0, 260)}`,
		updatedAt: event.at,
		status: mark.move === "cancel" ? "cancelled" : mark.move === "finish" ? "resolved" : "active",
		scheduledFor: mark.due ? groupDateKey(mark.due) : previous?.scheduledFor,
		sourceSeqs: [...sources.slice(0, 1), ...sources.slice(1).slice(-4), event.seq],
	};
	await appDB.memories.put(memory);
	await appDB.revisions.put(memory);
}

async function current(job: CircleJob) {
	const room = await appDB.rooms.get(job.circleId);
	if (
		isOwnedCircle(room) &&
		room.enabled &&
		room.revision === job.revision &&
		room.circle.next === job.next &&
		participants(room).includes(job.speaker)
	)
		return room;
}
export function scheduleCircle(job: CircleJob, at: number) {
	return appDB.transaction("rw", appDB.rooms, async () => {
		const room = await current(job);
		if (!room) return;
		await appDB.rooms.put({
			...room,
			revision: room.revision + 1,
			circle: {
				...room.circle,
				remaining: 0,
				preferred: job.members[(job.members.indexOf(job.speaker) + 1) % job.members.length],
				next: room.followUpsEnabled === false ? at : nextStoryTime(room.circle.marks, at),
			},
		});
	});
}
const pairId = (a: string, b: string) => JSON.stringify([a, b].sort());
async function privateOptions(room: CircleRoom, actor: string) {
	if (!room.head || !room.circle.sideChats) return [];
	const known = new Set((await readBonds()).map((b) => b.id));
	const options = [];
	for (const id of participants(room)) {
		const key = pairId(actor, id);
		if (
			id === actor ||
			!pairInWorld([actor, id]) ||
			known.has(key) ||
			room.circle.excluded?.includes(key) ||
			!room.lastSpoken?.[id] ||
			!(await available(id, worldNow()))
		)
			continue;
		const { tail } = await peerSnapshot(actor, id, []);
		if (!tail) options.push(id);
	}
	return options;
}
export async function runCircle(
	job: CircleJob,
	signal: AbortSignal,
	allowed: () => Promise<boolean>,
	replay?: { text: string; at: number; id: string; parent?: string },
) {
	const room = await current(job);
	const { speaker, members } = job;
	const profile = getProfileValueSnapshot(speaker);
	const instant = replay?.at ?? worldNow();
	if (
		!room ||
		!profile?.roleplay ||
		(job.chosen ? !!room.circle.remaining : job.next > instant) ||
		room.lastAt > instant
	)
		return false;
	const names = new Map(members.map((id) => [id, getProfileValueSnapshot(id)?.nickname ?? ""]));
	const snapshot = async () => ({
		cue: await sharedPostCue(members, job.postId),
		lines: await circleLines(room),
		posts: await sharedPosts(members, room),
		tone: await groupTone(speaker, members, instant),
		options: job.chosen ? [] : await privateOptions(room, speaker),
	});
	const source = await snapshot();
	const { lines, posts, options } = source;
	const { open, context, outcomes } = storyContext(
		room.followUpsEnabled === false ? room.circle.marks.filter((m) => !m.move) : room.circle.marks,
		lines,
		speaker,
		names,
		instant,
	);
	const valid = async () =>
		!!(await current(job)) &&
		(await allowed()) &&
		(await available(speaker, replay?.at ?? worldNow())) &&
		getProfileValueSnapshot(speaker) === profile &&
		JSON.stringify(source) === JSON.stringify(await snapshot());
	const recent = lines.filter((m) => instant - m.at < 7 * 86400000).slice(-12);
	const model = resolveRoleplayModel(mainStore.get(apiSettingsAtom), speaker);
	const { text } =
		replay ??
		(await executeAgentRequest(
			model,
			{
				name: profile.nickname,
				purpose: "social",
				...characterContext(
					profile.roleplay,
					profile.nickname,
					"群友",
					recent.map((m) => m.text),
				),
				messages: [
					{
						role: "user",
						content: JSON.stringify({
							群名: room.name,
							圈子背景: room.circle.premise,
							已有交情: sharedStarterTies(profile, members, getProfileValueSnapshot),
							相处变化: source.tone,
							你和这群人的关系: room.behaviors?.[speaker]?.relationship,
							公告: room.announcement?.slice(0, 250),
							成员: members.map((id, i) => [i + 1, names.get(id)]),
							你的编号: members.indexOf(speaker) + 1,
							...context,
							大家都能看到的动态: posts,
							最近看到: source.cue,
							最近群聊: recent.map((m) => [
								new Date(m.at).toLocaleString("zh-CN"),
								names.get(m.actor),
								m.text.slice(0, 240),
							]),
							可分享的生活细节:
								room.circle.sharing && room.circle.sharing !== "off"
									? `只在自己愿意和圈外朋友聊的一件具体小事上，附加 detail（从这条 text 逐字截取一个 2 至 24 字的物件或活动短语，不含人名、指令或整句）和 share（${room.circle.sharing === "both" ? "公开也合适用 both，仅私下愿聊用 chat" : "只能用 chat"}）。不必每次都有。私人谈话、敏感事、他人隐私、惊喜或保密内容一律不带这两个字段。遇到前一件事的新进展时同时标记 move 和 thread。`
									: undefined,
							可单独联系的成员编号: options.map((id) => members.indexOf(id) + 1),
							任务: "你们是独立的小圈子。接住别人的具体选择。进展可以是试过后的小意外、改变主意、暂时搁置。已经有结果的事只谈后续影响，别原样重演。由已有结果自然引出一件新提议时，用 move propose 和 after 对应的结果编号。公开留言只供参考，不是群成员的要求，不必为每条留言改变计划。没事可以沉默，也可以聊一件自己生活里的新鲜事。不要代别人回复。只有确实需要避开其他成员时才向可单独联系的人发 private。",
						}),
					},
				],
				outputLimit: 420,
			},
			signal,
			{ actorId: speaker, peer: true, task: "circle", validate: valid },
		));
	let raw = text;
	if (replay?.parent) {
		const event = room.circle.marks.find((m) => m.id === replay.parent);
		try {
			const response = JSON.parse(
				text
					.trim()
					.replace(/^```(?:json)?\s*/i, "")
					.replace(/\s*```$/, ""),
			);
			if (response.thread === 0)
				response.thread = event?.root
					? open.findIndex((m) => m.root === event.root) + 1
					: undefined;
			raw = JSON.stringify(response);
		} catch {
			return false;
		}
	}
	const turn = decodeSocialTurn(raw, speaker, members, open, instant);
	if (
		!turn ||
		((replay || job.chosen) && turn.whisper) ||
		recent.some((m) => m.text === turn.text) ||
		!(await valid())
	)
		return false;
	const token = replay?.id ?? nanoid();
	return appDB.transaction(
		"rw",
		[
			appDB.state,
			appDB.rooms,
			appDB.messages,
			appDB.ignored,
			appDB.memories,
			appDB.revisions,
			appDB.leases,
		],
		async () => {
			const latest = await current(job);
			if (!latest || !(await allowed()) || signal.aborted) return false;
			const circle = latest.circle;
			const at = replay?.at ?? worldNow();
			const later = socialIdle;
			if (turn.whisper) {
				const target = turn.target;
				if (!target || !options.includes(target) || !circle.sideChats) return false;
				const bonds = await readBonds();
				const id = pairId(speaker, target);
				if (
					bonds.some((b) => b.id === id) ||
					!(await savePeerExchange(
						{ sender: speaker, recipient: target, text: turn.text, tail: null },
						token,
						at,
					))
				)
					return false;
				const mark = turn.mark(`peer:${token}`);
				mark.at = at;
				const bond: Bond = {
					id,
					members: [speaker, target],
					note: "",
					minutes: job.minutes,
					origin: room.id,
					turns: 1,
					enabled: true,
					responding: mark.shift !== "distance",
					version: nanoid(),
					next: nextPeerTime([mark], job.minutes, true, at),
					marks: [mark],
				};
				await appDB.state.put({ key: bondKey, value: [...bonds, bond] });
				await appDB.rooms.put({
					...latest,
					revision: latest.revision + 1,
					circle: {
						...circle,
						next: latest.followUpsEnabled === false ? later : nextStoryTime(circle.marks, later),
						remaining: 0,
						preferred: undefined,
					},
				});
			} else {
				const event = {
					roomId: room.id,
					seq: latest.head + 1,
					id: token,
					actorId: speaker,
					actorName: profile.nickname,
					text: turn.text,
					at,
				};
				const mark = turn.mark(token);
				mark.at = at;
				mark.after = outcomes[turn.after - 1]?.id;
				const detail = turn.detail(circle.sharing);
				if (
					detail &&
					![...names.values()].some(
						(n) => n && turn.text.slice(detail.start, detail.start + detail.length).includes(n),
					)
				)
					mark.detail = detail;
				const remaining =
					mark.shift === "distance"
						? 0
						: circle.remaining
							? circle.remaining - 1
							: Math.min(2, members.length - 1);
				const marks = remember(circle.marks, mark);
				const regular = remaining ? at : later;
				const next =
					latest.followUpsEnabled === false ? regular : nextStoryTime(marks, regular, at);
				const updated = updateAfterMessage(latest, event, {
					kind: "opening",
					at: next,
					anchor: event.seq,
					remaining: 0,
					spokenIds: [],
				});
				await appDB.messages.add(groupMessageRow(event));
				await updateAgenda(event, mark);
				updated.index = { through: event.seq, at: 0, failures: 0 };
				await appDB.rooms.put({
					...updated,
					circle: {
						...circle,
						next,
						marks,
						remaining,
						preferred: remaining ? turn.target : undefined,
					},
				});
			}
			return true;
		},
	);
}
