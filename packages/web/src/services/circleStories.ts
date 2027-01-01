import { appDB, messageKey } from "@/db/appDatabase";
import { directThread, groupMessageById, visibleDirect } from "@/db/messageRepository";
import { getAgentChannel, localSettings } from "@/pages/wechat/characters/automationPreferences";
import type { GroupRoom } from "@/pages/wechat/group/groupState";
import { activeAccount, primaryAccount } from "@/stateV2/identity";
import { topics, withheldOriginals } from "@/stateV2/memoryLayers";
import { storedMoment } from "@/stateV2/moments";
import { getProfileValueSnapshot } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import { directOriginal } from "./messageFacts";
import {
	type PeerTicket,
	commitPeerStory,
	peerForConversation,
	peerOpportunity,
	peerSource,
} from "./peerStories";
import { localTime } from "./privateFollowUp";
import { recentSpan } from "./sceneMemory";
import { type Circle, type StoryMark, detailAllowed, moveNames } from "./socialStory";

type Room = GroupRoom & { circle: Circle };
type Channel = "chat" | "moment";
type Source = { room: Room; mark: StoryMark; word: string };
export type StoryTicket = PeerTicket | CircleTicket;
type CircleTicket = {
	room: string;
	revision: number;
	mark: string;
	actor: string;
	via: Channel;
	post?: string;
};
const hour = 3600000;
const thread = (m: StoryMark) => m.root ?? m.id;
function historyOf(room: Room, mark: StoryMark) {
	const roots = new Set([thread(mark)]);
	let start = room.circle.marks.find((item) => item.id === thread(mark));
	while (start?.after && roots.size < 3) {
		const { after, at } = start;
		const parent: StoryMark | undefined = room.circle.marks.find(
			(item) =>
				item.id === after && item.at <= at && (item.move === "finish" || item.move === "cancel"),
		);
		if (!parent || roots.has(thread(parent))) break;
		roots.add(thread(parent));
		start = room.circle.marks.find((item) => item.id === thread(parent));
	}
	return roots;
}
const member = (room: Room, id: string) => room.creatorId === id || room.memberIds.includes(id);
const open = (room: GroupRoom | undefined, actor: string, via: Channel): room is Room =>
	!!room?.enabled &&
	!!room.circle &&
	room.circle.owner === activeAccount &&
	(room.circle.sharing === "both" || (room.circle.sharing === "chat" && via === "chat")) &&
	actor !== activeAccount &&
	actor !== primaryAccount &&
	(room.creatorId === actor || room.memberIds.includes(actor));

async function permitted(room: Room, m: StoryMark, actor: string, via: Channel, now: number) {
	const detail = m.detail;
	if (
		!detail ||
		m.at > now ||
		!member(room, m.actor) ||
		!getProfileValueSnapshot(m.actor)?.roleplay?.enabled
	)
		return;
	if (
		(detail.scope !== "both" || room.circle.sharing !== "both") &&
		(via !== "chat" || m.actor !== actor)
	)
		return;
	const row = await groupMessageById(m.id);
	if (
		row?.kind !== "group" ||
		row.actorId !== m.actor ||
		row.roomId !== room.id ||
		row.at !== m.at ||
		row.card ||
		row.attachment
	)
		return;
	const word = row.text.slice(detail.start, detail.start + detail.length);
	if (!detailAllowed(row.text, word)) return;
	const told = detail.told;
	if (told) {
		const key = told.via === "chat" ? `direct:${told.id}` : `moment:${told.id}`;
		if (told.at > now || (told.via === "chat" && (actor !== m.actor || via !== "chat"))) return;
		const readers = actor === m.actor ? [actor] : [actor, m.actor];
		if ((await withheldOriginals(readers, [key], now)).has(key)) return;
		if (told.via === "moment") {
			const post = await storedMoment(told.id, actor);
			if (!post || post.userId !== m.actor || post.sendTimestamp > now || post.audience) return;
		} else {
			const msg = await appDB.messages.get(messageKey(directThread(actor), told.id));
			if (msg?.kind !== "direct" || !visibleDirect(msg.message) || !directOriginal(msg.message))
				return;
		}
	}
	return word;
}
async function nextChapter(room: Room, mark: StoryMark, actor: string, now: number) {
	const outcome = room.circle.marks.find(
		(m) =>
			thread(m) === thread(mark) && (m.move === "finish" || m.move === "cancel") && m.at <= now,
	);
	if (!outcome) return;
	for (const m of room.circle.marks.slice().reverse()) {
		if (
			m.after !== outcome.id ||
			m.move !== "propose" ||
			m.at < outcome.at ||
			m.id === thread(mark)
		)
			continue;
		if (await permitted(room, m, actor, "chat", now)) return m.id;
	}
}

const ticket = (
	{ room, mark }: Source,
	actor: string,
	via: Channel,
	post?: string,
): StoryTicket => ({
	room: room.id,
	revision: room.revision,
	mark: mark.id,
	actor,
	via,
	post,
});

async function options(
	actor: string,
	via: Channel,
	now: number,
	post?: string,
	automatic = false,
	query = "",
) {
	const rooms = await appDB.rooms.filter((r) => open(r, actor, via)).toArray();
	const possible: Source[] = [];
	for (const r of rooms) {
		if (!open(r, actor, via)) continue;
		const marks = r.circle.marks.filter((m) => m.at <= now);
		const visible =
			post && marks.find((m) => m.detail?.told?.via === "moment" && m.detail.told.id === post);
		if (post && (!visible || !(await permitted(r, visible, actor, via, now)))) continue;
		const told = marks.filter((m) => m.detail?.told);
		if (
			automatic &&
			(told.filter((m) => now - m.detail!.told!.at < 24 * hour).length >= 2 ||
				told.some((m) => now - m.detail!.told!.at < 3 * hour))
		)
			continue;
		const seen = new Set<string>();
		for (const mark of marks.slice().reverse()) {
			const root = thread(mark);
			if (seen.has(root) || (visible && !historyOf(r, mark).has(thread(visible)))) continue;
			if (automatic && (mark.move === "finish" || mark.move === "cancel") && mark.actor !== actor)
				seen.add(root);
			if (mark.actor !== actor || !mark.detail) continue;
			seen.add(root);
			if (automatic && now - mark.at > 36 * hour) continue;
			const distant = !post && now - mark.at >= recentSpan;
			if (distant && (!query || !mark.lasting || !mark.detail.told)) continue;
			if (
				automatic &&
				(mark.detail.told || told.some((m) => thread(m) === root && m.detail!.told!.at >= mark.at))
			)
				continue;
			if (
				marks.some(
					(m) =>
						thread(m) === root &&
						m.at > mark.at &&
						(m.move === "finish" || m.move === "cancel") &&
						!m.detail,
				)
			)
				continue;
			const word = await permitted(r, mark, actor, via, now);
			if (word && (!distant || related(query, word))) possible.push({ room: r, mark, word });
			if (possible.length >= 12 && !query) break;
		}
	}
	return possible.sort((a, b) => b.mark.at - a.mark.at);
}

export async function storyOpportunity(
	actor: string,
	action: "initiative" | "moment",
	since: number,
	now: number,
	includePeers = true,
) {
	if (includePeers && action === "moment") {
		const joint = await peerOpportunity(actor, since, now);
		if (joint) return joint;
	}
	const via = action === "moment" ? "moment" : "chat";
	const settings = localSettings();
	for (const source of await options(actor, via, now, undefined, true)) {
		const { mark, room } = source;
		const at = mark.at;
		if (at > now || at <= since) continue;
		const post =
			room.circle.sharing === "both" &&
			mark.detail?.scope === "both" &&
			getAgentChannel(settings, actor, "moment").enabled &&
			!room.circle.marks.some(
				(m) =>
					m.actor === actor &&
					thread(m) === thread(mark) &&
					m.detail?.told?.via === "chat" &&
					getAgentChannel(settings, actor, "initiative").enabled,
			);
		if (post !== (via === "moment")) continue;
		return {
			at,
			key: JSON.stringify(["circleStory", room.id, mark.id]),
			kind: "circleStory" as const,
			story: ticket(source, actor, via),
			scene: post
				? "用自己的口吻晒一个细节，留点空白让熟人接话。没有分享欲就跳过。"
				: "从这件事自然地和对方聊两句。可以延续上次的悬念，不要邀功或催回复。",
		};
	}
}
const normalize = (s: string) =>
	s
		.normalize("NFKC")
		.toLowerCase()
		.replace(/[\s\p{P}]/gu, "");
const related = (query: string, word: string) => {
	const subject = normalize(word);
	if (subject.length < 2) return false;
	const value = normalize(query);
	if (!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(subject))
		return (
			value.includes(subject) ||
			word
				.toLowerCase()
				.split(/\W+/u)
				.some((part) => part.length >= 4 && value.includes(part))
		);
	return (
		value.includes(subject) ||
		Array.from({ length: subject.length - 1 }, (_, i) => subject.slice(i, i + 2)).some((s) =>
			value.includes(s),
		)
	);
};
export async function storyForConversation(
	actor: string,
	query: string,
	previous: string,
	post?: string,
	comment = false,
	context: { priorPost?: string; answeringAuthor?: boolean } = {},
) {
	const now = worldNow();
	const via = comment ? "moment" : "chat";
	const joint = await peerForConversation(actor, query, previous, post, comment, now, context);
	if (joint) return joint;
	const possible = await options(actor, via, now, post, false, query);
	if (post) return possible[0] && ticket(possible[0], actor, via, post);
	const follows =
		/后来|後來|接下来|接下來|然后呢|然後呢|之后呢|之後呢|结果呢|結果呢|怎么样了|怎麼樣了|上次|那件事|有下文|有进展|有進展|what happened|how did .* go|and then/i.test(
			query,
		);
	const casual =
		/最近|这几天|這幾天|忙什么|忙什麼|朋友圈|在干嘛|在幹嘛|有趣的事|今天过得|今天過得|what.s new|what are you up to|how.s .* going/i.test(
			query,
		);
	const inspected = new Map<StoryMark, string | undefined>(possible.map((s) => [s.mark, s.word]));
	let mentioned: Source | undefined;
	let continuing: Source | undefined;
	for (const s of possible) {
		const roots = historyOf(s.room, s.mark);
		const next = await nextChapter(s.room, s.mark, actor, now);
		if (next) roots.add(next);
		for (const m of s.room.circle.marks) {
			if (!m.detail || !roots.has(thread(m)) || (m.actor !== actor && m.detail.scope !== "both"))
				continue;
			if (!inspected.has(m)) inspected.set(m, await permitted(s.room, m, actor, via, now));
			const word = inspected.get(m);
			if (!word) continue;
			if (related(query, word)) return ticket(s, actor, via);
			if (follows && related(previous, word)) continuing ??= s;
			if (m.actor === actor || mentioned) continue;
			const friend = getProfileValueSnapshot(m.actor);
			if (
				[friend?.nickname, friend?.remark].some(
					(name) => name && name.trim().length >= 2 && query.includes(name.trim()),
				)
			)
				mentioned = s;
		}
	}
	if (mentioned) return ticket(mentioned, actor, via);
	if (continuing) return ticket(continuing, actor, via);
	if (follows) {
		const prior = possible.filter((s) =>
			s.room.circle.marks.some(
				(m) =>
					m.actor === actor &&
					thread(m) === thread(s.mark) &&
					m.detail?.told &&
					now - m.detail.told.at < 48 * hour,
			),
		);
		if (prior.length === 1) return ticket(prior[0], actor, via);
	}
	if (
		casual &&
		!topics.care.test(query) &&
		!/我最近|我这几天|我這幾天|我今天|今天我|最近我|不想聊|别提|別提/.test(query)
	) {
		const fresh = possible.find(
			(s) =>
				!s.mark.detail?.told &&
				now - s.mark.at < 48 * hour &&
				!related(previous, s.word) &&
				!s.room.circle.marks.some(
					(m) => thread(m) === thread(s.mark) && (m.detail?.told?.at ?? 0) >= s.mark.at,
				),
		);
		if (fresh) return ticket(fresh, actor, via);
	}
}

async function resolveStory(ref: CircleTicket) {
	const { actor, via } = ref;
	const room = await appDB.rooms.get(ref.room);
	if (
		!open(room, actor, via) ||
		ref.revision !== room.revision ||
		!getProfileValueSnapshot(actor)?.roleplay?.enabled
	)
		return;
	const mark = room.circle.marks.find((m) => m.id === ref.mark && m.actor === actor);
	if (!mark) return;
	const now = worldNow();
	const word = await permitted(room, mark, actor, via, now);
	if (!word) return;
	if (ref.post) {
		const roots = historyOf(room, mark);
		const source = room.circle.marks.find(
			(m) =>
				roots.has(thread(m)) && m.detail?.told?.via === "moment" && m.detail.told.id === ref.post,
		);
		if (!source || !(await permitted(room, source, actor, via, now))) return;
	}
	return { room, mark, word };
}

export async function storyCue(ref: StoryTicket) {
	if ("pair" in ref) return (await peerSource(ref))?.cue;
	const source = await resolveStory(ref);
	if (!source) return;
	const { room, mark, word } = source;
	const now = worldNow();
	const roots = historyOf(room, mark);
	const next = ref.via === "chat" ? await nextChapter(room, mark, ref.actor, now) : undefined;
	if (next) roots.add(next);
	const lines = [];
	let included = false;
	const others = new Set<string>();
	for (const m of room.circle.marks.slice().reverse()) {
		if (!roots.has(thread(m)) || !m.detail || m.at > now) continue;
		const contribution = JSON.stringify([thread(m), m.actor]);
		if (m.actor !== ref.actor && others.has(contribution)) continue;
		const topic = m === mark ? word : await permitted(room, m, ref.actor, ref.via, now);
		if (!topic || (!included && m !== mark && lines.length === 3)) continue;
		if (m === mark) included = true;
		if (m.actor !== ref.actor) others.add(contribution);
		lines.push([
			thread(m) === next ? "后续" : thread(m) === thread(mark) ? "这次" : "前因",
			localTime(m.at),
			m.actor === ref.actor ? "我" : getProfileValueSnapshot(m.actor)?.nickname?.slice(0, 30),
			topic,
			m.move ? moveNames[m.move] : "经历",
			m.detail.told?.via === "moment"
				? "已发动态"
				: m.actor === ref.actor && m.detail.told?.via === "chat" && ref.via === "chat"
					? "已私聊提过"
					: "",
		]);
		if (lines.length === 4) break;
	}
	return `你亲历的一件事，按时间从早到晚。只说自己参与的部分，用自己的口气带出一个具体物件或小插曲，允许自然说到列出的同伴。别逐条汇报，不复述群聊，不替别人解释感受。提议不代表完成，听到同伴提议不代表你已答应。后来的结果优先，已提过的只补新意。不要假设对方看过动态。与当前话题无关就略过。\n${JSON.stringify(lines.reverse())}`;
}

export async function storyBubble(ref: StoryTicket, lines: string[]) {
	const source = "pair" in ref ? await peerSource(ref) : await resolveStory(ref);
	return source?.word
		? Math.max(
				0,
				lines.findIndex((line) => related(line, source.word!)),
			)
		: 0;
}

export async function commitStory(ref: StoryTicket, id: string, text: string, at = worldNow()) {
	if ("pair" in ref) return commitPeerStory(ref, id, text, at);
	const source = await resolveStory(ref);
	if (!source) return false;
	const { room, mark, word } = source;
	if (mark.detail && !mark.detail.told && related(text, word)) {
		mark.detail.told = { via: ref.via, id, at };
		await appDB.rooms.put({ ...room, revision: room.revision + 1 });
	}
	return true;
}
