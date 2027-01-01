import { dequal } from "dequal/lite";
import type { SetStateAction } from "jotai";
import { focusAtom } from "jotai-optics";
import { atomFamily } from "jotai/utils";
import atomWithDatabase from "../databaseAtom";
import type { IStateProfile } from "../profile";
import { mainStore } from "../store";
import { MOCK_INIT_CONVERSATION_LIST } from "./consts";
import type { TConversationItem } from "./typing";

export type TStateConversationList = TConversationItem[];

import { directMarker, directPair } from "../identity";
import { visibleDirect, orientDirectMessage } from "@/db/messageRepository";

const demoConversationIds = new Set(["1", "2", "4"]);

export const demoHistory = (id: string) =>
	demoConversationIds.has(directPair(id).id)
		? MOCK_INIT_CONVERSATION_LIST.map((message) => orientDirectMessage(id, message))
		: [];

export const conversationListAtom = atomFamily((id: IStateProfile["id"]) => {
	return atomWithDatabase<TStateConversationList>(`conversationList-${id}`, demoHistory(id));
});

export const getConversationListValueSnapshot = (id: IStateProfile["id"]) =>
	mainStore.get(conversationListAtom(id));

export const readConversationList = (id: IStateProfile["id"]) =>
	appDB.transaction("r", appDB.messages, appDB.state, async () => {
		const rows = await readDirectRows(id);
		if (rows.length || (await appDB.state.get(directMarker(id))))
			return rows.map(({ message }) => message).filter((m) => visibleDirect(m));
		return demoHistory(id);
	});
export async function readDirectTail(id: string, limit: number) {
	return (await readDirectWindow(id, limit)).items;
}

export function readDirectContext(
	id: string,
	cost: (message: TConversationItem) => number,
	budget?: number,
) {
	return appDB.transaction("r", appDB.messages, appDB.state, async () => {
		const thread = directThread(id);
		const result: TConversationItem[] = [];
		let remaining = budget;
		let end = Number.MAX_SAFE_INTEGER;
		while (end >= 0) {
			const rows = await messagesFor(thread, 0, end).reverse().limit(128).toArray();
			if (!rows.length) {
				if (end === Number.MAX_SAFE_INTEGER && !(await appDB.state.get(directMarker(id))))
					return demoHistory(id)
						.reverse()
						.filter(cost)
						.slice(0, budget ? undefined : 20)
						.reverse();
				break;
			}
			for (const row of rows) {
				if (row.kind !== "direct" || !visibleDirect(row.message)) continue;
				const item = orientDirectMessage(id, row.message);
				const size = cost(item);
				if (!size) continue;
				result.push(item);
				if (remaining !== undefined) remaining -= size;
				if (remaining === undefined ? result.length >= 20 : remaining <= 0) return result.reverse();
			}
			if (rows.length < 128) break;
			end = rows[rows.length - 1].position - 1;
		}
		return result.reverse();
	});
}

export function readDirectMatches(
	id: string,
	matches: (message: TConversationItem) => boolean,
	limit: number,
) {
	return appDB.transaction("r", appDB.messages, appDB.state, async () => {
		const rows = messagesFor(directThread(id));
		if ((await rows.clone().first()) || (await appDB.state.get(directMarker(id)))) {
			const selected = await rows
				.reverse()
				.filter(
					(row) =>
						row.kind === "direct" &&
						visibleDirect(row.message) &&
						matches(orientDirectMessage(id, row.message)),
				)
				.limit(limit)
				.toArray();
			return selected.flatMap((row) =>
				row.kind === "direct" ? [orientDirectMessage(id, row.message)] : [],
			);
		}
		return demoHistory(id).reverse().filter(matches).slice(0, limit);
	});
}

export async function readDirectMessagesById(id: string, ids: string[], chronological=false) {
	if (!ids.length) return [];
	const thread = directThread(id);
	return appDB.transaction("r", appDB.messages, appDB.state, async () => {
		const rows = await appDB.messages.bulkGet(ids.map((key) => messageKey(thread, key)));
		if(chronological) rows.sort((a,b)=>(a?.position??0)-(b?.position??0));
		const messages = rows.flatMap((row) =>
			row?.kind === "direct" && visibleDirect(row.message)
				? [orientDirectMessage(id, row.message)]
				: [],
		);
		if (
			messages.length ||
			(await appDB.state.get(directMarker(id))) ||
			(await messagesFor(thread).first())
		)
			return messages;
		return demoHistory(id).filter((item) => ids.includes(item.id));
	});
}

export async function readDirectMessage(id: string, messageId: string) {
	const thread = directThread(id);
	return appDB.transaction("r", appDB.messages, appDB.state, async () => {
		const row = await appDB.messages
			.where("[kind+id]")
			.equals(["direct", messageId])
			.filter((entry) => entry.thread === threadKey(thread))
			.first();
		if (row?.kind === "direct")
			return visibleDirect(row.message) ? orientDirectMessage(id, row.message) : undefined;
		if ((await messagesFor(thread).first()) || (await appDB.state.get(directMarker(id)))) return;
		return demoHistory(id).find(({ id }) => id === messageId);
	});
}

export function readDirectWindow(id: string, limit: number, target?: string | null) {
	return appDB.transaction("r", appDB.messages, appDB.state, async () => {
		const thread = directThread(id);
		const rows = messagesFor(thread);
		if ((await rows.clone().first()) || (await appDB.state.get(directMarker(id)))) {
			const focused =
				target &&
				(await appDB.messages
					.where("[kind+id]")
					.equals(["direct", target])
					.filter(
						(row) =>
							row.thread === threadKey(thread) &&
							row.kind === "direct" &&
							visibleDirect(row.message),
					)
					.first());
			const range = focused ? messagesFor(thread, 0, focused.position + 25) : rows;
			const page = await range
				.reverse()
				.filter((row) => row.kind === "direct" && visibleDirect(row.message))
				.limit(limit + 1)
				.toArray();
			return {
				items: page
					.slice(0, limit)
					.reverse()
					.flatMap((row) => (row.kind === "direct" ? [orientDirectMessage(id, row.message)] : [])),
				more: page.length > limit,
				found: !!focused,
			};
		}
		const items = demoHistory(id);
		const index = target ? items.findIndex(({ id }) => id === target) : -1;
		const end = index < 0 ? items.length : Math.min(items.length, index + 26);
		return {
			items: items.slice(Math.max(0, end - limit), end),
			more: end > limit,
			found: index >= 0,
		};
	});
}

export const setConversationListValue = (
	id: IStateProfile["id"],
	params: SetStateAction<TStateConversationList>,
) => mainStore.set(conversationListAtom(id), params);

export const conversationItemReferenceAtom = atomFamily(
	(params: { friendId: IStateProfile["id"]; conversationId: TConversationItem["id"] }) =>
		focusAtom(conversationListAtom(params.friendId), (optic) =>
			optic.find((v) => v.id === params.conversationId),
		),
	dequal,
);
import { appDB, messageKey, threadKey } from "@/db/appDatabase";
import { directThread, messagesFor, readDirectRows } from "@/db/messageRepository";
