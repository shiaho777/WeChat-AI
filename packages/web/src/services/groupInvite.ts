import { appDB } from "@/db/appDatabase";
import {
	type GroupRoom,
	canManageRoom,
	maxGroupMembers,
	participants,
} from "@/pages/wechat/group/groupState";
import { groupChatPath } from "@/router/paths";
import { activeAccount } from "@/stateV2/identity";
import type { IStateProfile } from "@/stateV2/profile";
import { canTalk } from "@/stateV2/profile/access";
import { worldNow } from "@/stateV2/world";
import { nanoid } from "nanoid";

export function inviteUrl(room: GroupRoom) {
	const url = new URL(groupChatPath(room.id), location.origin);
	if (room.invitation) url.searchParams.set("invite", room.invitation.key);
	return url.href;
}
export async function issueInvite(id: string, disable = false) {
	return appDB.transaction("rw", appDB.rooms, async () => {
		const room = await appDB.rooms.get(id);
		if (!room || room.circle || !canManageRoom(room) || !participants(room).includes(activeAccount))
			return false;
		await appDB.rooms.update(id, {
			invitation: disable
				? undefined
				: { key: nanoid(), by: activeAccount, until: worldNow() + 7 * 86400000 },
		});
		return true;
	});
}
export async function previewInvite(id: string, key: string) {
	const room = await appDB.rooms.get(id);
	const link = room?.invitation;
	if (
		!room ||
		room.circle ||
		!link ||
		!key ||
		link.key !== key ||
		link.until <= worldNow() ||
		!participants(room).includes(link.by) ||
		![room.creatorId ?? "0", ...(room.admins ?? [])].includes(link.by)
	)
		return;
	const people = (await appDB.state.get("allProfiles"))?.value as IStateProfile[] | undefined;
	if (!people?.some((p) => p.id === activeAccount) || !canTalk(people, link.by, activeAccount))
		return;
	return room;
}
export async function acceptInvite(id: string, key: string) {
	return appDB.transaction("rw", appDB.rooms, appDB.state, async () => {
		const room = await previewInvite(id, key);
		if (!room) return false;
		if (participants(room).includes(activeAccount)) return true;
		if (
			room.memberIds.length >= maxGroupMembers ||
			(await appDB.state
				.where("key")
				.startsWith("group-gift-expiry/")
				.filter((r) => (r.value as { roomId: string }).roomId === id)
				.first())
		)
			return false;
		room.memberIds.push(activeAccount);
		room.joinedAfter = { ...room.joinedAfter, [activeAccount]: room.head };
		room.revision++;
		room.turnLease = undefined;
		room.index.lease = undefined;
		await appDB.rooms.put(room);
		return true;
	});
}
