import { appDB } from "@/db/appDatabase";
import { momentPath } from "@/router/paths";
import type { IFeedComment } from "./typing";
import { atom } from "jotai";
import atomWithDatabase, { publishDurableSnapshot } from "../databaseAtom";
import { accountKey, activeAccount } from "../identity";
import { feedListAtom } from "./core";

const readKey = accountKey("momentActivityRead");
const readAtom = atomWithDatabase<Record<string, number>>(readKey, {});

type Interaction = {
	key: string;
	actor: string;
	at: number;
	kind: "liked" | "commented" | "replied";
	text?: IFeedComment["text"];
	href: string;
	unread: boolean;
};

export const momentActivityAtom = atom((get) => {
	const read = get(readAtom);
	const entries: Interaction[] = [];
	for (const post of get(feedListAtom)) {
		const own = post.userId === activeAccount;
		if (own)
			for (const actor of new Set(post.likeUserIds)) {
				if (actor === activeAccount) continue;
				const key = JSON.stringify([post.id, "like", actor]);
				const at = post.likeTimes?.[actor] ?? 0;
				entries.push({
					key,
					actor,
					at,
					kind: "liked",
					href: momentPath(post.id),
					unread: at > (read[key] ?? 0),
				});
			}
		for (const comment of post.comments ?? []) {
			const directed = comment.replyUserId === activeAccount;
			if ((!own && !directed) || comment.fromUserId === activeAccount) continue;
			const key = JSON.stringify([post.id, "comment", comment.id]);
			const at = comment.sendTimestamp;

			entries.push({
				key,
				at,
				actor: comment.fromUserId,
				text: comment.text,
				kind: directed ? "replied" : "commented",
				href: momentPath(post.id, comment.id),
				unread: !!comment.activity && at > (read[key] ?? 0),
			});
		}
	}
	return entries.sort((a, b) => b.at - a.at);
});

export const unreadMomentCountAtom = atom(
	(get) => get(momentActivityAtom).filter((e) => e.unread).length,
);

export async function markMomentActivityRead(entries: Interaction[]) {
	const pending = entries.filter((e) => e.unread);
	if (!pending.length) return;
	const next = await appDB.transaction("rw", appDB.state, async () => {
		const read = {
			...((await appDB.state.get(readKey))?.value as Record<string, number> | undefined),
		};
		for (const item of pending) read[item.key] = Math.max(read[item.key] ?? 0, item.at);
		await appDB.state.put({ key: readKey, value: read });
		return read;
	});
	publishDurableSnapshot(readKey, next);
}
