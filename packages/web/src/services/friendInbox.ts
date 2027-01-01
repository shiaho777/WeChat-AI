import { appDB } from "@/db/appDatabase";
import { accountKey } from "@/stateV2/identity";
import { worldNow } from "@/stateV2/world";
import { nanoid } from "nanoid";
import { z } from "zod";
import type { MarketPack } from "../../../shared/market";

const request = z
	.object({
		id: z.string().max(40),
		pack: z.string().regex(/^[a-zA-Z0-9.-]{1,64}$/),
		slot: z.number().int().min(0).max(7),
		name: z.string().min(1).max(80),
		title: z.string().max(80),
		author: z.string().max(80),
		at: z.number().finite(),
		message: z.string().max(160),
		reply: z.string().max(160).optional(),
		status: z.enum(["incoming", "ignored", "accepted", "sent", "declined", "withdrawn"]),
		friend: z.string().optional(),
		fingerprint: z.string().length(64),
	})
	.strict();
export type FriendRequest = z.infer<typeof request>;
export const inboxSchema = z.array(request).max(100);
const key = accountKey("friendRequests");
export async function readRequests(): Promise<FriendRequest[]> {
	return inboxSchema.parse((await appDB.state.get(key))?.value ?? []);
}
export function requestPath(entry: Pick<FriendRequest, "pack" | "slot">) {
	return `/wechat/discover/market?${new URLSearchParams({ id: entry.pack, slot: String(entry.slot) })}`;
}
export async function packStamp(pack: MarketPack) {
	const hash = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(JSON.stringify(pack)),
	);
	return Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, "0")).join("");
}
export async function offerFriend(
	pack: string,
	data: MarketPack,
	slot: number,
	message: string,
	status: "sent" | "incoming",
) {
	const item = request.parse({
		id: nanoid(),
		pack,
		slot,
		name: data.members[slot].name,
		title: data.title,
		author: data.author,
		at: worldNow(),
		message: message.trim().slice(0, 160),
		status,
		fingerprint: await packStamp(data),
	});
	return appDB.transaction("rw", appDB.state, async () => {
		const list = await readRequests();
		const prior = list.find((r) => r.pack === pack && r.slot === slot);
		if (prior && (status === "incoming" || prior.status === "incoming" || prior.status === "sent"))
			return;
		const next = [item, ...list.filter((r) => r.pack !== pack || r.slot !== slot)];
		if (next.length > 100) {
			let i = next.length - 1;
			while (i >= 0 && (next[i].status === "incoming" || next[i].status === "sent")) i--;
			if (i < 0) throw Error("full");
			next.splice(i, 1);
		}
		await appDB.state.put({ key, value: next });
		return item;
	});
}
export function changeRequest(
	entry: FriendRequest,
	status: FriendRequest["status"] | "remove",
	reply?: string,
	friend?: string,
) {
	return appDB.transaction("rw", appDB.state, async () => {
		const list = await readRequests();
		const i = list.findIndex((r) => r.id === entry.id && r.status === entry.status);
		if (i === -1) throw Error("stale");
		if (status === "remove") list.splice(i, 1);
		else list[i] = { ...list[i], status, reply, friend, at: worldNow() };
		await appDB.state.put({ key, value: inboxSchema.parse(list) });
	});
}
