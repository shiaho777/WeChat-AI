import { appDB } from "@/db/appDatabase";
import i18n from "@/i18n";
import { EConversationType, fromLastGenerateUpperText } from "@/stateV2/conversation";
import type { TConversationItem } from "@/stateV2/conversation/typing";
import { publishDurableSnapshot } from "@/stateV2/databaseAtom";
import { activeAccount, directMarker } from "@/stateV2/identity";
import { readProfiles } from "@/stateV2/profile";
import { canTalk } from "@/stateV2/profile/access";
import { walletCents, writeWalletEntry } from "@/stateV2/wallet";
import { worldNow } from "@/stateV2/world";
import { editDirectMessages } from "./editDirectMessages";
import { lastDirectTurn } from "./messageFacts";

type PaymentKind = EConversationType.redPacket | EConversationType.transfer;
export type ChatPayment = {
	type: PaymentKind;
	sender: string;
	recipient: string;
	cents: number;
	status: "awaiting" | "accepted" | "rejected";
};
export const paymentKey = (peer: string, message: string, owner = activeAccount) =>
	`chat-payment:${JSON.stringify([directMarker(peer, owner), message])}`;

export async function sendChatPayment(
	peer: string,
	type: PaymentKind,
	amount: string,
	note: string,
	id: string,
) {
	const cents = walletCents(amount);
	if (
		peer === activeAccount ||
		!id ||
		!cents ||
		(type === EConversationType.redPacket && cents > 20000)
	)
		return false;
	if (!(await readProfiles()).some((profile) => profile.id === peer)) return false;
	const key = paymentKey(peer, id);
	let debited: Awaited<ReturnType<typeof writeWalletEntry>>;
	let duplicate = false;
	const saved = await editDirectMessages(
		peer,
		async (items, people) => {
			if (!canTalk(people, peer)) return;
			const existing = (await appDB.state.get(key))?.value as ChatPayment | undefined;
			if (existing) {
				duplicate =
					existing.sender === activeAccount &&
					existing.recipient === peer &&
					existing.cents === cents &&
					existing.type === type;
				return;
			}
			if (items.some((item) => item.id === id)) return;
			const at = worldNow();
			debited = await writeWalletEntry(activeAccount, {
				id: key,
				kind: "pay",
				cents,
				timestamp: at,
				giftPeer: peer,
				chatPayment: { messageId: id, kind: type },
			});
			if (!debited) return;
			await appDB.state.put({
				key,
				value: {
					type,
					sender: activeAccount,
					recipient: peer,
					cents,
					status: "awaiting",
				} satisfies ChatPayment,
			});
			const common = {
				id,
				role: "mine",
				originalSender: "mine",
				walletPayment: true,
				note,
				amount: (cents / 100).toFixed(2),
				sendTimestamp: at,
				upperText: fromLastGenerateUpperText(items),
			} as const;
			return [
				...items,
				type === EConversationType.redPacket
					? { ...common, type, redPacketStatus: "awaiting" }
					: { ...common, type, transferStatus: "awaiting" },
			];
		},
		i18n.t(`wechatPage.messageActions.${type}`),
	);
	if (debited) publishDurableSnapshot(debited.key, debited.value);
	return saved || duplicate;
}

export async function sendChatContact(peer: string, contactId: string, id: string) {
	const profile = (await readProfiles()).find((item) => item.id === contactId);
	if (!profile) return false;
	return editDirectMessages(
		peer,
		async (items, people) =>
			!canTalk(people, peer) || !canTalk(people, contactId) || items.some((item) => item.id === id)
				? undefined
				: [
						...items,
						{
							id,
							type: EConversationType.personalCard,
							contactId,
							nickname: profile.nickname,
							avatarInfo: profile.avatarInfo || "",
							role: "mine",
							sendTimestamp: worldNow(),
							upperText: fromLastGenerateUpperText(items),
						},
					],
		i18n.t("wechatPage.messageActions.contactCard"),
	);
}

export function offeredPayment(message: TConversationItem) {
	if (
		message.role !== "mine" ||
		!("walletPayment" in message) ||
		!message.walletPayment ||
		message.originalSender !== "mine"
	)
		return;
	if (message.type === EConversationType.transfer && message.transferStatus === "awaiting")
		return message.type;
	if (message.type === EConversationType.redPacket && message.redPacketStatus === "awaiting")
		return message.type;
}

export function paymentDecision(reply: string, offer?: PaymentKind) {
	const actions = [...reply.matchAll(/\[(收款|退回转账|领取红包)\]/g)];
	const text = reply.replace(/\[(收款|退回转账|领取红包)\]/g, "").trim();
	if (actions.length !== 1) return { text };
	const token = actions[0][1];
	if (offer === EConversationType.transfer && token === "退回转账")
		return { text, status: "rejected" as const };
	if (
		(offer === EConversationType.transfer && token === "收款") ||
		(offer === EConversationType.redPacket && token === "领取红包")
	)
		return { text, status: "accepted" as const };
	return { text };
}

export function settleCharacterPayment(
	contactId: string,
	messageId: string,
	status: "accepted" | "rejected",
	traceId?: string,
) {
	return settlePayment(contactId, messageId, status, "character", traceId);
}

export function acceptChatPaymentExample(contactId: string, messageId: string) {
	return settlePayment(contactId, messageId, "accepted", "editor");
}

export function settleChatPayment(
	contactId: string,
	messageId: string,
	status: "accepted" | "rejected",
) {
	return settlePayment(contactId, messageId, status, "account");
}

async function settlePayment(
	contactId: string,
	messageId: string,
	status: "accepted" | "rejected",
	actor: "account" | "character" | "editor",
	traceId?: string,
) {
	let credited: Awaited<ReturnType<typeof writeWalletEntry>>;
	const saved = await editDirectMessages(
		contactId,
		async (items, people) => {
			const original = items.find(({ id }) => id === messageId);
			if (
				original?.type !== EConversationType.transfer &&
				original?.type !== EConversationType.redPacket
			)
				return;
			const character = actor === "character";
			if (
				character &&
				(!canTalk(people, contactId) ||
					!offeredPayment(original) ||
					lastDirectTurn(items)?.id !== messageId ||
					!people.find((peer) => peer.id === contactId)?.roleplay?.enabled)
			)
				return;
			if (
				actor === "account" &&
				(original.role !== "friend" || original.originalSender !== "friend")
			)
				return;
			const receiver = character ? contactId : activeAccount;
			const sender = character ? activeAccount : contactId;
			return settleWalletCard(items, messageId, status, sender, receiver, worldNow(), (entry) => {
				credited = entry;
			});
		},
		actor === "editor"
			? undefined
			: i18n.t(
					`wechatPage.messageActions.${status === "rejected" ? "receiptReturned" : "receiptReceived"}`,
				),
		actor === "character",
		traceId,
	);
	if (credited) publishDurableSnapshot(credited.key, credited.value);
	return saved;
}

export async function settleWalletCard(
	items: TConversationItem[],
	messageId: string,
	status: "accepted" | "rejected",
	sender: string,
	receiver: string,
	at: number,
	onCredit?: (e: NonNullable<Awaited<ReturnType<typeof writeWalletEntry>>>) => void,
) {
	const original = items.find((i) => i.id === messageId);
	if (
		original?.type !== EConversationType.transfer &&
		original?.type !== EConversationType.redPacket
	)
		return;
	const awaiting =
		original.type === EConversationType.transfer
			? original.transferStatus === "awaiting"
			: original.redPacketStatus === "awaiting";
	if (!awaiting || (original.type === EConversationType.redPacket && status === "rejected")) return;
	const key = paymentKey(receiver, messageId, sender);
	const funding = (await appDB.state.get(key))?.value as ChatPayment | undefined;
	if (funding || original.walletPayment) {
		if (
			!funding ||
			funding.status !== "awaiting" ||
			funding.recipient !== receiver ||
			funding.sender !== sender ||
			funding.type !== original.type ||
			funding.cents !== walletCents(original.amount)
		)
			return;
		const refund = status === "rejected";
		const credited = await writeWalletEntry(refund ? sender : receiver, {
			id: `${key}:${status}`,
			kind: "receive",
			cents: funding.cents,
			timestamp: at,
			giftPeer: refund ? receiver : sender,
			chatPayment: { messageId, kind: funding.type, refund },
		});
		if (!credited) throw new Error("Wallet update failed");
		onCredit?.(credited);
		await appDB.state.put({ key, value: { ...funding, status } });
	}

	const id = `${status}:${messageId}`;
	const upperText = fromLastGenerateUpperText(items, at);
	const next = items.filter((item) => item.id !== id);
	const originalIndex = next.indexOf(original);
	if (original.type === EConversationType.transfer) {
		next[originalIndex] = { ...original, transferStatus: status };
		next.push({
			type: original.type,
			transferStatus: status,
			walletPayment: original.walletPayment,
			originalSender: original.originalSender,
			amount: original.amount,
			role: original.role === "mine" ? "friend" : "mine",
			id,
			sendTimestamp: at,
			upperText,
		});
		return next;
	}
	next[originalIndex] = { ...original, redPacketStatus: "accepted" };
	next.push({
		type: EConversationType.redPacketAcceptedReply,
		role: original.role === "mine" ? "friend" : "mine",
		redPacketId: messageId,
		id,
		sendTimestamp: at,
		upperText,
	});
	return next;
}
