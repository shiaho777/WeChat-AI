import type { IStateProfile } from "@/stateV2/profile";
import defaults from "./marketDefaultsV1.json";

const replacements = new Map(
	defaults
		.flatMap((pack) => [pack.setting, pack.summary, ...pack.members.map((m) => m.persona)])
		.map(([before, after]) => [before, after]),
);
const members = defaults.flatMap((pack) => pack.members);

export const updatedPreset = (text: string) => replacements.get(text) ?? text;

export function updatedMember<T extends { persona: string; voiceOriginals?: string[] }>(
	role: T,
): T {
	const old = members.find(
		(entry) =>
			entry.persona[0] === role.persona ||
			entry.lines.every((line) => role.voiceOriginals?.includes(line)),
	);
	if (!old) return role;
	return {
		...role,
		persona: updatedPreset(role.persona),
		voiceOriginals: role.voiceOriginals?.filter((line) => !old.lines.includes(line)),
	};
}

export function upgradeMarketContact(profile: IStateProfile) {
	if (!profile.marketSource || !profile.roleplay) return profile;
	const role = updatedMember(profile.roleplay);
	const scene = role.sceneIdentity;
	const setting = scene?.setting && updatedPreset(scene.setting);
	if (scene && setting !== scene.setting)
		return { ...profile, roleplay: { ...role, sceneIdentity: { ...scene, setting } } };
	return role === profile.roleplay ? profile : { ...profile, roleplay: role };
}
