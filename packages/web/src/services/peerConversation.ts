import { appDB, messageKey } from "@/db/appDatabase";
import {
	directMessageRows,
	directThread,
	messagesFor,
	orientDirectMessage,
	visibleDirect,
} from "@/db/messageRepository";
import i18n from "@/i18n";
import { EConversationType, type TConversationItem } from "@/stateV2/conversation/typing";
import { type IDialogueItem, initialDialogues, withDialogueMessage } from "@/stateV2/dialogueList";
import { accountKey, activeAccount, directMarker, primaryAccount } from "@/stateV2/identity";
import { memoryRules } from "@/stateV2/memoryLayers";
import { getProfileValueSnapshot } from "@/stateV2/profile";
import { characterVoiceContent } from "@/stateV2/speechModel";
import { worldNow } from "@/stateV2/world";
import { plainChatContent } from "./chatStickers";
import { directOriginal } from "./messageFacts";

export type PeerExchange = {
	sender: string;
	recipient: string;
	text: string;
	reply?: string;
	tail: string | null;
};

export async function peerHistory(sender: string, recipient: string) {
	const rows = await messagesFor(directThread(recipient, sender))
		.reverse()
		.filter((row) => row.kind === "direct" && visibleDirect(row.message, sender))
		.limit(12)
		.toArray();
	return rows
		.reverse()
		.flatMap((row) =>
			row.kind === "direct" ? [orientDirectMessage(recipient, row.message, sender)] : [],
		);
}

export async function peerSnapshot(
	sender: string,
	recipient: string,
	anchors: string[],
	originalsOnly = false,
) {
	const since =
		getProfileValueSnapshot(sender)?.roleplay?.scenePeers?.[recipient]?.since ??
		Number.NEGATIVE_INFINITY;
	const thread = directThread(recipient, sender);
	const recent = await messagesFor(thread).reverse().limit(16).toArray();
	const ids = new Set(recent.map((m) => m.id));
	const older = await appDB.messages.bulkGet(
		anchors.filter((id) => !ids.has(id)).map((id) => messageKey(thread, id)),
	);
	const rows = [...older, ...recent.slice().reverse()].flatMap((r) =>
		r?.kind === "direct" && visibleDirect(r.message, sender) && visibleDirect(r.message, recipient)
			? [r]
			: [],
	);
	const [blocked, rules, otherRules] = await Promise.all([
		appDB.ignored.bulkGet(
			rows.flatMap((r) =>
				[accountKey(sender, recipient), accountKey(recipient, sender)].map(
					(key): [string, string] => [key, `direct:${r.id}`],
				),
			),
		),
		memoryRules(recipient, sender),
		memoryRules(sender, recipient),
	]);
	const lines = rows.flatMap((row, i) => {
		const m = orientDirectMessage(recipient, row.message, sender);
		const edit = rules[`direct:${m.id}`]?.at(-1);
		const otherEdit = otherRules[`direct:${m.id}`]?.at(-1);
		const original = directOriginal(m)?.text;
		if (
			(m.sendTimestamp ?? 0) < since ||
			!original ||
			blocked[2 * i] ||
			blocked[2 * i + 1] ||
			otherEdit?.mergedInto ||
			otherEdit?.correction?.trim() ||
			(otherEdit?.expires && otherEdit.expires <= worldNow()) ||
			(originalsOnly && edit?.correction.trim()) ||
			edit?.mergedInto ||
			(edit?.expires && edit.expires <= worldNow()) ||
			(m.sendTimestamp ?? 0) > worldNow()
		)
			return [];
		const text = edit?.correction.trim() || original;
		return text
			? [
					{
						id: m.id,
						actor: m.role === "mine" ? sender : recipient,
						text: text.slice(0, 500),
						at: m.sendTimestamp ?? 0,
					},
				]
			: [];
	});
	return { tail: recent[0]?.id ?? null, lines };
}

export async function savePeerExchange(
	exchange: PeerExchange,
	turnId: string,
	now: number,
	card?: TConversationItem,
) {
	const { sender, recipient, text, reply, tail } = exchange;
	if (
		sender === recipient ||
		[sender, recipient].some(
			(id) =>
				id === activeAccount ||
				id === primaryAccount ||
				!getProfileValueSnapshot(id)?.roleplay?.enabled,
		)
	)
		return false;
	const thread = directThread(recipient, sender);
	const last = await messagesFor(thread).last();
	if ((last?.id ?? null) !== tail) return false;
	const first = {
		...(characterVoiceContent(sender, text) ?? {
			type: EConversationType.text,
			textContent: plainChatContent(text),
		}),
		id: `peer:${turnId}`,
		role: "mine",
		sendTimestamp: now,
	} satisfies TConversationItem;
	const messages: TConversationItem[] = [first];
	if (reply)
		messages.push({
			...(characterVoiceContent(recipient, reply) ?? {
				type: EConversationType.text,
				textContent: plainChatContent(reply),
			}),
			sendTimestamp: now,
			id: `${first.id}:reply`,
			role: "friend",
		});
	if (card) messages.push(card);
	const rows = directMessageRows(recipient, messages, sender);
	await appDB.messages.bulkAdd(
		rows.map((row, i) => ({ ...row, position: (last?.position ?? -1) + 1 + i })),
	);
	await appDB.state.put({ key: directMarker(recipient, sender), value: true });
	for (const [owner, peer] of [
		[sender, recipient],
		[recipient, sender],
	]) {
		const key = accountKey("dialogueList", owner);
		const record = await appDB.state.get(key);
		let list = withDialogueMessage(
			(record?.value as IDialogueItem[] | undefined) ?? initialDialogues(owner),
			peer,
			card
				? i18n.t(`wechatPage.messageActions.${card.type}`)
				: first.type === EConversationType.voice
					? i18n.t("speech.inboxPreview")
					: text,
			now,
			owner === recipient,
		);
		if (reply)
			list = withDialogueMessage(
				list,
				peer,
				messages[1].type === EConversationType.voice ? i18n.t("speech.inboxPreview") : reply,
				now,
				owner === sender,
			);
		await appDB.state.put({ key, value: list });
	}
	return true;
}
