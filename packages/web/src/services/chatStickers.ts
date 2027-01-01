import {
	allStickers,
	resolveSticker,
	stickerSearchText,
} from "@/wechatComponents/SlateText/stickerCatalog";
import { getSlateOriginal } from "@/wechatComponents/SlateText/utils";
import type { Descendant } from "slate";
import { type RoleplaySticker, roleplayStickerLimit } from "../../../shared/roleplayContext";

export const plainChatContent = (text: string): Descendant[] =>
	text.split("\n").map((line) => ({ type: "paragraph", children: [{ text: line }] }));

export const stickerChatContent = (symbol: string): Descendant[] => [
	{
		type: "paragraph",
		children: [
			{ text: "" },
			{ type: "emoji", emojiSymbol: symbol, children: [{ text: "" }] },
			{ text: "" },
		],
	},
];

export function messageSticker(content?: Descendant[]) {
	if (!content?.length) return;
	const { text, emoji } = getSlateOriginal(content);
	if (!text.trim() && emoji?.length === 1) return resolveSticker(emoji[0].symbol);
}

export function stickerHistory(content?: Descendant[]) {
	const sticker = messageSticker(content);
	return sticker && { id: sticker.symbol, label: sticker.label };
}

const normalize = (value: string) => value.normalize("NFKC").toLowerCase();
const reactions = [
	["支持", "鼓掌", "厉害", "恭喜", "终于", "成功", "太好了", "好耶", "加油"],
	["委屈", "哭", "想哭", "伤心", "难过", "抱抱", "累", "心疼"],
	["大笑", "笑", "哈哈", "好笑", "搞笑", "笑死", "开心"],
	["惊讶", "震惊", "惊呆", "什么", "真的假的", "离谱", "无语"],
	["爱你", "爱心", "比心", "亲亲", "喜欢", "想你", "可爱"],
	["思考", "AI", "token", "GPT", "模型", "训练", "智能", "深度思考", "算力", "显卡"],
	["尴尬", "懵", "发呆", "疑问", "害羞", "怎么回事"],
	["收到", "同意", "可以", "没问题", "好的", "知道了", "点头", "没错"],
	["再见", "晚安", "早安", "睡", "休息", "困"],
];
const defaultReactions = ["鼓掌", "难过", "大笑", "懵", "比心", "尴尬", "收到", "晚安"];

function contextScore(query: string, label: string, pack: string, activeReactions: string[]) {
	let score = pack.length >= 2 && query.includes(pack) ? 14 : 0;
	if (label.length >= 2 && query.includes(label)) score += 20;
	for (const word of label.match(/[\p{Script=Han}]{2,}|[a-z0-9]{2,}/gu) ?? []) {
		for (let index = 0; index < word.length - 1; index++) {
			const term = word.slice(index, index + 2);
			if (query.includes(term)) score += 2;
		}
	}
	for (const word of activeReactions) if (label.includes(word)) score += 3;
	return score;
}

const searchable = allStickers.map((sticker) => ({
	sticker,
	label: normalize(sticker.label),
	pack: normalize(sticker.pack),
}));

export function selectChatStickers(
	context: string,
	recent: readonly string[] = [],
	seed = "",
	limit = roleplayStickerLimit,
	matchedOnly = false,
): RoleplaySticker[] {
	const query = normalize(context).slice(-1400);
	const excluded = new Set(recent);
	const activeReactions = reactions
		.map((words) => words.map(normalize))
		.filter((words) => words.some((word) => query.includes(word)))
		.flat();
	if (matchedOnly && !activeReactions.length) return [];
	const selection = new Map<string, RoleplaySticker>();
	const labels = new Set<string>();
	const offset = Array.from(seed).reduce((total, char) => total + char.codePointAt(0)!, 0);
	const ranked = searchable
		.flatMap(({ sticker, label, pack }, index) => {
			if (excluded.has(sticker.symbol)) return [];
			const score = contextScore(query, label, pack, activeReactions);
			return [{ sticker, label, score, order: (index + offset) % searchable.length }];
		})
		.sort((a, b) => b.score - a.score || a.order - b.order);
	const add = ({ sticker, label }: (typeof ranked)[number]) => {
		if (labels.has(label) || selection.size >= limit) return;
		labels.add(label);
		selection.set(sticker.symbol, { id: sticker.symbol, label: sticker.label });
	};
	for (const entry of ranked
		.filter(({ score, label }) =>
			matchedOnly ? score >= 3 && activeReactions.some((word) => label.includes(word)) : score > 0,
		)
		.slice(0, matchedOnly ? limit : Math.ceil(limit * 0.67)))
		add(entry);
	if (!matchedOnly)
		for (const reaction of defaultReactions) {
			const entry = ranked.find(({ label }) => label.includes(reaction) && !labels.has(label));
			if (entry) add(entry);
		}
	return [...selection.values()];
}

export function decodeChatSticker(raw: string, allowed?: readonly RoleplaySticker[]) {
	let sticker: string | undefined;
	let status: string | undefined;
	const text = raw
		.replace(/\[状态[:：]([^\]\r\n]*)\]/g, (_, value: string) => {
			const title = value.trim();
			if (title && !status && !/^[\p{P}\s]+$/u.test(title) && Array.from(title).length <= 30)
				status = title;
			return "";
		})
		.replace(
			/[\[［【]\s*(?:表情包|sticker)\s*[:：]\s*([^\]］】\r\n]*)[\]］】]/gi,
			(_, value: string) => {
				const candidate = allowed?.find(
					({ id, label }) => id === value.trim() || label === value.trim(),
				);
				if (!sticker && candidate && resolveSticker(candidate.id)) sticker = candidate.id;
				return "";
			},
		)
		.trim();
	return { text, sticker, status };
}

export const chatStickerPreview = (symbol: string) => resolveSticker(symbol)?.label ?? "";

export const matchesStickerSearch = (query: string, sticker: (typeof allStickers)[number]) =>
	normalize(stickerSearchText(sticker)).includes(normalize(query).trim());
