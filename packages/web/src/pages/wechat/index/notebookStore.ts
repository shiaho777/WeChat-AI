import { type AssetReference, appDB, messageKey, notebookThread } from "@/db/appDatabase";
import {
	assetReference,
	notebookMessageRow,
	readAttachment,
	readNotebookRows,
	storeAttachment,
} from "@/db/messageRepository";
import { chatFileLimit } from "@/services/chatAttachments";
import { markNotebookRead } from "@/stateV2/notebookUnread";
import { worldNow } from "@/stateV2/world";
import { nanoid } from "nanoid";
import type { Descendant } from "slate";

export type NotebookItem = {
	id: string;
	at: number;
	text: string;
	file?: File;
	asset?: AssetReference;
	senderId?: string;
	recipientId?: string;
	content?: Descendant[];
};

export const notebookTextLimit = 2000;

export async function readNotebookItems(
	limit: number,
	from: number,
	to: number,
	matches: (item: NotebookItem) => boolean,
) {
	return appDB.transaction("r", appDB.messages, appDB.assets, async () => {
		const query = readNotebookRows(from, to).reverse();
		const result: NotebookItem[] = [];
		for (let offset = 0; result.length < limit; offset += 50) {
			const rows = await query.clone().offset(offset).limit(50).toArray();
			for (const { id, at, text, content, attachment, senderId, recipientId } of rows) {
				const item = {
					id,
					at,
					text,
					content,
					asset: attachment,
					senderId,
					recipientId,
					file: await readAttachment(attachment),
				};
				if (matches(item)) result.push(item);
				if (result.length >= limit) break;
			}
			if (rows.length < 50) break;
		}
		return result;
	});
}

export async function saveNotebookItem(
	input: string,
	file?: File,
	content?: Descendant[],
	id = nanoid(),
) {
	if (file && file.size > chatFileLimit) return false;
	const attachment = file && (await assetReference(file));
	return appendNotebookItem(input, id, content, attachment, file);
}

export async function appendNotebookItem(
	text: string,
	id: string,
	content?: Descendant[],
	attachment?: AssetReference,
	file?: File,
) {
	if (
		(!text.trim() && !attachment && !content) ||
		text.length > notebookTextLimit ||
		(file?.size ?? 0) > chatFileLimit
	)
		return false;
	await appDB.transaction("rw", appDB.messages, appDB.assets, async () => {
		const row = notebookMessageRow({ id, at: worldNow(), text, content, attachment });
		if (await appDB.messages.get(row.key)) return;
		if (file && attachment) await storeAttachment(attachment, file);
		await appDB.messages.add(row);
	});
	return true;
}

export const removeNotebookItem = (id: string) =>
	appDB.transaction("rw", appDB.messages, appDB.state, async () => {
		await appDB.messages.delete(messageKey(notebookThread, id));
		await markNotebookRead(id);
	});
