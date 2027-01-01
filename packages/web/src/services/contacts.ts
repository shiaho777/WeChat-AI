import { activeAccount } from "@/stateV2/identity";
import { type IStateProfile, updateProfiles } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import { nanoid } from "nanoid";
import { watchContact } from "./contactWatch";
import { joinTimeline } from "./sceneWorld";
import { normalizeSearch } from "./search";
import { linkStarters } from "./starterTies";
import { type WorldChanges, saveWorld } from "./worldBonds";

export function findContactByHandle(profiles: IStateProfile[], handle: string) {
	const key = normalizeSearch(handle);
	return key
		? profiles.find((profile) => normalizeSearch(profile.wechat ?? "") === key)
		: undefined;
}

type ContactDraft = Pick<IStateProfile, "nickname"> & { startChat?: boolean } & Partial<
		Pick<IStateProfile, "wechat" | "area" | "tags" | "roleplay" | "id" | "avatarInfo">
	>;

export async function saveContact(
	draft: ContactDraft,
	allowGeneratedHandle = false,
	world: WorldChanges = {},
) {
	const nickname = draft.nickname.trim();
	const handle = draft.wechat?.trim() ?? "";
	if (!nickname || (!handle && !allowGeneratedHandle)) return;
	const id = draft.id ?? nanoid(10);
	return updateProfiles(async (profiles) => {
		const existing =
			profiles.find((profile) => profile.id === id) ??
			(!allowGeneratedHandle ? findContactByHandle(profiles, handle) : undefined);
		if (existing) return { profiles, result: existing };
		const proposedHandle =
			handle && !findContactByHandle(profiles, handle) ? handle : `role_${id.slice(0, 8)}`;
		const contact: IStateProfile = {
			id,
			nickname,
			area: draft.area,
			tags: draft.tags,
			roleplay: draft.roleplay && joinTimeline(draft.roleplay, profiles, worldNow()),
			wechat: findContactByHandle(profiles, proposedHandle) ? `role_${id}` : proposedHandle,
			avatarInfo: draft.avatarInfo ?? "",
			thumbnailInfo: [],
			momentsPrivacy: "all",
			momentsBackgroundLike: false,
			privacy: "all",
		};
		const next = [...profiles, contact];
		const saved = await saveWorld(
			contact.roleplay?.starterId ? linkStarters(next, id) : next,
			id,
			world,
		);
		if (draft.startChat !== false) await watchContact(id, contact.roleplay);
		return { profiles: saved, result: saved[saved.length - 1] };
	});
}

export function updateContact(
	id: string,
	patch: Partial<IStateProfile> | ((contact: IStateProfile) => Partial<IStateProfile>),
	world: WorldChanges = {},
) {
	return updateProfiles(async (profiles) => {
		const current = profiles.find((profile) => profile.id === id);
		if (!current) return { profiles, result: false };
		let changes = typeof patch === "function" ? patch(current) : patch;
		if (
			current.roleplay?.shareWithPeers === false &&
			changes.roleplay &&
			changes.roleplay.shareWithPeers !== false
		) {
			changes = { ...changes, roleplay: { ...changes.roleplay, shareSince: worldNow() } };
		}
		if (changes.roleplay && !current.roleplay?.enabled && changes.roleplay.enabled)
			await watchContact(id, changes.roleplay);
		const nickname = changes.nickname?.trim() ?? current.nickname;
		const handle = changes.wechat?.trim() ?? current.wechat;
		if (
			!nickname ||
			(handle !== current.wechat &&
				findContactByHandle(
					profiles.filter(({ id: other }) => id !== other),
					handle ?? "",
				))
		)
			return { profiles, result: false };
		return {
			profiles: await saveWorld(
				profiles.map((profile) =>
					profile === current ? { ...profile, ...changes, id, nickname, wechat: handle } : profile,
				),
				id,
				world,
				current.roleplay,
			),
			result: true,
		};
	});
}

export async function saveContactCollection(
	collection: { kind: "privacy" } | { kind: "tag"; previous: string; name: string },
	before: string[],
	selected: string[],
) {
	const changed = new Set(
		[...before, ...selected].filter((id) => before.includes(id) !== selected.includes(id)),
	);
	return updateProfiles((profiles) => {
		const tag = collection.kind === "tag" ? collection.name.trim() : "";
		if (collection.kind === "tag" && tag && (tag.length > 32 || /[,，、]/.test(tag)))
			return { profiles, result: false };
		if (
			collection.kind === "tag" &&
			tag !== collection.previous &&
			profiles.some((p) => p.id !== activeAccount && p.tags?.includes(tag))
		)
			return { profiles, result: false };
		let full = false;
		const next = profiles.map((profile) => {
			if (profile.id === activeAccount) return profile;
			const include = selected.includes(profile.id);
			if (collection.kind === "privacy") {
				if (!changed.has(profile.id)) return profile;
				if (!include && profile.privacy !== "chatsOnly") return profile;
				return { ...profile, privacy: include ? ("chatsOnly" as const) : ("all" as const) };
			}
			const tags = profile.tags ?? [];
			const current = tags.includes(collection.previous);
			const wanted = changed.has(profile.id) ? include : current;
			if (!current && !wanted) return profile;
			if (wanted && !current && tag && tags.length >= 32) {
				full = true;
				return profile;
			}
			const remaining = tags.filter((value) => value !== collection.previous);
			return { ...profile, tags: wanted && tag ? [...new Set([...remaining, tag])] : remaining };
		});
		if (full) return { profiles, result: false };
		return { profiles: next, result: true };
	});
}
