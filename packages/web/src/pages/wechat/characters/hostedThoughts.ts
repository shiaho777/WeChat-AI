import type { LifeLog } from "@/services/characterLife";
import type { PendingContact } from "@/services/contactWatch";
import { elapsedScenes, localDay } from "@/services/dailyRoutine";
import { localTime } from "@/services/privateFollowUp";
import { activeAccount } from "@/stateV2/identity";
import { withheldOriginals } from "@/stateV2/memoryLayers";
import { storedMoment } from "@/stateV2/moments";
import { getProfileValueSnapshot } from "@/stateV2/profile";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import { nanoid } from "nanoid";
import { type LifeAction, type LifeFollow, lifeHorizon } from "../../../../../shared/offlineLife";
import {
	getAgentChannel,
	localSettings,
	observesChanges,
	supportsBackgroundContact,
} from "./automationPreferences";
import { isCharacterAwake } from "./card";
import { type ContactDecision, continueThought } from "./contactOpportunities";
import type { LifeSlot } from "./offlinePlan";

export async function publicSource(actor: string, id: string, at: number) {
	const post = await storedMoment(id, actor);
	if (
		!post ||
		post.userId !== activeAccount ||
		post.audience ||
		post.content.type !== "text" ||
		post.sendTimestamp > at
	)
		return;
	const original = getSlateText(post.content.text).trim();
	if (!original || original.length > 1500) return;
	const comments = (post.comments ?? []).filter(
		(c) => c.fromUserId === actor && c.sendTimestamp <= at,
	);
	const keys = [`moment:${post.id}`, ...comments.map((c) => `comment:${post.id}:${c.id}`)];
	if ((await withheldOriginals([actor], keys, at)).size) return;
	const liked = post.likeUserIds?.includes(actor) ?? false;
	const context = JSON.stringify({
		聊天对象公开的朋友圈: original,
		发布于: localTime(post.sendTimestamp),
		你已经赞过: liked,
		你自己的留言: comments
			.slice(-3)
			.map((c) => [localTime(c.sendTimestamp), getSlateText(c.text).slice(0, 200)]),
	});
	return { original, context, liked, commented: comments.length > 0, at: post.sendTimestamp };
}

export async function hostedObservation(
	watch: PendingContact,
	from: number,
	fresh: () => Promise<ContactDecision | undefined>,
	continuous = false,
) {
	const actor = watch.id;
	const settings = localSettings();
	if (
		!supportsBackgroundContact(settings, actor) ||
		!observesChanges(settings, actor) ||
		!getAgentChannel(settings, actor, "comment").enabled
	)
		return;
	const pending = watch.watch?.thoughts ?? [];
	for (const thought of [...pending, undefined]) {
		if (
			thought &&
			(!thought.occasion?.postId ||
				thought.occasion.fromPeer ||
				thought.occasion.replyId ||
				(!continuous && thought.due > from + lifeHorizon))
		)
			continue;
		const contact = thought
			? continueThought(watch, from + lifeHorizon, (t) => t === thought)
			: await fresh();
		const source = contact?.occasion;
		if (
			!contact ||
			source?.kind !== "newPost" ||
			source.fromPeer ||
			source.replyId ||
			!source.postId
		)
			continue;
		const post = await publicSource(actor, source.postId, from);
		if (!post || source.at !== post.at) continue;
		const actions: LifeAction[] = [];
		if (!post.liked) actions.push("like");
		if (!post.commented) actions.push("comment");
		return { contact, post, actions, publicPost: source.postId };
	}
}

export function followPlan(
	slot: LifeSlot,
	actions: LifeAction[],
	from: number,
	limit: number,
): LifeFollow {
	const role = getProfileValueSnapshot(slot.actor)?.roleplay;
	const windows: LifeFollow["windows"] = [];
	for (let time = slot.at; time < from + lifeHorizon; ) {
		const start = time - from;
		const next = Math.min(from + lifeHorizon, time + 60000 - (time % 60000));
		if (isCharacterAwake(role, time)) {
			const last = windows.at(-1);
			if (last?.[1] === start) last[1] = next - from;
			else windows.push([start, next - from]);
		}
		time = next;
	}
	return {
		ids: Array.from({ length: Math.max(0, limit - 1) }, () => nanoid()),
		windows,
		actions,
		limit,
	};
}

export function hostedReflection(
	watch: PendingContact,
	log: LifeLog | undefined,
	to: number,
	daily: boolean,
) {
	if (!log) return;
	for (const thought of watch.watch?.thoughts ?? []) {
		const source = thought.occasion;
		if (!source || thought.due > to || source.focus || source.postId) continue;
		const events =
			source.kind === "lifeChange"
				? [log.current, ...log.history]
				: source.kind === "dailyScene" && daily
					? elapsedScenes(
							log.days?.find((d) => d.day === localDay(source.at)),
							source.at,
						)
					: [];
		const event = events.find((e) => e.at === source.at && e.share);
		if (!event) continue;
		const contact = continueThought(watch, to, (t) => t === thought);
		if (!contact) continue;
		contact.updatedContext = JSON.stringify({
			之前还在想的事: event.event,
			时间: localTime(event.at),
			已做过: thought.steps.map((step) => [step.action, localTime(step.at)]),
		});
		return contact;
	}
}
