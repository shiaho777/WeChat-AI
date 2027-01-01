import { appDB } from "@/db/appDatabase";
import { type LifeLog, readLife } from "@/services/characterLife";
import {
	type ContactWatch,
	type Occasion,
	type PendingContact,
	type PendingThought,
	currentVisit,
	hasUnconsideredHistory,
} from "@/services/contactWatch";
import { elapsedScenes, localDay } from "@/services/dailyRoutine";
import { momentOriginal } from "@/services/messageFacts";
import { readAgentMemories } from "@/stateV2/agentMemories";
import {
	groupLineMemoryId,
	ignoredContactMemory,
	thoughtFromHistory,
} from "@/stateV2/contactMemory";
import { activeAccount } from "@/stateV2/identity";
import { withheldOriginals } from "@/stateV2/memoryLayers";
import { memoryRules } from "@/stateV2/memoryLayers";
import { canReadMoment, readFeedList } from "@/stateV2/moments";
import { getProfileValueSnapshot } from "@/stateV2/profile";
import { readMomentAudience } from "@/stateV2/profile";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import { readGroupRooms } from "../group/groupState";

export type SocialOption = {
	action: "send" | "like" | "comment" | "moment" | "group" | "peer";
	name?: string;
};

export type ContactDecision = PendingContact & {
	next: ContactWatch;
	occasion?: Occasion;
	options?: SocialOption[];
	thought?: PendingThought;
	updatedContext?: string;
};

async function socialChanges(since: number, now: number) {
	const [posts, audience, rooms, notes] = await Promise.all([
		readFeedList(),
		readMomentAudience(),
		readGroupRooms(),
		readAgentMemories(),
	]);
	const recent = posts.flatMap((post) => {
		if (post.sendTimestamp > now) return [];
		const fresh = post.sendTimestamp >= since;
		const comments =
			post.comments?.filter((c) => c.sendTimestamp >= since && c.sendTimestamp <= now) ?? [];
		return fresh || comments.length ? [{ post, comments, fresh }] : [];
	});
	const groups = await Promise.all(
		rooms
			.filter(
				(room) => room.lastAt >= since && room.head > (room.joinedAfter?.[activeAccount] ?? 0),
			)
			.map(async (room) => {
				const line = await appDB.messages
					.where("[roomId+actorId+seq]")
					.between(
						[room.id, activeAccount, room.joinedAfter?.[activeAccount] ?? 0],
						[room.id, activeAccount, room.head],
						false,
						true,
					)
					.reverse()
					.filter((m) => m.kind === "group" && m.at <= now)
					.first();
				if (line?.kind === "group" && line.at >= since) return { room, line };
			}),
	);
	return (id: string, add: (occasion: Occasion) => void, includePeers: boolean) => {
		for (const note of notes) {
			if (!note.updatedAt || !note.characterIds.includes(id)) continue;
			const focus = `manual:${note.id}`;
			add({ kind: "reminiscence", key: focus, focus, at: note.updatedAt });
		}
		for (const { post, comments, fresh } of recent) {
			if (!canReadMoment(post, id, audience)) continue;
			if (fresh && post.userId !== id && (post.userId === activeAccount || includePeers)) {
				const focus = `moment:${post.id}`;
				add({
					kind: "newPost",
					key: focus,
					focus,
					fromPeer: post.userId !== activeAccount,
					postId: post.id,
					at: post.sendTimestamp,
				});
			}
			for (const comment of comments) {
				if (comment.fromUserId === id || (!includePeers && comment.fromUserId !== activeAccount))
					continue;
				if (!(comment.replyUserId === id || (post.userId === id && !comment.replyUserId))) continue;
				const focus = `comment:${post.id}:${comment.id}`;
				add({
					kind: "newPost",
					key: focus,
					focus,
					postId: post.id,
					replyId: comment.id,
					fromPeer: comment.fromUserId !== activeAccount,
					at: comment.sendTimestamp,
				});
			}
		}
		for (const entry of groups) {
			if (!entry) continue;
			const { room, line } = entry;
			if (
				(room.enabled && (room.behaviors?.[id]?.minutes ?? 0) >= 0) ||
				!room.memberIds.includes(id) ||
				line.seq <= (room.joinedAfter?.[id] ?? 0)
			)
				continue;
			const focus = groupLineMemoryId(room.id, line.seq);
			add({ kind: "sharedGroup", key: focus, focus, at: line.at });
		}
	};
}

export function contactOpportunities(contacts: PendingContact[], now: number) {
	let sources: ReturnType<typeof socialChanges> | undefined;
	return async (
		contact: PendingContact,
		life: LifeLog | undefined,
		daily: boolean,
		react: boolean,
		extra?: Occasion,
		omitLife = false,
		includePeers = false,
	): Promise<ContactDecision | undefined> => {
		const { id, at, watch } = contact;
		const since = watch?.through ?? at;
		if (since > now) return;
		const candidates: Occasion[] = [];
		const add = (item: Occasion) => {
			if (item.at > now || item.at < since || (!watch && item.at === since)) return;
			if (item.at === since && watch?.seen.includes(item.key)) return;
			candidates.push(item);
		};
		if (extra) add(extra);
		if (react) {
			sources ??= socialChanges(Math.min(...contacts.map((c) => c.watch?.through ?? c.at)), now);
			(await sources)(id, add, includePeers);
			if (!omitLife && life?.current.at && localDay(life.current.at) === localDay(now)) {
				add({ kind: "lifeChange", at: life.current.at, key: "life", topic: life.current.event });
			}
			const scene =
				!omitLife &&
				daily &&
				elapsedScenes(
					life?.days?.find((d) => d.day === localDay(now)),
					now,
				).at(-1);
			if (scene) add({ kind: "dailyScene", at: scene.at, key: "routine", topic: scene.event });
		}
		let reflection = watch?.reflection ? currentVisit() : undefined;
		let recalled = watch?.recalled;
		if (watch && !candidates.length && hasUnconsideredHistory(watch)) {
			const { focus, more } = await thoughtFromHistory(id, now, recalled);
			if (!more) reflection = undefined;
			if (focus) recalled = [focus, ...(recalled ?? [])].slice(0, 64);
			if (focus) candidates.push({ kind: "reminiscence", key: focus, focus, at: now });
		}
		if (watch && !candidates.length) return;
		let occasion: Occasion | undefined;
		if (candidates.length) {
			const [ignored, rules] = await Promise.all([ignoredContactMemory(id), memoryRules(id)]);
			occasion = candidates
				.sort((a, b) => b.at - a.at)
				.find(({ focus }) => {
					if (!focus) return true;
					const edit = rules[focus]?.at(-1);
					return (
						!ignored.has(focus) && !edit?.mergedInto && !(edit?.expires && edit.expires <= now)
					);
				});
		}
		if (watch && !occasion) return;
		const seen = watch?.through === now ? [...watch.seen] : [];
		for (const c of candidates) if (c.at === now && !seen.includes(c.key)) seen.push(c.key);
		return {
			...contact,
			occasion,
			next: { at, through: now, seen, reflection, recalled, thoughts: watch?.thoughts },
		};
	};
}

export function continueThought(
	contact: PendingContact,
	now: number,
	match?: (t: PendingThought) => boolean,
): ContactDecision | undefined {
	const watch = contact.watch;
	const thought = watch?.thoughts?.find((t) => t.due <= now && (!match || match(t)));
	if (!watch || !thought) return;
	return {
		...contact,
		thought,
		occasion: thought.occasion,
		next: { ...watch, thoughts: watch.thoughts?.filter((t) => t !== thought) },
	};
}

export async function thoughtContext(id: string, thought: PendingThought, now: number) {
	const source = thought.occasion;
	if (!source) return "";
	const { postId, replyId, focus } = source;
	if (!postId) {
		if (focus && (await withheldOriginals([id], [focus], now)).size) return;
		if (source.kind === "lifeChange" || source.kind === "dailyScene") {
			const life = await readLife(id);
			if (!life) return;
			const then =
				source.kind === "lifeChange"
					? [life.current, ...life.history].find((l) => l.at === source.at)
					: elapsedScenes(
							life.days?.find((d) => d.day === localDay(source.at)),
							source.at,
						).find((s) => s.at === source.at);
			if (!then) return;
			return JSON.stringify({ 当时的事: then.event, 当时的感受: then.mood });
		}
		return "";
	}
	const post = (await readFeedList([id])).find((p) => p.id === postId && p.sendTimestamp <= now);
	if (!post) return;
	const comments = (post.comments ?? []).filter(
		(c) =>
			c.sendTimestamp <= now &&
			(c.fromUserId === id ||
				c.fromUserId === activeAccount ||
				c.fromUserId === post.userId ||
				c.id === replyId),
	);
	const key = (commentId: string) => `comment:${postId}:${commentId}`;
	const hidden = await withheldOriginals(
		[id],
		[`moment:${postId}`, ...comments.map((c) => key(c.id))],
		now,
	);
	if (
		hidden.has(`moment:${postId}`) ||
		(replyId &&
			(hidden.has(key(replyId)) ||
				!comments.some((c) => c.id === replyId && c.sendTimestamp === source.at))) ||
		(!replyId && source.at !== post.sendTimestamp)
	)
		return;
	const author = (actor: string) =>
		actor === id ? "我" : getProfileValueSnapshot(actor)?.nickname;
	const original = momentOriginal(post.content);
	return JSON.stringify({
		发布者: author(post.userId),
		正文: original.text.slice(0, 440),
		我点过赞: post.likeUserIds?.includes(id) ?? false,
		现在能看到的留言: comments
			.filter((c) => !hidden.has(key(c.id)))
			.slice(-8)
			.map((c) => ({
				谁: author(c.fromUserId),
				回复谁: c.replyUserId && author(c.replyUserId),
				何时: new Date(c.sendTimestamp).toLocaleString("zh-CN"),
				内容: getSlateText(c.text).slice(0, 200),
			})),
	});
}
