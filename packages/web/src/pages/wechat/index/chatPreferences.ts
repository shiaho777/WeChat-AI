import { appDB } from "@/db/appDatabase";
import atomWithStorage from "@/stateV2/atomWithStorage";
import atomWithDatabase, {
	flushDatabaseWrites,
	publishDurableSnapshot,
} from "@/stateV2/databaseAtom";
import { type IDialogueItem, dialogueListKey, initialDialogues } from "@/stateV2/dialogueList";
import { accountKey, activeAccount } from "@/stateV2/identity";
import { nanoid } from "nanoid";

export {
	addFriendPath,
	conversationHistoryPath,
	conversationMessagePath,
	conversationPath,
	notebookConversationId,
	notebookHistoryPath,
	notebookMessagePath,
	notebookPath,
	searchPath,
} from "@/router/paths";
export { normalizeSearch as normalizeChatSearch } from "@/services/search";

const pinsKey = accountKey("additionalChatPins");
export const chatPinsAtom = atomWithDatabase<string[]>(pinsKey, []);
export async function setChatPin(key: string, enabled: boolean) {
	const pins = await appDB.transaction("rw", appDB.state, async () => {
		const stored = await appDB.state.get(pinsKey);
		const current = (stored?.value as string[] | undefined) ?? [];
		const next = enabled ? [...new Set([...current, key])] : current.filter((id) => id !== key);
		await appDB.state.put({ key: pinsKey, value: next });
		return next;
	});
	publishDurableSnapshot(pinsKey, pins);
}
export async function setDirectPreference(
	friendId: string,
	field: "isMuted" | "isPinned",
	checked: boolean,
) {
	await flushDatabaseWrites();
	const next = await appDB.transaction("rw", appDB.state, async () => {
		const row = await appDB.state.get(dialogueListKey);
		const current = (row?.value as IDialogueItem[] | undefined) ?? initialDialogues(activeAccount);
		const exists = current.some((item) => item.friendId === friendId);
		const items = exists
			? current.map((item) => (item.friendId === friendId ? { ...item, [field]: checked } : item))
			: [
					{ id: nanoid(), friendId, lastMessage: "", lastMessageTime: "", [field]: checked },
					...current,
				];
		await appDB.state.put({ key: dialogueListKey, value: items });
		return items;
	});
	publishDurableSnapshot(dialogueListKey, next);
}

export const pinnedChatsCollapsedAtom = atomWithStorage(accountKey("pinnedChatsCollapsed"), false);

export const recentSearchesAtom = atomWithStorage<string[]>(accountKey("recentChatSearches"), []);
export const searchPreferencesAtom = atomWithStorage(accountKey("chatSearchPreferences"), {
	keepHistory: true,
});
