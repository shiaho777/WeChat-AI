import { directOriginal, factLabel } from "@/services/messageFacts";
import { messageSticker } from "@/services/chatStickers";
import { EConversationType, type TConversationItem } from "@/stateV2/conversation";
import type { FavoriteAttachment } from "@/stateV2/myLibrary";
import type { Sticker } from "@/wechatComponents/SlateText/stickerCatalog";
import { getSlateText } from "@/wechatComponents/SlateText/utils";

export function conversationHistoryContent(item: TConversationItem): {
	text: string;
	asset?: FavoriteAttachment;
	sticker?: Sticker;
} {
	switch (item.type) {
		case EConversationType.text: {
			const sticker = messageSticker(item.textContent);
			return { text: getSlateText(item.textContent) || sticker?.label || "", asset: item.favoriteAttachment, sticker };
		}
		case EConversationType.voice:
			return { text: item.stt || `${item.duration}″`, asset: item.audioInfo ? { source: item.audioInfo, mime: "audio/*" } : undefined };
		case EConversationType.centerText:
			return { text: item.simpleContent };
		case EConversationType.personalCard:
			return { text: item.nickname };
		case EConversationType.image:
			return { text: "", asset: { source: item.imageInfo, mime: "image/*" } };
		case EConversationType.video:
			return { text: "", asset: { source: item.videoInfo, mime: /^(?:data:image\/)|\.(?:png|jpe?g|gif|webp)(?:[?#]|$)/i.test(item.videoInfo) ? "image/*" : "video/*" } };
		case EConversationType.transfer:
		case EConversationType.redPacket:
		case EConversationType.redPacketAcceptedReply: {
			const original = directOriginal(item);
			return { text: [factLabel(original?.fact), original?.text].filter(Boolean).join("\n") };
		}
		default:
			return { text: "" };
	}
}
