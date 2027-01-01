import i18n from "@/i18n";
import type { GroupEvent } from "@/pages/wechat/group/groupState";
import { EConversationType, type TConversationItem } from "@/stateV2/conversation/typing";
import type { IStateFeed } from "@/stateV2/moments/typing";
import { getSlateOriginal } from "@/wechatComponents/SlateText/utils";
import type { MessageFact, RoleplayOriginal } from "../../../shared/roleplayContext";
import { chatFileKind } from "./chatAttachments";
import { stickerHistory } from "./chatStickers";

export function momentOriginal(content: IStateFeed["content"]): RoleplayOriginal {
	const original = getSlateOriginal(content.text ?? []);
	if (content.type === "textWithImages" && content.imagesInfo.length)
		return { ...original, fact: { kind: "image", count: content.imagesInfo.length } };
	if (content.type === "video") return { ...original, fact: { kind: "video" } };
	return original;
}

export function groupOriginal(event: GroupEvent): RoleplayOriginal {
	const original = event.textContent ? getSlateOriginal(event.textContent) : { text: event.text };
	if (event.speech) return { ...original, fact: { kind: "voice", duration: event.speech.seconds } };
	const card = event.card;
	if (card?.kind === "personalCard")
		return { ...original, fact: { kind: card.kind, name: card.nickname } };
	if (card?.kind === "redPacket")
		return {
			...original,
			fact: {
				kind: card.kind,
				amount: (card.cents / 100).toFixed(2),
				count: card.shares,
				state:
					card.refunded !== undefined
						? "expired"
						: card.claims.length === card.shares
							? "accepted"
							: "awaiting",
			},
		};
	const file = event.attachment;
	return {
		...original,
		sticker: stickerHistory(event.textContent),
		fact: file ? { kind: chatFileKind(file) ?? "file", name: file.name } : undefined,
	};
}

function originalOf(item: TConversationItem): RoleplayOriginal | undefined {
	switch (item.type) {
		case EConversationType.text: {
			const original = getSlateOriginal(item.textContent);
			const file = item.favoriteAttachment;
			if (!original.text.trim() && !original.emoji?.length && !file) return;
			return {
				...original,
				sticker: stickerHistory(item.textContent),
				fact: file
					? {
							kind: chatFileKind({ name: file.name ?? "", type: file.mime ?? "" }) ?? "file",
							name: file.name,
						}
					: undefined,
			};
		}
		case EConversationType.image:
		case EConversationType.video:
			return { text: "", fact: { kind: item.type } };
		case EConversationType.voice:
			return {
				text: item.stt ?? "",
				fact: { kind: "voice", duration: item.duration || undefined },
			};
		case EConversationType.personalCard:
			return { text: "", fact: { kind: "personalCard", name: item.nickname } };
		case EConversationType.transfer:
		case EConversationType.redPacket: {
			const receipt = item.type === EConversationType.transfer && item.role !== item.originalSender;
			const parent = receipt && /^(?:rejected|accepted):(.+)$/.exec(item.id)?.[1];
			return {
				text: item.note ?? "",
				fact: {
					kind: item.type,
					amount: item.amount,
					state:
						item.type === EConversationType.transfer ? item.transferStatus : item.redPacketStatus,
					receiptFor: parent || undefined,
				},
			};
		}
		case EConversationType.redPacketAcceptedReply:
			return {
				text: "",
				fact: { kind: "redPacket", state: "accepted", receiptFor: item.redPacketId },
			};
	}
}

export const legacyGreeting = (item: TConversationItem) => item.id.startsWith("greeting:");

export function directOriginal(item: TConversationItem): RoleplayOriginal | undefined {
	if (legacyGreeting(item)) return;
	const original = originalOf(item);
	return original?.fact ? { ...original, messageId: item.id } : original;
}

export function lastDirectTurn(history: TConversationItem[]) {
	for (let i = history.length - 1; i >= 0; i--) {
		if (directOriginal(history[i])) return history[i];
	}
}

export function factLabel(fact?: MessageFact, lng = i18n.resolvedLanguage) {
	if (!fact) return "";
	return [
		i18n.t(`messageFacts.${fact.kind}`, { lng }),
		fact.count && String(fact.count),
		fact.name,
		fact.amount && `¥${fact.amount}`,
		fact.duration !== undefined && i18n.t("messageFacts.seconds", { count: fact.duration, lng }),
		fact.receiptFor && i18n.t("messageFacts.receipt", { lng }),
		fact.state && i18n.t(`messageFacts.${fact.state}`, { lng }),
	]
		.filter(Boolean)
		.join(" · ");
}

export function searchableOriginal(original: RoleplayOriginal) {
	return [
		original.text,
		original.sticker?.label,
		factLabel(original.fact),
		factLabel(original.fact, "zh-CN"),
	]
		.filter(Boolean)
		.join("\n");
}
