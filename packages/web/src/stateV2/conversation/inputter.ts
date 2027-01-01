import { accountKey } from "@/stateV2/identity";
import { SLATE_INITIAL_VALUE } from "@/wechatComponents/SlateText/utils";
import { atom } from "jotai";
import { atomFamily } from "jotai/utils";
import type { Descendant } from "slate";
import atomWithDatabase from "../databaseAtom";
import { mainStore } from "../store";
import type { TConversationRole } from "./typing";

/**
 * 聊天输入框配置
 */

export type TStateConversationInputterConfig = {
	sendRole: TConversationRole;
};

export const inputterConfigAtom = atom<TStateConversationInputterConfig>({
	sendRole: "mine",
});

export const getInputterConfigValueSnapshot = () => mainStore.get(inputterConfigAtom);

export const conversationDraftAtom = atomFamily((conversationId: string) =>
	atomWithDatabase<Descendant[]>(accountKey(`conversationDraft-${conversationId}`), SLATE_INITIAL_VALUE),
);

export const groupDraftAtom = atomFamily((id: string) =>
	atomWithDatabase<Descendant[]>(accountKey(`groupDraft-${id}`), SLATE_INITIAL_VALUE),
);

/**
 * 最近使用的表情
 */

export const recentUsedEmojiAtom = atomWithDatabase<string[]>(accountKey("recentUsedEmoji"), []);

export function rememberRecentEmojis(symbols: string[]) {
	if (symbols.length) {
		mainStore.set(recentUsedEmojiAtom, (previous) =>
			Array.from(new Set([...symbols, ...previous])).slice(0, 8),
		);
	}
}
