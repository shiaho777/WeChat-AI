import dayjs from "dayjs";
import { dequal } from "dequal/lite";
import type { SetStateAction } from "jotai";
import { atomEffect } from "jotai-effect";
import { focusAtom } from "jotai-optics";
import { atomFamily } from "jotai/utils";
import { nanoid } from "nanoid";
import type { OpticFor_ } from "optics-ts";
import atomWithDatabase from "./databaseAtom";
import { friendsAtom, type IStateProfile } from "./profile";
import { mainStore } from "./store";
import { getUnreadCountValueSnapshot, unreadCountAtom } from "./unreadCount";

export interface IDialogueItem {
	id: string;
	/** 对话关联的好友 id */
	friendId: IStateProfile["id"];
	/** 最后一条消息，将显示在对话列表中 */
	lastMessage: string;
	/** 最后一条消息时间 */
	lastMessageTime: string;
	lastMessageTimestamp?: number;
	/** 是否置顶 */
	isPinned?: boolean;
	/** 是否静音 */
	isMuted?: boolean;
	/** 是否隐藏未读角标 */
	badgeHide?: boolean;
	/** 未读消息数量 */
	unreadMarkNumber?: number;
	/** 未读消息显示类型，数字或者小红点 */
	unreadDisplayType?: "number" | "dot";
}

export type TStateDialogueList = IDialogueItem[];

export function compareDialogueActivity(a: IDialogueItem, b: IDialogueItem) {
	return (
		Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned)) ||
		(b.lastMessageTimestamp ?? 0) - (a.lastMessageTimestamp ?? 0)
	);
}

import { accountKey, activeAccount, primaryAccount } from "./identity";

const sampleDialogues: TStateDialogueList = [
	{
		id: "1",
		friendId: "1",
		lastMessage: "你好，我是塞尔达",
		lastMessageTime: "12:55",
		isPinned: true,
		unreadMarkNumber: 12,
	},
	{
		id: "3",
		friendId: "4",
		lastMessage: "我是 luigi",
		lastMessageTime: "09:23",
		unreadMarkNumber: 1,
	},
	{
		id: "2",
		friendId: "2",
		lastMessage: "我是星之笨比bot",
		lastMessageTime: "星期四",
		isMuted: true,
	},
];

export function initialDialogues(owner: string) {
	return owner === primaryAccount ? sampleDialogues : sampleDialogues
		.filter(item => item.friendId === owner)
		.map(item => ({ ...item, friendId: primaryAccount, isPinned: false, unreadMarkNumber: 0 }));
}
export const dialogueListKey = accountKey("dialogueList");
export const dialogueListAtom = atomWithDatabase(dialogueListKey, initialDialogues(activeAccount));

export const dialogueListEffect = atomEffect((get, set) => {
	const dialogueList = get(dialogueListAtom);
	const { calcuateType } = getUnreadCountValueSnapshot();
	if (calcuateType === "auto") {
		const visible = new Set(get(friendsAtom).map(p => p.id));
		const count = dialogueList.reduce((acc, dialogue) => {
			if (
				visible.has(dialogue.friendId) && !dialogue.badgeHide && !dialogue.isMuted &&
				dialogue.unreadDisplayType !== "dot" &&
				typeof dialogue.unreadMarkNumber === "number"
			) {
				return acc + dialogue.unreadMarkNumber;
			}
			return acc;
		}, 0);
		set(unreadCountAtom, (v) => ({ ...v, count }));
	}
});

export const getDialogueListValueSnapshot = () => mainStore.get(dialogueListAtom);
export const setDialogueListValue = (args: SetStateAction<TStateDialogueList>) =>
	mainStore.set(dialogueListAtom, args);

export const hasUnreadMessage = (item: IDialogueItem) =>
	(item.unreadMarkNumber ?? 0) > 0 ||
	(item.unreadDisplayType === "dot" && item.unreadMarkNumber == null);

export function markDialogueUnread(friendId: string) {
	setDialogueListValue((items) =>
		items.map((item) =>
			item.friendId === friendId
				? { ...item, unreadMarkNumber: Math.max(1, item.unreadMarkNumber ?? 0), badgeHide: false }
				: item,
		),
	);
}

export function markDialogueRead(friendId: string) {
	const hasUnread = (item: IDialogueItem) => item.friendId === friendId && hasUnreadMessage(item);
	if (!getDialogueListValueSnapshot().some(hasUnread)) return;
	setDialogueListValue((previous) =>
		previous.map((item) => (hasUnread(item) ? { ...item, unreadMarkNumber: 0 } : item)),
	);
}

export function withDialogueMessage(
	previous: IDialogueItem[], friendId: string, lastMessage: string, timestamp: number, unread = false,
) {
	const preview = {
		lastMessage,
		lastMessageTime: dayjs(timestamp).format("HH:mm"),
		lastMessageTimestamp: timestamp,
	};
	if (previous.some((item) => item.friendId === friendId)) {
		return previous.map((item) => item.friendId === friendId ? {
			...item,
			...preview,
			unreadMarkNumber: unread ? (item.unreadMarkNumber ?? 0) + 1 : item.unreadMarkNumber,
		} : item);
	}
	const firstUnpinned = previous.findIndex((item) => !item.isPinned);
	const index = firstUnpinned < 0 ? previous.length : firstUnpinned;
	const entry = { id: nanoid(5), friendId, ...preview, unreadMarkNumber: unread ? 1 : 0 };
	return [...previous.slice(0, index), entry, ...previous.slice(index)];
}

export function recordDialogueMessage(friendId: string, lastMessage: string, timestamp: number, unread = false) {
	setDialogueListValue((previous) => withDialogueMessage(previous, friendId, lastMessage, timestamp, unread));
}

export const dialogueItemAtom = atomFamily(
	(id: IDialogueItem["id"]) =>
		focusAtom(dialogueListAtom, (optic: OpticFor_<TStateDialogueList>) =>
			optic.find((v) => v.id === id),
		),
	dequal,
);
