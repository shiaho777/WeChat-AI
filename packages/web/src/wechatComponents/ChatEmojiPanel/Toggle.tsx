import KeyboardOutlinedSVG from "@/assets/keyboard-outlined.svg?react";
import StickerOutlinedSVG from "@/assets/sticker-outlined.svg?react";
import { useTranslation } from "react-i18next";

export default function ChatEmojiToggle({
	open,
	onToggle,
}: { open: boolean; onToggle: () => void }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.conversation" });
	return (
		<button
			type="button"
			className="grid size-10 flex-none place-items-center rounded-md bg-transparent text-black"
			aria-label={t(open ? "keyboard" : "emoji")}
			aria-expanded={open}
			onClick={onToggle}
		>
			{open ? (
				<KeyboardOutlinedSVG fill="currentColor" className="size-7" aria-hidden="true" />
			) : (
				<StickerOutlinedSVG fill="currentColor" className="size-7" aria-hidden="true" />
			)}
		</button>
	);
}
