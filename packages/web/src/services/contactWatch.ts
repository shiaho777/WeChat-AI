import { appDB } from "@/db/appDatabase";
import type { IDialogueItem } from "@/stateV2/dialogueList";
import { accountKey, activeAccount, primaryAccount } from "@/stateV2/identity";
import type { IRoleplaySettings, IStateProfile } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import { nanoid } from "nanoid";
import { z } from "zod";

let visit = nanoid();
export function resumeContacts() {
	visit = nanoid();
}
export const currentVisit = () => visit;
export const hasUnconsideredHistory = (watch?: ContactWatch) =>
	!!watch?.reflection && watch.reflection !== visit;
const prefix = accountKey("firstContact/");
export const contactWatchKey = (id: string, owner?: string) =>
	accountKey(`firstContact/${encodeURIComponent(id)}`, owner);

const occasionSchema = z
	.object({
		kind: z.enum([
			"newPost",
			"sharedGroup",
			"lifeChange",
			"dailyScene",
			"reminiscence",
			"circleStory",
		]),
		at: z.number().finite(),
		key: z.string(),
		postId: z.string().optional(),
		replyId: z.string().optional(),
		fromPeer: z.boolean().optional(),
		focus: z.string().optional(),
	})
	.strict();
export type Occasion = z.infer<typeof occasionSchema> & { topic?: string };
const stepSchema = z
	.object({
		at: z.number().finite(),
		action: z.enum(["send", "like", "comment", "moment", "group", "peer", "call"]),
		target: z.string().optional(),
	})
	.strict();
export type SocialStep = z.infer<typeof stepSchema>;
const thoughtSchema = z
	.object({
		due: z.number().finite(),
		occasion: occasionSchema.optional(),
		steps: z.array(stepSchema).max(64),
	})
	.strict();
export type PendingThought = z.infer<typeof thoughtSchema>;
const thoughtsSchema = z.array(thoughtSchema).max(64);

export type ContactWatch = {
	thoughts?: PendingThought[];
	at: number;
	through: number;
	seen: string[];
	reflection?: string;
	recalled?: string[];
};
export type PendingContact = { id: string; at: number; watch?: ContactWatch };

export function validContactWatch(value: unknown): value is ContactWatch {
	const v = value as ContactWatch;
	return (
		Number.isFinite(v?.at) &&
		Number.isFinite(v.through) &&
		v.through >= v.at &&
		(v.thoughts === undefined || thoughtsSchema.safeParse(v.thoughts).success) &&
		(v.reflection === undefined || typeof v.reflection === "string") &&
		(v.recalled === undefined ||
			(Array.isArray(v.recalled) &&
				v.recalled.length <= 64 &&
				v.recalled.every((k) => typeof k === "string"))) &&
		Array.isArray(v.seen) &&
		v.seen.every((key) => typeof key === "string")
	);
}

export function acceptsContact(role?: IRoleplaySettings, explicit = false) {
	return !!role?.enabled && (explicit || role.replyMode !== "manual") && !!role.persona.trim();
}

export async function watchContact(id: string, role?: IRoleplaySettings) {
	if (!acceptsContact(role, true)) return;
	const at = worldNow();
	const key = contactWatchKey(id);
	if (await appDB.state.get(key)) return;
	await appDB.state.put({ key, value: acceptsContact(role) ? at : { at, through: at, seen: [] } });
}

export async function recordContactExchange(
	id: string,
	at: number,
	userSpoke: boolean,
	role?: IRoleplaySettings,
) {
	for (const [peer, owner] of [
		[id, activeAccount],
		[activeAccount, id],
	]) {
		const key = contactWatchKey(peer, owner);
		const value = (await appDB.state.get(key))?.value;
		if (value === undefined && (owner !== activeAccount || !acceptsContact(role, true))) continue;
		const old = validContactWatch(value) ? value : undefined;
		const through = Math.max(at, old?.through ?? 0);
		const start = old?.at ?? (typeof value === "number" ? value : at);
		const reflection = (owner === activeAccount ? userSpoke : !userSpoke) ? visit : old?.reflection;
		await appDB.state.put({
			key,
			value: {
				at: Math.min(start, through),
				through,
				seen: old?.through === through ? old.seen : [],
				reflection,
				recalled: old?.recalled,
				thoughts: old?.thoughts,
			},
		});
	}
}

export async function restoreContactWatches(profiles: IStateProfile[]) {
	const roles = new Map(profiles.map((p) => [p.id, p.roleplay]));
	const now = worldNow();
	for (const { id: owner } of profiles) {
		const list = (await appDB.state.get(accountKey("dialogueList", owner)))?.value;
		if (!Array.isArray(list)) continue;
		for (const row of list as IDialogueItem[]) {
			const { friendId: id, lastMessageTimestamp: at } = row;
			if (
				!at ||
				at > now ||
				id === owner ||
				id === primaryAccount ||
				!acceptsContact(roles.get(id), true)
			)
				continue;
			const key = contactWatchKey(id, owner);
			if (await appDB.state.get(key)) continue;
			await appDB.state.put({
				key,
				value: { at, through: now, seen: [], reflection: row.lastMessage ? "previous" : undefined },
			});
		}
	}
	for (const [id, role] of roles) {
		if (id === primaryAccount || !acceptsContact(role, true)) continue;
		const key = contactWatchKey(id, primaryAccount);
		if (!(await appDB.state.get(key)))
			await appDB.state.put({ key, value: { at: now, through: now, seen: [] } });
	}
}

export async function pendingContacts(now: number): Promise<PendingContact[]> {
	const rows = await appDB.state.where("key").startsWith(prefix).toArray();
	return rows
		.flatMap<PendingContact>(({ key, value }) => {
			const id = decodeURIComponent(key.slice(prefix.length));
			if (validContactWatch(value)) return [{ id, at: value.at, watch: value }];
			return typeof value === "number" && now - value >= 3000 ? [{ id, at: value }] : [];
		})
		.sort((a, b) => (a.watch?.through ?? a.at) - (b.watch?.through ?? b.at));
}

export async function takeContactDecision({ id, at, watch }: PendingContact, next: ContactWatch) {
	return appDB.transaction("rw", appDB.state, async () => {
		const key = contactWatchKey(id);
		const current = (await appDB.state.get(key))?.value;
		if (JSON.stringify(current) !== JSON.stringify(watch ?? at)) return false;

		await appDB.state.put({ key, value: next });
		return true;
	});
}

export async function keepThinking(
	contact: PendingContact,
	occasion: Occasion | undefined,
	previous: PendingThought | undefined,
	step: SocialStep | undefined,
	afterMinutes: number | undefined,
	decidedAt = worldNow(),
) {
	if (
		afterMinutes === undefined ||
		!Number.isFinite(afterMinutes) ||
		afterMinutes < 0 ||
		(!step && afterMinutes === 0)
	)
		return;
	const due = decidedAt + Math.ceil(afterMinutes * 60000);
	if (!Number.isSafeInteger(due)) return;
	const source = occasion && occasionSchema.strip().parse(occasion);
	const steps = previous?.steps ?? [];
	const thought: PendingThought = {
		due,
		occasion: source,
		steps: step ? [...steps, step].slice(-64) : steps,
	};
	await appDB.transaction("rw", appDB.state, async () => {
		const key = contactWatchKey(contact.id);
		const watch = (await appDB.state.get(key))?.value;
		if (!validContactWatch(watch) || watch.at !== contact.at) return;
		const other = (watch.thoughts ?? []).filter(
			(t) => t.occasion?.key !== source?.key || t.occasion?.at !== source?.at,
		);
		const thoughts = [...other, thought].sort((a, b) => a.due - b.due).slice(0, 64);
		await appDB.state.put({ key, value: { ...watch, thoughts } });
	});
}
