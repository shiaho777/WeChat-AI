import { appDB } from "@/db/appDatabase";
import type { Bond } from "@/pages/wechat/characters/independentSocial";
import { accountKey, activeAccount, primaryAccount } from "@/stateV2/identity";
import { withheldOriginals } from "@/stateV2/memoryLayers";
import { type IStateFeed, type TStateFeedLst, storedMoment } from "@/stateV2/moments";
import { type IStateProfile, getProfileValueSnapshot } from "@/stateV2/profile";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import { nanoid } from "nanoid";
import { Node } from "slate";
import { type MomentAction, type SharedMoment, momentOutcomes } from "./meetings";
import { changingMoment } from "./momentSightings";
import { storyStamp } from "./peerStories";

const outcomeKey = accountKey("momentOutcomes");
async function outcomes() {
	const parsed = momentOutcomes.safeParse((await appDB.state.get(outcomeKey))?.value);
	return parsed.success ? parsed.data : [];
}
export async function recentMomentActions(actor: string, now: number, id?: string) {
	const rows = (await outcomes())
		.filter((r) => r.actor === actor && r.at <= now && (!id || r.id === id))
		.slice(0, 3);
	const hidden = await withheldOriginals(
		[actor],
		rows.map((r) => `moment:${r.id}`),
		now,
	);
	return rows.filter((r) => !hidden.has(`moment:${r.id}`));
}

export const mentionsMoment = (topic: string) =>
	/朋友圈|动态|動態|配文|发的那|發的那|那条|那條|那张|那張|\b(?:post|moments|caption)\b/i.test(
		topic,
	);

export function managesMoments(actor: string, profile = getProfileValueSnapshot(actor)) {
	const role = profile?.roleplay;
	return (
		actor !== primaryAccount &&
		actor !== activeAccount &&
		!!role?.enabled &&
		(!role.sceneIdentity || role.sceneIdentity.owner === activeAccount)
	);
}

function maskName(post: IStateFeed, name?: string) {
	if (!name || name === "朋友" || !post.content.text) return;
	const text = structuredClone(post.content.text);
	const original = getSlateText(text);
	if (!original.includes(name)) return;
	for (const block of text)
		for (const [leaf] of Node.texts(block)) leaf.text = leaf.text.split(name).join("朋友");
	if (getSlateText(text) === original.split(name).join("朋友")) return text;
}

export function momentTarget(post: IStateFeed, person = activeAccount) {
	const masked = maskName(post, getProfileValueSnapshot(person)?.nickname.trim());
	return {
		id: post.id,
		actor: post.userId,
		person,
		at: post.sendTimestamp,
		kind: post.content.type,
		limited: !!post.audience,
		revision: storyStamp(post),
		caption: getSlateText(post.content.text ?? []),
		anonymous: masked && getSlateText(masked),
	};
}
export type MomentTarget = ReturnType<typeof momentTarget>;
export type MomentChange = { target: MomentTarget; op: MomentAction };

export function momentOptions(t: MomentTarget) {
	return {
		keep: "保持原样，暂不决定也可选它",
		delete: "删除整条，评论和点赞一起消失",
		private: "设成仅自己可见，内容和互动保留",
		anonymize: t.anonymous && ["只改配文，媒体、评论和点赞都还在", t.anonymous],
	};
}

export function timelyMoment(post: IStateFeed, now: number) {
	return (
		post.sendTimestamp <= now &&
		!post.comments?.some((c) => c.sendTimestamp > now) &&
		!Object.values(post.likeTimes ?? {}).some((at) => at > now)
	);
}

async function updateReceipt(
	target: MomentTarget,
	op: MomentAction,
	post: IStateFeed,
	now: number,
	pending?: Bond[],
) {
	const key = accountKey("peerBonds");
	const bonds = pending ?? ((await appDB.state.get(key))?.value as Bond[] | undefined);
	let changed = false;
	for (const b of bonds ?? []) {
		const receipt = b.sharedMoments?.find(
			(m) =>
				m.id === target.id &&
				m.actor === target.actor &&
				m.at === target.at &&
				m.stamp === storyStamp(target.caption),
		);
		const seen = changingMoment(b, post, now);
		if (!receipt && !seen) continue;
		if (receipt) {
			if (op === "anonymize") {
				receipt.stamp = storyStamp(target.anonymous);
				const peer = b.members.find((id) => id !== target.actor);
				const name = peer && getProfileValueSnapshot(peer)?.nickname.trim();
				if (name && target.caption.includes(name) && !target.anonymous?.includes(name))
					receipt.anonymous = true;
			} else receipt.reviewAt = undefined;
		}
		b.version = nanoid();
		changed = true;
	}
	if (changed && !pending) await appDB.state.put({ key, value: bonds });
}

export async function stageMomentChange(
	actor: string,
	{ target, op }: MomentChange,
	now: number,
	options: { receipt?: SharedMoment; pending?: Bond[]; review?: boolean } = {},
) {
	const { receipt, pending, review } = options;
	const feeds = (await appDB.state.get("feedList"))?.value as TStateFeedLst | undefined;
	const profiles = (await appDB.state.get("allProfiles"))?.value as IStateProfile[] | undefined;
	const profile = profiles?.find((p) => p.id === actor);
	const post = feeds?.find((p) => p.id === target.id);
	if (
		!feeds ||
		!post ||
		!profile ||
		!managesMoments(actor, profile) ||
		target.actor !== actor ||
		post.userId !== actor ||
		post.audience?.type === "private" ||
		(receipt && post.audience) ||
		!timelyMoment(post, now) ||
		storyStamp(post) !== target.revision ||
		!(await storedMoment(post.id, actor)) ||
		(await withheldOriginals([actor], [`moment:${post.id}`], now)).size
	)
		throw Error("Stale moment");
	if (op !== "keep" || !review) {
		const previous = await outcomes();
		await appDB.state.put({
			key: outcomeKey,
			value: [
				{ actor, id: post.id, at: now, published: post.sendTimestamp, op },
				...previous.filter((r) => r.id !== post.id || r.actor !== actor),
			].slice(0, 64),
		});
	}
	if (op === "keep" && !review) return;
	post.agentReview = undefined;
	if (op === "keep") return feeds;
	await updateReceipt(target, op, post, now, pending);
	if (op === "private") post.audience = { type: "private" };
	else if (op === "anonymize") {
		const text = maskName(post, profiles?.find((p) => p.id === target.person)?.nickname.trim());
		if (!text || !target.anonymous || getSlateText(text) !== target.anonymous)
			throw Error("Invalid replacement");
		post.content.text = text;
		if (receipt) {
			receipt.stamp = storyStamp(target.anonymous);
			receipt.anonymous = true;
		}
	} else if (op !== "delete") throw Error("Unknown moment action");

	return op === "delete" ? feeds.filter((p) => p !== post) : feeds;
}
