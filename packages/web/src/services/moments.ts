import { discardMomentDraft } from "./momentDraft";
import { assetReference } from "@/db/messageRepository";
import { momentPath } from "@/router/paths";
import { activeAccount } from "@/stateV2/identity";
import {
	type IFeedComment,
	type IStateFeed,
	type PostAudience,
	canReadMoment,
	updateFeedList,
} from "@/stateV2/moments";
import { worldNow } from "@/stateV2/world";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import { chatFileKind } from "./chatAttachments";
import { type StoryTicket, commitStory } from "./circleStories";
import { recordInteraction } from "./momentSightings";

export const momentPhotoLimit = 9;
export function momentMediaError(files: File[]) {
	if (!files.length) return;
	const kinds = files.map(chatFileKind);
	if (kinds.some((kind) => kind !== "image" && kind !== "video")) return "invalidMedia";
	if (kinds.includes("video") && files.length !== 1) return "oneVideo";
	if (files.length > momentPhotoLimit) return "photoLimit";
}

export const validAudience = (rule?: PostAudience) =>
	!rule || rule.type === "private" || rule.ids.length > 0;

export async function publishMoment(
	post: IStateFeed,
	run?: string,
	files: File[] = [],
	story?: StoryTicket,
	draftVersion?: string,
) {
	if (!validAudience(post.audience) || momentMediaError(files)) return false;
	const attachments = await Promise.all(
		files.map(async (file) => ({ file, reference: await assetReference(file) })),
	);
	let content = post.content;
	if (attachments.length) {
		content =
			chatFileKind(files[0]) === "video"
				? { type: "video", text: post.content.text, videoInfo: attachments[0].reference.id }
				: {
						type: "textWithImages",
						text: post.content.text,
						imagesInfo: attachments.map((item) => item.reference.id),
					};
	}
	return updateFeedList(
		(items) =>
			items.some(({ id }) => id === post.id)
				? items
				: [{ ...post, content }, ...items].sort((a, b) => b.sendTimestamp - a.sendTimestamp),
		run ? { run, href: momentPath(post.id) } : undefined,
		attachments,
		story
			? async () =>
					story.via === "moment" &&
					story.actor === post.userId &&
					(!("pair" in story) || !post.audience) &&
					(await commitStory(story, post.id, getSlateText(content.text ?? []), post.sendTimestamp))
			: draftVersion && post.userId === activeAccount
				? () => discardMomentDraft(draftVersion)
				: undefined,
	);
}

export function changeMomentAudience(id: string, audience?: PostAudience) {
	return updateFeedList((items) => {
		const post = items.find((item) => item.id === id && item.userId === activeAccount);
		if (post && validAudience(audience))
			return items.map((item) => (item === post ? { ...post, audience } : item));
	});
}

export function postMomentComment(
	postId: string,
	comment: IFeedComment,
	allowed?: (post: IStateFeed) => boolean,
	run?: string,
	guard?: () => Promise<boolean>,
) {
	return updateFeedList(
		(items, audience) => {
			const post = items.find(({ id }) => id === postId);
			if (!post || !canReadMoment(post, comment.fromUserId, audience)) return;
			if (
				comment.replyCommentId &&
				!post.comments?.some(
					(parent) =>
						parent.id === comment.replyCommentId && parent.fromUserId === comment.replyUserId,
				)
			)
				return;
			if (post.comments?.some(({ id }) => id === comment.id)) return items;
			if (allowed && !allowed(post)) return;
			return items.map((item) =>
				item === post
					? { ...post, comments: [...(post.comments ?? []), { ...comment, activity: true }] }
					: item,
			);
		},
		run ? { run, href: momentPath(postId, comment.id) } : undefined,
		[],
		guard,
		async (items) => {
			const p = items.find((m) => m.id === postId);
			if (p) await recordInteraction(p, comment.fromUserId, comment.sendTimestamp, comment.id);
		},
	);
}

export function setMomentLike(
	postId: string,
	userId: string,
	liked: boolean,
	allowed?: (post: IStateFeed) => boolean,
	run?: string,
	occurredAt?: number,
) {
	return updateFeedList(
		(items, audience) => {
			const post = items.find((item) => item.id === postId);
			if (!post || !canReadMoment(post, userId, audience)) return;
			if (allowed && !allowed(post)) return;
			const current = new Set(post.likeUserIds ?? []);
			if (current.has(userId) === liked) return items;
			const likeTimes = { ...post.likeTimes };
			if (liked) {
				current.add(userId);
				likeTimes[userId] = occurredAt ?? worldNow();
			} else {
				current.delete(userId);
				delete likeTimes[userId];
			}
			return items.map((item) =>
				item === post ? { ...post, likeUserIds: [...current], likeTimes } : item,
			);
		},
		run ? { run, href: momentPath(postId) } : undefined,
		[],
		undefined,
		async (items) => {
			const p = items.find((m) => m.id === postId);
			if (p && liked) await recordInteraction(p, userId, p.likeTimes![userId]);
		},
	);
}

export function removeMoment(postId: string) {
	return updateFeedList((items) => items.filter(({ id }) => id !== postId));
}
