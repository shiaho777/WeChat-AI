import { readNotebookRows } from "@/db/messageRepository";
import {
	conversationMessagePath,
	groupChatPath,
	groupMessagePath,
	notebookMessagePath,
} from "@/router/paths";
import { groupOriginal, searchableOriginal } from "@/services/messageFacts";
import { matchesContact, searchMatches } from "@/services/search";
import { readDirectMatches } from "@/stateV2/conversation";
import { activeAccount } from "@/stateV2/identity";
import type { IStateProfile } from "@/stateV2/profile";
import { conversationHistoryContent } from "../conversation/conversationHistoryItems";
import { readGroupEvents, readGroupRooms } from "../group/groupState";

export type Hit = { to: string; title: string; detail: string; actor?: string; at?: number };
export async function searchChats(
	keyword: string,
	people: IStateProfile[],
	notebook: string,
	scope: string,
	limit: number,
) {
	const messages: Hit[] = [];
	const groups: Hit[] = [];
	const searchMessages = scope !== "groups";
	const names = new Map(people.map((p) => [p.id, p]));
	const rooms = await readGroupRooms();
	await Promise.all(
		rooms.map(async (room) => {
			const members = room.memberIds.flatMap((id) => {
				const p = names.get(id);
				return p && matchesContact(p, keyword) ? [p.remark || p.nickname] : [];
			});
			if (members.length || searchMatches(keyword, room.name))
				groups.push({ title: room.name, detail: members.join("、"), to: groupChatPath(room.id) });
			if (!searchMessages) return;
			const from = (room.joinedAfter?.[activeAccount] ?? 0) + 1;
			const matches = await readGroupEvents(room.id, from)
				.reverse()
				.filter((event) =>
					searchMatches(keyword, event.actorName, searchableOriginal(groupOriginal(event))),
				)
				.limit(limit)
				.toArray();
			for (const m of matches)
				messages.push({
					title: room.name,
					detail: `${m.actorName} · ${searchableOriginal(groupOriginal(m))}`,
					to: groupMessagePath(room.id, m.seq),
					at: m.at,
				});
		}),
	);
	if (searchMessages) {
		const friends = people.filter((p) => p.id !== activeAccount);
		for (let start = 0; start < friends.length; start += 6) {
			await Promise.all(
				friends.slice(start, start + 6).map(async (p) => {
					const list = await readDirectMatches(
						p.id,
						(item) => {
							const { text, asset } = conversationHistoryContent(item);
							return searchMatches(keyword, text, asset?.name);
						},
						limit,
					);
					for (const m of list) {
						const { text, asset } = conversationHistoryContent(m);
						messages.push({
							title: p.remark || p.nickname,
							detail: text || asset?.name || "",
							to: conversationMessagePath(p.id, m.id),
							actor: p.id,
							at: m.sendTimestamp,
						});
					}
				}),
			);
		}
		const notes = await readNotebookRows(0, Number.MAX_SAFE_INTEGER)
			.reverse()
			.filter((n) => searchMatches(keyword, n.text, n.attachment?.name))
			.limit(limit)
			.toArray();
		for (const n of notes)
			messages.push({
				title: notebook,
				detail: n.text || n.attachment?.name || "",
				to: notebookMessagePath(`item:${n.id}`, n.at),
				at: n.at,
			});
	}
	return { messages: messages.sort((a, b) => (b.at ?? 0) - (a.at ?? 0)), groups };
}
