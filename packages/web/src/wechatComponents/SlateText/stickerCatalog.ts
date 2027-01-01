import manifest from "@/assets/chinesebqb-stickers.json";

export type Sticker = {
	symbol: string;
	label: string;
	pack: string;
	src: string;
	animated: boolean;
};

export const stickerPacks = manifest.packs.map(({ id, label, category, items }) => ({
	id,
	label,
	category,
	items: items.map(
		(item): Sticker => ({
			symbol: `bqb:${item.id}`,
			label: item.label,
			pack: label,
			src: `${import.meta.env.BASE_URL}emoji/chinesebqb/${item.file}`,
			animated: item.animated,
		}),
	),
}));

export const allStickers = stickerPacks.flatMap(({ items }) => items);
const stickersBySymbol = new Map(allStickers.map((sticker) => [sticker.symbol, sticker]));

export const resolveSticker = (symbol: string) => stickersBySymbol.get(symbol);
export const stickerSearchText = (sticker: Sticker) => `${sticker.label} ${sticker.pack}`;
