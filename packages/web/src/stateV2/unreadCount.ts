import { notebookUnreadAtom } from "./notebookUnread";
import { accountKey } from "@/stateV2/identity";
import { atom } from "jotai";
import { atomEffect } from "jotai-effect";
import atomWithStorage from "./atomWithStorage";
import { bottomNavbarsAtom } from "./bottomNavbars";
import { mainStore } from "./store";

export type TStateUnreadCount = {
	count: number;
	calcuateType: "static" | "auto";
};

export const unreadCountAtom = atomWithStorage<TStateUnreadCount>(accountKey("unreadCount"), {
	count: 0,
	calcuateType: "auto",
});

export const getUnreadCountValueSnapshot = () => mainStore.get(unreadCountAtom);
export const groupUnreadCountAtom = atom(0);
export const visibleUnreadCountAtom = atom((get) => {
	const { count, calcuateType } = get(unreadCountAtom);
	return (
		count +
		(calcuateType === "auto"
			? get(groupUnreadCountAtom) + Object.keys(get(notebookUnreadAtom)).length
			: 0)
	);
});

export const unreadCountEffect = atomEffect((get, set) => {
	const count = get(visibleUnreadCountAtom);
	set(bottomNavbarsAtom, (pv) => ({
		...pv,
		WECHAT: {
			...pv.WECHAT,
			badgeNumber: count,
		},
	}));
});
