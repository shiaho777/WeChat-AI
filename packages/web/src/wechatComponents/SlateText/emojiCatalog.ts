import sprite from "@/assets/emoji-sprite.png";
import manifest from "@/assets/smoji-20261130.json";
import type { CSSProperties } from "react";

type Smoji = { symbol: string; label: string; src: string };
type LegacyEmoji = { symbol: string; index: number; panel: CSSProperties; preview: CSSProperties };
export type Emoji = Smoji | LegacyEmoji;

export const emojiPacks = manifest.packs.map(({ id, label, items }) => ({
	id,
	label,
	items: items.map(
		(item): Smoji => ({
			symbol: `${id}:${item.id}`,
			label: item.label,
			src: `${import.meta.env.BASE_URL}emoji/smoji/${id}/${item.id}.webp`,
		}),
	),
}));

const modernEmojis = new Map(
	emojiPacks.flatMap(({ items }) => items.map((emoji) => [emoji.symbol, emoji] as const)),
);
const spriteBackground = `url("${sprite}")`;
const spriteSize = (1221 * 24) / 89;

export function resolveEmoji(symbol: string): Emoji | undefined {
	const modern = modernEmojis.get(symbol);
	if (modern) return modern;
	const legacy = /^(\d{1,2})-(\d)$/.exec(symbol);
	if (!legacy) return;
	const [, row, column] = legacy;
	const y = Number(row);
	const x = Number(column);
	if (y > 13 || x > 7 || (y === 13 && x > 4)) return;
	const adjusted = symbol === "3-4";
	const style = {
		backgroundImage: spriteBackground,
		backgroundSize: spriteSize,
		backgroundPosition: adjusted ? "-174px -127.1px" : `${-6 - x * 42}px ${-9 - y * 38.8}px`,
	};
	return {
		symbol,
		index: y * 8 + x + 1,
		panel: { ...style, scale: adjusted ? "1.05" : "1" },
		preview: { ...style, scale: adjusted ? "0.95" : "0.9" },
	};
}
