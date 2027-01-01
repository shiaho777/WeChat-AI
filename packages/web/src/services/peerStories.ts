import { appDB } from "@/db/appDatabase";
import { groupMessagesAt } from "@/db/messageRepository";
import { getAgentChannel, localSettings } from "@/pages/wechat/characters/automationPreferences";
import type { Bond } from "@/pages/wechat/characters/independentSocial";
import { participants } from "@/pages/wechat/group/groupState";
import { memoryTerms } from "@/stateV2/contactMemory";
import { accountKey, activeAccount } from "@/stateV2/identity";
import { withheldOriginals } from "@/stateV2/memoryLayers";
import { getFeedListValueSnapshot, storedMoment } from "@/stateV2/moments";
import { getProfileValueSnapshot as profile } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import { nanoid } from "nanoid";
import SparkMD5 from "spark-md5";
import { isOwnedCircle } from "./circleStore";
import type { SharedMoment } from "./meetings";
import { peerSnapshot } from "./peerConversation";
import { localTime } from "./privateFollowUp";
import { connected } from "./sceneReports";
import { commentExchanges, shareableComment } from "./sceneWitness";
import { sharedSince } from "./sceneWorld";
import { type StoryMark, type decodeSocialTurn, detailAllowed, shiftNames } from "./socialStory";

export const storyStamp = (value: unknown) => SparkMD5.hash(JSON.stringify(value));
const key = accountKey("peerBonds");
const bonds = async () => ((await appDB.state.get(key))?.value ?? []) as Bond[];
const hour = 3600000;
const partner = (b: Bond, actor: string) => b.members.find((id) => id !== actor)!;
export async function canTellTogether(b: Bond) {
	const [a, c] = b.members.map(profile);
	if (!b.enabled || !a || !c || !connected(a, c)) return false;
	if (!b.origin) return true;
	const room = await appDB.rooms.get(b.origin);
	return (
		isOwnedCircle(room) &&
		room.enabled &&
		room.circle.sideChats &&
		room.circle.sharing === "both" &&
		b.members.every((id) => participants(room).includes(id))
	);
}

export async function meetingMemory(
	b: Bond,
	now: number,
	via: "peer" | "chat" | "moment",
	answeringAuthor = false,
) {
	const met = b.met;
	if (
		!met ||
		met.accepted > now ||
		b.members.some((id) => {
			const role = profile(id)?.roleplay;
			return role?.shareWithPeers === false || (role?.shareSince ?? 0) > met.at;
		})
	)
		return;
	const [reply, first] = b.members;
	const when = { 聊起来: localTime(met.at), 成为好友: localTime(met.accepted) };
	const { source } = met;
	if (met.kind === "moment") {
		const post = await storedMoment(source, first);
		if (
			!post ||
			post.userId !== activeAccount ||
			!(await storedMoment(source, reply)) ||
			(await withheldOriginals(b.members, [`moment:${source}`, met.first, met.second], now)).size
		)
			return;
		let matched = false;
		let topic: string | undefined;
		commentExchanges(post, met.at, now, (e) => {
			if (
				e.first.id === met.first &&
				e.first.author === first &&
				e.second.id === met.second &&
				e.second.author === reply &&
				e.second.at === met.at
			) {
				matched = true;
				if (shareableComment(e.first.text)) topic = e.first.text.slice(0, 50);
			}
		});
		if (!matched) return;
		if (via === "moment")
			return post.audience
				? undefined
				: {
						...when,
						场合: answeringAuthor
							? "在这次留言提问的人发的朋友圈评论区认识，可以说是对方那条，不透露原帖内容"
							: "在共同朋友的朋友圈评论区认识，公开回复不透露是谁或原帖内容",
					};
		const text = getSlateText(post.content.text ?? []);
		return {
			...when,
			场合:
				via === "peer"
					? "在共同朋友发的朋友圈评论区认识"
					: "在当前聊天对象发的那条朋友圈评论区认识",
			原帖线索: shareableComment(text) ? text.slice(0, 70) : undefined,
			先留言: profile(first)?.nickname,
			当时聊到: topic,
			接话: profile(reply)?.nickname,
		};
	}
	if (!met.sequences) return;
	const room = await appDB.rooms.get(source);
	if (
		!room?.enabled ||
		!b.members.every((id) => participants(room).includes(id)) ||
		(room.circle
			? !isOwnedCircle(room) || !room.circle.sideChats
			: !participants(room).includes(activeAccount))
	)
		return;
	const [a, c] = await groupMessagesAt(met.sequences.map((seq) => [source, seq]));
	if (
		a?.id !== met.first ||
		c?.id !== met.second ||
		a.actorId !== first ||
		c.actorId !== reply ||
		c.at !== met.at ||
		(
			await withheldOriginals(
				b.members,
				met.sequences.map((seq) => `group-line:${source}:${seq}`),
				now,
			)
		).size
	)
		return;
	if (via !== "peer" && room.circle) return;
	return {
		...when,
		场合:
			via === "moment" ? "同一个群里认识，不公开群名" : `在群聊「${room.name.slice(0, 48)}」认识`,
	};
}

export function peerMark(
	turn: NonNullable<ReturnType<typeof decodeSocialTurn>>,
	id: string,
	outcomes: StoryMark[],
	names: Map<string, string>,
	together: boolean,
) {
	const mark = turn.mark(id);
	mark.after = outcomes[turn.after - 1]?.id;
	if (
		!together ||
		!mark.move ||
		mark.move === "cancel" ||
		!turn.shareTogether ||
		!shareableComment(turn.text)
	)
		return mark;
	mark.shareTogether = true;
	const detail = turn.detail("both");
	if (
		(mark.move === "finish" || mark.move === "propose") &&
		detail &&
		![...names.values()].some(
			(n) => n && turn.text.slice(detail.start, detail.start + detail.length).includes(n),
		)
	)
		mark.detail = detail;
	return mark;
}

export type PeerTicket = {
	pair: string;
	actor: string;
	via: "chat" | "moment";
	post?: string;
	answeringAuthor?: boolean;
	mark?: string;
	stamp: string;
};
type Reference = Omit<PeerTicket, "stamp">;

async function outing(b: Bond, finish: StoryMark, now: number) {
	if (
		finish.move !== "finish" ||
		!finish.root ||
		!finish.shareTogether ||
		finish.detail?.scope !== "both" ||
		finish.detail.told ||
		finish.at > now ||
		now - finish.at > 36 * hour
	)
		return;
	const chain = (b.marks ?? []).filter((m) => m.root === finish.root);
	const start = chain[0];
	if (
		start?.move !== "propose" ||
		start.id !== finish.root ||
		chain.at(-1) !== finish ||
		(chain.at(-2)?.due ?? 0) > finish.at ||
		chain.some((m) => m.move === "cancel" || m.shift === "distance" || m.at > finish.at)
	)
		return;
	const other = partner(b, finish.actor);
	if (
		start.at < sharedSince(profile(finish.actor)!, profile(other)!) ||
		!chain.some((m) => m.move === "accept" && m.actor !== start.actor)
	)
		return;
	const { lines } = await peerSnapshot(
		finish.actor,
		other,
		chain.map((m) => m.id),
		true,
	);
	const originals = new Map(lines.map((l) => [l.id, l]));
	for (const m of chain) {
		const line = originals.get(m.id);
		if (!line || line.actor !== m.actor || line.at !== m.at || !shareableComment(line.text)) return;
	}
	const text = originals.get(finish.id)!.text;
	const { start: offset, length } = finish.detail;
	const word = text.slice(offset, offset + length);
	if (!detailAllowed(text, word)) return;
	const plan = originals.get(start.id)!.text;
	const detail = start.shareTogether && start.detail?.scope === "both" ? start.detail : undefined;
	const topic = detail && plan.slice(detail.start, detail.start + detail.length);
	return { word, plan: topic && topic !== word && detailAllowed(plan, topic) ? topic : undefined };
}

export async function knownRemoval(b: Bond, receipt: SharedMoment, now: number) {
	const resolution = receipt.response?.resolution;
	if (
		!resolution ||
		resolution.at > now ||
		(resolution.op !== "delete" && resolution.op !== "private")
	)
		return false;
	const [a, c] = b.members.map(profile);
	return (
		!!a &&
		!!c &&
		receipt.at >= sharedSince(a, c) &&
		!(await withheldOriginals(b.members, [`moment:${receipt.id}`], now)).size
	);
}

export async function visibleSharedMoment(b: Bond, receipt: SharedMoment, now: number) {
	if (
		receipt.response?.resolution &&
		(receipt.response.resolution.op === "delete" || receipt.response.resolution.op === "private")
	)
		return;
	if (receipt.at > now || receipt.at < sharedSince(profile(b.members[0])!, profile(b.members[1])!))
		return;
	const post = await storedMoment(receipt.id, partner(b, receipt.actor));
	if (
		!post ||
		post.audience ||
		post.userId !== receipt.actor ||
		post.sendTimestamp !== receipt.at ||
		(await withheldOriginals(b.members, [`moment:${post.id}`], now)).size
	)
		return;
	const text = getSlateText(post.content.text ?? []);
	if (storyStamp(text) === receipt.stamp) return { post, text };
}

export async function visiblePost(b: Bond, receipt: SharedMoment, now: number) {
	return (await visibleSharedMoment(b, receipt, now))?.text;
}

async function personalAftermath(b: Bond, receipt: SharedMoment, actor: string, now: number) {
	const response = receipt.response;
	if (!response?.message || response.at > now) return;
	const author = receipt.actor === actor;
	const { lines } = await peerSnapshot(
		actor,
		partner(b, actor),
		[response.message, ...(response.reply ? [response.reply] : [])],
		true,
	);
	if (
		!lines.some(
			(l) => l.id === response.message && l.actor !== receipt.actor && l.at === response.at,
		)
	)
		return;
	const answered =
		response.reply &&
		lines.some(
			(l) =>
				l.id === response.reply && l.actor === receipt.actor && l.at >= response.at && l.at <= now,
		);
	const own = b.marks?.find(
		(m) => m.actor === actor && m.id === (author ? response.reply : response.message),
	);
	return {
		后续: author ? "同行者看到后曾私下找过你" : "你看完后曾私下找过发帖人",
		当时你的态度: own?.shift && (!author || answered) ? shiftNames[own.shift] : undefined,
		分寸: "只用于把握口气。后来态度可能已变，别公开双方的私聊或揣测对方怎么想。",
	};
}

async function previousPreference(b: Bond, actor: string, now: number) {
	const previous = b.sharedMoments
		?.slice()
		.reverse()
		.find((m) => m.actor === actor && m.response?.preference && m.response.at <= now);
	const response = previous?.response;
	if (
		!previous ||
		!response?.message ||
		!response.preference ||
		(!(await knownRemoval(b, previous, now)) && !(await visiblePost(b, previous, now)))
	)
		return;
	const other = partner(b, actor);
	const chat = await peerSnapshot(actor, other, [response.message], true);
	if (
		!chat.lines.some((m) => m.id === response.message && m.actor === other && m.at === response.at)
	)
		return;
	return { ask: "希望发之前先问一声", omit: "希望以后别点名", fine: "当时说可以提及" }[
		response.preference
	];
}

async function describe(b: Bond, ref: Reference, now: number) {
	if (!b.members.includes(ref.actor) || !(await canTellTogether(b))) return;
	const name = profile(partner(b, ref.actor))!.nickname.slice(0, 40);
	if (ref.mark) {
		if (ref.via !== "moment" || !getAgentChannel(localSettings(), ref.actor, "moment").enabled)
			return;
		const finish = b.marks?.find((m) => m.id === ref.mark && m.actor === ref.actor);
		if (!finish) return;
		const experience = await outing(b, finish, now);
		if (!experience) return;
		const { word, plan } = experience;
		const preference = await previousPreference(b, ref.actor, now);
		return {
			word,
			name,
			cue: `你们一起经历过这件事。按自己的性格、心情和对这段交情的理解，决定晒哪个细节、顺口提到同行者的名字，还是只写见闻。你只知道对方说出口的偏好，没说过的别当作同意或反对。原先打算做的事未必都办到了，别添上没发生的情节、介绍关系或复述私聊。没什么想发就跳过。\n${JSON.stringify({ 同伴: name, 当时: localTime(finish.at), 原先的打算: plan, 共同经历: word, 对方以前明确说过: preference })}`,
		};
	}
	const receipt = ref.post ? b.sharedMoments?.find((m) => m.id === ref.post) : undefined;
	const caption = receipt && (await visiblePost(b, receipt, now));
	if (ref.post && (!caption || receipt?.anonymous)) return;
	const met = await meetingMemory(b, now, ref.via, ref.answeringAuthor);
	if (!met && !caption) return;
	const memory = {
		同伴: name,
		初识: met,
		私下相处:
			ref.via === "chat" && receipt
				? await personalAftermath(b, receipt, ref.actor, now)
				: undefined,
		后来一起经历的事:
			receipt && caption
				? [
						localTime(receipt.at),
						receipt.actor === ref.actor ? "你发的朋友圈" : "对方发的朋友圈",
						caption.slice(0, 180),
					]
				: undefined,
	};
	return {
		name,
		word: caption,
		cue: `这是你自己的经历。分清最早搭话和后来加好友，问到哪儿就聊哪儿，不必报时间戳。只在相关时自然提起，不补编没记下的经过，不转述私聊或替同伴解释。\n${JSON.stringify(memory)}`,
	};
}

async function makeTicket(b: Bond, ref: Reference, now: number) {
	const source = await describe(b, ref, now);
	if (source) return { ...ref, stamp: storyStamp(source) };
}

export async function peerOpportunity(actor: string, since: number, now: number) {
	if (!getAgentChannel(localSettings(), actor, "moment").enabled) return;
	const mine = (await bonds()).filter((b) => b.members.includes(actor));
	const candidates = mine
		.flatMap((b) =>
			(b.marks ?? []).flatMap((m) =>
				m.actor === actor && m.detail && !m.detail.told && m.move === "finish" ? [{ b, m }] : [],
			),
		)
		.sort((a, c) => c.m.at - a.m.at);
	for (const { b, m } of candidates) {
		const at = m.at;
		if (at > now || at <= since) continue;
		const story = await makeTicket(b, { pair: b.id, actor, via: "moment", mark: m.id }, now);
		if (story)
			return {
				at,
				story,
				key: JSON.stringify(["peerStory", b.id, m.id]),
				kind: "circleStory" as const,
				scene: "想发就晒个一起经历的小插曲，给朋友留点接话的余地。",
			};
	}
}

export async function peerForConversation(
	actor: string,
	query: string,
	previous: string,
	post: string | undefined,
	comment: boolean,
	now: number,
	{ answeringAuthor = false, priorPost }: { answeringAuthor?: boolean; priorPost?: string },
) {
	const mine = (await bonds()).filter(
		(b) => b.members.includes(actor) && (b.met || b.sharedMoments?.length),
	);
	const via = comment ? "moment" : "chat";
	if (post) {
		const b = mine.find((b) => b.sharedMoments?.some((m) => !m.anonymous && m.id === post));
		if (b) return makeTicket(b, { pair: b.id, actor, via, post, answeringAuthor }, now);
		return;
	}
	if (comment || !query.trim()) return;
	const named = (text: string) =>
		mine.filter((b) => {
			const p = profile(partner(b, actor));
			return [p?.nickname, p?.remark].some((n) => n?.trim() && text.includes(n.trim()));
		});
	const pairQuestion =
		/你[俩倆]|你们|你們|两位|兩位|认识|認識|结识|結識|熟悉|怎么熟|怎麼熟|加的好友|在一起|you (?:two|both)|how did .*meet/i.test(
			query,
		);
	const explicit = named(query);
	const prior = !explicit.length && pairQuestion ? named(previous) : [];
	const pool = explicit.length ? explicit : prior;
	if (pool.length > 1) return;
	const links = (pool.length ? pool : mine)
		.flatMap((b) => (b.sharedMoments ?? []).filter((m) => !m.anonymous).map((m) => ({ b, m })))
		.filter(({ m }) => m.at <= now)
		.sort((a, c) => c.m.at - a.m.at);
	if (links.length) {
		const continuation = priorPost && links.find(({ m }) => m.id === priorPost);
		if (continuation && (pairQuestion || !explicit.length)) {
			const ticket = await makeTicket(
				continuation.b,
				{ pair: continuation.b.id, actor, via, post: continuation.m.id },
				now,
			);
			if (ticket) return ticket;
		}
		const terms = memoryTerms(query);
		const posts = new Map(getFeedListValueSnapshot().map((p) => [p.id, p]));
		const ranked = links
			.flatMap(({ b, m }) => {
				const p = posts.get(m.id);
				if (!p) return [];
				const words = memoryTerms(getSlateText(p.content.text ?? []));
				const score = [...terms].filter((t) => t.length >= 2 && words.has(t)).length;
				return score >= 2 ? [{ b, m, score }] : [];
			})
			.sort((a, c) => c.score - a.score);
		const best = ranked[0];
		if (best && !ranked.some((r) => r.score === best.score && r.b.id !== best.b.id)) {
			const ticket = await makeTicket(
				best.b,
				{ pair: best.b.id, actor, via, post: best.m.id },
				now,
			);
			if (ticket) return ticket;
		}
	}
	const recent = links.filter(({ m }) => now - m.at < 48 * hour);
	const unambiguous = pairQuestion && new Set(recent.map((r) => r.b.id)).size === 1;
	const b = pool[0] ?? (unambiguous ? recent[0]?.b : undefined);
	if (!b) return;
	const link = links.find((r) => r.b === b && now - r.m.at < 48 * hour);
	if (link) {
		const ticket = await makeTicket(b, { pair: b.id, actor, via, post: link.m.id }, now);
		if (ticket) return ticket;
	}
	if (pool.length) return makeTicket(b, { pair: b.id, actor, via }, now);
}

export async function peerSource(ref: PeerTicket, all?: Bond[]) {
	const b = (all ?? (await bonds())).find((b) => b.id === ref.pair);
	if (!b) return;
	const source = await describe(b, ref, worldNow());
	if (source && storyStamp(source) === ref.stamp) return { b, ...source };
}

export async function commitPeerStory(ref: PeerTicket, id: string, text: string, at: number) {
	const all = await bonds();
	const source = await peerSource(ref, all);
	if (!source) return false;
	if (!ref.mark) return ref.via === "chat";
	const { b, name, word } = source;
	const mark = b.marks?.find((m) => m.id === ref.mark);
	if (
		!mark?.detail ||
		!word ||
		at < mark.at ||
		(!text.includes(word) &&
			![...memoryTerms(word)].some((t) => t.length >= 2 && memoryTerms(text).has(t))) ||
		!shareableComment(text)
	)
		return false;
	mark.detail.told = { via: "moment", id, at };
	b.sharedMoments = [
		...(b.sharedMoments ?? []),
		{
			actor: ref.actor,
			id,
			at,
			stamp: storyStamp(text),
			anonymous: text.includes(name) ? undefined : true,
			reviewAt: at,
		},
	];
	b.version = nanoid();
	await appDB.state.put({ key, value: all });
	return true;
}
