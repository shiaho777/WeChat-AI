import { matchesStickerSearch } from "@/services/chatStickers";
import { recentUsedEmojiAtom } from "@/stateV2/conversation";
import { savedEmojiAtom } from "@/stateV2/myLibrary";
import ChatSticker from "@/wechatComponents/Chat/ChatSticker";
import EmojiArtwork from "@/wechatComponents/SlateText/EmojiArtwork";
import { type Emoji, emojiPacks, resolveEmoji } from "@/wechatComponents/SlateText/emojiCatalog";
import {
	type Sticker,
	allStickers,
	resolveSticker,
	stickerPacks,
} from "@/wechatComponents/SlateText/stickerCatalog";
import {
	ClockCircleOutlined,
	CloseOutlined,
	HeartOutlined,
	PictureOutlined,
	SmileOutlined,
} from "@ant-design/icons";
import { SearchOutlined } from "@ant-design/icons";
import { useSetAtom } from "jotai";
import { useAtomValue } from "jotai";
import { useEffect } from "react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { twMerge } from "tailwind-merge";

type Props = {
	onSelect: (emoji: string) => void;
	className?: string;
	manage?: boolean;
};

const pageSize = 48;
const resolveSymbols = <T,>(symbols: string[], resolve: (symbol: string) => T | undefined) =>
	symbols.flatMap((symbol) => resolve(symbol) ?? []);

const selectedClass = "bg-white font-medium text-neutral-900";
const chipClass = "min-h-8 shrink-0 rounded-md px-3 text-sm text-neutral-600 hover:bg-white/70";

export default function EmojiList({ onSelect, className, manage }: Props) {
	const recentSymbols = useAtomValue(recentUsedEmojiAtom);
	const savedSymbols = useAtomValue(savedEmojiAtom);
	const [mode, setMode] = useState<"emoji" | "sticker">("emoji");
	const [packId, setPackId] = useState(stickerPacks[0].id);
	const [preview, show] = useState<Emoji | Sticker>();
	const [finding, find] = useState(false);
	const [collection, choose] = useState<"recent" | "saved">();
	const { t: ui } = useTranslation(undefined, { keyPrefix: "chatUI" });
	const update = useSetAtom(savedEmojiAtom);
	const start = useRef<{ x: number; y: number; timer: number }>();
	const held = useRef(false);
	const dialog = useRef<HTMLDialogElement>(null);
	const stop = () => {
		clearTimeout(start.current?.timer);
		start.current = undefined;
	};
	useEffect(() => stop, []);
	useEffect(() => {
		if (preview) dialog.current?.showModal();
		else dialog.current?.close();
	}, [preview]);
	const hold = (item: Sticker | Emoji) => ({
		onPointerDown: (e: React.PointerEvent) => {
			stop();
			held.current = false;
			if (manage || !e.isPrimary || e.button !== 0) return;
			start.current = {
				x: e.clientX,
				y: e.clientY,
				timer: window.setTimeout(() => {
					held.current = true;
					show(item);
				}, 440),
			};
		},
		onPointerMove: (e: React.PointerEvent) => {
			const v = start.current;
			if (v && Math.hypot(e.clientX - v.x, e.clientY - v.y) > 9) stop();
		},
		onPointerLeave: stop,
		onPointerCancel: stop,
		onPointerUp: stop,
		onContextMenu: (e: React.MouseEvent) => {
			if (!manage) {
				e.preventDefault();
				stop();
				held.current = true;
				show(item);
			}
		},
		onClick: (e: React.MouseEvent) => {
			if (!held.current || !e.detail) onSelect(item.symbol);
			held.current = false;
		},
	});
	const [query, setQuery] = useState("");
	const [limit, setLimit] = useState(pageSize);
	const scroll = useRef<HTMLDivElement>(null);
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.conversation" });
	const { t: profile } = useTranslation(undefined, { keyPrefix: "wechatPage.my.profile" });
	const currentPack = stickerPacks.find(({ id }) => id === packId) ?? stickerPacks[0];
	const search = query.trim();
	const stickers = search
		? allStickers.filter((entry) => matchesStickerSearch(search, entry))
		: currentPack.items;
	const resetPage = () => {
		setLimit(pageSize);
		if (scroll.current) scroll.current.scrollTop = 0;
	};

	const changeMode = (next: "emoji" | "sticker") => {
		setQuery("");
		find(false);
		choose(undefined);
		setMode(next);
		resetPage();
	};
	const swipe = useRef<{ x: number; y: number }>();
	const results =
		search && mode === "emoji"
			? emojiPacks.flatMap((pack) =>
					pack.items.filter((item) =>
						item.label.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
					),
				)
			: [];
	const renderEmoji = (emoji: Emoji) => (
		<button
			key={emoji.symbol}
			type="button"
			className={twMerge(
				"grid h-9 w-full min-w-0 place-items-center rounded bg-transparent [-webkit-tap-highlight-color:transparent] active:bg-black/10",
				manage && savedSymbols.includes(emoji.symbol) && "bg-black/5",
			)}
			aria-label={"label" in emoji ? emoji.label : t("emojiItem", { number: emoji.index })}
			aria-pressed={manage ? savedSymbols.includes(emoji.symbol) : undefined}
			onMouseDown={(event) => event.preventDefault()}
			{...hold(emoji)}
		>
			<EmojiArtwork emoji={emoji} />
		</button>
	);

	const renderSticker = (sticker: Sticker) => (
		<button
			key={sticker.symbol}
			type="button"
			className={twMerge(
				"flex min-w-0 flex-col items-center gap-1 rounded-md px-1 py-2 text-neutral-600 active:bg-black/10",
				manage && savedSymbols.includes(sticker.symbol) && "bg-black/5",
			)}
			aria-label={sticker.label}
			title={sticker.label}
			aria-pressed={manage ? savedSymbols.includes(sticker.symbol) : undefined}
			onMouseDown={(event) => event.preventDefault()}
			{...hold(sticker)}
		>
			<ChatSticker sticker={sticker} small className="pointer-events-none" />
			<span className="w-full truncate text-[11px] leading-4">{sticker.label}</span>
		</button>
	);

	const saved =
		mode === "emoji"
			? resolveSymbols(savedSymbols, resolveEmoji)
			: resolveSymbols(savedSymbols, resolveSticker);
	const recent =
		mode === "emoji"
			? resolveSymbols(recentSymbols, resolveEmoji)
			: resolveSymbols(recentSymbols, resolveSticker);
	const renderSection = (label: string, entries: (Emoji | Sticker)[]) =>
		entries.length > 0 && (
			<section>
				<h3 className="mx-1 my-2 text-gray-600 text-xs">{label}</h3>
				<div className={mode === "emoji" ? "grid grid-cols-8" : "grid grid-cols-4"}>
					{entries.map((entry) => ("pack" in entry ? renderSticker(entry) : renderEmoji(entry)))}
				</div>
			</section>
		);

	return (
		<div className={twMerge("wx-emoji-browser flex min-h-0 flex-col bg-[#ECECEC]", className)}>
			<div className="wx-emoji-tabs flex shrink-0 gap-1 px-3 pb-2">
				{(["emoji", "sticker"] as const).map((tab) => (
					<button
						key={tab}
						type="button"
						aria-pressed={mode === tab && !collection}
						className={twMerge(chipClass, mode === tab && selectedClass)}
						onMouseDown={(event) => event.preventDefault()}
						onClick={() => {
							changeMode(tab);
						}}
					>
						{tab === "emoji" ? (
							<SmileOutlined aria-hidden="true" />
						) : (
							<PictureOutlined aria-hidden="true" />
						)}
						{t(tab === "emoji" ? "emojiTab" : "stickerTab")}
					</button>
				))}
				{!manage && (
					<>
						<button
							type="button"
							onClick={() => {
								choose(collection === "recent" ? undefined : "recent");
								setQuery("");
								find(false);
								resetPage();
							}}
							aria-label={t("recentEmoji")}
							aria-pressed={collection === "recent"}
						>
							<ClockCircleOutlined aria-hidden="true" />
						</button>
						<button
							type="button"
							onClick={() => {
								choose(collection === "saved" ? undefined : "saved");
								setQuery("");
								find(false);
								resetPage();
							}}
							aria-label={profile("savedEmoji")}
							aria-pressed={collection === "saved"}
						>
							<HeartOutlined aria-hidden="true" />
						</button>
						{mode === "emoji" && (
							<button
								type="button"
								aria-label={ui("find")}
								aria-pressed={finding}
								onClick={() => {
									choose(undefined);
									find(!finding);
									setQuery("");
									resetPage();
								}}
							>
								<SearchOutlined aria-hidden="true" />
							</button>
						)}
					</>
				)}
			</div>
			{((mode === "sticker" && !collection) || finding) && (
				<div className="shrink-0 space-y-2 px-3 pb-2">
					<label className="flex h-9 items-center gap-2 rounded-md bg-white px-3 text-neutral-500">
						<SearchOutlined aria-hidden="true" />
						<input
							type="search"
							value={query}
							aria-label={finding ? ui("find") : t("searchStickers")}
							placeholder={finding ? ui("find") : t("searchStickers")}
							className="min-w-0 flex-1 bg-transparent text-neutral-900 text-sm outline-none"
							onChange={(event) => {
								setQuery(event.target.value);
								resetPage();
							}}
						/>
					</label>
					{mode === "sticker" && !search && (
						<nav aria-label={t("stickerTab")} className="flex gap-1 overflow-x-auto pb-1">
							{stickerPacks.map((pack) => (
								<button
									key={pack.id}
									type="button"
									aria-pressed={pack.id === packId}
									className={twMerge(chipClass, pack.id === packId && selectedClass)}
									onMouseDown={(event) => event.preventDefault()}
									onClick={() => {
										setPackId(pack.id);
										resetPage();
									}}
								>
									{pack.label}
								</button>
							))}
						</nav>
					)}
				</div>
			)}
			<div
				ref={scroll}
				className="wx-emoji-grid min-h-0 flex-1 overflow-auto px-3 pb-2"
				onTouchStart={(e) => {
					const touch = e.touches[0];
					swipe.current =
						e.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : undefined;
				}}
				onTouchCancel={() => {
					swipe.current = undefined;
				}}
				onTouchEnd={(e) => {
					const v = swipe.current;
					swipe.current = undefined;
					if (!v || preview || collection || e.touches.length) return;
					const dx = e.changedTouches[0].clientX - v.x;
					if (
						Math.abs(dx) > 65 &&
						Math.abs(dx) > 2 * Math.abs(e.changedTouches[0].clientY - v.y) &&
						dx < 0 === (mode === "emoji")
					)
						changeMode(dx < 0 ? "sticker" : "emoji");
				}}
			>
				{collection ? (
					<>
						{(collection === "recent" ? recent : saved).length ? (
							renderSection(
								collection === "recent" ? t("recentEmoji") : profile("savedEmoji"),
								collection === "recent" ? recent : saved,
							)
						) : (
							<p className="wx-no-emoji">{ui("none")}</p>
						)}
					</>
				) : mode === "emoji" && search ? (
					<>
						{results.length ? (
							renderSection(ui("find"), results)
						) : (
							<p className="wx-no-emoji">{ui("none")}</p>
						)}
					</>
				) : (
					<>
						{!(mode === "sticker" && search) && (
							<>
								{renderSection(profile("savedEmoji"), saved)}
								{!manage && renderSection(t("recentEmoji"), recent)}
							</>
						)}
						{mode === "emoji" ? (
							emojiPacks.map((pack) => (
								<section key={pack.id} aria-label={pack.label}>
									<h3 className="mx-1 my-2 text-gray-600 text-xs">
										{emojiPacks.length === 1 ? t("allEmoji") : pack.label}
									</h3>
									<div className="grid grid-cols-8">{pack.items.map(renderEmoji)}</div>
								</section>
							))
						) : (
							<>
								{stickers.length > 0 ? (
									<div className="grid grid-cols-4">
										{stickers.slice(0, limit).map(renderSticker)}
									</div>
								) : (
									<p role="status" className="p-5 text-center text-neutral-600 text-sm">
										{t("noStickers")}
									</p>
								)}
								{limit < stickers.length && (
									<button
										type="button"
										className="mx-auto my-2 block min-h-9 px-4 text-[#435d80] text-sm"
										onClick={() => setLimit((count) => count + pageSize)}
									>
										{t("moreStickers")}
									</button>
								)}
							</>
						)}
					</>
				)}
			</div>
			{!manage && (
				<dialog
					ref={dialog}
					className="wx-emoji-preview"
					onCancel={(e) => {
						e.stopPropagation();
						show(undefined);
					}}
					onKeyDown={(e) => e.stopPropagation()}
				>
					{preview && (
						<>
							<button
								type="button"
								className="wx-preview-close"
								aria-label={ui("close")}
								onClick={() => show(undefined)}
							>
								<CloseOutlined />
							</button>
							<div>
								{"pack" in preview ? (
									<ChatSticker sticker={preview} />
								) : (
									<EmojiArtwork emoji={preview} preview />
								)}
							</div>
							<p>
								{"label" in preview ? preview.label : t("emojiItem", { number: preview.index })}
							</p>
							<button
								type="button"
								onClick={() => {
									update((old) =>
										old.includes(preview.symbol)
											? old.filter((item) => item !== preview.symbol)
											: [preview.symbol, ...old].slice(0, 24),
									);
									show(undefined);
								}}
							>
								{ui(savedSymbols.includes(preview.symbol) ? "unsave" : "save")}
							</button>
							<button
								type="button"
								onClick={() => {
									onSelect(preview.symbol);
									show(undefined);
								}}
							>
								{"pack" in preview ? t("send") : ui("insert")}
							</button>
						</>
					)}
				</dialog>
			)}
		</div>
	);
}
