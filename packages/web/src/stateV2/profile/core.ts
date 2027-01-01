import { appDB } from "@/db/appDatabase";
import { INIT_FRIENDS, INIT_MY_PROFILE, MYSELF_ID } from "@/faker/wechat/user";
import { customPair, sameTimeline } from "@/services/sceneWorld";
import { worldNow } from "@/stateV2/world";
import { dequal } from "dequal/lite";
import { type SetStateAction, atom } from "jotai";
import { focusAtom } from "jotai-optics";
import { atomFamily, selectAtom } from "jotai/utils";
import type { OpticFor_ } from "optics-ts";
import atomWithStorage from "../atomWithStorage";
import atomWithDatabase, {
	flushDatabaseWrites,
	publishDurableSnapshot,
	readDurableValue,
} from "../databaseAtom";
import { activeAccount, primaryAccount } from "../identity";
import { mainStore } from "../store";
import { canTalk, restricted } from "./access";
import type { generateNameAnchorGroup } from "./anchors";
import type {
	IStateProfile,
	TStateAllProfiles,
	TStateFriendsTotalCountDisplayConfig,
} from "./typing";

/**
 * 所有人的信息
 */
export const initialProfiles: TStateAllProfiles = [INIT_MY_PROFILE, ...INIT_FRIENDS];
const contactDefaults = {
	remark: undefined,
	privacy: "all",
	isStarred: false,
	tags: undefined,
	description: undefined,
} as const;
type ContactFields = Pick<IStateProfile, keyof typeof contactDefaults>;
export type StoredProfile = IStateProfile & {
	contactViews?: Record<string, Partial<ContactFields>>;
};
const storedProfilesAtom = atomWithDatabase<StoredProfile[]>("allProfiles", initialProfiles);

export function momentAudience(profiles: StoredProfile[]) {
	const byId = new Map(profiles.map((profile) => [profile.id, profile]));
	const contactPrivacy = (owner: string, contact?: StoredProfile) =>
		owner === primaryAccount ? contact?.privacy : contact?.contactViews?.[owner]?.privacy;
	return (viewerId: string, authorId: string, timestamp?: number) => {
		if (viewerId === authorId) return true;
		const author = byId.get(authorId);
		const viewer = byId.get(viewerId);
		if (!author || !viewer || !canTalk(profiles, authorId, viewerId)) return false;
		if (
			viewer.roleplay &&
			author.roleplay &&
			customPair(viewer, author) &&
			viewer.roleplay.sceneIdentity?.owner !== authorId &&
			author.roleplay.sceneIdentity?.owner !== viewerId &&
			viewerId !== primaryAccount &&
			authorId !== primaryAccount
		) {
			const tie = viewer.roleplay.scenePeers?.[authorId];
			if (
				!tie ||
				!sameTimeline(viewer.roleplay, author.roleplay) ||
				author.roleplay.scenePeers?.[viewerId]?.since !== tie.since ||
				(timestamp !== undefined && timestamp < tie.since)
			)
				return false;
		}
		const viewerChoice = contactPrivacy(viewerId, author);
		const authorChoice = contactPrivacy(authorId, viewer);
		if (
			viewerChoice === "chatsOnly" ||
			viewerChoice === "hideFriendPosts" ||
			authorChoice === "chatsOnly" ||
			authorChoice === "hideMyPosts"
		)
			return false;
		if (timestamp === undefined || !author.momentsPrivacy || author.momentsPrivacy === "all")
			return true;
		const cutoff = new Date(worldNow());
		if (author.momentsPrivacy === "lastThreeDays") cutoff.setDate(cutoff.getDate() - 3);
		else cutoff.setMonth(cutoff.getMonth() - (author.momentsPrivacy === "lastSixMonths" ? 6 : 1));
		return timestamp >= cutoff.getTime();
	};
}

export const momentAudienceAtom = atom((get) => momentAudience(get(storedProfilesAtom)));
export const readMomentAudience = async () =>
	momentAudience(await readDurableValue<StoredProfile[]>("allProfiles", initialProfiles));
export const getMomentAudience = () => mainStore.get(momentAudienceAtom);

function viewProfiles(profiles: StoredProfile[]) {
	return profiles.map(({ contactViews, ...profile }) =>
		activeAccount === primaryAccount
			? profile
			: { ...profile, ...contactDefaults, ...contactViews?.[activeAccount] },
	);
}

function storeProfiles(profiles: TStateAllProfiles, previous: StoredProfile[]) {
	const byId = new Map(previous.map((profile) => [profile.id, profile]));
	return profiles.map((profile) => {
		const old = byId.get(profile.id);
		if (activeAccount === primaryAccount)
			return { ...profile, ...(old?.contactViews && { contactViews: old.contactViews }) };
		const { remark, privacy, isStarred, tags, description, ...publicProfile } = profile;
		return {
			...contactDefaults,
			...old,
			...publicProfile,
			contactViews: {
				...old?.contactViews,
				[activeAccount]: { remark, privacy, isStarred, tags, description },
			},
		};
	});
}

export const allProfilesAtom = atom(
	(get) => viewProfiles(get(storedProfilesAtom)),
	(get, set, update: SetStateAction<TStateAllProfiles>) => {
		const stored = get(storedProfilesAtom);
		const next = typeof update === "function" ? update(viewProfiles(stored)) : update;
		set(storedProfilesAtom, storeProfiles(next, stored));
	},
);
export const readProfiles = async () =>
	viewProfiles(await readDurableValue<StoredProfile[]>("allProfiles", initialProfiles));

export async function updateProfiles<Result>(
	update: (
		profiles: TStateAllProfiles,
	) =>
		| { profiles: TStateAllProfiles; result: Result }
		| Promise<{ profiles: TStateAllProfiles; result: Result }>,
	withRooms: boolean | "meeting" = false,
) {
	await flushDatabaseWrites();
	const { profiles, result } = await appDB.transaction(
		"rw",
		withRooms === "meeting"
			? [appDB.state, appDB.rooms, appDB.messages, appDB.ignored, appDB.leases]
			: withRooms
				? [appDB.state, appDB.rooms]
				: [appDB.state],
		async () => {
			const stored = await appDB.state.get("allProfiles");
			const current = (stored?.value as TStateAllProfiles | undefined) ?? initialProfiles;
			const visible = viewProfiles(current);
			const next = await update(visible);
			const profiles = next.profiles === visible ? current : storeProfiles(next.profiles, current);
			if (profiles !== current) await appDB.state.put({ key: "allProfiles", value: profiles });
			return { profiles, result: next.result };
		},
	);
	publishDurableSnapshot("allProfiles", profiles);
	return result;
}

export const friendsAtom = atom((get) => {
	const people = get(allProfilesAtom);
	return people.filter((p) => !restricted(people, p.id));
});
export const reachableAtom = atom((get) => {
	const people = get(allProfilesAtom);
	return people.filter((p) => canTalk(people, p.id));
});
export const canMessage = (peer: string) => canTalk(mainStore.get(allProfilesAtom), peer);
const allProfilesDEqualCompareAtom = selectAtom(allProfilesAtom, (v) => v, dequal);

export const getAllProfilesValueSnapshot = () => mainStore.get(allProfilesAtom);
export const setAllProfilesValue = (args: SetStateAction<TStateAllProfiles>) =>
	mainStore.set(allProfilesAtom, args);

/**
 * 所有人的信息 id
 */
export const allProfilesIdsAtom = atom((get) => get(allProfilesDEqualCompareAtom).map((v) => v.id));

export const getAllProfilesIdsValueSnapshot = () => mainStore.get(allProfilesIdsAtom);

/**
 * 信息总数
 */
export const allProfilesTotalCountAtom = atom((get) => get(allProfilesDEqualCompareAtom).length);

export const getAllProfilesTotalCountValueSnapshot = () => mainStore.get(allProfilesTotalCountAtom);

/**
 * 单个用户信息
 */
export const profileAtom = atomFamily(
	(id: IStateProfile["id"]) =>
		focusAtom(allProfilesAtom, (optic: OpticFor_<TStateAllProfiles>) =>
			optic.find((v) => v.id === id),
		),
	dequal,
);

export const getProfileValueSnapshot = (id: IStateProfile["id"]) => mainStore.get(profileAtom(id));
export const setProfileValue = (id: IStateProfile["id"], args: SetStateAction<IStateProfile>) =>
	mainStore.set(profileAtom(id), args);

/**
 * 我的个人信息
 */
export const myProfileAtom = focusAtom(allProfilesAtom, (optic) =>
	optic.find((v) => v.id === MYSELF_ID),
);

export const getMyProfileValueSnapshot = () => mainStore.get(myProfileAtom);

/**
 * 用于通讯录界面的锚点数据
 */
export const allProfilesAnchorDataAtom = atom<Promise<ReturnType<typeof generateNameAnchorGroup>>>(
	(get) => {
		const payload = get(friendsAtom)
			.filter((profile) => profile.id !== activeAccount)
			.map((v) => ({
				id: v.id,
				name: v.remark?.trim() || v.nickname,
				description: v.description,
				isStarred: v.isStarred,
				avatarInfo: v.avatarInfo,
			}));
		return import("./anchors").then(({ generateNameAnchorGroup }) =>
			generateNameAnchorGroup(payload),
		);
	},
);

/**
 * 好友总数显示
 */
export const friendsTotalCountDisplayConfigAtom =
	atomWithStorage<TStateFriendsTotalCountDisplayConfig>("friendsTotalCountDisplayConfig", {
		calcuateType: "auto",
		count: 4,
	});

export const getFriendsTotalCountDisplayConfigValueSnapshot = () =>
	mainStore.get(friendsTotalCountDisplayConfigAtom);

export const setFriendsTotalCountDisplayConfigValue = (
	args: SetStateAction<TStateFriendsTotalCountDisplayConfig>,
) => mainStore.set(friendsTotalCountDisplayConfigAtom, args);

export const friendsTotalCountAtom = atom<number>((get) => {
	const { calcuateType, count } = get(friendsTotalCountDisplayConfigAtom);
	if (calcuateType === "static") {
		return count ?? 0;
	}
	return get(friendsAtom).filter((p) => p.id !== activeAccount).length;
});

export const getFriendsTotalCountValueSnapshot = () => mainStore.get(friendsTotalCountAtom);
