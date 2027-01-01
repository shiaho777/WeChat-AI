import i18n from "@/i18n";
import { activeAccount } from "@/stateV2/identity";
import type { ICharacterWorldEntry, IRoleplaySettings } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import { nanoid } from "nanoid";
import { type CharacterVoice, characterVoices } from "../../../../../shared/characterVoice";
import { insideHours } from "../../../../../shared/hours";

import { companion,civil } from "@/services/companion";
import { characterSpeech } from "./characterSpeech";

type CardRecord = Record<string, unknown>;

export const characterLimits = {
	name: 80,
	persona: 4000,
	scenario: 2000,
	examples: 2500,
	background: 1200,
	entry: 1200,
	entries: 24,
	activeEntries: 6,
	contextMessages: 8,
	fileBytes: 5 * 1024 * 1024,
};

export type CharacterCard = IRoleplaySettings & {
	name: string;
	wechat?: string;
	tags?: string[];
};

const asRecord = (value: unknown): CardRecord | undefined =>
	typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as CardRecord)
		: undefined;

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const keys = (value: unknown) =>
	Array.isArray(value) ? [...new Set(value.map(text).filter(Boolean))].slice(0, 32) : [];

function importWorldBook(value: unknown): ICharacterWorldEntry[] {
	const entries = asRecord(value)?.entries;
	if (!Array.isArray(entries)) return [];
	return entries
		.flatMap((value) => {
			const entry = asRecord(value);
			const content = text(entry?.content).slice(0, characterLimits.entry);
			if (!entry || !content || entry.enabled === false) return [];
			const primaryKeys = keys(entry.keys);
			const constant = entry.constant === true;
			const secondaryKeys = entry.selective === true ? keys(entry.secondary_keys) : undefined;
			if (!constant && (!primaryKeys.length || secondaryKeys?.length === 0)) return [];
			return [
				{
					order: typeof entry.insertion_order === "number" ? entry.insertion_order : 0,
					entry: {
						id: nanoid(8),
						content,
						keys: primaryKeys,
						constant,
						secondaryKeys,
						caseSensitive: entry.case_sensitive === true,
					},
				},
			];
		})
		.sort((a, b) => a.order - b.order)
		.slice(0, characterLimits.entries)
		.map(({ entry }) => entry);
}

function readVoiceSettings(data: CardRecord): Partial<IRoleplaySettings> {
	const extension = asRecord(asRecord(data.extensions)?.small_iphone);
	if (!extension) return {};
	const voice = text(extension.voice);
	const hours = asRecord(extension.activeHours);
	const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
	return {
		background: text(extension.background).slice(0, characterLimits.background),
		voice: Object.prototype.hasOwnProperty.call(characterVoices, voice)
			? (voice as CharacterVoice)
			: undefined,
		voiceCustom: text(extension.voiceCustom).slice(0, 800),
		voiceOriginals: Array.isArray(extension.voiceOriginals)
			? [
					...new Set(
						extension.voiceOriginals.filter(
							(line): line is string =>
								typeof line === "string" && !!line.trim() && line.length <= 350,
						),
					),
				].slice(0, 4)
			: undefined,
		activeHours:
			hours && clock.test(text(hours.start)) && clock.test(text(hours.end))
				? { start: text(hours.start), end: text(hours.end) }
				: undefined,
		stickersEnabled: extension.stickersEnabled !== false,
		autoStatus: extension.autoStatus !== false,
	};
}

export function exportCharacterCard(name: string, settings: IRoleplaySettings) {
	const {
		persona,
		examples,
		worldBook,
		voice,
		voiceCustom,
		voiceOriginals,
		activeHours,
		autoStatus,
		stickersEnabled,
	} = settings;
	return {
		spec: "chara_card_v2",
		spec_version: "2.0",
		data: {
			name,
			description: persona,
			personality: "",
			scenario: "",
			first_mes: "",
			mes_example: examples ?? "",
			creator_notes: "",
			system_prompt: "",
			post_history_instructions: "",
			alternate_greetings: [],
			tags: [],
			creator: "",
			character_version: "",
			character_book: {
				extensions: {},
				entries: (worldBook ?? []).map((entry, index) => ({
					content: entry.content,
					keys: entry.keys,
					constant: !!entry.constant,
					secondary_keys: entry.secondaryKeys ?? [],
					selective: !!entry.secondaryKeys?.length,
					case_sensitive: !!entry.caseSensitive,
					insertion_order: index,
					enabled: true,
					extensions: {},
				})),
			},
			extensions: {
				small_iphone: {
					background: settings.background,
					voice,
					voiceCustom,
					voiceOriginals,
					activeHours,
					autoStatus,
					stickersEnabled,
				},
			},
		},
	};
}

export function parseCharacterCard(source: string): CharacterCard | undefined {
	let root: CardRecord | undefined;
	try {
		root = asRecord(JSON.parse(source.replace(/^\uFEFF/, "")));
	} catch {
		return;
	}
	if (!root) return;
	const isPhoneCard = root.schema === "ai_phone_character";
	const data = isPhoneCard
		? asRecord(root.data) ?? root
		: root.spec === "chara_card_v2" || root.spec === "chara_card_v3"
			? asRecord(root.data)
			: root.spec == null
				? root
				: undefined;
	const name = text(data?.name).slice(0, characterLimits.name);
	if (!data || !name) return;

	return {
		...readVoiceSettings(data),
		name,
		persona: [text(data.description) || text(data.persona), text(data.personality)]
			.filter(Boolean)
			.join("\n\n")
			.slice(0, characterLimits.persona),

		examples: text(data.mes_example).slice(0, characterLimits.examples),

		worldBook: importWorldBook(data.character_book),
		wechat: isPhoneCard ? text(data.wechatID).slice(0, 80) : undefined,
		tags: keys(data.tags).map((tag) => tag.slice(0, 40)),
		enabled: false,
	};
}

export const applyCharacterNames = (value: string, name: string, user: string) =>
	value.replace(/\{\{\s*(char|user)\s*\}\}/gi, (_, slot: string) =>
		slot.toLowerCase() === "char" ? name : user,
	);

export const isWorldBookComplete = (entries?: ICharacterWorldEntry[]) =>
	entries?.every(
		(entry) => entry.content.trim() && (entry.constant || entry.keys.some((key) => key.trim())),
	) ?? true;

export function activeWorldEntries(entries: ICharacterWorldEntry[], messages: string[]) {
	const recent = messages.slice(-characterLimits.contextMessages).join("\n").normalize("NFKC");
	const lower = recent.toLowerCase();
	return entries
		.filter((entry) => {
			if (!entry.content.trim()) return false;
			if (entry.constant) return true;
			const matches = (key: string) =>
				!!key.trim() &&
				(entry.caseSensitive
					? recent.includes(key.trim().normalize("NFKC"))
					: lower.includes(key.trim().normalize("NFKC").toLowerCase()));
			return (
				entry.keys.some(matches) && (!entry.secondaryKeys || entry.secondaryKeys.some(matches))
			);
		})
		.slice(0, characterLimits.activeEntries);
}

export function isCharacterAwake(settings?: IRoleplaySettings, now = worldNow(), id?:string) {
 const prefs=id?companion(id):undefined;
 if(prefs&&!prefs.simulate)return true;
	const hours = settings?.activeHours;
	if (!hours || hours.start === hours.end) return true;
	return insideHours(prefs?.zone?civil(now,prefs.zone).time:new Date(now).toTimeString().slice(0, 5), hours);
}

export function nextActiveTime(settings: IRoleplaySettings | undefined, at: number,id?:string) {
	const hours = settings?.activeHours;
	if (!hours || isCharacterAwake(settings, at,id)) return at;
 if(id&&companion(id).zone){
  // 按真实分钟推进，跳过夏令时不存在的墙上时间。
  for(let t=at-at%60000+60000;t<=at+48*3600000;t+=60000)if(isCharacterAwake(settings,t,id))return t;
  return at+48*3600000;
 }
	const [hour, minute] = hours.start.split(":").map(Number);
	const next = new Date(at);
	if (next.toTimeString().slice(0, 5) >= hours.start) next.setDate(next.getDate() + 1);
	next.setHours(hour, minute, 0, 0);
	return next.getTime();
}

export function characterContext(
	settings: IRoleplaySettings,
	name: string,
	user: string,
	history: string[],
	identityRule?: string,
) {
	const format = (value: string, limit: number) =>
		applyCharacterNames(value.trim(), name, user).slice(0, limit);
	const scene = settings.sceneIdentity;
	const world =
		scene?.owner === activeAccount && scene.mode === "self" && !settings.starterId && scene.world;
	const background =
		world &&
		(world.startsWith("oc:")
			? `共同世界（所有人都知道的背景，不代表彼此认识）${JSON.stringify([world.slice(3), scene.setting?.slice(0, 400)])}`
			: world === "scouts" || world === "toOh"
				? i18n.t(`start.world.${world}`)
				: undefined);
	const setting = [background, settings.background].filter(Boolean).join("\n");
	const worldContext = activeWorldEntries(settings.worldBook ?? [], history).map(({ content }) =>
		format(content, characterLimits.entry),
	);
	return {
		persona: format(settings.persona, characterLimits.persona),
		voice: characterSpeech(settings),
		background: setting ? format(setting, 2000) : undefined,
		scenario: identityRule ? format(identityRule, characterLimits.scenario) : undefined,
		examples:
			[
				settings.examples &&
					format(
						settings.examples,
						settings.voiceOriginals?.length ? 900 : characterLimits.examples,
					),
				...(settings.voiceOriginals ?? [])
					.filter((text) => typeof text === "string" && text.length <= 350)
					.slice(0, 4),
			]
				.filter(Boolean)
				.join("\n\n") || undefined,
		worldContext: worldContext.length ? worldContext : undefined,
	};
}
