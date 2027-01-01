import i18n, { ALL_LANGUAGES } from "@/i18n";
import { makeStarter, starters } from "@/pages/wechat/characters/starters";
import { primaryAccount } from "@/stateV2/identity";
import type { IStateProfile } from "@/stateV2/profile";
import v2 from "./starterDefaultsV2.json";
import v3 from "./starterDefaultsV3.json";
import v4 from "./starterDefaultsV4.json";

export function upgradeStarterScene(profile: IStateProfile) {
	const role = profile.roleplay;
	const item = starters.find((s) => s.key === role?.starterId);
	if (!role || !item || profile.id === primaryAccount) return profile;
	const key = item.key;
	const relationships = { ...role.relationships };
	let owner = role.sceneIdentity?.owner;
	const mode = role.sceneIdentity?.mode ?? "self";
	let { persona, voiceCustom, voiceOriginals, background } = role;
	for (const { value } of ALL_LANGUAGES) {
		const previous = v4[value][key];
		const older = v2[value][key];
		const earliest = key === "levi" || key === "mikasa" ? v3[value][key] : undefined;
		const defaults = [older, previous, ...(earliest ? [earliest] : [])];
		const t = i18n.getFixedT(value);
		const current = makeStarter(t, item, owner ?? primaryAccount, mode);
		for (const [id, bond] of Object.entries(relationships)) {
			if (
				(!owner || id === owner) &&
				(bond === previous.selfBond || defaults.some((d) => d.bond === bond))
			) {
				background ??= current.background;
				owner = id;
				delete relationships[id];
			}
		}
		if ([older.persona, previous.persona, current.persona].includes(persona)) {
			persona = current.persona;
			background ??= current.background;
		}
		if (defaults.some((d) => d.voice === voiceCustom)) {
			background ??= current.background;
			voiceCustom = current.voiceCustom;
		}
		voiceOriginals = voiceOriginals?.filter(
			(line) =>
				!previous.lines.includes(line) &&
				!defaults.some((d) => d.line === line || d.reply === line),
		);
	}
	const updated = {
		...role,
		persona,
		voiceCustom,
		voiceOriginals,
		background: background ?? makeStarter(i18n.t, item, owner ?? primaryAccount, mode).background,
		relationships,
		sceneIdentity: role.sceneIdentity ?? { owner: owner ?? primaryAccount, mode },
	};
	return { ...profile, roleplay: updated };
}
