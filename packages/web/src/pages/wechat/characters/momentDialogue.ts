import { rememberedMoment } from "@/services/reminiscence";
import { refusesInquiry } from "@/services/sceneFollowUp";
import { connected } from "@/services/sceneReports";
import { shareableComment } from "@/services/sceneWitness";
import { canMeet, customPair, sharedSince, sharedWorld } from "@/services/sceneWorld";
import { castTie } from "@/services/starterTies";
import { activeAccount } from "@/stateV2/identity";
import { type IFeedComment, type IStateFeed, canReadMoment } from "@/stateV2/moments";
import {
	getMomentAudience,
	getMyProfileValueSnapshot,
	getProfileValueSnapshot,
} from "@/stateV2/profile";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import { localSettings } from "./automationPreferences";

export type MomentDialogue = {
	step: "notice" | "answer" | "follow" | "meet";
	peer: string;
	tie?: string;
};

export function momentFriend(actor: string, peer: string, at: number, circle: boolean) {
	const a = getProfileValueSnapshot(actor);
	const b = getProfileValueSnapshot(peer);
	if (!a || !b || actor === peer || peer === activeAccount) return false;
	if (customPair(a, b)) return at > sharedSince(a, b) && !!connected(a, b);
	const left = a.roleplay;
	const right = b.roleplay;
	if ((sharedWorld(left) && right?.sceneIdentity) || (sharedWorld(right) && left?.sceneIdentity)) {
		if (at <= Math.max(left?.shareSince ?? 0, right?.shareSince ?? 0)) return false;
		if (connected(a, b)) return true;
		return (
			circle &&
			sharedWorld(left) !== sharedWorld(right) &&
			left?.sceneIdentity?.owner === activeAccount &&
			right?.sceneIdentity?.owner === activeAccount &&
			left.sceneIdentity.mode === "self" &&
			right.sceneIdentity.mode === "self" &&
			left.shareWithPeers !== false &&
			right.shareWithPeers !== false
		);
	}
	return circle;
}

export function meetingComment(post: IStateFeed, actor: string, c: IFeedComment) {
	if (
		post.userId !== activeAccount ||
		!c.generated ||
		c.sceneReply ||
		!post.comments ||
		!canMeet(getProfileValueSnapshot(actor), getProfileValueSnapshot(c.fromUserId), c.sendTimestamp)
	)
		return false;
	const audience = getMomentAudience();
	const text = getSlateText(c.text);
	const index = post.comments.indexOf(c);
	if (
		index < 0 ||
		post.comments.filter((item) => item.generated).length >= 3 ||
		!canReadMoment(post, actor, audience) ||
		!canReadMoment(post, c.fromUserId, audience) ||
		!audience(activeAccount, c.fromUserId, c.sendTimestamp) ||
		!text.trim() ||
		!shareableComment(text) ||
		refusesInquiry(text) ||
		!shareableComment(getSlateText(post.content.text ?? [])) ||
		post.comments
			.slice(index + 1)
			.some(
				(item) =>
					item.fromUserId === actor ||
					item.fromUserId === activeAccount ||
					item.replyCommentId === c.id,
			)
	)
		return false;
	if (!c.replyCommentId)
		return !c.replyUserId && !post.comments.some((item) => item.fromUserId === actor);
	return (
		c.replyUserId === actor &&
		post.comments
			.slice(0, index)
			.some(
				(parent) =>
					parent.id === c.replyCommentId &&
					parent.fromUserId === actor &&
					parent.generated &&
					!parent.replyCommentId &&
					!parent.sceneReply,
			)
	);
}

export function peerComment(
	post: IStateFeed,
	actor: string,
	comment: IFeedComment,
	peers: Set<string>,
) {
	const thread = post.comments ?? [];
	if (
		!comment.generated ||
		!canReadMoment(post, comment.fromUserId, getMomentAudience()) ||
		comment.sceneReply ||
		comment.fromUserId === actor ||
		!momentFriend(actor, comment.fromUserId, post.sendTimestamp, peers.has(comment.fromUserId)) ||
		thread.filter((c) => c.generated).length >= 3 ||
		thread
			.slice(thread.indexOf(comment) + 1)
			.some(
				(c) =>
					c.fromUserId === activeAccount ||
					c.fromUserId === actor ||
					c.replyCommentId === comment.id,
			)
	)
		return false;
	if (post.userId === actor) return !comment.replyCommentId && !comment.replyUserId;
	if (
		post.userId !== comment.fromUserId ||
		!comment.replyCommentId ||
		comment.replyUserId !== actor
	)
		return false;
	const first = thread.find((c) => c.id === comment.replyCommentId);
	return (
		!!first?.generated &&
		first.fromUserId === actor &&
		!first.replyCommentId &&
		!refusesInquiry(getSlateText(comment.text)) &&
		/[?？]$/.test(getSlateText(comment.text).trim())
	);
}

export function dialogueFor(
	actor: string,
	post: IStateFeed,
	peers: Set<string>,
	reply?: IFeedComment,
): MomentDialogue | undefined {
	const peer = reply?.fromUserId ?? post.userId;
	if (reply && meetingComment(post, actor, reply)) return { step: "meet", peer };
	if (!momentFriend(actor, peer, post.sendTimestamp, peers.has(peer))) return;
	return {
		step: !reply ? "notice" : post.userId === actor ? "answer" : "follow",
		peer,
		tie: castTie(getProfileValueSnapshot(actor), getProfileValueSnapshot(peer))?.label,
	};
}

export function unrelatedCast(actor: string, post: IStateFeed) {
	const a = getProfileValueSnapshot(actor)?.roleplay;
	const b = getProfileValueSnapshot(post.userId)?.roleplay;
	return (
		post.userId !== activeAccount &&
		post.userId !== actor &&
		!!(
			a?.sceneIdentity?.world ||
			b?.sceneIdentity?.world ||
			(sharedWorld(a) && b?.sceneIdentity) ||
			(sharedWorld(b) && a?.sceneIdentity)
		)
	);
}

export async function dialogueDirection(
	actor: string,
	postId: string,
	text: string,
	dialogue: MomentDialogue,
) {
	if (dialogue.step === "meet")
		return "你在共同朋友的评论区遇到还不认识的人。只根据公开留言决定是否有兴趣接话。别编造交情，别替对方说话，不必主动套近乎。没想说的就略过。";
	const tie = dialogue.tie ? `你们的交情：${dialogue.tie}` : "";
	if (dialogue.step === "notice")
		return `${tie}你刷到朋友的动态。只看到了配文，没听过缘由。别把自己的猜测当成事实。`;
	if (dialogue.step === "follow") return `${tie}朋友回复了你的留言。你所知道的仅限于这段公开交流。`;
	const remembered = await rememberedMoment(
		actor,
		postId,
		text,
		!!localSettings().characters[actor]?.daily,
	);
	if (!remembered) return `${tie}动态是你发的。回给这位朋友，别替别人表态。`;
	const mood = remembered.mood
		? `发动态时的心情是${JSON.stringify(remembered.mood)}，不用直接说出来。`
		: "";
	return `${tie}你发这条动态时有自己的回忆，来留言的人只看见了配文。${mood}这里是公开评论区，不谈旧事和牵涉的人，不要编借口。`;
}

export function safePublicLine(text: string, previous: string[] = []) {
	const compact = (s: string) =>
		s
			.normalize("NFKC")
			.replace(/[\p{P}\s]/gu, "")
			.toLowerCase();
	const nickname = getMyProfileValueSnapshot()?.nickname.trim();
	const line = compact(text);
	return (
		!!line &&
		shareableComment(text) &&
		!/[\[\]{}@]|[［【]\s*(?:状态|狀態)|私聊|聊天记录|聊天記錄|懂的人懂|只有我们俩|只有我們倆/.test(
			text,
		) &&
		!(
			nickname &&
			nickname !== "我" &&
			!previous.some((p) => p.includes(nickname)) &&
			text.includes(nickname)
		) &&
		!previous.some((p) => compact(p) === line)
	);
}
