import { messageSticker } from "@/services/chatStickers";
import ChatSticker from "@/wechatComponents/Chat/ChatSticker";
import SlateText from "@/wechatComponents/SlateText";
import { hasMessageContent } from "@/wechatComponents/SlateText/utils";
import { useTranslation } from "react-i18next";
import { twMerge } from "tailwind-merge";
import type { GroupEvent } from "./groupState";

export default function GroupMessageText({
	event,
	compact = false,
}: { event: Pick<GroupEvent, "text" | "textContent" | "attachment" | "card">; compact?: boolean }) {
	const { t } = useTranslation();
	const className = twMerge(
		"whitespace-pre-wrap break-words",
		compact && "min-w-0 flex-1 truncate",
	);
	if (event.card)
		return (
			<p className={className}>
				{[
					t(`messageFacts.${event.card.kind}`),
					event.card.kind === "personalCard" ? event.card.nickname : event.text,
				]
					.filter(Boolean)
					.join(" · ")}
			</p>
		);
	if (!compact && !event.text && (!event.textContent || !hasMessageContent(event.textContent)))
		return null;
	const sticker = messageSticker(event.textContent);
	if (sticker)
		return compact ? (
			<p className={className}>{sticker.label}</p>
		) : (
			<ChatSticker sticker={sticker} />
		);
	return event.textContent ? (
		<SlateText
			content={event.textContent}
			classNames={{
				base: className,
				textClassName: compact ? "inline" : undefined,
				emojiClassName: compact ? "align-middle" : undefined,
			}}
		/>
	) : (
		<p className={className}>{event.text || (compact ? event.attachment?.name : undefined)}</p>
	);
}
