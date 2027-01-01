import i18n from "@/i18n";
import { makeStarter, starters } from "@/pages/wechat/characters/starters";
import { type LegacyLook, portraitFromAvatar, starterPortraits } from "@/services/portraits";
import { primaryAccount } from "@/stateV2/identity";
import type { IStateProfile } from "@/stateV2/profile";
import previous from "./previousStarters.json";

const previousNames = {
	"zh-CN": { zhou: "林舟", ning: "苏柠", lan: "岑澜", qiu: "秋禾" },
	"zh-TW": { zhou: "林舟", ning: "蘇檸", lan: "岑瀾", qiu: "秋禾" },
	"en-US": { zhou: "Lin Zhou", ning: "Su Ning", lan: "Cen Lan", qiu: "Qiu He" },
};
const previousVoices = { zhou: "dry", ning: "lively", lan: "deadpan", qiu: "warm" };
const keys = Object.keys(starterPortraits) as LegacyLook[];
const languages = Object.keys(previous) as (keyof typeof previous)[];

export function upgradeStarterName(profile: IStateProfile, namesUpdated = false) {
	const role = profile.roleplay;
	if (profile.id === primaryAccount || !role || role.starterId || typeof role.persona !== "string")
		return profile;
	const portrait = portraitFromAvatar(profile.avatarInfo);
	const key = keys.find((candidate) => starterPortraits[candidate] === portrait);
	const item = starters.find((s) => s.key === portrait);
	if (!key || !item) return profile;
	for (const language of languages) {
		const old = previous[language][key];
		const t = i18n.getFixedT(language);
		const next = makeStarter(t, item, primaryAccount, "self");
		const originalName = profile.nickname === previousNames[language][key];
		if (profile.nickname !== next.name && (!originalName || namesUpdated)) continue;
		const persona = key === "zhou" ? role.persona.replace("的林舟，", "，") : role.persona;
		const samePersona = persona === old.persona;
		if (!samePersona && role.greeting !== old.greeting && !role.voiceOriginals?.includes(old.line))
			continue;
		if (!samePersona) return originalName ? { ...profile, nickname: next.name } : profile;
		const relationships = { ...role.relationships };
		for (const [id, bond] of Object.entries(relationships)) {
			if (bond === old.bond) delete relationships[id];
		}
		const replaceOpening = role.greeting === old.greeting && !role.greetings?.length;
		const voiceOriginals = role.voiceOriginals?.flatMap((line) =>
			line === old.line ? [] : [line],
		);
		return {
			...profile,
			nickname: next.name,
			roleplay: {
				...role,
				starterId: item.key,
				persona: next.persona,
				relationships,
				background: role.background ?? next.background,
				sceneIdentity: next.sceneIdentity,
				voice: !role.voice || role.voice === previousVoices[key] ? next.voice : role.voice,
				voiceCustom: role.voiceCustom ?? next.voiceCustom,
				voiceOriginals: voiceOriginals ?? next.voiceOriginals,
				...(replaceOpening && { greeting: undefined, greetings: undefined }),
			},
		};
	}
	return profile;
}
