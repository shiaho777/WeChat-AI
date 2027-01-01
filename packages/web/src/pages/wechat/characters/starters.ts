import i18n from "@/i18n";
import { type Portrait, portraitAvatar } from "@/services/portraits";
import { series } from "@/services/sceneWorld";
import { activeAccount } from "@/stateV2/identity";
import type { IRoleplaySettings } from "@/stateV2/profile";
import type { TFunction } from "i18next";
import type { CharacterVoice } from "../../../../../shared/characterVoice";
import type { CharacterCard } from "./card";

export type SceneMode = NonNullable<IRoleplaySettings["sceneIdentity"]>["mode"];
export type Starter = { key: Portrait; voice: CharacterVoice };

export const starters: Starter[] = [
	{ key: "levi", voice: "dry" },
	{ key: "mikasa", voice: "dry" },
	{ key: "eren", voice: "natural" },
	{ key: "rem", voice: "warm" },
	{ key: "l", voice: "natural" },
	{ key: "light", voice: "natural" },
	{ key: "sasuke", voice: "dry" },
];

const handles: Record<Portrait, string> = {
	levi: "levi_blacktea",
	mikasa: "mikasa_scarf",
	eren: "eren_to_the_sea",
	rem: "rem_bluebell",
	l: "ryuzaki_sugar",
	light: "yagami_light",
	sasuke: "sasuke_uchiha",
};

export const starterName = (t: TFunction, item: Starter) => t(`world.look_${item.key}`);
export const starterAvatar = (item: Starter) => portraitAvatar(item.key);

export function makeStarter(
	t: TFunction,
	item: Starter,
	owner = activeAccount,
	mode: SceneMode = "self",
): CharacterCard {
	const field = (field: string) => t(`start.${item.key}.${field}`);
	const shared = series(item.key);
	return {
		starterId: item.key,
		sceneIdentity: { owner, mode },
		name: starterName(t, item),
		wechat: handles[item.key],
		voice: item.voice,
		voiceCustom: field("voice"),
		persona: field("persona"),
		background: shared ? t(`start.world.${shared}`) : field("background"),
		enabled: true,
		replyMode: "pause",
	};
}

export function scenePartner(settings?: IRoleplaySettings, owner = activeAccount) {
	const id = settings?.starterId;
	if (!id) return;
	const identity = settings.sceneIdentity;
	if (identity) {
		if (identity.owner === owner && identity.mode === "canon") return i18n.t(`start.${id}.partner`);
		return;
	}
}

export function sceneMode(
	settings?: IRoleplaySettings,
	owner = activeAccount,
): SceneMode | undefined {
	if (!settings?.starterId) return;
	if (settings.sceneIdentity)
		return settings.sceneIdentity.owner === owner ? settings.sceneIdentity.mode : undefined;
}

export function sceneLabel(settings?: IRoleplaySettings, compact = false) {
	const partner = scenePartner(settings);
	if (partner) return i18n.t(compact ? "start.identity.play" : "start.as", { name: partner });
	if (sceneMode(settings) === "self") {
		const track = settings?.sceneIdentity?.track;
		return (
			i18n.t(compact ? "start.identity.self" : "start.identity.asSelf") +
			(track && track > 1 ? ` · ${i18n.t("start.world.branch", { n: track })}` : "")
		);
	}
}

export function sceneRule(settings?: IRoleplaySettings) {
	const partner = scenePartner(settings);
	if (partner) return i18n.t("start.identity.canonRule", { name: partner });
	if (sceneMode(settings) === "self") return i18n.t("start.identity.selfRule");
}

export function sceneUser(settings: IRoleplaySettings | undefined, nickname?: string) {
	const name = nickname?.trim();
	return (
		scenePartner(settings) ||
		(name === "我" ? "" : name) ||
		i18n.t("wechatPage.character.defaultUser")
	);
}
