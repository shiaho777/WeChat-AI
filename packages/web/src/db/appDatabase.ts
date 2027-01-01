import type {
	GroupEvent,
	GroupMemory,
	GroupRoom,
	GroupTrace,
} from "@/pages/wechat/group/groupState";
import type { NotebookItem } from "@/pages/wechat/index/notebookStore";
import type { ContactMemoryRun } from "@/stateV2/contactMemory";
import type { TConversationItem } from "@/stateV2/conversation";
import { homeWorld, worldId } from "@/stateV2/world";
import Dexie, { type Table } from "dexie";

export type ThreadRef = { kind: "direct" | "group" | "notebook"; id: string };
import { accountNotebook } from "@/stateV2/identity";

export const notebookThread: ThreadRef = { kind: "notebook", id: accountNotebook() };
export const threadKey = ({ kind, id }: ThreadRef) => JSON.stringify([kind, id]);
export const messageKey = (thread: ThreadRef, id: string | number, occurrence = 0) =>
	JSON.stringify([thread.kind, thread.id, id, occurrence]);

type MessageBase = { key: string; thread: string; position: number; id: string; at?: number };
export type DirectMessageRow = MessageBase & { kind: "direct"; message: TConversationItem };
export type AssetReference = { id: string; name: string; type: string; lastModified: number };
export type GroupMessageRow = MessageBase & GroupEvent & { kind: "group" };
export type NotebookMessageRow = MessageBase &
	Omit<NotebookItem, "file" | "asset"> & {
		kind: "notebook";
		attachment?: AssetReference;
	};
export type MessageRow = DirectMessageRow | GroupMessageRow | NotebookMessageRow;
export type AssetRow = { id: string; file: File; legacy?: boolean; storedAt?: number };
export type StateRow = { key: string; value: unknown };
export type AgentLease = {
	id: string;
	owner: string;
	expires: number;
	priority?: number;
	lock?: string;
};
export type IgnoredMemory = { contactId: string; recordId: string };

export const databaseName = (id: string) =>
	id === homeWorld ? "SmallIPhoneDB" : `SmallIPhoneDB-world-${id}`;
export const APP_DB_NAME = databaseName(worldId);
export function openWorldDatabase(id: string) {
	const appDB = new Dexie(databaseName(id)) as Dexie & {
		messages: Table<MessageRow, string>;
		assets: Table<AssetRow, string>;
		state: Table<StateRow, string>;
		rooms: Table<GroupRoom, string>;
		memories: Table<GroupMemory, [string, string]>;
		revisions: Table<GroupMemory, [string, string, number]>;
		traces: Table<GroupTrace, string>;
		ignored: Table<IgnoredMemory, [string, string]>;
		runs: Table<ContactMemoryRun, string>;
		leases: Table<AgentLease, string>;
		meta: Table<StateRow, string>;
	};

	appDB.version(1).stores({
		messages: "key, [thread+position], [thread+at], [kind+id], kind",
		assets: "id",
		state: "key",
		rooms: "id, lastAt, *memberIds",
		memories: "[roomId+id], roomId, updatedAt",
		revisions: "[roomId+id+revision], roomId, updatedAt",
		traces: "id, roomId, at, [actorId+at]",
		ignored: "[contactId+recordId], contactId",
		runs: "id, at, [contactId+at]",
		leases: "id",
		meta: "key",
	});

	appDB.version(2).stores({
		messages: "key, [thread+position], [thread+at], [kind+id], kind, [roomId+actorId+seq]",
	});

	return appDB;
}
export const appDB = openWorldDatabase(worldId);
