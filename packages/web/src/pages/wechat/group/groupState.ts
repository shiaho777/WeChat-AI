import { type AssetReference, appDB as db } from "@/db/appDatabase";
import {
	assetReference,
	groupMessageById,
	groupMessageRow,
	groupMessages,
	groupMessagesAt,
	storeAttachment,
} from "@/db/messageRepository";
import { MYSELF_ID } from "@/faker/wechat/user";
import i18n from "@/i18n";
import { agentRetryDelay } from "@/services/agentJobs";
import { saveCharacterStatus } from "@/services/characterStatus";
import { attachmentPreview, chatFileLimit } from "@/services/chatAttachments";
import { messageSticker, stickerChatContent } from "@/services/chatStickers";
import {
	type GroupCard,
	type GroupCardDraft,
	claimForMember,
	prepareGroupCard,
} from "@/services/groupCards";
import { type PeerExchange, savePeerExchange } from "@/services/peerConversation";
import { type PublicTurn, recordPublicTurn } from "@/services/publicScene";
import { type RoleAction, authorize, manageGroup } from "@/services/roleActions";
import { socialIdle } from "@/services/socialStory";
import { nextStoryTime } from "@/services/socialStory";
import type { ContactMemoryRef } from "@/stateV2/contactMemory";
import { primaryAccount } from "@/stateV2/identity";
import type { RoleplayUsage } from "@/stateV2/modelRequest";
import { getProfileValueSnapshot } from "@/stateV2/profile";
import { sendsVoiceReplies } from "@/stateV2/speechModel";
import { worldNow } from "@/stateV2/world";
import { getSlateOriginal } from "@/wechatComponents/SlateText/utils";
import Dexie from "dexie";
import { nanoid } from "nanoid";
import type { Descendant } from "slate";
import { messageBubbles } from "../../../../../shared/characterVoice";

export { groupPath, groupMessagePath } from "@/router/paths";
export const groupIntervals = [15, 60, 360, 1440];
export const maxGroupMembers = 8;
export const groupNameLimit = 36;
export const groupMessageLimit = 500;
const minute = 60_000;
const leaseDuration = 50_000;
const indexDelay = 15_000;
const burstSize = 3;

type TurnKind = "opening" | "reply" | "user";
type GroupPlan = {
	appointment?: boolean;
	chosen?: string;
	responding?: string;
	kind: TurnKind;
	at: number;
	anchor: number;
	remaining: number;
	spokenIds: string[];
};
type Lease = { token: string; until: number };
type FollowUpTarget = { id: string; revision: number; date: string };
type FollowUpRun = FollowUpTarget & { at: number; seq?: number };
export type GroupRoom = {
	invitation?: { key: string; by: string; until: number };
	circle?: import("@/services/socialStory").Circle;
	id: string;
	name: string;
	creatorId?: string;
	admins?: string[];
	announcement?: string;
	aliases?: Record<string, string>;
	backgrounds?: Record<string, string>;
	behaviors?: Record<string, { minutes: number; relationship: string }>;
	lastSpoken?: Record<string, number>;
	memberIds: string[];
	joinedAfter?: Record<string, number>;
	enabled: boolean;
	minutes: number;
	head: number;
	revision: number;
	lastAt: number;
	lastText?: string;
	unread?: number;
	unreadByAccount?: Record<string, number>;
	mentionByAccount?: Record<string, number>;
	mutedByAccount?: Record<string, boolean>;
	plan: GroupPlan;
	turnLease?: Lease;
	index: { through: number; at: number; failures: number; lease?: Lease };
	turnFailures: number;
	followUpsEnabled?: boolean;
	followUps?: FollowUpRun[];
};

export type GroupEvent = {
	sceneReply?: boolean;
	roomId: string;
	seq: number;
	id: string;
	actorId: string;
	actorName: string;
	at: number;
	text: string;
	textContent?: Descendant[];
	speech?: { seconds?: number };
	narration?: string;
	speechSourceHash?: string;
	attachment?: AssetReference;
	card?: GroupCard;
	replyTo?: number;
};

export type GroupMemory = {
	roomId: string;
	id: string;
	revision: number;
	topic: string;
	detail: string;
	status: "active" | "resolved" | "cancelled";
	scheduledFor?: string;
	sourceSeqs: number[];
	updatedAt: number;
};

export type GroupTrace = {
	id: string;
	roomId: string;
	actorId?: string;
	kind: TurnKind | "memory";
	at: number;
	elapsed: number;
	promptVersion: number;
	model?: string;
	usage?: RoleplayUsage;
	sourceSeqs: number[];
	outputSeq?: number;
	memoryRevisions: { id: string; revision: number }[];
	contactMemoryRefs?: ContactMemoryRef[];
	followUp?: FollowUpTarget;
	result: "published" | "private" | "claimed" | "passed" | "indexed" | "failed" | "superseded";
};

export async function readGroupMemorySources(memories: GroupMemory[]) {
	const keys = new Map<string, [string, number]>();
	for (const { roomId, sourceSeqs } of memories) {
		for (const seq of sourceSeqs) keys.set(JSON.stringify([roomId, seq]), [roomId, seq]);
	}
	const events = new Map<string, GroupEvent>();
	for (const event of await groupMessagesAt([...keys.values()])) {
		if (event) events.set(JSON.stringify([event.roomId, event.seq]), event);
	}
	return memories.map((memory) => {
		const originals = memory.sourceSeqs.map((seq) =>
			events.get(JSON.stringify([memory.roomId, seq])),
		);
		return {
			memory,
			originals: originals.every((event): event is GroupEvent => !!event) ? originals : [],
		};
	});
}

export type GroupMemorySources = Awaited<ReturnType<typeof readGroupMemorySources>>[number];

export function readGroupMemoryForContact(
	contactId: string,
	roomId?: string,
	requested: string[] = [],
) {
	return db.transaction("r", db.rooms, db.memories, db.revisions, db.messages, async () => {
		const rooms = (
			roomId
				? (await db.rooms.bulkGet([roomId])).filter(
						(room): room is GroupRoom => !!room && participants(room).includes(contactId),
					)
				: await db.rooms.filter((room) => participants(room).includes(contactId)).toArray()
		).filter(canSeeRoom);
		if (!rooms.length) return { events: [], lines: [], targets: new Map<string, GroupEvent>() };
		const names = new Map(rooms.map(({ id, name }) => [id, name]));
		const ids = [...names.keys()];
		const [memories, revisions, authored] = await Promise.all([
			db.memories.where("roomId").anyOf(ids).toArray(),
			db.revisions.where("roomId").anyOf(ids).toArray(),
			db.messages
				.where("[roomId+actorId+seq]")
				.inAnyRange(
					ids.map((id) => [
						[id, contactId, 0],
						[id, contactId, Number.POSITIVE_INFINITY],
					]),
				)
				.toArray(),
		]);
		const covered = new Set(
			[...memories, ...revisions].flatMap((memory) =>
				memory.sourceSeqs.map((seq) => JSON.stringify([memory.roomId, seq])),
			),
		);
		const memberships = new Map(
			rooms.map((room) => [
				room.id,
				Math.max(room.joinedAfter?.[contactId] ?? 0, room.joinedAfter?.[MYSELF_ID] ?? 0),
			]),
		);
		const selected = requested.flatMap((key): [string, number][] => {
			const match = /^group-line:(.+):(\d+)$/.exec(key);
			if (!match) return [];
			const start = memberships.get(match[1]);
			const seq = Number(match[2]);
			return start !== undefined && Number.isSafeInteger(seq) && seq > start
				? [[match[1], seq]]
				: [];
		});
		if (selected.length) {
			for (const row of await groupMessagesAt(selected)) {
				if (row?.kind === "group" && row.actorId === MYSELF_ID) authored.push(row);
			}
		}
		const records = await readGroupMemorySources(
			memories.filter((m) => m.sourceSeqs.every((seq) => seq > (memberships.get(m.roomId) ?? 0))),
		);
		const missing = new Map<string, [string, number]>();
		const targets = new Map<string, GroupEvent>();
		const lines = [
			...records.flatMap((r) => r.originals),
			...authored.filter(
				(line): line is Extract<typeof line, { kind: "group" }> => line.kind === "group",
			),
		];
		for (const line of lines) {
			const { roomId, replyTo, seq } = line;
			targets.set(JSON.stringify([roomId, seq]), line);
			if (replyTo && replyTo < seq && replyTo > (memberships.get(roomId) ?? 0))
				missing.set(JSON.stringify([roomId, replyTo]), [roomId, replyTo]);
		}
		for (const key of targets.keys()) missing.delete(key);
		if (missing.size)
			for (const row of await groupMessagesAt([...missing.values()]))
				if (row) targets.set(JSON.stringify([row.roomId, row.seq]), row);
		for (const [key, row] of targets)
			if (row.seq <= (memberships.get(row.roomId) ?? 0)) targets.delete(key);
		return {
			targets,
			events: records.map((record) => ({ ...record, room: names.get(record.memory.roomId) ?? "" })),
			lines: authored.flatMap((row) =>
				row.kind === "group" &&
				row.seq > (memberships.get(row.roomId) ?? 0) &&
				(row.actorId === MYSELF_ID || !covered.has(JSON.stringify([row.roomId, row.seq])))
					? [{ line: row, room: names.get(row.roomId) ?? "" }]
					: [],
			),
		};
	});
}

export function visibleGroupRecord(room: GroupRoom | undefined, record: GroupTrace | GroupMemory) {
	if (!room) return false;
	const joined = room.joinedAfter?.[MYSELF_ID] ?? 0;
	if (!joined) return true;
	return (
		(record.sourceSeqs.length > 0 ||
			("outputSeq" in record && !!record.outputSeq && record.outputSeq > joined)) &&
		record.sourceSeqs.every((seq) => seq > joined)
	);
}
export const readGroupTracesForContact = async (id: string, limit = 12) => {
	const visible = new Map((await readGroupRooms()).map((room) => [room.id, room]));
	return db.traces
		.where("[actorId+at]")
		.between([id, Dexie.minKey], [id, Dexie.maxKey], true, true)
		.filter((trace) => visibleGroupRecord(visible.get(trace.roomId), trace))
		.reverse()
		.limit(limit)
		.toArray();
};

const planOpening = (head: number, at: number): GroupPlan => ({
	kind: "opening",
	at,
	anchor: head,
	remaining: burstSize,
	spokenIds: [],
});

export const participants = (room: GroupRoom) => [
	room.creatorId ?? primaryAccount,
	...room.memberIds,
];
export const canManageRoom = (room: GroupRoom) =>
	(room.creatorId ?? primaryAccount) === MYSELF_ID || !!room.admins?.includes(MYSELF_ID);
const canSeeRoom = (room: GroupRoom) => participants(room).includes(MYSELF_ID);
const unreadFor = (room: GroupRoom, id: string) =>
	room.unreadByAccount?.[id] ?? (id === (room.creatorId ?? primaryAccount) ? room.unread ?? 0 : 0);
const viewedRoom = (room: GroupRoom): GroupRoom => ({
	...room,
	unread: unreadFor(room, MYSELF_ID),
	lastText: (room.joinedAfter?.[MYSELF_ID] ?? -1) >= room.head ? undefined : room.lastText,
	memberIds: participants(room).filter((id) => id !== MYSELF_ID),
});

export const readGroupRooms = async () =>
	(await db.rooms.orderBy("lastAt").reverse().filter(canSeeRoom).toArray()).map(viewedRoom);
export const readGroupRoom = async (id: string) => {
	const room = await db.rooms.get(id);
	return room && canSeeRoom(room) ? viewedRoom(room) : undefined;
};
async function withAppointment(room: GroupRoom) {
	if (
		room.circle ||
		room.plan.kind !== "opening" ||
		(!room.plan.appointment && room.plan.at !== socialIdle)
	)
		return room;
	const memories = await db.memories.where("roomId").equals(room.id).toArray();
	let at = socialIdle;
	if (room.followUpsEnabled !== false && room.index.through >= room.head) {
		for (const m of memories) {
			if (
				m.status !== "active" ||
				!m.scheduledFor ||
				m.scheduledFor < groupDateKey(worldNow()) ||
				readGroupFollowUp(room, m.id, m.scheduledFor)
			)
				continue;
			const scheduled = new Date(`${m.scheduledFor}T00:00:00`);
			const date = scheduled.setDate(scheduled.getDate() - 1);
			if (Number.isFinite(date)) at = Math.min(at, Math.max(worldNow(), date));
		}
	}
	return { ...room, plan: { ...room.plan, at, appointment: at !== socialIdle } };
}
export function setGroupMuted(id: string, checked: boolean) {
	return db.transaction("rw", db.rooms, async () => {
		const room = await db.rooms.get(id);
		if (!room || !canSeeRoom(room)) return false;
		return !!(await db.rooms.update(id, {
			mutedByAccount: { ...room.mutedByAccount, [MYSELF_ID]: checked },
		}));
	});
}
export function markGroupRead(id: string, through: number) {
	return db.transaction("rw", db.rooms, async () => {
		const room = await db.rooms.get(id);
		if (room && canSeeRoom(room) && unreadFor(room, MYSELF_ID) && room.head <= through)
			await db.rooms.update(id, {
				unreadByAccount: { ...room.unreadByAccount, [MYSELF_ID]: 0 },
				mentionByAccount: { ...room.mentionByAccount, [MYSELF_ID]: 0 },
				...(MYSELF_ID === (room.creatorId ?? primaryAccount) && { unread: 0 }),
			});
	});
}
export const readGroupMemories = async (id: string) => {
	const room = await readGroupRoom(id);
	if (!room) return [];
	return db.memories
		.where("roomId")
		.equals(id)
		.filter((m) => visibleGroupRecord(room, m))
		.toArray();
};
export const readGroupMemoryMessages = (
	limit: number,
	from: number,
	to: number,
	matches: (memory: GroupMemory) => boolean,
) =>
	db.revisions
		.where("updatedAt")
		.between(from, to, true, true)
		.reverse()
		.filter(matches)
		.limit(limit)
		.toArray();
export const readRecentGroupTraces = (
	limit: number,
	from: number,
	to: number,
	matches: (trace: GroupTrace) => boolean,
) =>
	db.traces
		.where("at")
		.between(from, to, true, true)
		.reverse()
		.filter(matches)
		.limit(limit)
		.toArray();
export const readGroupMemoryRevision = (roomId: string, id: string, revision: number) =>
	db.revisions.get([roomId, id, revision]);
export const readGroupMemoryRevisions = (roomId: string, id: string, before: number) =>
	db.revisions
		.where("[roomId+id+revision]")
		.between([roomId, id, 1], [roomId, id, before], true, false)
		.reverse()
		.toArray();
export const readGroupEvents = (id: string, first = 1, last = Number.MAX_SAFE_INTEGER) =>
	groupMessages(id, first, last);
export const readGroupEventsAt = (roomId: string, seqs: number[]) =>
	groupMessagesAt(seqs.map((seq) => [roomId, seq]));

export function groupDateKey(now: number, daysAhead = 0) {
	const date = new Date(now);
	date.setDate(date.getDate() + daysAhead);
	return [
		date.getFullYear(),
		String(date.getMonth() + 1).padStart(2, "0"),
		String(date.getDate()).padStart(2, "0"),
	].join("-");
}

export const readGroupFollowUp = (room: GroupRoom, id: string, date?: string) =>
	room.followUps?.find((run) => run.id === id && run.date === date);

export function nextGroupFollowUp(room: GroupRoom, memories: GroupMemory[], now: number) {
	if (
		room.followUpsEnabled === false ||
		room.plan.kind !== "opening" ||
		room.index.through < room.head
	)
		return;
	const today = groupDateKey(now);
	const tomorrow = groupDateKey(now, 1);
	return memories
		.filter(
			(memory) =>
				memory.status === "active" &&
				(memory.scheduledFor === today || memory.scheduledFor === tomorrow) &&
				!readGroupFollowUp(room, memory.id, memory.scheduledFor),
		)
		.sort(
			(a, b) =>
				(a.scheduledFor ?? "").localeCompare(b.scheduledFor ?? "") || a.updatedAt - b.updatedAt,
		)[0];
}

export async function createGroupRoom(name: string, memberIds: string[], enabled: boolean) {
	const ids = [...new Set(memberIds)].filter((id) => id !== MYSELF_ID);
	if (!name.trim() || ids.length < 2 || ids.length > maxGroupMembers) return;
	const room = newGroup(name, ids, enabled, MYSELF_ID);
	await db.rooms.add(room);
	return room;
}
export function newGroup(
	name: string,
	ids: string[],
	enabled: boolean,
	creatorId: string,
): GroupRoom {
	const now = worldNow();
	return {
		id: nanoid(),
		name: Array.from(name.trim()).slice(0, groupNameLimit).join(""),
		creatorId,
		memberIds: ids,
		enabled,
		minutes: 60,
		head: 0,
		revision: 0,
		lastAt: now,
		plan: planOpening(0, now),
		index: { through: 0, at: 0, failures: 0 },
		turnFailures: 0,
	};
}

export async function renameGroupRoom(id: string, value: string) {
	const name = Array.from(value.trim()).slice(0, groupNameLimit).join("");
	if (!name) return false;
	return db.transaction("rw", db.rooms, async () => {
		const room = await db.rooms.get(id);
		if (!room || !canSeeRoom(room) || !canManageRoom(room)) return false;
		return (
			(await db.rooms.update(id, {
				name,
				revision: room.revision + 1,
				turnLease: undefined,
				index: { ...room.index, lease: undefined },
			})) > 0
		);
	});
}

export async function updateGroupRoom(
	id: string,
	update: Partial<Pick<GroupRoom, "enabled" | "minutes">>,
) {
	return db.transaction("rw", db.rooms, async () => {
		const room = await db.rooms.get(id);
		if (
			!room ||
			!canSeeRoom(room) ||
			!canManageRoom(room) ||
			(!room.memberIds.length && update.enabled)
		)
			return;
		const enabled = update.enabled ?? room.enabled;
		const minutes = update.minutes ?? room.minutes;
		if (
			(room.circle && minutes < 60) ||
			!groupIntervals.includes(minutes) ||
			(enabled === room.enabled && minutes === room.minutes)
		)
			return;
		if (room.circle) {
			const next = enabled && !room.enabled ? worldNow() : socialIdle;
			room.circle = {
				...room.circle,
				next: room.followUpsEnabled === false ? next : nextStoryTime(room.circle.marks, next),
				remaining: 0,
				preferred: undefined,
			};
		}
		if (!room.circle && enabled === room.enabled && room.plan.kind !== "opening") {
			await db.rooms.put({ ...room, minutes });
			return;
		}
		await db.rooms.put({
			...room,
			enabled,
			minutes,
			revision: room.revision + 1,
			turnLease: undefined,
			turnFailures: 0,
			plan: planOpening(room.head, enabled && !room.enabled ? worldNow() : socialIdle),
		});
	});
}

export function setGroupFollowUpsEnabled(id: string, enabled: boolean) {
	return db.transaction("rw", db.rooms, db.memories, async () => {
		const room = await db.rooms.get(id);
		if (
			!room ||
			!canSeeRoom(room) ||
			!canManageRoom(room) ||
			enabled === (room.followUpsEnabled !== false)
		)
			return;
		await db.rooms.put(
			await withAppointment({
				...room,
				circle: room.circle
					? {
							...room.circle,
							next: enabled
								? nextStoryTime(room.circle.marks, room.circle.next)
								: room.circle.remaining
									? room.circle.next
									: socialIdle,
						}
					: undefined,
				followUpsEnabled: enabled,
				revision: room.revision + 1,
				turnLease: undefined,
			}),
		);
	});
}

export function updateAfterMessage(
	room: GroupRoom,
	message: GroupEvent,
	plan: GroupPlan,
): GroupRoom {
	const mentionByAccount = { ...room.mentionByAccount, [message.actorId]: 0 };
	if (message.text.includes("@")) {
		const all = ["zh-CN", "zh-TW", "en-US"].some((lng) =>
			message.text.includes(`@${i18n.t("chatTools.everyone", { lng })}`),
		);
		for (const id of participants(room)) {
			if (id === message.actorId) continue;
			const profile = getProfileValueSnapshot(id);
			const names = [room.aliases?.[id], profile?.remark, profile?.nickname];
			if (all || names.some((name) => name && message.text.includes(`@${name}`)))
				mentionByAccount[id] = message.seq;
		}
	}
	return {
		...room,
		head: message.seq,
		mentionByAccount,
		lastSpoken: { ...room.lastSpoken, [message.actorId]: message.at },
		revision: room.revision + 1,
		lastAt: message.at,
		lastText: message.speech
			? i18n.t("speech.inboxPreview")
			: message.card
				? i18n.t(`messageFacts.${message.card.kind}`)
				: message.text.trim()
					? message.text
					: attachmentPreview(message.attachment) ??
						messageSticker(message.textContent)?.label ??
						i18n.t("wechatPage.conversation.emojiPreview"),
		unread: message.actorId === (room.creatorId ?? primaryAccount) ? 0 : (room.unread ?? 0) + 1,
		unreadByAccount: Object.fromEntries(
			participants(room).map((id) => [id, id === message.actorId ? 0 : unreadFor(room, id) + 1]),
		),
		plan,
		turnLease: undefined,
		turnFailures: 0,
		index: {
			...room.index,
			at: room.index.through === room.head ? message.at + indexDelay : room.index.at,
		},
	};
}

export async function sendGroupMessage(
	roomId: string,
	actorName: string,
	input: string | Descendant[],
	id: string,
	replyTo?: number,
	file?: File,
) {
	if (file && file.size > chatFileLimit) return false;
	const attachment = file && (await assetReference(file));
	return appendGroupMessage(roomId, actorName, input, id, replyTo, attachment, file);
}

export function appendGroupMessage(
	roomId: string,
	actorName: string,
	input: string | Descendant[],
	id: string,
	replyTo?: number,
	attachment?: AssetReference,
	file?: File,
	cardDraft?: GroupCardDraft,
) {
	const { text, emoji } =
		typeof input === "string" ? { text: input, emoji: undefined } : getSlateOriginal(input);
	const emojiCount = emoji?.length ?? 0;
	if (
		(!text.trim() && !emojiCount && !attachment && !cardDraft) ||
		text.length + emojiCount > groupMessageLimit ||
		(file && file.size > chatFileLimit)
	)
		return false;
	const tables = cardDraft
		? [db.rooms, db.messages, db.assets, db.state]
		: [db.rooms, db.messages, db.assets];
	return db.transaction("rw", tables, async () => {
		const room = await db.rooms.get(roomId);
		if (!room || !canSeeRoom(room)) return false;
		const previous = await groupMessageById(id);
		if (previous)
			return (
				previous.kind === "group" &&
				previous.roomId === roomId &&
				previous.actorId === MYSELF_ID &&
				(!cardDraft ||
					(previous.card?.kind === cardDraft.kind &&
						previous.text === text &&
						(cardDraft.kind === "personalCard"
							? previous.card.kind === "personalCard" &&
								previous.card.contactId === cardDraft.contactId
							: previous.card.kind === "redPacket" &&
								previous.card.shares === cardDraft.shares &&
								previous.card.cents === cardDraft.cents)))
			);
		if (
			replyTo !== undefined &&
			!(await groupMessagesAt([[roomId, replyTo]]).then(([message]) => message))
		)
			return false;
		const now = worldNow();
		const seq = room.head + 1;
		const card = cardDraft && (await prepareGroupCard(room, seq, id, now, cardDraft));
		if (cardDraft && !card) return false;
		const event: GroupEvent = {
			card,
			roomId,
			seq,
			id,
			actorId: MYSELF_ID,
			actorName: room.aliases?.[MYSELF_ID] || actorName,
			at: now,
			text,
			attachment,
			...(typeof input !== "string" && emojiCount ? { textContent: input } : {}),
			replyTo,
		};
		if (attachment && file) await storeAttachment(attachment, file);
		await db.messages.add(groupMessageRow(event));
		await db.rooms.put(
			updateAfterMessage(room, event, {
				kind: "user",
				at: now + 800,
				anchor: seq,
				remaining: burstSize,
				spokenIds: [],
			}),
		);
		return true;
	});
}

export async function claimGroupWork(snapshot: GroupRoom, task: "turn" | "index", chosen?: string) {
	return db.transaction("rw", db.rooms, async () => {
		const room = await db.rooms.get(snapshot.id);
		const now = worldNow();
		if (!room?.enabled || !canSeeRoom(room) || room.revision !== snapshot.revision) return;
		const lease = { token: nanoid(), until: Date.now() + leaseDuration };
		if (task === "index") {
			if (
				room.index.through >= room.head ||
				room.index.at > now ||
				(room.index.lease?.until ?? 0) > Date.now()
			)
				return;
			await db.rooms.put({ ...room, index: { ...room.index, lease } });
		} else {
			if ((room.turnLease?.until ?? 0) > Date.now()) return;
			if (chosen) {
				if (
					room.circle ||
					room.head !== snapshot.head ||
					room.plan.kind !== "opening" ||
					room.plan.at <= now ||
					!room.memberIds.includes(chosen) ||
					(room.behaviors?.[chosen]?.minutes ?? 0) < 0
				)
					return;
			} else if (room.plan.at > now) return;
			await db.rooms.put({ ...room, turnLease: lease });
		}
		const view = viewedRoom(room);
		if (chosen) view.plan = { ...planOpening(room.head, now), chosen };
		return { room: view, lease };
	});
}

export function turnIsCurrent(room: GroupRoom | undefined, revision: number, lease: Lease) {
	return (
		room?.enabled &&
		room.revision === revision &&
		room.turnLease?.token === lease.token &&
		room.turnLease.until > Date.now()
	);
}

export async function finishGroupTurn(
	snapshot: GroupRoom,
	lease: Lease,
	trace: GroupTrace,
	allowed: () => boolean,
	speaker?: {
		operation?: RoleAction;
		id: string;
		name: string;
		text: string;
		sticker?: string;
		status?: string;
		previousStatus?: string;
	},
	privateExchange?: PeerExchange,
	claimSeq?: number,
	publicTurn?: PublicTurn,
) {
	return db.transaction(
		"rw",
		[db.rooms, db.messages, db.memories, db.traces, db.state, db.ignored],
		async () => {
			const room = await db.rooms.get(snapshot.id);
			if (!room) return;
			const now = worldNow();
			const target = trace.followUp;
			const memory = room && target && (await db.memories.get([room.id, target.id]));
			const validFollowUp =
				!target ||
				(room &&
					memory?.revision === target.revision &&
					memory.scheduledFor === target.date &&
					nextGroupFollowUp(room, [memory], now));
			const selectedMemories = trace.memoryRevisions;
			const revisions = selectedMemories.length
				? await db.memories.bulkGet(selectedMemories.map(({ id }) => [snapshot.id, id]))
				: [];
			const currentMemories = revisions.every(
				(selected, index) => selected?.revision === selectedMemories[index].revision,
			);
			if (
				!room ||
				!turnIsCurrent(room, snapshot.revision, lease) ||
				!allowed() ||
				!validFollowUp ||
				!currentMemories
			) {
				await db.traces.put({ ...trace, result: "superseded" });
				if (room?.turnLease?.token === lease.token)
					await db.rooms.put({ ...room, turnLease: undefined });
				return;
			}
			if (snapshot.plan.chosen && (!speaker || trace.result !== "published")) {
				await db.rooms.put({ ...room, turnLease: undefined });
				await db.traces.put(trace);
				return;
			}
			if (trace.result === "failed") {
				const failures = room.turnFailures + 1;
				await db.rooms.put({
					...room,
					turnLease: undefined,
					turnFailures: failures,
					plan:
						failures < 3
							? {
									...room.plan,
									at: now + agentRetryDelay(failures, minute, Number.MAX_SAFE_INTEGER),
								}
							: planOpening(room.head, socialIdle),
				});
			} else {
				if (
					claimSeq &&
					trace.actorId &&
					!(await claimForMember(room.id, claimSeq, trace.actorId))
				) {
					await db.traces.put({ ...trace, result: "superseded" });
					await db.rooms.put({ ...room, turnLease: undefined });
					return;
				}
				if (claimSeq && !speaker) {
					trace.result = "claimed";
					trace.outputSeq = claimSeq;
				}
				if (
					privateExchange &&
					!target &&
					privateExchange.sender === trace.actorId &&
					[privateExchange.sender, privateExchange.recipient].every((id) =>
						participants(room).includes(id),
					)
				) {
					trace.result = (await savePeerExchange(privateExchange, trace.id, now))
						? "private"
						: "superseded";
				}
				const spokenIds = trace.actorId
					? [...room.plan.spokenIds, trace.actorId]
					: room.plan.spokenIds;
				const remaining = room.plan.remaining - 1;
				const seq = room.head + 1;
				const bubbles = speaker ? messageBubbles(speaker.text) : [];
				const action = speaker?.operation;
				const extraCard = action?.op === "redPacket" || action?.op === "card";
				const lastSeq = speaker
					? seq +
						Math.max(1, bubbles.length + Number(Boolean(speaker.sticker))) -
						1 +
						Number(extraCard)
					: room.head;
				const followUps = target
					? [
							{ ...target, at: now, seq: speaker ? seq : undefined },
							...(room.followUps ?? []).filter(
								({ date, at }) => date >= groupDateKey(now) || now - at <= 30 * 24 * 60 * minute,
							),
						]
					: room.followUps;
				if (publicTurn && !(await recordPublicTurn(publicTurn, trace.id, now, seq))) {
					await db.traces.put({ ...trace, result: "superseded" });
					await db.rooms.put({
						...room,
						turnLease: undefined,
						plan: planOpening(room.head, socialIdle),
					});
					return;
				}
				if (publicTurn?.privateMessage) trace.result = "private";
				const resume =
					publicTurn &&
					speaker &&
					(publicTurn.step === "reaction" || publicTurn.result.publication?.invite)
						? publicTurn.members[1]
						: undefined;
				const plan: GroupPlan = resume
					? {
							kind: "reply",
							anchor: seq,
							at: now + 3000 + Math.round(Math.random() * 3500),
							remaining: 1,
							spokenIds: [],
							responding: resume,
						}
					: publicTurn
						? planOpening(lastSeq, socialIdle)
						: remaining > 0 && spokenIds.length < room.memberIds.length && trace.actorId
							? {
									kind: speaker ? "reply" : room.plan.kind,
									anchor: speaker ? lastSeq : room.plan.anchor,
									at: now + 2500 + Math.round(Math.random() * 2500),
									remaining,
									spokenIds,
								}
							: planOpening(lastSeq, socialIdle);
				if (speaker) {
					trace.outputSeq = seq;
					if (speaker.status)
						await saveCharacterStatus(speaker.id, {
							value: speaker.status,
							previous: speaker.previousStatus,
						});
					const message: GroupEvent = {
						roomId: room.id,
						seq,
						id: trace.id,
						sceneReply: publicTurn ? true : undefined,
						actorId: speaker.id,
						actorName: room.aliases?.[speaker.id] || speaker.name,
						at: now,
						text: bubbles[0] ?? "",
						speech: sendsVoiceReplies(speaker.id, bubbles[0] ?? "") ? {} : undefined,
						textContent:
							!bubbles.length && speaker.sticker ? stickerChatContent(speaker.sticker) : undefined,
						replyTo: room.plan.kind === "opening" ? undefined : room.plan.anchor,
					};
					const messages = [
						message,
						...bubbles.slice(1).map((text, index) => ({
							...message,
							speech: sendsVoiceReplies(speaker.id, text) ? {} : undefined,
							text,
							id: `${trace.id}:part:${index + 2}`,
							seq: seq + index + 1,
							replyTo: undefined,
						})),
					];
					if (bubbles.length && speaker.sticker)
						messages.push({
							...message,
							id: `${trace.id}:sticker`,
							seq: lastSeq - Number(extraCard),
							text: "",
							textContent: stickerChatContent(speaker.sticker),
							speech: undefined,
							replyTo: undefined,
						});
					if (action) {
						if (action.actor !== speaker.id || action.group !== room.id)
							throw Error("Invalid group action");
						await authorize(action, now);
						if ("room" in action) await manageGroup(room, action);
						else if (action.op === "redPacket" || action.op === "card") {
							const id = `${trace.id}:wechat`;
							const card = await prepareGroupCard(
								room,
								lastSeq,
								id,
								now,
								action.op === "card"
									? { kind: "personalCard", contactId: action.contact }
									: { kind: "redPacket", cents: action.cents, shares: action.shares },
								speaker.id,
							);
							if (!card) throw Error("Card unavailable");
							messages.push({
								...message,
								card,
								id,
								seq: lastSeq,
								text: action.op === "redPacket" ? action.note : "",
								speech: undefined,
								textContent: undefined,
								replyTo: undefined,
							});
						} else throw Error("Invalid group operation");
					}
					await db.messages.bulkAdd(messages.map(groupMessageRow));
					await db.rooms.put(
						messages.reduce<GroupRoom>(
							(current, event) => updateAfterMessage(current, event, plan),
							{ ...room, followUps },
						),
					);
				} else {
					await db.rooms.put(
						await withAppointment({
							...room,
							turnLease: undefined,
							turnFailures: 0,
							plan,
							followUps,
						}),
					);
				}
			}
			await db.traces.put(trace);
		},
	);
}

export async function finishGroupIndex(
	snapshot: GroupRoom,
	lease: Lease,
	trace: GroupTrace,
	through: number,
	memories: GroupMemory[],
	allowed: () => boolean,
) {
	return db.transaction("rw", db.rooms, db.memories, db.revisions, db.traces, async () => {
		const room = await db.rooms.get(snapshot.id);
		if (!room || room.index.lease?.token !== lease.token) return;
		if (!room.enabled || !allowed() || lease.until <= Date.now() || trace.result === "superseded") {
			await db.rooms.put({ ...room, index: { ...room.index, lease: undefined } });
			await db.traces.put({ ...trace, result: "superseded" });
			return;
		}
		const success = trace.result === "indexed";
		if (success && memories.length) {
			await db.memories.bulkPut(memories);
			await db.revisions.bulkPut(memories);
		}
		const failures = success ? 0 : room.index.failures + 1;
		await db.rooms.put(
			await withAppointment({
				...room,
				index: {
					through: success ? through : room.index.through,
					failures,
					at: worldNow() + (success ? indexDelay : agentRetryDelay(failures, minute, 30 * minute)),
				},
			}),
		);
		await db.traces.put(trace);
	});
}
