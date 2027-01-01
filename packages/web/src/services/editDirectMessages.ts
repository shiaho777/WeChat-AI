import { appDB } from "@/db/appDatabase";
import { directMessageRows, readDirectRows, replaceDirectRows } from "@/db/messageRepository";
import { conversationMessagePath, conversationPath } from "@/router/paths";
import { type TConversationItem, getConversationListValueSnapshot } from "@/stateV2/conversation";
import { flushDatabaseWrites, publishDurableSnapshot } from "@/stateV2/databaseAtom";
import {
	type IDialogueItem,
	dialogueListKey,
	getDialogueListValueSnapshot,
	initialDialogues,
	withDialogueMessage,
} from "@/stateV2/dialogueList";
import { accountKey, activeAccount, directMarker } from "@/stateV2/identity";
import type { IStateProfile } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";

export async function editDirectMessages(
	contactId: string,
	change: (
		items: TConversationItem[],
		people: IStateProfile[],
	) => TConversationItem[] | undefined | Promise<TConversationItem[] | undefined>,
	preview?: string,
	incoming = false,
	traceId?: string,
) {
	await flushDatabaseWrites();
	const marker = directMarker(contactId);
	const result = await appDB.transaction(
		"rw",
		[appDB.messages, appDB.state, appDB.runs, appDB.assets],
		async () => {
			const people = (await appDB.state.get("allProfiles"))?.value as IStateProfile[] | undefined;
			if (
				people &&
				(!people.some((person) => person.id === contactId) ||
					!people.some((person) => person.id === activeAccount))
			)
				return;
			const rows = await readDirectRows(contactId);
			const items =
				rows.length || (await appDB.state.get(marker))
					? rows.map(({ message }) => message)
					: getConversationListValueSnapshot(contactId);
			const next = await change(items, people ?? []);
			if (!next) return;
			if (rows.some((row, index) => row.id !== next[index]?.id)) {
				await replaceDirectRows(contactId, next);
			} else {
				const changed = directMessageRows(contactId, next).filter(
					(_, index) => !rows[index] || next[index] !== items[index],
				);
				await appDB.messages.bulkPut(changed);
			}
			await appDB.state.put({ key: marker, value: true });
			if (traceId && next.length)
				await appDB.runs.update(traceId, {
					outputHref: conversationMessagePath(contactId, next[next.length - 1].id),
				});
			if (preview === undefined) return { next };
			const now = worldNow();
			const stored = await appDB.state.get(dialogueListKey);
			const list = withDialogueMessage(
				(stored?.value as IDialogueItem[] | undefined) ?? getDialogueListValueSnapshot(),
				contactId,
				preview,
				now,
				incoming &&
					(document.visibilityState !== "visible" ||
						new URLSearchParams(window.location.search).has("message") ||
						window.location.pathname !== conversationPath(contactId)),
			);
			await appDB.state.put({ key: dialogueListKey, value: list });
			if (contactId !== activeAccount) {
				const peerKey = accountKey("dialogueList", contactId);
				const peer = await appDB.state.get(peerKey);
				await appDB.state.put({
					key: peerKey,
					value: withDialogueMessage(
						(peer?.value as IDialogueItem[] | undefined) ?? initialDialogues(contactId),
						activeAccount,
						preview,
						now,
						!incoming,
					),
				});
			}
			return { next, list };
		},
	);
	if (!result) return false;
	publishDurableSnapshot(`conversationList-${contactId}`, result.next);
	if (result.list) publishDurableSnapshot(dialogueListKey, result.list);
	return true;
}
