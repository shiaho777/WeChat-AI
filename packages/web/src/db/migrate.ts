import type { GroupEvent } from "@/pages/wechat/group/groupState";
import type { NotebookItem } from "@/pages/wechat/index/notebookStore";
import type { TConversationItem } from "@/stateV2/conversation";
import { homeWorld, worldId } from "@/stateV2/world";
import Dexie from "dexie";
import SparkMD5 from "spark-md5";
import { APP_DB_NAME, type AssetRow, type StateRow, appDB } from "./appDatabase";
import {
	assetReference,
	directMessageRows,
	groupMessageRow,
	notebookMessageRow,
} from "./messageRepository";

export const legacyDatabaseNames = [
	"RoleplayGroupsDB",
	"ContactMemoryDB",
	"FileTransferNotebookDB",
	"HashAssetsDB",
	"AgentAutomationDB",
];
export const durableStateKeys = [
	"worldClock",
	"worldAway",
	"virtualCalls",
	"dialogueList",
	"feedList",
	"momentActivityRead",
	"momentDraft",
	"momentOutcomes",
	"wallet",
	"allProfiles",
	"starterNamesVersion",
	"agentMemories",
	"agentDrafts",
	"myFavorites",
	"mySavedEmoji",
	"recentUsedEmoji",
	"additionalChatPins",
	"agentAutomationRuntime",
	"modelLedger",
	"peerBonds",
	"peerMeetings",
];
export const isDurableStateKey = (storedKey: string) => {
	const key = storedKey.replace(/^account\/[^/]+\//, "");
	return (
		storedKey.startsWith("chat-payment:") ||
		durableStateKeys.includes(key) ||
		key === "receiveCodes" ||
		key === "friendRequests" ||
		key === "invoiceTitles" ||
		key === "notebookUnread" ||
		key.startsWith("life/") ||
		key.startsWith("stories-") ||
		key.startsWith("memoryRules-") ||
		key.startsWith("memoryPins-") ||
		key === "journal" ||
		key.startsWith("messagePin/") ||
		key.startsWith("conversationDraft-") ||
		key.startsWith("groupDraft-")
	);
};

export const completeKey = "legacy-import-v1";
const lockKey = "legacy-import-lock";
const progressKey = "legacy-import-progress";
const leaseDuration = 45_000;
const batchSize = 150;
type Lock = { owner: string; until: number };
type Progress = { digest: string; offsets: Record<string, number> };

async function readLegacyDB(name: string, tables: string[]) {
	if (!(await Dexie.exists(name))) return {};
	const source = new Dexie(name, { autoOpen: false });
	try {
		await source.open();
		const available = tables.filter((table) => source.tables.some(({ name }) => name === table));
		if (!available.length) return {};
		return await source.transaction(
			"r",
			available.map((table) => source.table(table)),
			async () =>
				Object.fromEntries(
					await Promise.all(
						available.map(async (table) => [table, await source.table(table).toArray()] as const),
					),
				),
		);
	} finally {
		source.close();
	}
}

function readLegacyState() {
	const state: StateRow[] = [];
	const conversations: [string, TConversationItem[]][] = [];
	const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
		.filter((key): key is string => !!key)
		.sort();
	for (const key of keys) {
		if (!key.startsWith("conversationList-") && !isDurableStateKey(key)) continue;
		const raw = localStorage.getItem(key);
		if (raw === null) continue;
		const value: unknown = JSON.parse(raw);
		if (key.startsWith("conversationList-")) {
			if (
				!Array.isArray(value) ||
				value.some((message) => !message || typeof message.id !== "string")
			)
				throw new Error("invalid conversation");
			const id = key.slice("conversationList-".length);
			conversations.push([id, value]);
			state.push({ key: `direct-present:${id}`, value: true });
		} else {
			state.push({ key, value });
		}
	}
	return { state, conversations };
}

async function snapshotLegacy() {
	const local = readLegacyState();
	const [groups, recall, notebook, images] = await Promise.all([
		readLegacyDB("RoleplayGroupsDB", ["rooms", "events", "memories", "revisions", "traces"]),
		readLegacyDB("ContactMemoryDB", ["ignored", "runs"]),
		readLegacyDB("FileTransferNotebookDB", ["items"]),
		readLegacyDB("HashAssetsDB", ["images"]),
	]);
	const assets = new Map<string, AssetRow>();
	const files: unknown[] = [];
	for (const { id, file } of (images.images ?? []) as AssetRow[]) {
		if (!(file instanceof File)) continue;
		const ref = await assetReference(file);
		assets.set(id, { id, file, legacy: true });
		files.push([id, ref]);
	}
	const items = await Promise.all(
		((notebook.items ?? []) as NotebookItem[]).map(async ({ file, ...item }) => {
			const attachment = file && (await assetReference(file));
			if (attachment && file && !assets.has(attachment.id))
				assets.set(attachment.id, { id: attachment.id, file });
			return notebookMessageRow({ ...item, attachment }, { kind: "notebook", id: "file-transfer" });
		}),
	);
	const messages = [
		...local.conversations.flatMap(([id, rows]) => directMessageRows(id, rows, "0")),
		...((groups.events ?? []) as GroupEvent[]).map(groupMessageRow),
		...items,
	];
	const data = {
		state: local.state,
		messages,
		rooms: groups.rooms ?? [],
		memories: groups.memories ?? [],
		revisions: groups.revisions ?? [],
		traces: groups.traces ?? [],
		ignored: recall.ignored ?? [],
		runs: recall.runs ?? [],
	};
	const digest = SparkMD5.hash(JSON.stringify([data, files]));
	return { data: { ...data, assets: [...assets.values()] }, digest };
}

async function ownLock(owner: string) {
	const lock = (await appDB.meta.get(lockKey))?.value as Lock | undefined;
	if (lock?.owner !== owner || lock.until <= Date.now()) throw new Error("migration lease expired");
	await appDB.meta.put({ key: lockKey, value: { owner, until: Date.now() + leaseDuration } });
}

async function verifyImportedTable(name: string, rows: unknown[]) {
	const table = appDB.table(name);
	if ((await table.count()) !== rows.length) throw new Error(`migration count mismatch: ${name}`);
	for (let offset = 0; offset < rows.length; offset += batchSize) {
		const batch = rows.slice(offset, offset + batchSize);
		const imported = await table.bulkGet(
			batch.map((row) => Dexie.getByKeyPath(row as object, table.schema.primKey.keyPath!)),
		);
		if (name === "assets") {
			const files = async (assets: (AssetRow | undefined)[]) =>
				Promise.all(
					assets.map(
						async (asset) => asset && [asset.id, asset.legacy, await assetReference(asset.file)],
					),
				);
			const [expected, actual] = await Promise.all([files(batch as AssetRow[]), files(imported)]);
			if (JSON.stringify(expected) === JSON.stringify(actual)) continue;
		} else if (JSON.stringify(imported) === JSON.stringify(batch)) continue;
		throw new Error(`migration data mismatch: ${name}`);
	}
}

async function migrate(owner: string) {
	const lock = await appDB.transaction("rw", appDB.meta, async () => {
		if (await appDB.meta.get(completeKey)) return "complete";
		const current = (await appDB.meta.get(lockKey))?.value as Lock | undefined;
		if (current && current.until > Date.now()) return "busy";
		await appDB.meta.put({ key: lockKey, value: { owner, until: Date.now() + leaseDuration } });
		return "acquired";
	});
	if (lock !== "acquired") return lock;
	const timer = window.setInterval(() => {
		void appDB.transaction("rw", appDB.meta, () => ownLock(owner)).catch(() => {});
	}, leaseDuration / 3);
	try {
		const snapshot = await snapshotLegacy();
		const previous = (await appDB.meta.get(progressKey))?.value as Progress | undefined;
		const progress: Progress =
			previous?.digest === snapshot.digest ? previous : { digest: snapshot.digest, offsets: {} };
		for (const [name, rows] of Object.entries(snapshot.data)) {
			const table = appDB.table(name);
			if (!(name in progress.offsets)) {
				await appDB.transaction("rw", appDB.meta, table, async () => {
					await ownLock(owner);
					await table.clear();
					progress.offsets[name] = 0;
					await appDB.meta.put({ key: progressKey, value: progress });
				});
			}
			for (let offset = progress.offsets[name]; offset < rows.length; offset += batchSize) {
				await appDB.transaction("rw", appDB.meta, table, async () => {
					await ownLock(owner);
					await table.bulkPut(rows.slice(offset, offset + batchSize));
					progress.offsets[name] = Math.min(offset + batchSize, rows.length);
					await appDB.meta.put({ key: progressKey, value: progress });
				});
			}
		}
		try {
			for (const [name, rows] of Object.entries(snapshot.data)) {
				await verifyImportedTable(name, rows);
			}
		} catch (error) {
			await appDB.transaction("rw", appDB.meta, async () => {
				await ownLock(owner);
				await appDB.meta.delete(progressKey);
			});
			throw error;
		}
		if ((await snapshotLegacy()).digest !== snapshot.digest)
			throw new Error("legacy records changed during migration");
		await appDB.transaction("rw", appDB.meta, async () => {
			await ownLock(owner);
			await appDB.meta.put({
				key: completeKey,
				value: { digest: snapshot.digest, at: Date.now() },
			});
			await appDB.meta.delete(progressKey);
		});
		return "complete";
	} finally {
		window.clearInterval(timer);
		await appDB.transaction("rw", appDB.meta, async () => {
			const lock = (await appDB.meta.get(lockKey))?.value as Lock | undefined;
			if (lock?.owner === owner) await appDB.meta.delete(lockKey);
		});
	}
}

export async function initializeDatabase() {
	await appDB.open();
	if (await appDB.meta.get(completeKey)) return;
	if (worldId !== homeWorld) throw new Error("Missing world");
	const owner = crypto.randomUUID();
	const resumeImport = async () => {
		while ((await migrate(owner)) === "busy") {
			await new Promise((resolve) => window.setTimeout(resolve, 500));
		}
	};
	if (navigator.locks) await navigator.locks.request(APP_DB_NAME, resumeImport);
	else await resumeImport();
}
