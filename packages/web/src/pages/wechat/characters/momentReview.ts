import { appDB } from "@/db/appDatabase";
import { executeAgentRequest } from "@/services/agentRequest";
import { readLife } from "@/services/characterLife";
import { momentAction } from "@/services/meetings";
import {
	managesMoments,
	momentOptions,
	momentTarget,
	recentMomentActions,
	stageMomentChange,
	timelyMoment,
} from "@/services/momentActions";
import { localTime } from "@/services/privateFollowUp";
import { connected } from "@/services/sceneReports";
import { socialObject } from "@/services/socialStory";
import { flushDatabaseWrites, publishDurableSnapshot } from "@/stateV2/databaseAtom";
import { activeAccount } from "@/stateV2/identity";
import { withheldOriginals } from "@/stateV2/memoryLayers";
import { getFeedListValueSnapshot, storedMoment } from "@/stateV2/moments";
import { getAllProfilesValueSnapshot, getProfileValueSnapshot } from "@/stateV2/profile";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { mainStore } from "@/stateV2/store";
import { worldNow } from "@/stateV2/world";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import { type Channel, getAgentChannel, localSettings } from "./automationPreferences";
import { characterContext, isCharacterAwake } from "./card";

export type ReviewJob = {
	reviewMoment: string;
	actor: string;
	due: number;
	channel: Channel;
	key: string;
};

export async function pendingReview(
	actor: string,
	channel: Channel,
	now: number,
	seen: string[] = [],
): Promise<ReviewJob | undefined> {
	if (!managesMoments(actor)) return;
	const post = getFeedListValueSnapshot().find((p) => p.userId === actor && p.sendTimestamp <= now);
	if (
		post?.agentReview?.owner !== activeAccount ||
		post.agentReview.actor !== actor ||
		!timelyMoment(post, now)
	)
		return;
	const key = `review:${post.id}`;
	const feedback = post.comments?.find((c) => c.fromUserId !== actor);
	const change = (await readLife(actor))?.current.at;
	const due =
		feedback?.sendTimestamp ??
		(change && change > post.sendTimestamp ? change : Number.POSITIVE_INFINITY);
	if (
		now < due ||
		seen.includes(key) ||
		(await withheldOriginals([actor], [`moment:${post.id}`], now)).size
	)
		return;
	return { reviewMoment: post.id, actor, channel, due, key };
}

export async function reviewMoment(
	job: ReviewJob,
	signal: AbortSignal,
	allowed: () => Promise<boolean>,
) {
	const { actor, reviewMoment: id, channel } = job;
	const profile = getProfileValueSnapshot(actor);
	const role = profile?.roleplay;
	if (!profile || !role?.enabled) return false;
	const post = await storedMoment(id, actor);
	if (
		post?.agentReview?.owner !== activeAccount ||
		post.agentReview.actor !== actor ||
		post.userId !== actor ||
		!timelyMoment(post, worldNow())
	)
		return false;
	const caption = getSlateText(post.content.text ?? []);
	const user = getProfileValueSnapshot(activeAccount);
	const peer = getAllProfilesValueSnapshot().find(
		(p) => p.id !== actor && p.nickname && caption.includes(p.nickname) && connected(profile, p),
	);
	const target = momentTarget(
		post,
		user?.nickname && caption.includes(user.nickname) ? activeAccount : peer?.id,
	);
	const comments = post.comments?.slice(-5) ?? [];
	const refs = [`moment:${id}`, ...comments.map((c) => `comment:${id}:${c.id}`)];
	const hidden = await withheldOriginals([actor], refs);
	if (hidden.has(refs[0])) return false;
	const feedback = comments.flatMap((c, i) => {
		const author = getProfileValueSnapshot(c.fromUserId);
		if (
			hidden.has(refs[i + 1]) ||
			!author ||
			(author.id !== actor && author.id !== activeAccount && !connected(profile, author))
		)
			return [];
		return [[localTime(c.sendTimestamp), author.nickname, getSlateText(c.text).slice(0, 120)]];
	});
	const current = async () => {
		const setting = getAgentChannel(localSettings(), actor, "moment");
		if (
			signal.aborted ||
			!setting.enabled ||
			channel.scheduleId !== setting.scheduleId ||
			!isCharacterAwake(role) ||
			JSON.stringify(getProfileValueSnapshot(actor)?.roleplay) !== JSON.stringify(role) ||
			!(await allowed())
		)
			return false;
		const latest = await storedMoment(id, actor);
		const blocked = await withheldOriginals([actor], refs);
		return (
			!!latest &&
			timelyMoment(latest, worldNow()) &&
			JSON.stringify(latest) === JSON.stringify(post) &&
			refs.every((r) => hidden.has(r) === blocked.has(r))
		);
	};
	const prior = (await recentMomentActions(actor, worldNow(), id))[0];
	const { text } = await executeAgentRequest(
		resolveRoleplayModel(mainStore.get(apiSettingsAtom), actor),
		{
			purpose: "social",
			name: profile.nickname,
			...characterContext(role, profile.nickname, user?.nickname ?? "", [
				caption,
				...feedback.map((c) => c[2]),
			]),
			outputLimit: 120,
			messages: [
				{
					role: "user",
					content: JSON.stringify({
						处理自己发的动态: {
							发于: localTime(post.sendTimestamp),
							配文: caption,
							可见范围: post.audience ? "指定好友" : "朋友圈",
							最近的评论: feedback,
							上次你做的决定: prior && [localTime(prior.at), prior.op],
							处理方式: momentOptions(target),
						},
						任务: '你自己又翻到这条朋友圈。想想发的时候和现在有什么不同，结合你自己的生活、心情、对隐私的分寸和实际看到的反馈。没有理由改变就原样留着，不必揣测别人或迎合评论。此刻没在跟谁聊天。只返回 {"action":"pass","momentAction":"英文操作名"}，不发消息。',
					}),
				},
			],
		},
		signal,
		{ actorId: actor, task: "moment", validate: current },
	);
	const body = socialObject(text);
	const op = momentAction.safeParse(body?.momentAction);
	if (body?.action !== "pass" || !op.success || (op.data === "anonymize" && !target.anonymous))
		return false;
	await flushDatabaseWrites();
	const feeds = await appDB.transaction(
		"rw",
		[appDB.state, appDB.ignored, appDB.leases],
		async () => {
			if (!(await current())) return;
			const next = await stageMomentChange(actor, { target, op: op.data }, worldNow(), {
				review: true,
			});
			if (next) await appDB.state.put({ key: "feedList", value: next });
			if (signal.aborted || !(await allowed())) throw Error("Review interrupted");
			return next;
		},
	);
	if (feeds) publishDurableSnapshot("feedList", feeds);
	return !!feeds;
}
