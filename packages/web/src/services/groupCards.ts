import { type GroupMessageRow, appDB } from "@/db/appDatabase";
import { groupMessagesAt } from "@/db/messageRepository";
import {
	type GroupRoom,
	appendGroupMessage,
	participants,
	readGroupRoom,
} from "@/pages/wechat/group/groupState";
import { flushDatabaseWrites } from "@/stateV2/databaseAtom";
import { activeAccount } from "@/stateV2/identity";
import { type IStateProfile, initialProfiles, readProfiles } from "@/stateV2/profile";
import { writeWalletEntry } from "@/stateV2/wallet";
import { worldNow } from "@/stateV2/world";

export type GroupCardDraft =
	| { kind: "personalCard"; contactId: string }
	| { kind: "redPacket"; cents: number; shares: number };
export type GroupCard =
	| { kind: "personalCard"; contactId: string; nickname: string; avatarInfo: string }
	| {
			kind: "redPacket";
			cents: number;
			shares: number;
			claims: { user: string; cents: number; at: number }[];
			refunded?: number;
	  };
const day = 86_400_000;
const expiryPrefix = "group-gift-expiry/";
const expiryKey = (room: string, seq: number) => expiryPrefix + JSON.stringify([room, seq]);
const ledgerId = (room: string, id: string) => `group-gift:${JSON.stringify([room, id])}`;

export async function sendGroupCard(
	roomId: string,
	id: string,
	draft: GroupCardDraft,
	note: string,
) {
	await flushDatabaseWrites();
	const profiles = await readProfiles();
	const sender = profiles.find((person) => person.id === activeAccount);
	if (!sender || note.length > 80) return false;
	return appendGroupMessage(
		roomId,
		sender.nickname,
		draft.kind === "personalCard" ? "" : note,
		id,
		undefined,
		undefined,
		undefined,
		draft,
	);
}

export async function prepareGroupCard(
	room: GroupRoom,
	seq: number,
	id: string,
	at: number,
	draft: GroupCardDraft,
	sender = activeAccount,
): Promise<GroupCard | undefined> {
	if (draft.kind === "personalCard") {
		const people =
			((await appDB.state.get("allProfiles"))?.value as IStateProfile[] | undefined) ??
			initialProfiles;
		const person = people.find((person) => person.id === draft.contactId);
		return person && { ...draft, nickname: person.nickname, avatarInfo: person.avatarInfo ?? "" };
	}
	const { cents, shares } = draft;
	if (
		!Number.isSafeInteger(cents) ||
		cents > 20_000 ||
		!Number.isSafeInteger(shares) ||
		shares < 1 ||
		shares > participants(room).length - 1 ||
		cents < shares
	)
		return;
	const debited = await writeWalletEntry(sender, {
		agent: sender !== activeAccount,
		id: ledgerId(room.id, id),
		kind: "pay",
		cents,
		timestamp: at,
		chatPayment: {
			roomId: room.id,
			roomName: room.name,
			messageId: String(seq),
			kind: "redPacket",
		},
	});
	if (!debited) return;
	await appDB.state.put({
		key: expiryKey(room.id, seq),
		value: { roomId: room.id, seq, at: at + day },
	});
	return { ...draft, claims: [] };
}

export async function readGroupCard(roomId: string, seq: number) {
	const room = await readGroupRoom(roomId);
	if (!room || !Number.isSafeInteger(seq) || seq <= (room.joinedAfter?.[activeAccount] ?? 0))
		return;
	return (await groupMessagesAt([[roomId, seq]]))[0];
}

async function refundExpired(row: GroupMessageRow, name: string, now: number) {
	const card = row.card;
	if (
		card?.kind !== "redPacket" ||
		card.refunded !== undefined ||
		row.at + day > now ||
		card.claims.length >= card.shares
	)
		return false;
	const cents = card.cents - card.claims.reduce((sum, claim) => sum + claim.cents, 0);
	if (
		!(await writeWalletEntry(row.actorId, {
			id: `${ledgerId(row.roomId, row.id)}:refund`,
			kind: "receive",
			cents,
			timestamp: now,
			chatPayment: {
				roomId: row.roomId,
				roomName: name,
				messageId: String(row.seq),
				kind: "redPacket",
				refund: true,
			},
		}))
	)
		return false;
	await appDB.messages.put({ ...row, card: { ...card, refunded: cents } });
	await appDB.state.delete(expiryKey(row.roomId, row.seq));
	return true;
}

export async function claimGroupGift(roomId: string, seq: number) {
	await flushDatabaseWrites();
	return claimForMember(roomId, seq, activeAccount);
}

export async function claimForMember(
	roomId: string,
	seq: number,
	receiver: string,
	now = worldNow(),
) {
	return appDB.transaction("rw", appDB.messages, appDB.rooms, appDB.state, async () => {
		const room = await appDB.rooms.get(roomId);
		if (
			!room ||
			!participants(room).includes(activeAccount) ||
			seq <= (room.joinedAfter?.[receiver] ?? 0) ||
			!participants(room).includes(receiver)
		)
			return false;
		const [row] = await groupMessagesAt([[roomId, seq]]);
		const card = row?.card;
		if (!row || card?.kind !== "redPacket" || row.actorId === receiver) return false;
		if (now < row.at || now > worldNow()) return false;
		if (row.at + day <= now) {
			await refundExpired(row, room.name, now);
			return false;
		}
		if (
			card.refunded !== undefined ||
			card.claims.length >= card.shares ||
			card.claims.some((claim) => claim.user === receiver)
		)
			return false;
		const cents =
			Math.floor(card.cents / card.shares) + Number(card.claims.length < card.cents % card.shares);
		if (
			!(await writeWalletEntry(receiver, {
				id: `${ledgerId(roomId, row.id)}:claim`,
				kind: "receive",
				cents,
				timestamp: now,
				giftPeer: row.actorId,
				chatPayment: { roomId, roomName: room.name, messageId: String(seq), kind: "redPacket" },
			}))
		)
			return false;
		const claims = [...card.claims, { user: receiver, cents, at: now }];
		await appDB.messages.put({ ...row, card: { ...card, claims } });
		if (claims.length === card.shares) await appDB.state.delete(expiryKey(roomId, seq));
		return true;
	});
}

export async function settleExpiredGroupGifts() {
	const pending = await appDB.state.where("key").startsWith(expiryPrefix).toArray();
	for (const item of pending) {
		const { roomId, seq, at } = item.value as { roomId: string; seq: number; at: number };
		if (at > worldNow()) continue;
		await appDB.transaction("rw", appDB.state, appDB.messages, appDB.rooms, async () => {
			const [row] = await groupMessagesAt([[roomId, seq]]);
			if (row?.card?.kind === "redPacket")
				await refundExpired(row, (await appDB.rooms.get(roomId))?.name ?? "", worldNow());
		});
	}
}

export function startGroupGiftExpiry() {
	const check = () => {
		void import("./away")
			.then(async ({ readAway }) => {
				if (!(await readAway())?.replay) await settleExpiredGroupGifts();
			})
			.catch(() => {});
	};
	const timer = window.setInterval(check, 60_000);
	window.addEventListener("focus", check);
	check();
	return () => {
		window.clearInterval(timer);
		window.removeEventListener("focus", check);
	};
}
