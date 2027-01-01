import { chatFileKind } from "./chatAttachments";
import { matchesDate, searchMatches } from "./search";

export const historyCategories = [
	"allMessages",
	"historyFiles",
	"historyMedia",
	"historyStickers",
	"historyLinks",
	"historyAudio",
	"historyMiniPrograms",
	"historyChannels",
	"memory",
	"runs",
] as const;

export type HistoryCategory = (typeof historyCategories)[number];
export const chatLinks = /https?:\/\/[^\s<>"'，。；！？、）】《》]+/gi;

export const parseHistoryCategory = (value: string | null) =>
	historyCategories.find((category) => category === value) ?? "allMessages";

export function matchesHistoryCategory(
	text: string,
	attachment: Pick<File, "name" | "type"> | undefined,
	category: HistoryCategory,
	voice = false,
	sticker = false,
) {
	const media = chatFileKind(attachment);
	switch (category) {
		case "allMessages":
			return true;
		case "historyFiles":
			return media === "file";
		case "historyMedia":
			return media === "image" || media === "video";
		case "historyStickers":
			return sticker;
		case "historyAudio":
			return voice || media === "audio";
		case "historyLinks":
			return text.search(chatLinks) !== -1;
		case "historyMiniPrograms":
			return text.includes("#小程序://");
		case "historyChannels":
			return /https?:\/\/channels\.weixin\.qq\.com(?:\/|\s|$)/i.test(text);
		default:
			return false;
	}
}

export function matchesChatHistory(
	{
		text,
		attachment,
		at,
		voice,
		sender,
		sticker,
	}: {
		text: string;
		attachment?: Pick<File, "name" | "type">;
		at?: number;
		voice?: boolean;
		sender?: string;
		sticker?: boolean;
	},
	{
		keyword,
		category,
		from,
		to,
	}: { keyword: string; category: HistoryCategory; from?: number; to?: number },
) {
	return (
		matchesDate(at, from, to) &&
		searchMatches(keyword, text, attachment?.name, sender) &&
		matchesHistoryCategory(text, attachment, category, voice, sticker)
	);
}
