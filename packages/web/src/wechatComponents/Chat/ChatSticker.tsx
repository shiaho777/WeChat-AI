import type { Sticker } from "@/wechatComponents/SlateText/stickerCatalog";
import { twMerge } from "tailwind-merge";

export default function ChatSticker({
	sticker,
	small = false,
	className,
}: { sticker: Sticker; small?: boolean; className?: string }) {
	return (
		<img
			src={sticker.src}
			alt={sticker.label}
			draggable={false}
			loading="lazy"
			decoding="async"
			width={small ? 52 : 136}
			height={small ? 52 : 136}
			className={twMerge(
				"block max-w-full object-contain",
				small ? "size-[52px]" : "size-[136px]",
				className,
			)}
		/>
	);
}
