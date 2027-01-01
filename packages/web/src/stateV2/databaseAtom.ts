import { appDB } from "@/db/appDatabase";
import { readDirectRows, replaceDirectRows } from "@/db/messageRepository";
import { directMarker as pairMarker } from "./identity";
import { dequal } from "dequal/lite";
import { liveQuery } from "dexie";
import { type PrimitiveAtom, type SetStateAction, atom } from "jotai";
import { RESET } from "jotai/utils";
import type { TConversationItem } from "./conversation/typing";
import { mainStore } from "./store";

const seed = new Map<string, unknown>();
const hydrate = new Map<string, (value: unknown) => void>();
const pending = new Map<string, number>();
let ready = false;
let queue = Promise.resolve();
let writeError: unknown;
export const databaseWriteErrorAtom = atom(false);

export async function hydrateDatabaseAtoms() {
	const state = await appDB.state.toArray();
	for (const { key, value } of state) {
		if (!key.startsWith("direct-present:")) seed.set(key, value);
	}
	ready = true;
	for (const [key, set] of hydrate) set(seed.get(key));
}

type Identified = { id: string };
function identifiable(items: unknown[]): items is Identified[] {
	return (
		items.every(
			(item) => !!item && typeof item === "object" && typeof (item as Identified).id === "string",
		) && new Set(items.map((item) => (item as Identified).id)).size === items.length
	);
}

function mergeChange(previous: unknown, next: unknown, stored: unknown): unknown {
	if (dequal(previous, next)) return stored;
	if (
		Array.isArray(previous) &&
		Array.isArray(next) &&
		Array.isArray(stored) &&
		identifiable(previous) &&
		identifiable(next) &&
		identifiable(stored)
	) {
		const before = new Map(previous.map((item) => [item.id, item]));
		const after = new Map(next.map((item) => [item.id, item]));
		const filtered = stored.filter((item) => !before.has(item.id) || after.has(item.id));
		const result = filtered.map((item) =>
			before.has(item.id) && after.has(item.id)
				? (mergeChange(before.get(item.id), after.get(item.id), item) as Identified)
				: item,
		);
		const sharedOrder = (items: Identified[]) =>
			items.filter(({ id }) => before.has(id) && after.has(id)).map(({ id }) => id);
		if (!dequal(sharedOrder(previous), sharedOrder(next))) {
			const byId = new Map(result.map((item) => [item.id, item]));
			return [
				...next.flatMap((item) => byId.get(item.id) ?? (before.has(item.id) ? [] : [item])),
				...result.filter(({ id }) => !after.has(id)),
			];
		}
		for (const [index, item] of next.entries()) {
			if (before.has(item.id) || result.some(({ id }) => id === item.id)) continue;
			const following = next.slice(index + 1).find(({ id }) => result.some((row) => row.id === id));
			const at = following ? result.findIndex(({ id }) => id === following.id) : result.length;
			result.splice(at, 0, item);
		}
		return result;
	}
	if (
		previous &&
		next &&
		stored &&
		[previous, next, stored].every(
			(value) =>
				typeof value === "object" &&
				!Array.isArray(value) &&
				Object.getPrototypeOf(value) === Object.prototype,
		)
	) {
		const from = previous as Record<string, unknown>;
		const to = next as Record<string, unknown>;
		const out = { ...(stored as Record<string, unknown>) };
		for (const key of Object.keys(from))
			if (!Object.prototype.hasOwnProperty.call(to, key)) delete out[key];
		for (const [key, value] of Object.entries(to))
			if (!dequal(value, from[key])) out[key] = mergeChange(from[key], value, out[key]);
		return out;
	}
	return next;
}

export async function flushDatabaseWrites() {
	await queue;
	if (writeError) {
		const error = writeError;
		writeError = undefined;
		throw error;
	}
}

export default function atomWithDatabase<Value>(key: string, initial: Value) {
	const directId = key.startsWith("conversationList-")
		? key.slice("conversationList-".length)
		: undefined;
	const directMarker = directId === undefined ? "" : pairMarker(directId);
	const base: PrimitiveAtom<Value> = atom<Value>((seed.get(key) as Value | undefined) ?? initial);
	const sync = (value: unknown) => mainStore.set(base, (value as Value | undefined) ?? initial);
	hydrate.set(key, sync);
	const read = async () => {
		if (directId !== undefined) {
			const [messages, marker] = await Promise.all([
				readDirectRows(directId),
				appDB.state.get(directMarker),
			]);
			if (messages.length || marker) return messages.map(({ message }) => message) as Value;
			return initial;
		}
		const row = await appDB.state.get(key);
		return row ? (row.value as Value) : initial;
	};
	base.onMount = (set) => {
		if (!ready) return;
		const subscription = liveQuery(read).subscribe({
			next: (value) => {
				seed.set(key, value);
				if (!pending.get(key)) set((current: Value) => (dequal(current, value) ? current : value));
			},
			error: () => mainStore.set(databaseWriteErrorAtom, true),
		});
		return () => subscription.unsubscribe();
	};
	return atom<Value, [SetStateAction<Value> | typeof RESET], void>(
		(get) => get(base),
		(get, set, update: SetStateAction<Value> | typeof RESET) => {
			const previous = get(base);
			const next =
				update === RESET
					? initial
					: typeof update === "function"
						? (update as (value: Value) => Value)(previous)
						: update;
			if (update !== RESET && dequal(previous, next)) return;
			set(base, next);
			pending.set(key, (pending.get(key) ?? 0) + 1);
			queue = queue.then(async () => {
				try {
					const value = await appDB.transaction(
						"rw",
						[appDB.state, ...(directId === undefined ? [] : [appDB.messages])],
						async () => {
							const merged =
								update === RESET ? initial : (mergeChange(previous, next, await read()) as Value);
							if (directId !== undefined) {
								await replaceDirectRows(
									directId,
									update === RESET ? [] : (merged as TConversationItem[]),
								);
								if (update === RESET) await appDB.state.delete(directMarker);
								else await appDB.state.put({ key: directMarker, value: true });
							} else if (update === RESET) await appDB.state.delete(key);
							else await appDB.state.put({ key, value: merged });
							return merged;
						},
					);
					seed.set(key, value);
				} catch (error) {
					writeError = error;
					mainStore.set(databaseWriteErrorAtom, true);
					seed.set(key, await read().catch(() => previous));
				} finally {
					const remaining = (pending.get(key) ?? 1) - 1;
					if (remaining) pending.set(key, remaining);
					else {
						pending.delete(key);
						sync(seed.get(key));
					}
				}
			});
		},
	);
}

export async function readDurableValue<Value>(key: string, fallback: Value) {
	await flushDatabaseWrites();
	const row = await appDB.state.get(key);
	return row ? (row.value as Value) : fallback;
}

export function publishDurableSnapshot(key: string, value: unknown) {
	seed.set(key, value);
	if (!pending.get(key)) hydrate.get(key)?.(value);
}
