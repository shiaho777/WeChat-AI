import type { Bond } from "@/pages/wechat/characters/independentSocial";
import { withheldOriginals } from "@/stateV2/memoryLayers";
import { getProfileValueSnapshot } from "@/stateV2/profile";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import type { MomentResponse } from "./meetings";
import type { Perception } from "./momentPerception";
import { peerSnapshot } from "./peerConversation";
import { canTellTogether, knownRemoval, visiblePost, visibleSharedMoment } from "./peerStories";
import { localTime } from "./privateFollowUp";
import { day, recentSpan } from "./sceneMemory";
import { safeView } from "./sceneReports";
import { socialObject } from "./socialStory";

export type PeerTurn = Bond & { review?: string; perception?: Perception };

export async function nextPeerTurn(bond: Bond, now: number): Promise<PeerTurn> {
	if (!bond.enabled || bond.responding) return bond;
	const last = bond.marks?.at(-1);
	if (last && bond.sightings?.some((m) => m.notice?.answer === last.id && !m.notice.considered))
		return bond;
	if (bond.sightings?.length) {
		const { nextPerception } = await import("./momentPerception");
		const perception = await nextPerception(bond, now);
		if (perception) return { ...bond, perception, next: now, nextSpeaker: perception.viewer };
	}
	if (last?.shift === "distance") return bond;
	const open = bond.sharedMoments?.filter(
		(m) => m.reviewAt && m.reviewAt <= now && !m.response && now - m.at < 7 * day,
	);
	if (!open?.length || !(await canTellTogether(bond))) return bond;
	for (const post of open) {
		if (!(await visiblePost(bond, post, now))) continue;
		const observer = bond.members.find((id) => id !== post.actor)!;
		return { ...bond, review: post.id, nextSpeaker: observer, next: post.reviewAt! };
	}
	return bond;
}

export async function observedMoment(turn: PeerTurn, sender: string, now: number) {
	const post = turn.review && turn.sharedMoments?.find((m) => m.id === turn.review);
	if (
		!post ||
		post.response ||
		post.actor === sender ||
		!post.reviewAt ||
		post.reviewAt > now ||
		!(await canTellTogether(turn))
	)
		return;
	const visible = await visibleSharedMoment(turn, post, now);
	if (!visible) return;
	const { text } = visible;
	const comments =
		visible.post.comments
			?.filter(
				(c) =>
					c.sendTimestamp >= post.at &&
					c.sendTimestamp <= now &&
					turn.members.includes(c.fromUserId) &&
					(!c.replyUserId || turn.members.includes(c.replyUserId)),
			)
			.slice(-6) ?? [];
	const key = (id: string) => `comment:${post.id}:${id}`;
	const withheld = await withheldOriginals(
		turn.members,
		comments.flatMap((c) => (c.replyCommentId ? [key(c.id), key(c.replyCommentId)] : [key(c.id)])),
		now,
	);
	const lines = comments
		.filter(
			(c) =>
				!withheld.has(key(c.id)) && (!c.replyCommentId || !withheld.has(key(c.replyCommentId))),
		)
		.map((c) => [c.fromUserId === sender ? "你" : "对方", getSlateText(c.text).slice(0, 100)]);
	return {
		发布于: localTime(post.at),
		作者: getProfileValueSnapshot(post.actor)?.nickname,
		朋友圈: text.slice(0, 500),
		你们已经在下面说过: lines.length ? lines : undefined,
		与你有关: post.anonymous ? "你认得是一起经历的事，配文没点你的名" : "对方提到了和你一起的事",
	};
}

export function readResponse(raw: string, at: number) {
	const object = socialObject(raw);
	if (!object || (object.action !== "pass" && object.action !== "speak")) return;
	const view = safeView(object.view);
	const preference =
		object.action === "speak" &&
		(object.preference === "ask" || object.preference === "omit" || object.preference === "fine")
			? object.preference
			: undefined;
	const response: MomentResponse = {
		at,
		view,
		lasting: object.lasting === true ? true : undefined,
		preference,
	};
	return { silent: object.action === "pass", response };
}

export async function previousReactions(b: Bond, sender: string, now: number) {
	const related = b.sharedMoments?.filter((m) => {
		const r = m.response;
		return (
			r &&
			r.at <= now &&
			(r.message || (sender !== m.actor && r.view)) &&
			(r.lasting || r.preference || now - r.at < recentSpan)
		);
	});
	if (!related?.length || !(await canTellTogether(b))) return;
	const last = related.slice(-3);
	const peer = b.members.find((id) => id !== sender)!;
	const anchors = last.flatMap((m) =>
		[
			m.response?.message,
			m.response?.reply,
			m.response?.followUp?.message,
			m.response?.followUp?.reply,
		].flatMap((v) => (v ? [v] : [])),
	);
	const { lines } = await peerSnapshot(sender, peer, anchors, true);
	const history = [];
	for (const post of last) {
		const r = post.response!;
		const author = post.actor === sender;
		const resolved = r.resolution && r.resolution.at <= now ? r.resolution : undefined;
		const gone = await knownRemoval(b, post, now);
		const caption = await visiblePost(b, post, now);
		if (!caption && !gone) continue;
		const outcome =
			resolved &&
			(author
				? {
						keep: "你保留了原帖",
						delete: "你删除了这条动态",
						private: "你设成了仅自己可见",
						anonymize: "你从配文中去掉了同行者的名字",
					}[resolved.op]
				: gone
					? "你现在看不到这条动态，无从确定是删除还是更改权限。只知道对方实际告诉你的事。"
					: resolved.op === "anonymize"
						? "现在的配文不再提你的名字"
						: undefined);
		const line = lines.find((l) => l.id === r.message && l.actor !== post.actor && l.at === r.at);
		if (r.message && !line) continue;
		const answer = lines.find(
			(l) => l.id === r.reply && l.actor === post.actor && l.at >= r.at && l.at <= now,
		);
		const next = r.followUp;
		const follow =
			next &&
			lines.find(
				(l) => l.id === next.message && l.actor !== post.actor && l.at === next.at && l.at <= now,
			);
		const latest =
			next &&
			follow &&
			lines.find(
				(l) => l.id === next.reply && l.actor === post.actor && l.at >= next.at && l.at <= now,
			);
		history.push({
			当时: localTime(post.at),
			发动态的人: author ? "你" : "对方",
			现在的配文: caption?.slice(0, 120),
			后来: outcome,
			看到后: line ? [author ? "对方" : "你", line.text.slice(0, 140)] : undefined,
			回应: answer && [author ? "你" : "对方", answer.text.slice(0, 140)],
			后来再谈: follow ? [author ? "对方" : "你", follow.text.slice(0, 140)] : undefined,
			后来的回应: latest ? [author ? "你" : "对方", latest.text.slice(0, 140)] : undefined,
			你那时自己的看法: author ? undefined : r.view,
		});
	}
	return history.length ? history : undefined;
}

export function recordReaction(
	b: Bond,
	turn: PeerTurn,
	at: number,
	message?: string,
	response?: MomentResponse,
	tail?: string | null,
) {
	if (turn.review) {
		const post = b.sharedMoments?.find((m) => m.id === turn.review);
		if (!post || post.response) throw Error("Stale moment reaction");
		post.response = { ...response, at, message };
		post.reviewAt = undefined;
	} else if (message && tail) {
		const prior = b.sharedMoments
			?.map((m) => m.response?.followUp ?? m.response)
			.find((r) => r?.message === tail);
		if (prior && !prior.reply) prior.reply = message;
	}
}
