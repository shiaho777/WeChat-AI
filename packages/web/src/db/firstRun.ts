import { restoreContactWatches } from "@/services/contactWatch";
import { linkStarters } from "@/services/starterTies";
import { primaryAccount } from "@/stateV2/identity";
import type { IStateProfile } from "@/stateV2/profile";
import { nanoid } from "nanoid";
import { appDB } from "./appDatabase";
import { upgradeStarterName } from "./starterNames";

const starterNamesVersion = { key: "starterNamesVersion", value: 7 };

export function blankInbox() {
	const me: IStateProfile = {
		id: primaryAccount,
		nickname: "我",
		wechat: `wx_${nanoid(10)}`,
		avatarInfo: "",
		momentsPrivacy: "all",
		momentsBackgroundLike: false,
		privacy: "all",
		thumbnailInfo: [],
	};
	return [
		starterNamesVersion,
		{ key: "allProfiles", value: [me] },
		{ key: "dialogueList", value: [] },
		{ key: "feedList", value: [] },
	];
}

export async function initializeInbox() {
	const stored = (await appDB.state.get(starterNamesVersion.key))?.value;
	if (typeof stored === "number" && stored >= starterNamesVersion.value) return;
	const worlds =
		typeof stored === "number" && stored >= 2 && stored < 5
			? await import("./starterWorlds")
			: undefined;
	await appDB.transaction("rw", appDB.tables, async () => {
		const version = (await appDB.state.get(starterNamesVersion.key))?.value;
		if (typeof version === "number" && version >= starterNamesVersion.value) return;
		const existing = await appDB.state.get("allProfiles");
		if (existing) {
			if (Array.isArray(existing.value)) {
				const profiles = existing.value as IStateProfile[];
				const upgraded =
					typeof version === "number" && version >= 5
						? profiles
						: worlds && typeof version === "number" && version >= 2
							? worlds.upgradeWorlds(profiles)
							: linkStarters(profiles.map((profile) => upgradeStarterName(profile, version === 1)));
				await restoreContactWatches(upgraded);
				if (upgraded.some((profile, index) => profile !== profiles[index]))
					await appDB.state.put({ ...existing, value: upgraded });
			}
			await appDB.state.put(starterNamesVersion);
			return;
		}
		const keys = await appDB.state.toCollection().primaryKeys();
		if (keys.some((key) => key !== "worldAway" && key !== "worldClock")) return;
		for (const table of appDB.tables) {
			if (!["meta", "state", "leases"].includes(table.name) && (await table.count())) return;
		}
		await appDB.state.bulkAdd(blankInbox());
	});
}
