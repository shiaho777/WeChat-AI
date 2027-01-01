import { appDB } from "@/db/appDatabase";
import {
	directThread,
	messagesFor,
	orientDirectMessage,
	visibleDirect,
} from "@/db/messageRepository";
import i18n from "@/i18n";
import type { LaterInteractions } from "@/services/laterInteractions";
import { directOriginal, legacyGreeting, searchableOriginal } from "@/services/messageFacts";
import { liveQuery } from "dexie";
import { type TConversationItem, demoHistory } from "./conversation";
import { directMarker } from "./identity";
import { type MemoryRules, conceptTerms, factSlot, sharedMilestone } from "./memoryLayers";
import { worldNow } from "./world";

const pageSize = 2048;
export type DirectEntry = {
	hiddenFor?: string[];
	reference?: string;
	anchor?: string;
	user: boolean;
	id: string;
	text: string;
	at: number;
};
type Entry = DirectEntry;
type Block = { data: Promise<Entry[]>; close: () => void };
const cache = new Map<string, Block>();

function entries(messages: TConversationItem[]) {
	const result: Entry[] = [];
	for (const item of messages) {
		if (!visibleDirect(item) || legacyGreeting(item)) continue;
		const plain =
			item.type === "text" && !item.favoriteAttachment && item.textContent.length === 1
				? item.textContent[0]
				: undefined;
		const leaf =
			plain && "children" in plain && plain.children.length === 1 ? plain.children[0] : undefined;
		if (leaf && "text" in leaf && typeof leaf.text === "string" && leaf.text.trim()) {
			result.push({
				hiddenFor: item.hiddenFor,
				reference: item.type === "text" ? item.referenceId : undefined,
				user: item.role === "mine",
				anchor: item.role === "friend" ? item.replyAnchor : undefined,
				id: item.id,
				at: item.sendTimestamp ?? 0,
				text: leaf.text.normalize("NFKC").toLowerCase(),
			});
			continue;
		}
		const original = directOriginal(item);
		if (!original) continue;
		result.push({
			hiddenFor: item.hiddenFor,
			reference: item.type === "text" ? item.referenceId : undefined,
			user: item.role === "mine",
			anchor: item.role === "friend" ? item.replyAnchor : undefined,
			id: item.id,
			at: item.sendTimestamp ?? 0,
			text: searchableOriginal(original).normalize("NFKC").toLowerCase(),
		});
	}
	return result;
}

async function load(contact: string, start: number) {
	const rows = await appDB.transaction("r", appDB.messages, () =>
		messagesFor(directThread(contact), start, start + pageSize - 1).toArray(),
	);
	return entries(
		rows.flatMap((row) =>
			row.kind === "direct" ? [orientDirectMessage(contact, row.message)] : [],
		),
	);
}

function readBlock(contact: string, start: number) {
	const thread = directThread(contact);
	const key = JSON.stringify([thread.id, start, i18n.resolvedLanguage]);
	const saved = cache.get(key);
	if (saved) {
		cache.delete(key);
		cache.set(key, saved);
		return saved.data;
	}
	let close = () => {};
	const data = new Promise<Entry[]>((resolve, reject) => {
		const subscription = liveQuery(() => load(contact, start)).subscribe({
			next: (rows) => {
				resolve(rows);
				const block = cache.get(key);
				if (block?.close === close) block.data = Promise.resolve(rows);
			},
			error: (reason) => {
				if (cache.get(key)?.close === close) cache.delete(key);
				reject(reason);
			},
		});
		close = () => subscription.unsubscribe();
	});
	cache.set(key, { data, close });
	while (cache.size > 24) {
		const oldest = cache.keys().next().value!;
		const block = cache.get(oldest)!;
		cache.delete(oldest);
		void block.data.then(block.close, block.close);
	}
	return data;
}

export async function directCandidates(
	contact: string,
	words: string[],
	pinned: Set<string>,
	ignored: Set<string>,
	omit: ReadonlySet<string> | undefined,
	terms: (text: string) => Set<string>,
	limit: number,
	rules: MemoryRules,
	pairs = false,
	later?: LaterInteractions,
) {
	const selected = [...pinned].filter((id) => id.startsWith("direct:")).map((id) => id.slice(7));
	const latest = new Map<string, Entry>();
	const now = worldNow();
	const needed = new Set<string>();
	const milestones: string[] = [];
	const last = await messagesFor(directThread(contact)).last();
	let next: Entry | undefined;
	const ranked: { other?: string; user: boolean; id: string; at: number; score: number }[] = [];
	const scores = new Map<string, number>();
	const add = (rows: Entry[]) => {
		for (let i = rows.length - 1; i >= 0; i--) {
			const row = rows[i];
			const other = pairs
				? row.anchor ?? (row.user && next?.anchor === row.id ? next.id : undefined)
				: undefined;
			next = row;
			const { id, text, at } = row;
			const key = `direct:${id}`;
			const edit = rules[key]?.at(-1);
			later?.visit(
				row,
				!row.hiddenFor?.includes(contact) &&
					!ignored.has(key) &&
					!edit?.correction.trim() &&
					!edit?.mergedInto &&
					!(edit?.expires && edit.expires <= now),
				omit,
			);
			if (ignored.has(key) || edit?.mergedInto || (edit?.expires && edit.expires <= now)) continue;
			const value = edit?.correction.trim() || text;
			const slot = row.user ? factSlot(value) : undefined;
			if (row.user && !omit?.has(key)) {
				if (milestones.length < 4 && sharedMilestone(value)) milestones.push(id);
			}
			if (slot && (!slot.startsWith("like:") || edit || pinned.has(key))) needed.add(slot);
			if (slot && (!latest.has(slot) || latest.get(slot)!.at < at)) latest.set(slot, row);
			if (pinned.has(key) || omit?.has(key) || !words.length) continue;
			let score = scores.get(text);
			if (score === undefined) {
				if (
					!words.some((word) => text.includes(word)) &&
					!conceptTerms(text).some((term) => words.includes(term))
				)
					continue;
				const indexed = terms(text);
				score = words.reduce((sum, word) => sum + Number(indexed.has(word)), 0);
				if (scores.size < 1024) scores.set(text, score);
			}
			if (slot) needed.add(slot);
			ranked.push({ user: row.user, id, at, score, other });
		}
	};
	if (!last && !(await appDB.state.get(directMarker(contact)))) add(entries(demoHistory(contact)));
	const lastPosition = last?.position ?? -1;
	for (let page = Math.floor(lastPosition / pageSize); page >= 0; ) {
		const batch: Promise<Entry[]>[] = [];
		while (page >= 0 && batch.length < 6) {
			const start = page-- * pageSize;
			batch.push(
				lastPosition - start + 1 >= pageSize ? readBlock(contact, start) : load(contact, start),
			);
		}
		for (const rows of await Promise.all(batch)) add(rows);
	}
	ranked.sort((a, b) => b.score - a.score || b.at - a.at);
	return [
		...new Set([
			...selected,
			...(later?.candidates().flatMap((x) => x.ids.map((id) => id.slice(7))) ?? []),
			...milestones,
			...ranked
				.slice(0, Math.max(64, limit * 8))
				.flatMap((row) => (row.other ? [row.id, row.other] : [row.id])),
			...[...latest].filter(([slot]) => needed.has(slot)).map(([, row]) => row.id),
		]),
	];
}
