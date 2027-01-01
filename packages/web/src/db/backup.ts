import { validContactWatch } from "@/services/contactWatch";
import { validRoutine } from "@/services/dailyRoutine";
import { inboxSchema } from "@/services/friendInbox";
import { momentOutcomes, momentSightings } from "@/services/meetings";
import { acquaintance, meetingLog, sharedMoment } from "@/services/meetings";
import { validReports } from "@/services/sceneReports";
import { type Circle, validCircle, validMarks } from "@/services/socialStory";
import { validCalls } from "@/services/virtualCalls";
import { initialProfiles } from "@/stateV2/profile";
import {
	clockKey,
	homeWorld,
	validClock,
	worldId,
	worldPointer,
	worldPrefix,
} from "@/stateV2/world";
import { getFileMD5, isMD5 } from "@/utils";
import Dexie from "dexie";
import { type AssetReference, appDB } from "./appDatabase";
import { isDurableStateKey, legacyDatabaseNames } from "./migrate";
import { collectMedia, inspectStorage } from "./storage";

export const persistentTables = [
	"messages",
	"assets",
	"state",
	"rooms",
	"memories",
	"revisions",
	"traces",
	"ignored",
	"runs",
];
type FileBackup = { data: string; name: string; type: string; lastModified: number };
type Backup = { version: 1; format: "small-iphone"; tables: Record<string, unknown[]> };

async function encodeFile(file: File): Promise<FileBackup> {
	const bytes = new Uint8Array(await file.arrayBuffer());
	let binary = "";
	for (let offset = 0; offset < bytes.length; offset += 8192)
		binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
	return { data: btoa(binary), name: file.name, type: file.type, lastModified: file.lastModified };
}

function decodeFile(value: FileBackup) {
	if (
		!value ||
		typeof value.data !== "string" ||
		typeof value.name !== "string" ||
		typeof value.type !== "string" ||
		!Number.isFinite(value.lastModified)
	)
		throw new Error("Invalid backup attachment");
	return new File([Uint8Array.from(atob(value.data), (char) => char.charCodeAt(0))], value.name, {
		type: value.type,
		lastModified: value.lastModified,
	});
}

async function snapshotTables() {
	const tables = await appDB.transaction(
		"r",
		persistentTables.map((name) => appDB.table(name)),
		() =>
			Promise.all(
				persistentTables.map(async (name) => [name, await appDB.table(name).toArray()] as const),
			),
	);
	return tables;
}

export async function exportBackupFile(progress: (completed: number, total: number) => void) {
	const tables = await snapshotTables();
	const parts: BlobPart[] = ['{"format":"small-iphone","version":1,"tables":{'];
	for (const [name, rows] of tables) {
		if (parts.length > 1) parts.push(",");
		parts.push(JSON.stringify(name), ":[");
		for (let i = 0; i < rows.length; ) {
			if (i) parts.push(",");
			if (name === "assets") {
				const { file, ...row } = rows[i++];
				parts.push(new Blob([JSON.stringify({ ...row, file: await encodeFile(file) })]));
				progress(i, rows.length);
			} else {
				parts.push(new Blob([JSON.stringify(rows.slice(i, i + 500)).slice(1, -1)]));
				i += 500;
			}
		}
		parts.push("]");
	}
	parts.push("}}");
	return new Blob(parts, { type: "application/json" });
}

export async function exportApplicationData(): Promise<Backup> {
	const tables = await snapshotTables();
	const entries = await Promise.all(
		tables.map(async ([name, rows]) => [
			name,
			name === "assets"
				? await Promise.all(
						rows.map(async ({ file, ...asset }) => ({ ...asset, file: await encodeFile(file) })),
					)
				: rows,
		]),
	);
	return { format: "small-iphone", version: 1, tables: Object.fromEntries(entries) };
}

export class MissingBackupMedia extends Error {}

function validContinuity(local: string, data: unknown) {
	const text = (s: unknown) => typeof s === "string";
	const numeric = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;
	const optional = (v: unknown) => v === undefined || numeric(v);
	const flag = (v: unknown) => v === undefined || typeof v === "boolean";
	const object = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v);
	if (local.startsWith("sceneReports/")) return validReports(data);
	if (local.startsWith("sceneHistory/")) {
		const entry = [data];
		const parts = local.split("/");
		return (
			validReports(entry) &&
			parts.length === 3 &&
			!!parts[1] &&
			!!entry[0].reply &&
			parts[2] === encodeURIComponent(entry[0].reply)
		);
	}
	if (local === "peerMeetings") return meetingLog.safeParse(data).success;
	if (local === "peerBonds") {
		if (!Array.isArray(data)) return false;
		const bonds = data as import("@/pages/wechat/characters/independentSocial").Bond[];
		return (
			new Set(bonds.map((b) => b?.id)).size === bonds.length &&
			bonds.every(
				(b) =>
					Array.isArray(b?.members) &&
					b.members.length === 2 &&
					new Set(b.members).size === 2 &&
					b.members.every(text) &&
					b.id === JSON.stringify([...b.members].sort()) &&
					text(b.version) &&
					text(b.note) &&
					typeof b.enabled === "boolean" &&
					flag(b.suggest) &&
					(b.marks === undefined || validMarks(b.marks)) &&
					(b.origin === undefined || text(b.origin)) &&
					(b.met === undefined || acquaintance.safeParse(b.met).success) &&
					(b.sharedMoments === undefined ||
						(Array.isArray(b.sharedMoments) &&
							b.sharedMoments.every(
								(m) => sharedMoment.safeParse(m).success && b.members.includes(m.actor),
							))) &&
					(b.sightings === undefined ||
						(momentSightings.safeParse(b.sightings).success &&
							b.sightings.every((m) => b.members.includes(m.actor)) &&
							new Set(b.sightings.map((m) => m.id)).size === b.sightings.length)) &&
					flag(b.responding) &&
					(b.nextSpeaker === undefined || b.members.includes(b.nextSpeaker)) &&
					(b.marks ?? []).every(
						(m) => b.members.includes(m.actor) && (!m.target || b.members.includes(m.target)),
					) &&
					numeric(b.next) &&
					numeric(b.turns) &&
					[60, 360, 1440].includes(b.minutes) &&
					(!b.invite ||
						(text(b.invite.room) &&
							b.members.includes(b.invite.sender) &&
							b.members.includes(b.invite.recipient))),
			)
		);
	}
	if (local === "modelLedger") {
		const book = data as import("@/services/agentUsage").Ledger;
		return (
			Array.isArray(book?.entries) &&
			book.entries.every(
				(e) =>
					e &&
					[e.actor, e.model, e.task, e.day].every(text) &&
					[e.calls, e.failures, e.missing, e.input, e.output].every(numeric),
			) &&
			Array.isArray(book.recent) &&
			book.recent.every(
				(r) =>
					r &&
					[r.actor, r.model, r.task, r.result].every(text) &&
					numeric(r.at) &&
					numeric(r.elapsed) &&
					optional(r.input) &&
					optional(r.output) &&
					(!r.reason || text(r.reason)),
			) &&
			object(book.rates) &&
			Object.values(book.rates).every((r) => numeric(r?.input) && numeric(r?.output))
		);
	}
	if (local.startsWith("life/")) {
		const log = data as import("@/services/characterLife").LifeLog;
		return (
			Array.isArray(log?.history) &&
			(log.recollections === undefined ||
				(Array.isArray(log.recollections) &&
					log.recollections.filter((r) => !r?.momentStamp).length <= 16 &&
					log.recollections.every(
						(r) =>
							r &&
							numeric(r.at) &&
							(r.momentStamp === undefined ||
								(text(r.momentStamp) && /^[a-f0-9]{32}$/.test(r.momentStamp))) &&
							[r.memoryId, r.cue].every((v) => text(v) && /^[a-f0-9]{32}$/.test(v)),
					))) &&
			(!("days" in log) ||
				log.days === undefined ||
				(Array.isArray(log.days) && log.days.length <= 14 && log.days.every(validRoutine))) &&
			[log.current, ...log.history].every(
				(s) =>
					s &&
					numeric(s.at) &&
					optional(s.busyUntil) &&
					flag(s.share) &&
					flag(s.completed) &&
					[s.status, s.mood, s.location, s.event, s.focus, s.goal, s.tomorrow].every(
						(v) => v === undefined || text(v),
					),
			)
		);
	}
	if (local.startsWith("memoryRules-")) {
		return (
			object(data) &&
			Object.values(data as import("@/stateV2/memoryLayers").MemoryRules).every(
				(rows) =>
					Array.isArray(rows) &&
					rows.every(
						(e) =>
							e &&
							numeric(e.at) &&
							optional(e.expires) &&
							text(e.correction) &&
							[0, 1, 2].includes(e.importance) &&
							(!e.mergedInto || text(e.mergedInto)) &&
							[
								"original",
								"event",
								"promise",
								"fact",
								"preference",
								"self",
								"relationship",
								"emotion",
							].includes(e.layer),
					),
			)
		);
	}
}

function validSetting(key: string, value: unknown) {
	if (key === clockKey) return validClock(value);
	if (key.startsWith("direct-present:")) return value === true;
	const local = key.replace(/^account\/[^/]+\//, "");
	if (/^firstContact\/[A-Za-z0-9_-]{1,128}$/.test(local))
		return Number.isFinite(value) || validContactWatch(value);
	if (local === "friendRequests") return inboxSchema.safeParse(value).success;
	if (local === "momentOutcomes") return momentOutcomes.safeParse(value).success;
	if (local === "virtualCalls") return validCalls(value);
	if (local === "worldAway") {
		const record = value as import("@/services/away").Away;
		return (
			Number.isFinite(record?.from) &&
			Number.isFinite(record.to) &&
			record.to >= record.from &&
			(record.limit === undefined || [0, 3, 6, 9].includes(record.limit)) &&
			[record.continuous, record.replay, record.acknowledged].every(
				(v) => v === undefined || typeof v === "boolean",
			) &&
			Array.isArray(record.attempts) &&
			record.attempts.every(
				(a) =>
					a &&
					Number.isFinite(a.at) &&
					(a.source === undefined || a.source === "local" || a.source === "hosted") &&
					[a.item, a.slot].every((v) => v === undefined || typeof v === "string") &&
					[a.actor, a.kind, a.id, a.result].every((v) => typeof v === "string"),
			)
		);
	}
	const valid = validContinuity(local, value);
	if (valid !== undefined) return valid;
	if (local.startsWith("privateFollowUp/")) {
		const plan = value as Partial<import("@/services/privateFollowUp").PrivateFollowUp>;
		return (
			typeof plan?.characterId === "string" &&
			(local === `privateFollowUp/${encodeURIComponent(plan.characterId)}` ||
				local ===
					`privateFollowUp/${encodeURIComponent(plan.characterId)}/${encodeURIComponent(plan.id ?? "")}`) &&
			(plan.repeat === undefined ||
				["once", "daily", "weekly", "monthly", "yearly"].includes(plan.repeat)) &&
			(plan.state === undefined ||
				["cancelled", "completed", "rescheduled"].includes(plan.state)) &&
			typeof plan.id === "string" &&
			typeof plan.sourceId === "string" &&
			typeof plan.quote === "string" &&
			Number.isFinite(plan.at) &&
			[plan.day, plan.closedAt, plan.revision].every(
				(v) => v === undefined || Number.isFinite(v),
			) &&
			(plan.notBefore === undefined || Number.isFinite(plan.notBefore))
		);
	}
	if (key.startsWith("group-gift-expiry/")) {
		const pending = value as { roomId: string; seq: number; at: number };
		return (
			typeof pending?.roomId === "string" &&
			Number.isSafeInteger(pending.seq) &&
			pending.seq > 0 &&
			Number.isFinite(pending.at) &&
			key === `group-gift-expiry/${JSON.stringify([pending.roomId, pending.seq])}`
		);
	}
	return isDurableStateKey(key);
}

export async function prepareRecovery(input: unknown) {
	const backup = input as Partial<Backup> | null;
	if (
		backup?.version !== 1 ||
		backup.format !== "small-iphone" ||
		!backup.tables ||
		persistentTables.some((name) => !Array.isArray(backup.tables?.[name]))
	)
		throw new Error("Unsupported backup");
	const data = backup.tables as Record<string, Record<string, unknown>[]>;
	for (const name of persistentTables) {
		const keyPath = appDB.table(name).schema.primKey.keyPath!;
		const keys = new Set<string>();
		for (const row of data[name]) {
			if (!row || typeof row !== "object" || Array.isArray(row))
				throw new Error("Invalid backup record");
			const key = Dexie.getByKeyPath(row, keyPath);
			const parts = Array.isArray(key) ? key : [key];
			if (
				!parts.every(
					(part) => (typeof part === "string" && part.length) || Number.isFinite(part),
				) ||
				keys.has(JSON.stringify(key))
			)
				throw new Error("Invalid backup record key");
			keys.add(JSON.stringify(key));
		}
	}
	for (const { key, value } of data.state) {
		if (typeof key !== "string" || !validSetting(key, value))
			throw new Error("Invalid backup setting");
	}
	const assetIds = new Set(data.assets.map(({ id }) => id));
	const required = new Set<string>();
	for (const name of persistentTables) {
		if (name !== "assets") collectMedia(data[name], required);
	}
	if ([...required].some((id) => !assetIds.has(id))) throw new MissingBackupMedia();
	for (const row of data.messages) {
		if (
			typeof row.thread !== "string" ||
			typeof row.id !== "string" ||
			!Number.isFinite(row.position) ||
			Number(row.position) < 0
		)
			throw new Error("Invalid backup message");
		const thread = JSON.parse(row.thread);
		if ((row.kind === "group" || row.kind === "notebook") && row.attachment) {
			const { id, name, type, lastModified } = row.attachment as Partial<AssetReference>;
			if (
				!assetIds.has(id) ||
				typeof name !== "string" ||
				typeof type !== "string" ||
				!Number.isFinite(lastModified)
			)
				throw new Error("Invalid backup attachment reference");
		}
		if (
			!Array.isArray(thread) ||
			thread.length !== 2 ||
			thread[0] !== row.kind ||
			typeof thread[1] !== "string"
		)
			throw new Error("Invalid backup conversation");
		const parts = JSON.parse(String(row.key));
		if (
			!Array.isArray(parts) ||
			parts.length !== 4 ||
			parts[0] !== row.kind ||
			parts[1] !== thread[1] ||
			parts[2] !== (row.kind === "group" ? row.seq : row.id) ||
			!Number.isSafeInteger(parts[3]) ||
			parts[3] < 0
		)
			throw new Error("Invalid message key");
		switch (row.kind) {
			case "direct":
				if (!row.message || (row.message as { id?: unknown }).id !== row.id)
					throw new Error("Invalid direct message");
				break;
			case "group":
				if (row.roomId !== thread[1] || row.seq !== row.position || typeof row.text !== "string")
					throw new Error("Invalid group message");
				break;
			case "notebook":
				if (thread[1] !== "file-transfer" && !/^account\/[^/]+\/file-transfer$/.test(thread[1]))
					throw new Error("Invalid notebook message");
				break;
			default:
				throw new Error("Invalid message kind");
		}
	}
	const assets: Record<string, unknown>[] = [];
	for (const { file, ...asset } of data.assets) {
		const decoded = decodeFile(file as FileBackup);
		if (
			typeof asset.id !== "string" ||
			(isMD5(asset.id) && (await getFileMD5(decoded)) !== asset.id.toLowerCase())
		)
			throw new MissingBackupMedia();
		assets.push({ ...asset, file: decoded });
	}
	const profileRow = data.state.find((row) => row.key === "allProfiles");
	const profiles = profileRow ? profileRow.value : initialProfiles;
	if (
		!Array.isArray(profiles) ||
		!profiles.some((profile) => profile?.id === "0") ||
		profiles.some(
			(profile) => typeof profile?.id !== "string" || typeof profile.nickname !== "string",
		) ||
		new Set(profiles.map((profile) => profile.id)).size !== profiles.length
	)
		throw new Error("Invalid profiles");
	for (const row of data.rooms) {
		if (row.circle === undefined) continue;
		const circle = row.circle as Circle;
		const members = [row.creatorId, ...(Array.isArray(row.memberIds) ? row.memberIds : [])];
		if (
			!validCircle(circle) ||
			!Array.isArray(row.memberIds) ||
			members.includes(circle.owner) ||
			members.includes("0") ||
			members.length > 8 ||
			!circle.marks.every(
				(m) => members.includes(m.actor) && (!m.target || members.includes(m.target)),
			) ||
			new Set(members).size !== members.length ||
			![...members, circle.owner].every((id) => profiles.some((p) => p.id === id))
		)
			throw new Error("Invalid circle");
	}
	return {
		messages: data.messages.length,
		assets: assets.length,
		accounts: profiles.length,
		restore: () => replaceData({ ...data, assets }),
	};
}

export async function recoverApplicationData(input: unknown) {
	await (await prepareRecovery(input)).restore();
}

async function replaceData(data: Record<string, unknown[]>) {
	await (await import("@/services/hostedLife")).suspendHosted(true);
	for (const row of data.state as { key: string; value: unknown }[])
		if (/(^|\/)worldAway$/.test(row.key)) row.value = { ...(row.value as object), replay: false };
	const tables = [...persistentTables, "leases"].map((name) => appDB.table(name));
	await appDB.transaction("rw", tables, async () => {
		for (const name of persistentTables) {
			const table = appDB.table(name);
			await table.clear();
			await table.bulkAdd(data[name]);
		}
		await appDB.leases.clear();
	});
}

export async function clearApplicationData() {
	if (worldId !== homeWorld) {
		await replaceData(Object.fromEntries(persistentTables.map((name) => [name, []])));
		for (const key of Object.keys(localStorage))
			if (key.startsWith(worldPrefix())) localStorage.removeItem(key);
		return;
	}
	await (await import("@/services/hostedLife")).suspendHosted(true);
	await Promise.all([appDB.name, ...legacyDatabaseNames].map((name) => Dexie.delete(name)));
	for (const key of Object.keys(localStorage))
		if (!key.startsWith("world/") && key !== worldPointer) localStorage.removeItem(key);
}

export async function clearImageAssets() {
	await inspectStorage("images");
}
