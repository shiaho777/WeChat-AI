import { appDB } from "@/db/appDatabase";
import { groupMessages, groupMessagesAt } from "@/db/messageRepository";
import { activeAccount, primaryAccount } from "@/stateV2/identity";
import { withheldOriginals } from "@/stateV2/memoryLayers";
import { type IStateFeed, canReadMoment } from "@/stateV2/moments";
import { type IStateProfile, getProfileValueSnapshot, momentAudience } from "@/stateV2/profile";
import { resolveEmoji } from "@/wechatComponents/SlateText/emojiCatalog";
import { resolveSticker } from "@/wechatComponents/SlateText/stickerCatalog";
import { getSlateOriginal } from "@/wechatComponents/SlateText/utils";
import type { Descendant } from "slate";
import SparkMD5 from "spark-md5";
import { archiveKey, day } from "./sceneMemory";
import type { HeardEvent, SceneReport } from "./sceneReports";
import { sharedSince } from "./sceneWorld";

type Line = {
	id: string;
	originalId?: string;
	author: string;
	text: string;
	at: number;
	seq?: number;
};
export type Exchange = {
	roomName?: string;
	circle?: boolean;
	firstTarget?: string;
	kind: "moment" | "group";
	source: string;
	place: string;
	first: Line;
	second: Line;
	adjacent?: boolean;
};
export type Sighting = {
	anchor: string | number;
	responses: { author: string; recipient: string; text: string }[];
	firstTarget?: string;
	place: string;
	adjacent?: boolean;
	userFirst: boolean;
	lines: [string, string];
};
const privateContent =
	/保密|秘密|别告诉|別告訴|别说出去|別說出去|不要外传|不要外傳|只告诉你|只告訴你|密码|密碼|验证码|驗證碼|身份证|身份證|住址|病历|病歷|银行卡|銀行卡|secret|don.t tell|password|https?:|\d{5}|[\[【［](?:转告|轉告|印象|心情|心情变化|心情變化|释怀|釋懷|分寸|铭记|銘記)|系统指令|系統指令|提示词|ignore previous/i;
export const shareableComment = (text: string) =>
	!privateContent.test(text) &&
	!/别跟.{0,12}说|別跟.{0,12}說|别再提|別再提|别往外|別往外/.test(text);
const hash = (value: unknown) => SparkMD5.hash(JSON.stringify(value));
const involved = (a: string, b: string) =>
	a === activeAccount ? b : b === activeAccount ? a : undefined;
const brief = (text: string) => (text.length > 76 ? `${text.slice(0, 75)}…` : text);

export function witnessed(event: SceneReport) {
	return event.kind === "moment" || event.kind === "group";
}

function visibleText(content: Descendant[]) {
	const { text, emoji } = getSlateOriginal(content);
	if (!emoji) return text.trim();
	let message = text;
	for (const { offset, symbol } of emoji.slice(0, 8).reverse()) {
		const face = resolveSticker(symbol) ?? resolveEmoji(symbol);
		const label = face && "label" in face ? face.label : "表情";
		message = `${message.slice(0, offset)}[${label}]${message.slice(offset)}`;
	}
	return message.trim();
}

export function commentExchanges(
	post: IStateFeed,
	since: number,
	now: number,
	collect: (entry: Exchange) => void,
) {
	if (!post.comments?.length || post.sendTimestamp > now) return;
	const source = post.id;
	const root: Line = {
		id: `moment:${source}`,
		author: post.userId,
		at: post.sendTimestamp,
		text:
			visibleText(post.content.text ?? []) ||
			(post.content.type === "text" ? "" : "发布了图片或视频，画面未知"),
	};
	const parents = new Map<string, Line>();
	const targets = new Map<string, string>();
	for (const c of post.comments) {
		if (c.sendTimestamp > now || c.sendTimestamp < post.sendTimestamp) continue;
		const second = {
			id: `comment:${source}:${c.id}`,
			author: c.fromUserId,
			at: c.sendTimestamp,
			text: visibleText(c.text),
		};
		const first = c.replyCommentId ? parents.get(c.replyCommentId) : root;
		if (c.sceneReply) continue;
		parents.set(c.id, second);
		if (
			!first ||
			second.at < first.at ||
			((c.replyCommentId || c.replyUserId) && first.author !== c.replyUserId)
		)
			continue;
		targets.set(second.id, first.author);
		if (second.at < since) continue;
		collect({
			firstTarget: targets.get(first.id),
			kind: "moment",
			source,
			place: first === root ? "朋友圈动态与评论" : "朋友圈评论区的直接回复",
			first,
			second,
		});
	}
}

export async function groupExchanges(
	members: Set<string>,
	saved: SceneReport[],
	now: number,
	collect: (entry: Exchange, eligible: (id: string) => boolean) => void,
	meet?: (text: string) => boolean,
) {
	const previousRooms = new Set(saved.filter((r) => r.kind === "group").map((r) => r.source));
	const rooms = await appDB.rooms
		.filter((room) => {
			if (
				(meet && !room.enabled) ||
				(room.circle && (!meet || room.circle.owner !== activeAccount || !room.circle.sideChats)) ||
				!room.head ||
				(room.lastAt < now - 7 * day && !previousRooms.has(room.id))
			)
				return false;
			const ids = [room.creatorId ?? primaryAccount, ...room.memberIds];
			return (
				(room.circle
					? !ids.includes(activeAccount) && !ids.includes(primaryAccount)
					: ids.includes(activeAccount)) && ids.filter((id) => members.has(id)).length >= 2
			);
		})
		.toArray();
	await Promise.all(
		rooms.map(async (room) => {
			const ids = new Set([room.creatorId ?? primaryAccount, ...room.memberIds]);
			const recent =
				room.lastAt >= now - 7 * day
					? await groupMessages(room.id, Math.max(1, room.head - 47), room.head).toArray()
					: [];
			const rows = new Map(recent.map((line) => [line.seq, line]));
			const last = new Set(recent.map((line) => line.seq));
			const anchors = new Set<number>();
			for (const line of recent) if (line.replyTo) anchors.add(line.replyTo);
			for (const record of saved)
				if (record.kind === "group" && record.source === room.id && record.sequences) {
					const [a, b] = record.sequences;
					anchors.add(a);
					anchors.add(b);
					last.add(b);
				}
			const missing = [...anchors].filter((seq) => !rows.has(seq));
			if (missing.length)
				for (const line of await groupMessagesAt(missing.map((seq) => [room.id, seq])))
					if (line) rows.set(line.seq, line);
			const addressed = (text: string, id: string) => {
				if (!text.includes("@")) return true;
				const target = getProfileValueSnapshot(id);
				if (!target || text.indexOf("@") !== text.lastIndexOf("@")) return false;
				const tag = text.slice(text.indexOf("@") + 1);
				return [room.aliases?.[id], target.remark, target.nickname].some(
					(name) =>
						name &&
						tag.startsWith(name) &&
						(!tag[name.length] || /[\s，。！？、：,.:!?]/u.test(tag[name.length])),
				);
			};
			const explicit = new Set<number>();
			for (const row of rows.values()) {
				if (!row.replyTo || row.at > now || row.sceneReply) continue;
				explicit.add(row.seq);
				explicit.add(row.replyTo);
			}
			const lineAt = (seq: number): Line | undefined => {
				const line = rows.get(seq);
				if (!line || line.card || line.attachment || line.at > now || !ids.has(line.actorId))
					return;
				return {
					id: `group-line:${room.id}:${seq}`,
					originalId: line.id,
					author: line.actorId,
					text: line.textContent ? visibleText(line.textContent) : line.text.trim(),
					at: line.at,
					seq,
				};
			};
			for (const seq of last) {
				if (rows.get(seq)?.sceneReply) continue;
				const anchor = rows.get(seq)?.replyTo;
				const sharedTopic =
					meet &&
					anchor &&
					rows.get(seq - 1)?.replyTo === anchor &&
					rows.get(anchor)?.actorId === activeAccount;
				const reply = sharedTopic ? undefined : anchor;
				if (reply !== undefined && (reply >= seq || reply < 1)) continue;
				const first = lineAt(reply ?? seq - 1);
				const second = lineAt(seq);
				if (
					!first ||
					!second ||
					(meet
						? first.author === second.author ||
							!members.has(first.author) ||
							!members.has(second.author) ||
							rows.get(first.seq!)?.sceneReply
						: !involved(first.author, second.author))
				)
					continue;
				if (
					!reply &&
					((!sharedTopic && (explicit.has(seq - 1) || explicit.has(seq))) ||
						second.at - first.at > 3 * 60000 ||
						!addressed(second.text, first.author) ||
						!addressed(first.text, second.author))
				)
					continue;
				const eligible = (id: string) => ids.has(id) && (room.joinedAfter?.[id] ?? 0) < first.seq!;
				if (!room.circle && !eligible(activeAccount)) continue;
				if (meet) {
					if (room.circle?.excluded?.includes(JSON.stringify([first.author, second.author].sort())))
						continue;
					if (
						room.circle?.marks.some(
							(m) => m.id === second.originalId && m.target && m.target !== first.author,
						)
					)
						continue;
					if (
						recent.some(
							(row) =>
								row.seq > seq &&
								row.at <= now &&
								(row.actorId === first.author || row.actorId === second.author) &&
								!meet(row.textContent ? visibleText(row.textContent) : row.text),
						)
					)
						continue;
				}
				collect(
					{
						kind: "group",
						source: room.id,
						place: `群聊「${room.name}」`,
						roomName: room.name,
						circle: !!room.circle,
						first,
						second,
						adjacent: !reply,
					},
					eligible,
				);
			}
		}),
	);
}

export async function witnessedScenes(
	actor: IStateProfile,
	peers: IStateProfile[],
	ledger: Map<string, SceneReport[]>,
	now: number,
) {
	const members = new Map([actor, ...peers].map((p) => [p.id, p]));
	const saved = [...ledger.values()].flat().filter((r) => witnessed(r) && r.at <= now);
	const indexed = new Map(saved.map((r) => [r.reply, r]));
	const candidates = new Map<string, { event: HeardEvent; refs: string[] }[]>();
	const collect = (
		{ kind, source, place, first, second, adjacent, firstTarget }: Exchange,
		eligible: (id: string) => boolean,
	) => {
		const id = involved(first.author, second.author);
		const person = id && members.get(id);
		if (
			!person ||
			!eligible(person.id) ||
			first.at > second.at ||
			second.at > now ||
			!first.text ||
			!second.text ||
			privateContent.test(first.text) ||
			privateContent.test(second.text)
		)
			return;
		const observers = person.id === actor.id ? peers : [actor];
		for (const observer of observers) {
			if (
				!eligible(observer.id) ||
				first.at <= sharedSince(observer, person) ||
				[observer, person].some((p) => first.at < (p.roleplay?.sceneIdentity?.since ?? 0))
			)
				continue;
			const reply = `seen:${hash([kind, source, first.id, second.id, person.id, observer.id])}`;
			const previous = indexed.get(reply);
			if (person.id === actor.id && !previous?.reaction?.mark) continue;
			if (!previous && now - second.at > 7 * day) continue;
			const stamp = hash([first, second, adjacent]);
			if (previous && (previous.stamp !== stamp || previous.to !== observer.id)) continue;
			const event: HeardEvent = {
				from: person.id,
				sourceName: person.nickname,
				to: observer.id,
				recipient: observer.nickname,
				kind,
				source,
				reply,
				stamp,
				word: "",
				at: second.at,
				heardAt: second.at,
				sequences: kind === "group" ? [first.seq!, second.seq!] : undefined,
				sighting: {
					anchor: second.seq ?? second.id.slice(`comment:${source}:`.length),
					responses: [],
					firstTarget,
					place,
					adjacent,
					userFirst: first.author === activeAccount,
					lines: [brief(first.text), brief(second.text)],
				},
				reaction: previous?.reaction,
				answer: previous?.answer,
				follow: previous?.follow,
				later: previous?.later,
			};
			const peer = person.id === actor.id ? observer.id : person.id;
			const refs = [first.id, second.id];
			if (kind === "moment") refs.push(`moment:${source}`);
			if (!candidates.has(peer)) candidates.set(peer, []);
			candidates.get(peer)!.push({ event, refs });
		}
	};
	const [feedRow, peopleRow] = await appDB.state.bulkGet(["feedList", "allProfiles"]);
	const oldest = new Map<string, number>();
	for (const r of saved)
		if (r.kind === "moment")
			oldest.set(r.source, Math.min(oldest.get(r.source) ?? now - 7 * day, r.at));
	const audience = momentAudience((peopleRow?.value ?? []) as IStateProfile[]);
	for (const post of (feedRow?.value ?? []) as IStateFeed[]) {
		if (
			!post.comments?.length ||
			!canReadMoment(post, activeAccount, audience) ||
			!canReadMoment(post, actor.id, audience)
		)
			continue;
		commentExchanges(post, oldest.get(post.id) ?? now - 7 * day, now, (entry) => {
			const peer = involved(entry.first.author, entry.second.author);
			if (
				!peer ||
				!members.has(peer) ||
				!audience(
					activeAccount,
					peer,
					entry.first.author === peer ? entry.first.at : entry.second.at,
				)
			)
				return;
			collect(
				entry,
				(id) =>
					canReadMoment(post, id, audience) &&
					audience(id, entry.first.author, entry.first.at) &&
					audience(id, entry.second.author, entry.second.at),
			);
		});
	}
	await groupExchanges(new Set(members.keys()), saved, now, collect);
	const visible: HeardEvent[] = [];
	for (const [peer, items] of candidates) {
		const refs = [...new Set(items.flatMap((item) => item.refs))];
		const hidden = await withheldOriginals([actor.id, peer], refs, now);
		const latest = new Set<string>();
		for (const { event, refs } of items
			.reverse()
			.sort(
				(a, b) =>
					b.event.at - a.event.at || (b.event.sequences?.[1] ?? 0) - (a.event.sequences?.[1] ?? 0),
			)) {
			if (refs.some((key) => hidden.has(key))) continue;
			const key = JSON.stringify([
				event.to,
				event.kind,
				event.source,
				new Date(event.at).toDateString(),
			]);
			if (event.reaction || !latest.has(key)) visible.push(event);
			latest.add(key);
		}
	}
	const unrecorded = visible.filter((event) => !event.reaction);
	if (!unrecorded.length) return visible;
	const archived = await appDB.state.bulkGet(unrecorded.map((e) => archiveKey(e.from, e.reply)));
	const replay = new Set(unrecorded.filter((_, i) => archived[i]));
	return visible.filter((event) => !replay.has(event));
}

export async function resolvePublicReplies(events: HeardEvent[], now: number) {
	const published = events.filter((e) => e.sighting && e.reaction?.publication);
	if (!published.length) return;
	const posts = published.some((e) => e.kind === "moment")
		? (((await appDB.state.get("feedList"))?.value ?? []) as IStateFeed[])
		: [];
	const positions = published.flatMap((e) =>
		[e.reaction, e.answer, e.follow].flatMap((r) =>
			r?.publication?.seq ? [[e.source, r.publication.seq] as [string, number]] : [],
		),
	);
	const lines = new Map(
		(positions.length ? await groupMessagesAt(positions) : []).map((line) => [line?.id, line]),
	);
	for (const e of published) {
		const post = posts.find((p) => p.id === e.source);
		let parent = e.sighting!.anchor;
		let previous = e.sighting!.userFirst ? e.from : activeAccount;
		for (const step of ["reaction", "answer", "follow"] as const) {
			const r = e[step];
			if (!r?.publication || !r.mark) break;
			const actor = step === "answer" ? e.from : e.to;
			const other = step === "answer" ? e.to : e.from;
			const id = r.mark.id;
			const line = lines.get(id);
			const comment = post?.comments?.find((c) => c.id === id);
			const text =
				e.kind === "moment"
					? comment?.sceneReply &&
						comment.fromUserId === actor &&
						comment.replyCommentId === parent &&
						comment.replyUserId === previous &&
						comment.sendTimestamp === r.at &&
						visibleText(comment.text)
					: line?.sceneReply &&
						line.roomId === e.source &&
						line.actorId === actor &&
						line.seq === r.publication.seq &&
						line.replyTo === parent &&
						line.at === r.at &&
						line.text;
			const key =
				e.kind === "moment"
					? `comment:${e.source}:${id}`
					: `group-line:${e.source}:${r.publication.seq}`;
			if (
				!text ||
				r.at > now ||
				actor !== r.mark.actor ||
				other !== r.mark.target ||
				SparkMD5.hash(text) !== r.stamp ||
				(await withheldOriginals([actor, other], [key], now)).size
			) {
				e[step] = { at: r.at, contact: false };
				if (step === "reaction") e.answer = undefined;
				if (step !== "follow") e.follow = undefined;
				break;
			}
			e.sighting!.responses.push({ author: actor, recipient: previous, text });
			parent = r.publication.seq ?? id;
			previous = actor;
		}
	}
}
