import { appDB } from "@/db/appDatabase";
import { type IStateProfile, initialProfiles } from "@/stateV2/profile";
import { saveLife } from "./characterLife";

export async function saveCharacterStatus(
	id: string,
	change: { previous?: string; value: string },
) {
	const stored = await appDB.state.get("allProfiles");
	const profiles = (stored?.value as IStateProfile[] | undefined) ?? initialProfiles;
	const actor = profiles.find((profile) => profile.id === id);
	if (
		!actor ||
		actor.roleplay?.autoStatus === false ||
		actor.status !== change.previous ||
		actor.status === change.value
	)
		return;
	const next = profiles.map((profile) =>
		profile.id === id ? { ...profile, status: change.value } : profile,
	);
	await appDB.state.put({ key: "allProfiles", value: next });
	await saveLife(id, { status: change.value });
	return next;
}
