import type { IConversationTypeRedPacket, IConversationTypeTransfer } from "@/stateV2/conversation";

export function transferLabel(
	status: IConversationTypeTransfer["transferStatus"],
	outgoing: boolean,
) {
	if (status === "awaiting") return outgoing ? "cardUI.sent" : "cardUI.collect";
	if (status === "accepted" && outgoing) return "cardUI.received";
	return `wechatPage.messageActions.${status}` as const;
}

export function giftLabel(
	status: IConversationTypeRedPacket["redPacketStatus"],
	outgoing: boolean,
) {
	if (status === "expired") return "wechatPage.messageActions.expired";
	if (status === "accepted")
		return outgoing ? "cardUI.opened" : "wechatPage.messageActions.receiptReceived";
}
