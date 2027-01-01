import { appDB } from "@/db/appDatabase";
import { readDirectMessage, readDirectMessagesById } from "@/stateV2/conversation";
import { accountKey } from "@/stateV2/identity";
import { worldNow } from "@/stateV2/world";
import { nanoid } from "nanoid";
import { directOriginal } from "./messageFacts";

export const repetitions = ["once", "daily", "weekly", "monthly", "yearly"] as const;
export type Repeat = (typeof repetitions)[number];
export type PrivateFollowUp = {
	id: string;
	characterId: string;
	sourceId: string;
	quote: string;
	at: number;
	notBefore?: number;
	repeat?: Repeat;
	day?: number;
	series?: string;
	revision?: number;
	state?: "completed" | "cancelled" | "rescheduled";
	closedAt?: number;
};
export type FollowUpChange = {
	expected: string | null;
	revision?: number;
	next?: PrivateFollowUp;
	fromSource?: { id: string; quote: string };
	finish?: PrivateFollowUp["state"];
	more?: FollowUpChange[];
};
const prefix = accountKey("privateFollowUp/");
const base = (id: string) => prefix + encodeURIComponent(id);
const key = (plan: PrivateFollowUp) => `${base(plan.characterId)}/${encodeURIComponent(plan.id)}`;
export const dueAt = (plan: PrivateFollowUp) => Math.max(plan.at, plan.notBefore ?? 0);
export const localTime = (at: number) =>
	new Date(at).toLocaleString("sv-SE").slice(0, 16).replace(" ", "T");

async function listFollowUps(pending = false, contact?: string) {
	const rows = (await appDB.state.where("key").startsWith(prefix).toArray())
		.map((r) => r.value as PrivateFollowUp)
		.filter((p) => (!pending || !p.state) && (!contact || p.characterId === contact))
		.sort(
			(a, b) =>
				Number(!!a.state) - Number(!!b.state) ||
				(a.state ? (b.closedAt ?? 0) - (a.closedAt ?? 0) : dueAt(a) - dueAt(b)),
		);
	const available = new Set<PrivateFollowUp>();
	await Promise.all(
		[...new Set(rows.map((p) => p.characterId))].map(async (contact) => {
			const plans = rows.filter((p) => p.characterId === contact);
			const ids = [...new Set(plans.map((p) => p.sourceId))];
			const [messages, ignored] = await Promise.all([
				readDirectMessagesById(contact, ids),
				appDB.ignored.bulkGet(ids.map((id) => [accountKey(contact), `direct:${id}`])),
			]);
			const hidden = new Set(ids.filter((_, i) => ignored[i]));
			const sources = new Map(
				messages.flatMap((m) =>
					m && m.role === "mine" && !hidden.has(m.id)
						? [[m.id, directOriginal(m)?.text] as const]
						: [],
				),
			);
			for (const plan of plans)
				if (sources.get(plan.sourceId)?.includes(plan.quote)) available.add(plan);
		}),
	);
	return rows.filter((p) => available.has(p));
}
export function allFollowUps() {
	return listFollowUps();
}
export function privateFollowUps(contact?: string) {
	return listFollowUps(true, contact);
}
export async function readPrivateFollowUp(id: string) {
	return (await privateFollowUps()).find((plan) => plan.characterId === id);
}

export function nextOccurrence(plan: PrivateFollowUp, now = worldNow()) {
	if (!plan.repeat || plan.repeat === "once") return;
	const at = new Date(plan.at);
	const day = plan.day ?? at.getDate();
	const month = at.getMonth();
	const today = new Date(now);
	if (plan.repeat === "monthly" || plan.repeat === "yearly") {
		const step = plan.repeat === "yearly" ? 12 : 1;
		const elapsed = (today.getFullYear() - at.getFullYear()) * 12 + today.getMonth() - month;
		at.setDate(1);
		at.setMonth(month + Math.max(1, Math.floor(elapsed / step)) * step);
		const clamp = () =>
			at.setDate(Math.min(day, new Date(at.getFullYear(), at.getMonth() + 1, 0).getDate()));
		clamp();
		if (at.getTime() <= now) {
			at.setDate(1);
			at.setMonth(at.getMonth() + step);
			clamp();
		}
	} else {
		const step = plan.repeat === "weekly" ? 7 : 1;
		at.setDate(at.getDate() + Math.max(1, Math.floor((now - plan.at) / 86400000 / step)) * step);
		while (at.getTime() <= now) at.setDate(at.getDate() + step);
	}
	return {
		...plan,
		id: nanoid(),
		series: plan.series ?? plan.id,
		day,
		at: at.getTime(),
		revision: 0,
		notBefore: undefined,
	};
}

export function finishPlan(
	plan: PrivateFollowUp,
	finish: "completed" | "cancelled",
): FollowUpChange {
	return {
		expected: plan.id,
		revision: plan.revision ?? 0,
		finish,
		next: finish === "completed" ? nextOccurrence(plan) : undefined,
	};
}

export function changeFollowUp(contactId: string, change: FollowUpChange) {
	return appDB.transaction("rw", appDB.state, async () => {
		const changes = [change, ...(change.more ?? [])];
		const writes = new Map<string, PrivateFollowUp>();
		const claimed = new Set<string>();
		let clearLegacy = false;
		for (const part of changes) {
			const { expected, next } = part;
			if (expected !== null) {
				if (claimed.has(expected)) return false;
				claimed.add(expected);
				const currentKey = `${base(contactId)}/${encodeURIComponent(expected)}`;
				const stored = await appDB.state.get(currentKey);
				const old = (stored ?? (await appDB.state.get(base(contactId))))?.value as
					| PrivateFollowUp
					| undefined;
				if (
					!old ||
					old.id !== expected ||
					old.characterId !== contactId ||
					old.state ||
					(part.revision !== undefined && (old.revision ?? 0) !== part.revision)
				)
					return false;
				if (!stored) clearLegacy = true;
				writes.set(
					currentKey,
					next?.id === old.id
						? { ...next, revision: (old.revision ?? 0) + 1 }
						: {
								...old,
								closedAt: worldNow(),
								state: part.finish ?? (next ? "rescheduled" : "cancelled"),
							},
				);
			}
			if (next) {
				if (
					next.characterId !== contactId ||
					!next.quote.trim() ||
					!Number.isFinite(next.at) ||
					!next.id ||
					!next.sourceId ||
					next.state
				)
					return false;
				if (next.id !== expected) {
					if (writes.has(key(next)) || (await appDB.state.get(key(next)))) return false;
					writes.set(key(next), next);
				}
			}
		}
		if (clearLegacy) await appDB.state.delete(base(contactId));
		await appDB.state.bulkPut([...writes].map(([key, value]) => ({ key, value })));
		return true;
	});
}
export async function scheduleMessage(
	characterId: string,
	sourceId: string,
	at: number,
	repeat: Repeat,
) {
	if (!(at > worldNow())) return false;
	return appDB.transaction("rw", appDB.state, appDB.messages, appDB.ignored, async () => {
		const item = await readDirectMessage(characterId, sourceId);
		const quote = item && directOriginal(item)?.text.trim().slice(0, 350);
		if (
			!quote ||
			item?.role !== "mine" ||
			(await appDB.ignored.get([accountKey(characterId), `direct:${sourceId}`]))
		)
			return false;
		return changeFollowUp(characterId, {
			expected: null,
			next: { id: nanoid(), characterId, sourceId, quote, at, repeat },
		});
	});
}
export function followUpDecision(
	raw: string,
	source: { id: string; text: string },
	characterId: string,
	enabled: boolean,
	pending: PrivateFollowUp[] | PrivateFollowUp = [],
) {
	const plans = Array.isArray(pending) ? pending : [pending];
	const pattern = /\[(约聊|取消约聊|改约|完成约聊)(?:[:：]([^\]\r\n]*))?\]/g;
	const text = raw.replace(pattern, "").trim();
	const changes: FollowUpChange[] = [];
	const seen = new Set<string>();
	if (enabled)
		for (const [, action, payload = ""] of raw.matchAll(pattern)) {
			if (seen.has(payload) || changes.length >= 12) continue;
			seen.add(payload);
			const parts = payload.split("|");
			const indexed = action !== "约聊";
			const index = indexed ? parts.shift() : undefined;
			const old = index ? plans[Number(index) - 1] : plans.length === 1 ? plans[0] : undefined;
			if (action === "取消约聊" || action === "完成约聊") {
				if (old && !changes.some((c) => c.expected === old.id))
					changes.push(finishPlan(old, action === "取消约聊" ? "cancelled" : "completed"));
				continue;
			}
			const [date, quote, repeat] = parts;
			if (
				!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(date) ||
				!quote?.trim() ||
				quote.length > 350 ||
				!source.text.includes(quote)
			)
				continue;
			const at = new Date(date).getTime();
			if (!(at > worldNow()) || localTime(at) !== date) continue;
			const previous = indexed
				? old
				: /改成|改期|推迟|提前|延期|改到|改為|改为|reschedule/i.test(source.text)
					? plans.find((p) => source.text.includes(p.quote)) ?? old
					: undefined;
			if ((indexed && !previous) || (previous && changes.some((c) => c.expected === previous.id)))
				continue;
			if (plans.some((p) => p.sourceId === source.id && p.at === at && p.quote === quote)) continue;
			changes.push({
				expected: previous?.id ?? null,
				revision: previous?.revision ?? 0,
				next: {
					id: nanoid(),
					characterId,
					sourceId: source.id,
					quote,
					at,
					series: previous?.series ?? previous?.id,
					repeat: repetitions.find((v) => v === repeat) ?? previous?.repeat ?? "once",
				},
			});
		}
	const [first, ...more] = changes;
	return { text, change: first ? { ...first, more } : undefined };
}
