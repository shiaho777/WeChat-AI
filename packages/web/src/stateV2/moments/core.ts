import { type AssetReference, appDB } from "@/db/appDatabase";
import { storeAttachment } from "@/db/messageRepository";
import { INIT_FEEDS } from "@/faker/wechat/moments";
import { dequal } from "dequal/lite";
import { type SetStateAction, atom } from "jotai";
import { focusAtom } from "jotai-optics";
import { atomFamily } from "jotai/utils";
import { groupBy } from "lodash-es";
import type { OpticFor_ } from "optics-ts";
import atomWithDatabase, {
	flushDatabaseWrites,
	publishDurableSnapshot,
	readDurableValue,
} from "../databaseAtom";
import { activeAccount } from "../identity";
import {
	type IStateProfile,
	initialProfiles,
	momentAudience,
	momentAudienceAtom,
	readMomentAudience,
} from "../profile";
import { mainStore } from "../store";
import type { IStateFeed, TStateFeedLst } from "./typing";

/**
 * 所有朋友圈
 */
const storedFeedsAtom = atomWithDatabase<TStateFeedLst>("feedList", INIT_FEEDS);
type Audience = ReturnType<typeof momentAudience>;
export function canReadMoment(post: IStateFeed, viewer: string, audience: Audience) {
	if (viewer === post.userId) return true;
	if (!audience(viewer, post.userId, post.sendTimestamp)) return false;
	const rule = post.audience;
	if (rule === undefined) return true;
	if (!rule || rule.type === "private" || !Array.isArray(rule.ids)) return false;
	return rule.type === "include"
		? rule.ids.includes(viewer)
		: rule.type === "exclude" && !rule.ids.includes(viewer);
}

const visibleFeeds = (items: TStateFeedLst, audience: Audience) =>
	items.filter((item) => canReadMoment(item, activeAccount, audience));

function mergeVisible(original: TStateFeedLst, visible: TStateFeedLst, next: TStateFeedLst) {
	const ids = new Set(visible.map((item) => item.id));
	let index = 0;
	const result = original.flatMap((item) =>
		!ids.has(item.id) ? [item] : index < next.length ? [next[index++]] : [],
	);
	return [...result, ...next.slice(index)];
}

export const feedListAtom = atom(
	(get) => visibleFeeds(get(storedFeedsAtom), get(momentAudienceAtom)),
	(get, set, update: SetStateAction<TStateFeedLst>) => {
		const original = get(storedFeedsAtom);
		const visible = visibleFeeds(original, get(momentAudienceAtom));
		const next = typeof update === "function" ? update(visible) : update;
		set(storedFeedsAtom, mergeVisible(original, visible, next));
	},
);

export async function storedMoment(id: string, viewer: string) {
	const [feeds, people] = await appDB.state.bulkGet(["feedList", "allProfiles"]);
	const post = ((feeds?.value as TStateFeedLst | undefined) ?? INIT_FEEDS).find((p) => p.id === id);
	const audience = momentAudience(
		(people?.value as IStateProfile[] | undefined) ?? initialProfiles,
	);
	if (post && canReadMoment(post, activeAccount, audience) && canReadMoment(post, viewer, audience))
		return post;
}

export async function readFeedList(sharedWith: readonly string[] = []) {
	const [feeds, audience] = await Promise.all([
		readDurableValue("feedList", INIT_FEEDS),
		readMomentAudience(),
	]);
	return visibleFeeds(feeds, audience).filter((feed) =>
		sharedWith.every((id) => canReadMoment(feed, id, audience)),
	);
}

export async function updateFeedList(
	update: (items: TStateFeedLst, audience: Audience) => TStateFeedLst | undefined,
	receipt?: { run: string; href: string },
	attachments: { reference: AssetReference; file: File }[] = [],
	guard?: () => Promise<boolean>,
	onChange?: (updated: TStateFeedLst) => Promise<void>,
) {
	await flushDatabaseWrites();
	const next = await appDB.transaction(
		"rw",
		[
			appDB.state,
			appDB.runs,
			appDB.assets,
			...(guard ? [appDB.messages, appDB.rooms, appDB.ignored, appDB.leases] : []),
		],
		async () => {
			const [stored, people] = await appDB.state.bulkGet(["feedList", "allProfiles"]);
			const original = (stored?.value as TStateFeedLst | undefined) ?? INIT_FEEDS;
			const audience = momentAudience(
				(people?.value as IStateProfile[] | undefined) ?? initialProfiles,
			);
			const visible = visibleFeeds(original, audience);
			const updated = update(visible, audience);
			if (!updated || (guard && !(await guard()))) return;
			if (updated !== visible) {
				await onChange?.(updated);
				for (const { reference, file } of attachments) await storeAttachment(reference, file);
			}
			const next = mergeVisible(original, visible, updated);
			await appDB.state.put({ key: "feedList", value: next });
			if (receipt) await appDB.runs.update(receipt.run, { outputHref: receipt.href });
			return next;
		},
	);
	if (next) publishDurableSnapshot("feedList", next);
	return !!next;
}

export const getFeedListValueSnapshot = () => mainStore.get(feedListAtom);

export const setFeedListValue = (args: SetStateAction<TStateFeedLst>) =>
	mainStore.set(feedListAtom, args);

/**
 * 用户的朋友圈
 */
const __groupByUserFeedListAtom__ = atom((get) => groupBy(get(feedListAtom), "userId"));

export const userFeedListAtom = atomFamily((userId: IStateProfile["id"]) => {
	return atom((get) => get(__groupByUserFeedListAtom__)[userId] ?? []);
});

/**
 * 单条朋友圈
 */

export const feedAtom = atomFamily(
	(id: IStateFeed["id"]) =>
		focusAtom(feedListAtom, (optic: OpticFor_<TStateFeedLst>) => optic.find((v) => v.id === id)),
	dequal,
);

export const getFeedValueSnapshot = (id: IStateFeed["id"]) => mainStore.get(feedAtom(id));
