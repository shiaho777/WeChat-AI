import { createJSONStorage, atomWithStorage as jotaiAtomWithStorage } from "jotai/utils";
import type { SyncStorage } from "jotai/vanilla/utils/atomWithStorage";
import { worldKey } from "./world";

import { accountKey } from "./identity";

const privateKeys = new Set([
	"pinnedChatsCollapsed",
	"recentChatSearches",
	"chatSearchPreferences",
	"unreadCount",
	"friendsTotalCountDisplayConfig",
	"bottomNavbars",
	"profileQrStyle",
]);

const storage = createJSONStorage();

export const storageEventEmitter = new EventTarget();

export const STORAEG_UPDATE_KEY = "STORAEG_UPDATE";

function atomWithStorage<Value>(key: string, initialValue: Value) {
	return jotaiAtomWithStorage<Value>(
		worldKey(privateKeys.has(key) || key.startsWith("scrollPosition-") ? accountKey(key) : key),
		initialValue,
		{
			...storage,
			setItem: (...params) => {
				storage.setItem(...params);
				storageEventEmitter.dispatchEvent(new CustomEvent(STORAEG_UPDATE_KEY, { detail: params }));
			},
		} as SyncStorage<Value>,
		{ getOnInit: true },
	);
}

export default atomWithStorage;
