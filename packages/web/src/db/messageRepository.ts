import type { GroupEvent } from "@/pages/wechat/group/groupState";
import type { TConversationItem } from "@/stateV2/conversation";
import { getFileMD5 } from "@/utils";
import { activeAccount, directPair } from "@/stateV2/identity";
import type { Collection } from "dexie";
import {
	type AssetReference,
	type DirectMessageRow,
	type GroupMessageRow,
	type NotebookMessageRow,
	type ThreadRef,
	appDB,
	messageKey,
	notebookThread,
	threadKey,
} from "./appDatabase";

const group = (id: string): ThreadRef => ({ kind: "group", id });
export const directThread = (id: string, owner = activeAccount): ThreadRef => ({
	kind: "direct",
	id: directPair(id, owner).id,
});
export const messagesFor = (thread: ThreadRef, first = 0, last = Number.MAX_SAFE_INTEGER) =>
	appDB.messages
		.where("[thread+position]")
		.between([threadKey(thread), first], [threadKey(thread), last], true, true);

export const groupMessages = (id: string, first = 1, last = Number.MAX_SAFE_INTEGER) =>
	messagesFor(group(id), first, last) as Collection<GroupMessageRow, string>;
export const groupMessagesAt = (entries: [string, number][]) =>
	appDB.messages.bulkGet(entries.map(([roomId, seq]) => messageKey(group(roomId), seq))) as Promise<
		(GroupMessageRow | undefined)[]
	>;
export const groupMessageById = (id: string) =>
	appDB.messages.where("[kind+id]").equals(["group", id]).first();
export const groupMessageRow = (event: GroupEvent): GroupMessageRow => ({
	...event,
	kind: "group",
	key: messageKey(group(event.roomId), event.seq),
	thread: threadKey(group(event.roomId)),
	position: event.seq,
});

export const visibleDirect = (item: TConversationItem, owner = activeAccount) =>
	!item.hiddenFor?.includes(owner);

export function orientDirectMessage(
	id: string,
	message: TConversationItem,
	owner = activeAccount,
): TConversationItem {
	if (!directPair(id, owner).reverse) return message;
	const flip = (role: "mine" | "friend") => (role === "mine" ? "friend" : "mine");
	return {
		...message,
		role: flip(message.role),
		...("originalSender" in message && { originalSender: flip(message.originalSender) }),
	};
}

export function directMessageRows(
	id: string,
	messages: TConversationItem[],
	owner = activeAccount,
): DirectMessageRow[] {
	const thread = directThread(id, owner);
	const occurrences = new Map<string, number>();
	return messages.map((message, position) => {
		const occurrence = occurrences.get(message.id) ?? 0;
		occurrences.set(message.id, occurrence + 1);
		return {
			key: messageKey(thread, message.id, occurrence),
			thread: threadKey(thread),
			kind: "direct",
			id: message.id,
			message: orientDirectMessage(id, message, owner),
			position,
			at: message.sendTimestamp,
		};
	});
}

export async function readDirectRows(id: string) {
	const rows = (await messagesFor(directThread(id)).toArray()) as DirectMessageRow[];
	return rows.map((row) => ({ ...row, message: orientDirectMessage(id, row.message) }));
}

export async function replaceDirectRows(id: string, messages: TConversationItem[]) {
	const previous = await readDirectRows(id);
	const next = directMessageRows(id, messages);
	const keys = new Set(next.map(({ key }) => key));
	await appDB.messages.bulkDelete(
		previous.filter(({ key }) => !keys.has(key)).map(({ key }) => key),
	);
	await appDB.messages.bulkPut(next);
}

export const readNotebookRows = (from: number, to: number) =>
	appDB.messages
		.where("[thread+at]")
		.between(
			[threadKey(notebookThread), from],
			[threadKey(notebookThread), to],
			true,
			true,
		) as Collection<NotebookMessageRow, string>;

export const assetReference = async (file: File): Promise<AssetReference> => ({
	id: await getFileMD5(file),
	name: file.name,
	type: file.type,
	lastModified: file.lastModified,
});

export async function storeAttachment(attachment: AssetReference, file: File) {
	if (!(await appDB.assets.get(attachment.id)))
		await appDB.assets.add({ id: attachment.id, file, storedAt: Date.now() });
}

export async function readAttachment(attachment?: AssetReference) {
	if (!attachment) return;
	const row = await appDB.assets.get(attachment.id);
	if (!row) return;
	const { name, type, lastModified } = attachment;
	const file = row.file;
	return file.name === name && file.type === type && file.lastModified === lastModified
		? file
		: new File([file], name, { type, lastModified });
}

export function notebookMessageRow(
	message: Omit<NotebookMessageRow, "key" | "thread" | "kind" | "position">,
	thread: ThreadRef = notebookThread,
): NotebookMessageRow {
	return {
		...message,
		kind: "notebook",
		key: messageKey(thread, message.id),
		thread: threadKey(thread),
		position: message.at,
	};
}
