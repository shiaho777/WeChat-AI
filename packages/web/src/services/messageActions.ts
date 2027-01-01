import { type DirectMessageRow, appDB, messageKey } from "@/db/appDatabase";
import {
	directMessageRows,
	directThread,
	messagesFor,
	orientDirectMessage,
	visibleDirect,
} from "@/db/messageRepository";
import i18n from "@/i18n";
import { conversationHistoryContent } from "@/pages/wechat/conversation/conversationHistoryItems";
import type { GroupEvent } from "@/pages/wechat/group/groupState";
import type { NotebookItem } from "@/pages/wechat/index/notebookStore";
import { notebookMessagePath } from "@/router/paths";
import { conversationMessagePath, groupMessagePath } from "@/router/paths";
import { type AgentMemory, agentMemoryLength } from "@/stateV2/agentMemories";
import { EConversationType, type TConversationItem, demoHistory } from "@/stateV2/conversation";
import { flushDatabaseWrites, publishDurableSnapshot } from "@/stateV2/databaseAtom";
import {
	type IDialogueItem,
	dialogueListKey,
	initialDialogues,
	withDialogueMessage,
} from "@/stateV2/dialogueList";
import { accountKey, activeAccount, directMarker } from "@/stateV2/identity";
import type { FavoriteItem } from "@/stateV2/myLibrary";
import { getProfileValueSnapshot } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import { nanoid } from "nanoid";
import { messageSticker } from "./chatStickers";
import { favoriteKind } from "./favorites";
import { mediaAttachment } from "./media";
import { factLabel, groupOriginal } from "./messageFacts";

export type ChatMessage = TConversationItem | GroupEvent | NotebookItem;
export function snapshot(peer: string, item: ChatMessage): FavoriteItem {
	if (!("seq" in item) && !("role" in item)) {
		const reference = notebookMessagePath(`item:${item.id}`, item.at);
		const attachment = item.asset && mediaAttachment(item.asset);
		const title = i18n.t("wechatPage.inbox.notebook");
		return {
			id: `source:${reference}`,
			reference,
			attachment,
			title,
			detail: item.text || messageSticker(item.content)?.label || attachment?.name || title,
			kind: favoriteKind(attachment),
			savedAt: worldNow(),
		};
	}
	const group = "seq" in item;
	const original = group ? groupOriginal(item) : undefined;
	const content = group ? undefined : conversationHistoryContent(item);
	const attachment = group ? item.attachment && mediaAttachment(item.attachment) : content?.asset;
	const profile = !group && getProfileValueSnapshot(item.role === "mine" ? activeAccount : peer);
	const author = group
		? item.actorName
		: (profile && (profile.remark || profile.nickname)) || i18n.t("wechatPage.group.me");
	const detail = group
		? [factLabel(original?.fact), item.text || messageSticker(item.textContent)?.label]
				.filter(Boolean)
				.join(" ")
		: content?.text ||
			attachment?.name ||
			i18n.t(`wechatPage.my.favoritePage.messages.${item.type}`);
	const reference = group
		? groupMessagePath(peer, item.seq)
		: conversationMessagePath(peer, item.id);
	return {
		id: group ? `source:${reference}` : `chat:${peer}:${item.id}`,
		title: author,
		detail,
		attachment,
		kind: favoriteKind(attachment),
		reference,
		source: author,
		savedAt: worldNow(),
	};
}
export function removable(item: ChatMessage) {
	return (
		"role" in item &&
		item.type !== "transfer" &&
		item.type !== "redPacket" &&
		item.type !== "redPacketAcceptedReply"
	);
}
export function recallable(item: ChatMessage) {
	if (!("role" in item)) return false;
	const at = item.sendTimestamp;
	return (
		removable(item) &&
		!("seq" in item) &&
		item.role === "mine" &&
		item.type !== "centerText" &&
		!!at &&
		at <= worldNow() &&
		worldNow() - at <= 120000
	);
}
export async function removeDirect(peer: string, ids: string[], recall = false) {
	if (!ids.length || new Set(ids).size !== ids.length || (recall && ids.length !== 1)) return false;
	await flushDatabaseWrites();
	const thread = directThread(peer);
	const marker = directMarker(peer);
	const result = await appDB.transaction("rw", appDB.state, appDB.messages, async () => {
		const demo = !(await appDB.state.get(marker)) && !(await messagesFor(thread).first());
		const seed = demo ? directMessageRows(peer, demoHistory(peer)) : [];
		const rows = demo
			? seed.filter((row) => ids.includes(row.id))
			: await appDB.messages.bulkGet(ids.map((id) => messageKey(thread, id)));
		const changes: DirectMessageRow[] = [];
		for (const row of rows) {
			if (row?.kind !== "direct" || !visibleDirect(row.message) || !removable(row.message)) return;
			const item = orientDirectMessage(peer, row.message);
			if (recall && !recallable(item)) return;
			const message: TConversationItem = recall
				? {
						id: nanoid(),
						type: EConversationType.centerText,
						role: row.message.role,
						sendTimestamp: item.sendTimestamp,
						upperText: item.upperText,
						simpleContent: i18n.t("chatTools.recalled"),
						hiddenFor: item.hiddenFor,
					}
				: { ...row.message, hiddenFor: [...(row.message.hiddenFor ?? []), activeAccount] };
			changes.push({ ...row, id: message.id, key: messageKey(thread, message.id), message });
		}
		if (changes.length !== ids.length) return;
		if (seed.length) await appDB.messages.bulkAdd(seed);
		const owners = new Set(recall ? [activeAccount, peer] : [activeAccount]);
		const remaining = new Map<string, number>();
		for (const owner of owners) {
			const other = owner === activeAccount ? peer : activeAccount;
			const list = ((await appDB.state.get(accountKey("dialogueList", owner)))?.value ??
				initialDialogues(owner)) as IDialogueItem[];
			const count = list.find((item) => item.friendId === other)?.unreadMarkNumber ?? 0;
			if (!count) continue;
			const unread = await messagesFor(thread)
				.reverse()
				.filter(
					(row) =>
						row.kind === "direct" &&
						visibleDirect(row.message, owner) &&
						row.message.type !== "centerText" &&
						orientDirectMessage(other, row.message, owner).role === "friend",
				)
				.limit(count)
				.toArray();
			remaining.set(
				owner,
				Math.max(0, count - unread.filter((row) => ids.includes(row.id)).length),
			);
		}
		if (recall) await appDB.messages.delete(messageKey(thread, ids[0]));
		await appDB.messages.bulkPut(changes);
		await appDB.state.put({ key: marker, value: true });
		for (const owner of owners) {
			const other = owner === activeAccount ? peer : activeAccount;
			const key = accountKey("dialogueList", owner);
			const list = ((await appDB.state.get(key))?.value ??
				initialDialogues(owner)) as IDialogueItem[];
			const dialogue = list.find((item) => item.friendId === other);
			if (!dialogue) continue;
			const tail = await messagesFor(thread)
				.reverse()
				.filter((row) => row.kind === "direct" && visibleDirect(row.message, owner))
				.first();
			const last = tail?.kind === "direct" ? tail.message : undefined;
			const preview = last ? snapshot(peer, last).detail : "";
			const next = last?.sendTimestamp
				? withDialogueMessage(list, other, preview, last.sendTimestamp)
				: list;
			const updated = next.map((item) =>
				item.friendId === other
					? {
							...item,
							lastMessage: preview,
							unreadMarkNumber: last ? remaining.get(owner) ?? 0 : 0,
						}
					: item,
			);
			await appDB.state.put({ key, value: updated });
		}
		return (await appDB.state.get(dialogueListKey))?.value ?? true;
	});
	if (!result) return false;
	if (Array.isArray(result)) publishDurableSnapshot(dialogueListKey, result);
	return true;
}

export async function rememberMessage(peer: string, text: string) {
	if (!text.trim() || text.length > agentMemoryLength) return false;
	await flushDatabaseWrites();
	const key = accountKey("agentMemories");
	const memories = await appDB.transaction("rw", appDB.state, async () => {
		const previous = ((await appDB.state.get(key))?.value ?? []) as AgentMemory[];
		const next = [
			{
				id: nanoid(),
				text,
				characterIds: [peer],
				sharedInMoments: false,
				updatedAt: worldNow(),
				revision: 1,
			},
			...previous,
		];
		await appDB.state.put({ key, value: next });
		return next;
	});
	publishDurableSnapshot(key, memories);
	return true;
}

export const pinKey = (kind: string, peer: string) =>
	accountKey(`messagePin/${kind}/${encodeURIComponent(peer)}`);
export async function pinMessage(key: string, id?: string) {
	if (id) await appDB.state.put({ key, value: id });
	else await appDB.state.delete(key);
}
export async function readPin(key: string) {
	return (await appDB.state.get(key))?.value as string | undefined;
}
