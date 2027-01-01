import type { GroupRoom } from "@/pages/wechat/group/groupState";
import { conversationPath } from "@/router/paths";
import type { ChatPayment } from "@/services/chatCards";
import { directOriginal } from "@/services/messageFacts";
import type { PrivateFollowUp } from "@/services/privateFollowUp";
import { demoHistory } from "@/stateV2/conversation";
import { flushDatabaseWrites } from "@/stateV2/databaseAtom";
import { type IDialogueItem, initialDialogues, withDialogueMessage } from "@/stateV2/dialogueList";
import { accountKey, activeAccount, directMarker, primaryAccount } from "@/stateV2/identity";
import { type TStateWallet, applyWalletEntry, initialWallet } from "@/stateV2/wallet";
import {
	clockKey,
	homeWorld,
	setClockValue,
	validClock,
	worldId,
	worldNow,
	worldPointer,
	worldPrefix,
} from "@/stateV2/world";
import Dexie from "dexie";
import { nanoid } from "nanoid";
import {
	type DirectMessageRow,
	type MessageRow,
	type StateRow,
	appDB,
	databaseName,
	openWorldDatabase,
	threadKey,
} from "./appDatabase";
import { persistentTables } from "./backup";
import { directMessageRows, directThread, visibleDirect } from "./messageRepository";
import { completeKey } from "./migrate";

export const worldsPath = "/wechat/my/settings/worlds";
export type Fork = { peer: string; message: string; owner: string };
export type World = { id: string; name: string; created: number; source?: string; fork?: Fork };
const descriptionKey = (id: string) => `world/${id}/info`;
function exists(id: string) {
	return (
		id === homeWorld ||
		(/^[A-Za-z0-9_-]{21}$/.test(id) && !!localStorage.getItem(descriptionKey(id)))
	);
}
export function listWorlds() {
	const worlds: World[] = [];
	for (const key of Object.keys(localStorage)) {
		if (!/^world\/(home|[A-Za-z0-9_-]{21})\/info$/.test(key)) continue;
		try {
			const row = JSON.parse(localStorage.getItem(key) ?? "null");
			if (row && descriptionKey(row.id) === key && typeof row.name === "string") worlds.push(row);
		} catch {}
	}
	if (!worlds.some((w) => w.id === homeWorld)) worlds.push({ id: homeWorld, name: "", created: 0 });
	return worlds.sort((a, b) => a.created - b.created);
}
function writeInfo(row: World) {
	const name = row.name.trim().slice(0, 48);
	if (!name) throw new Error("Empty name");
	localStorage.setItem(descriptionKey(row.id), JSON.stringify({ ...row, name }));
}
export function renameWorld(id: string, name: string) {
	const world = listWorlds().find((w) => w.id === id);
	if (world) writeInfo({ ...world, name });
}
export async function enterWorld(id: string) {
	await flushDatabaseWrites();
	const world = listWorlds().find((w) => w.id === id);
	if (!world || !exists(id) || (id !== homeWorld && !(await Dexie.exists(databaseName(id)))))
		throw new Error("Unknown world");
	await (await import("@/services/hostedLife")).suspendHosted();
	const fork = world.fork;
	if (fork) sessionStorage.setItem(`${worldPrefix(id)}smallIPhone.activeAccount`, fork.owner);
	localStorage.setItem(worldPointer, id);
	location.replace(fork ? conversationPath(fork.peer) : `${worldsPath}?tab=saves`);
}
const clearKeys = (id: string) => {
	for (const key of Object.keys(localStorage))
		if (key.startsWith(worldPrefix(id))) localStorage.removeItem(key);
	sessionStorage.removeItem(`${worldPrefix(id)}smallIPhone.activeAccount`);
};
export async function deleteWorld(id: string) {
	if (!exists(id) || [homeWorld, worldId, localStorage.getItem(worldPointer)].includes(id))
		throw new Error("Active world");
	await Dexie.delete(databaseName(id));
	clearKeys(id);
}
type Snapshot = Record<string, unknown[]>;
function branch(data: Snapshot, fork: Fork) {
	const { peer, message, owner } = fork;
	const thread = threadKey(directThread(peer));
	const messages = data.messages as MessageRow[];
	const states = new Map((data.state as StateRow[]).map((row) => [row.key, row.value]));
	const rows = messages
		.filter((m): m is DirectMessageRow => m.kind === "direct" && m.thread === thread)
		.sort((a, b) => a.position - b.position);
	if (!rows.length && !states.has(directMarker(peer)))
		rows.push(...directMessageRows(peer, demoHistory(peer)));
	const cut = rows.findIndex((m) => m.id === message && visibleDirect(m.message));
	if (cut < 0) throw new Error("Missing source");
	const keep = rows.slice(0, cut + 1);
	const removed = new Set(rows.slice(cut + 1).map((r) => r.id));
	const refs = new Set([...removed].map((id) => `direct:${id}`));
	data.messages = [...messages.filter((m) => m.thread !== thread), ...keep];
	states.set(directMarker(peer), true);
	for (const id of removed) {
		const key = `chat-payment:${JSON.stringify([directMarker(peer), id])}`;
		const payment = states.get(key) as ChatPayment | undefined;
		if (payment?.status === "awaiting") {
			const walletKey = accountKey("wallet", payment.sender);
			const previous = (states.get(walletKey) as TStateWallet | undefined) ?? initialWallet;
			const refund = applyWalletEntry(previous, {
				id: `${key}:rejected`,
				kind: "receive",
				timestamp: worldNow(),
				cents: payment.cents,
				giftPeer: payment.recipient,
				chatPayment: { messageId: id, kind: payment.type, refund: true },
			});
			if (refund === previous) throw new Error("Refund failed");
			states.set(walletKey, refund);
		}
		states.delete(key);
	}
	for (const [account, other] of [
		[owner, peer],
		[peer, owner],
	]) {
		const key = (name: string) => accountKey(name, account);
		const list = (states.get(key("dialogueList")) ?? initialDialogues(account)) as IDialogueItem[];
		const last = keep
			.slice()
			.reverse()
			.find((m) => visibleDirect(m.message, account));
		const next = last
			? withDialogueMessage(
					list,
					other,
					directOriginal(last.message)?.text.slice(0, 100) ?? "",
					last.at ?? 0,
				)
			: list.filter((d) => d.friendId !== other);
		states.set(
			key("dialogueList"),
			next.map((d) => (d.friendId === other ? { ...d, unreadMarkNumber: 0 } : d)),
		);
		const plans = key(`privateFollowUp/${encodeURIComponent(other)}`);
		for (const [k, v] of states)
			if (
				(k === plans || k.startsWith(`${plans}/`)) &&
				removed.has((v as PrivateFollowUp).sourceId)
			)
				states.delete(k);
		states.delete(key(`conversationDraft-${other}`));
		const pin = key(`messagePin/direct/${encodeURIComponent(other)}`);
		if (removed.has(states.get(pin) as string)) states.delete(pin);
		const rules = states.get(key(`memoryRules-${other}`)) as
			| Record<string, { mergedInto?: string }[]>
			| undefined;
		if (rules)
			for (const [id, edits] of Object.entries(rules)) {
				if (refs.has(id)) delete rules[id];
				else
					for (const edit of edits)
						if (edit.mergedInto && refs.has(edit.mergedInto)) edit.mergedInto = undefined;
			}
		const pins = states.get(key(`memoryPins-${other}`)) as string[] | undefined;
		if (pins)
			states.set(
				key(`memoryPins-${other}`),
				pins.filter((s) => !refs.has(s)),
			);
		const runtime = states.get(key("agentAutomationRuntime")) as
			| { activity: { characterId: string; action: string }[] }
			| undefined;
		if (runtime)
			runtime.activity = runtime.activity.filter(
				(r) => r.characterId !== other || r.action !== "initiative",
			);
		data.ignored = (data.ignored as { contactId: string; recordId: string }[]).filter(
			(i) => i.contactId !== key(other) || !refs.has(i.recordId),
		);
		data.runs = (data.runs as { contactId: string; owner?: string }[]).filter(
			(r) => (r.owner ?? primaryAccount) !== account || r.contactId !== other,
		);
	}
	data.state = Array.from(states, ([key, value]) => ({ key, value }));
}
async function snapshot() {
	return appDB.transaction(
		"r",
		persistentTables.map((name) => appDB.table(name)),
		async () =>
			Object.fromEntries(
				await Promise.all(
					persistentTables.map(async (name) => [name, await appDB.table(name).toArray()]),
				),
			),
	) as Promise<Snapshot>;
}
export async function createWorld(name: string, copy: boolean, from?: Omit<Fork, "owner">) {
	await flushDatabaseWrites();
	const id = nanoid();
	const db = openWorldDatabase(id);
	const fork = from ? { ...from, owner: activeAccount } : undefined;
	try {
		const data = copy || fork ? await snapshot() : undefined;
		if (data) {
			if (fork) branch(data, fork);
			for (const r of data.rooms as GroupRoom[]) {
				r.turnLease = undefined;
				r.index.lease = undefined;
			}
			data.state = (data.state as StateRow[]).filter((r) => !/(^|\/)worldAway$/.test(r.key));
		}
		await db.transaction("rw", db.tables, async () => {
			if (data) for (const table of persistentTables) await db.table(table).bulkAdd(data[table]);
			await db.meta.put({ key: completeKey, value: { at: Date.now() } });
		});
		if (data) {
			const prefix = worldPrefix();
			for (const key of Object.keys(localStorage)) {
				if (!key.startsWith(prefix)) continue;
				const local = key.slice(prefix.length);
				if (
					!/^(roleplayApiSettings|smallIPhone\.speechSettings\.v1|(?:account\/[^/]+\/)?agentAutomationSettings)$/.test(
						local,
					)
				)
					continue;
				const raw = localStorage.getItem(key);
				if (raw) localStorage.setItem(worldPrefix(id) + local, raw);
			}
		}
		writeInfo({ id, name, created: Date.now(), source: data ? worldId : undefined, fork });
	} catch (error) {
		db.close();
		clearKeys(id);
		await Dexie.delete(db.name);
		throw error;
	} finally {
		db.close();
	}
	if (copy && !fork)
		sessionStorage.setItem(`${worldPrefix(id)}smallIPhone.activeAccount`, activeAccount);
	await enterWorld(id);
}
export async function saveClock(anchor = worldNow(), speed = 1) {
	const value = { anchor, speed, since: Date.now() };
	if (!validClock(value)) throw new Error("Invalid clock");
	await appDB.state.put({ key: clockKey, value });
	setClockValue(value);
	window.dispatchEvent(new Event("world-change"));
}
