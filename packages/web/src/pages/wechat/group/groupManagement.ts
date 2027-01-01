import { appDB } from "@/db/appDatabase";
import { groupMessages } from "@/db/messageRepository";
import { flushDatabaseWrites } from "@/stateV2/databaseAtom";
import { accountKey, activeAccount, primaryAccount } from "@/stateV2/identity";
import { initialProfiles } from "@/stateV2/profile";
import { type GroupRoom, canManageRoom, maxGroupMembers, participants } from "./groupState";

export const ownerOf = (room: GroupRoom) => room.creatorId ?? primaryAccount;

export const backgrounds = ["", "#e1eee6", "#dce7f3", "#f5e7de", "#ede5f2"];
export type GroupChange =
	| { kind: "invite" | "remove" | "transfer" | "grant" | "revoke"; member: string }
	| { kind: "leave" | "dissolve" }
	| { kind: "announcement" | "alias" | "background"; value: string }
	| { kind: "behavior"; member: string; minutes: number; relationship: string };

export async function changeGroup(id: string, change: GroupChange) {
	await flushDatabaseWrites();
	return appDB.transaction(
		"rw",
		[appDB.rooms, appDB.messages, appDB.state, appDB.memories, appDB.revisions, appDB.traces],
		async () => {
			const room = await appDB.rooms.get(id);
			if (!room || !participants(room).includes(activeAccount)) return "denied";
			const owner = ownerOf(room);
			const creator = owner === activeAccount;
			const people = participants(room);
			const admins = new Set(room.admins);
			const targeted =
				change.kind === "invite" ||
				change.kind === "remove" ||
				change.kind === "grant" ||
				change.kind === "revoke" ||
				change.kind === "transfer" ||
				change.kind === "behavior";
			const target = targeted ? change.member : activeAccount;
			if (!canManageRoom(room) && !["leave", "alias", "background"].includes(change.kind))
				return "denied";
			if (change.kind === "background") {
				if (!backgrounds.includes(change.value)) return "denied";
				await appDB.rooms.update(id, {
					backgrounds: { ...room.backgrounds, [activeAccount]: change.value },
				});
				return "ok";
			}
			if (["invite", "remove", "leave", "dissolve"].includes(change.kind)) {
				const pending = await appDB.state
					.where("key")
					.startsWith("group-gift-expiry/")
					.filter((row) => (row.value as { roomId: string }).roomId === id)
					.first();
				if (pending) return "pending";
			}
			if (targeted && change.kind !== "invite" && !people.includes(target)) return "denied";
			const departed: string[] = [];
			switch (change.kind) {
				case "invite": {
					const profiles = ((await appDB.state.get("allProfiles"))?.value ?? initialProfiles) as {
						id: string;
					}[];
					if (
						(room.circle &&
							(target === room.circle.owner ||
								target === primaryAccount ||
								people.length >= maxGroupMembers)) ||
						people.includes(target) ||
						people.length > maxGroupMembers ||
						!profiles.some((p) => p.id === target)
					)
						return "denied";
					people.push(target);
					room.joinedAfter = { ...room.joinedAfter, [target]: room.head };
					break;
				}
				case "remove":
				case "leave":
					if (
						target === owner ||
						(change.kind === "remove" &&
							(target === activeAccount || (!creator && admins.has(target))))
					)
						return "denied";
					departed.push(target);
					break;
				case "dissolve":
					if (!creator) return "denied";
					departed.push(...people);
					break;
				case "grant":
				case "revoke":
				case "transfer":
					if (!creator || owner === target) return "denied";
					if (change.kind === "grant") admins.add(target);
					else admins.delete(target);
					if (change.kind === "transfer") {
						room.creatorId = target;
						if (room.behaviors) delete room.behaviors[target];
					}
					break;
				case "announcement":
					room.announcement = change.value.trim().slice(0, 500);
					break;
				case "alias":
					room.aliases = { ...room.aliases, [activeAccount]: change.value.trim().slice(0, 36) };
					break;
				case "behavior":
					if (![0, 15, 60, 360, -1].includes(change.minutes)) return "denied";
					room.behaviors = {
						...room.behaviors,
						[target]: {
							minutes: change.minutes,
							relationship: change.relationship.trim().slice(0, 300),
						},
					};
					break;
			}
			for (const user of departed) {
				admins.delete(user);
				if (room.joinedAfter) delete room.joinedAfter[user];
				if (room.lastSpoken) delete room.lastSpoken[user];
				if (room.behaviors) delete room.behaviors[user];
				if (room.aliases) delete room.aliases[user];
				if (room.backgrounds) delete room.backgrounds[user];
				if (room.mentionByAccount) delete room.mentionByAccount[user];
				if (room.mutedByAccount) delete room.mutedByAccount[user];
				if (room.unreadByAccount) delete room.unreadByAccount[user];
				await appDB.state.bulkDelete(
					[`groupDraft-${id}`, `messagePin/group/${encodeURIComponent(id)}`].map((key) =>
						accountKey(key, user),
					),
				);
				const key = accountKey("additionalChatPins", user);
				const pins = (await appDB.state.get(key))?.value as string[] | undefined;
				if (pins)
					await appDB.state.put({ key, value: pins.filter((pin) => pin !== `group:${id}`) });
			}
			if (change.kind === "dissolve") {
				await groupMessages(id).delete();
				await appDB.memories.where("roomId").equals(id).delete();
				await appDB.revisions.where("roomId").equals(id).delete();
				await appDB.traces.where("roomId").equals(id).delete();
				await appDB.rooms.delete(id);
				return "ok";
			}
			const nextOwner = ownerOf(room);
			room.memberIds = people.filter((user) => user !== nextOwner && !departed.includes(user));
			room.admins = [...admins].filter((user) => room.memberIds.includes(user));
			room.unreadByAccount = {
				...room.unreadByAccount,
				[owner]: room.unreadByAccount?.[owner] ?? room.unread ?? 0,
			};
			room.unread = room.unreadByAccount[nextOwner] ?? 0;
			room.enabled = room.enabled && room.memberIds.length > 0;
			if (room.circle && (departed.length || change.kind === "invite")) {
				room.circle = { ...room.circle, marks: [], preferred: undefined, remaining: 0 };
			}
			room.plan = {
				...room.plan,
				spokenIds: room.plan.spokenIds.filter((user) => !departed.includes(user)),
			};
			if (departed.length || change.kind === "revoke" || change.kind === "transfer")
				room.invitation = undefined;
			room.turnLease = undefined;
			room.index.lease = undefined;
			room.revision++;
			await appDB.rooms.put(room);
			return "ok";
		},
	);
}
