import { appDB } from "@/db/appDatabase";
import { accountKey } from "@/stateV2/identity";
import { memoryRules } from "@/stateV2/memoryLayers";
import type { IRoleplaySettings } from "@/stateV2/profile";
import type { HeardEvent, Reaction, SceneReport } from "./sceneReports";

export const day = 86400000;
export const recentSpan = 30 * day;
export const archivePrefix = (actor: string) =>
	accountKey(`sceneHistory/${encodeURIComponent(actor)}/`);
export const archiveKey = (actor: string, reply: string) =>
	archivePrefix(actor) + encodeURIComponent(reply);
export const lastingDirection =
	"只有这件事让你对共同朋友或同伴产生经得起时间的改变，才填 lasting 为 true，并用 view 或 peerView 写清会怎样影响以后的相处。守信、失望、和解或很小却很重要的举动都可能有影响。普通心情和一时猜测不要标记。";

export function memoryIdentity(role?: IRoleplaySettings) {
	const scene = role?.sceneIdentity;
	return JSON.stringify([
		role?.starterId,
		scene?.owner,
		scene?.mode,
		scene?.track ?? 1,
		scene?.since,
		...(scene?.world ? [scene.world] : []),
	]);
}

export function perspective(r: SceneReport, incoming: boolean) {
	const t = r.later;
	const base = incoming ? [r.reaction, r.follow] : [r.answer];
	const later = t && ((t.after === "answer") === incoming ? [t.question, t.closing] : [t.response]);
	return [...base, ...(later ?? [])].filter((v): v is Reaction => !!v);
}

export function lastingOutcome(r: SceneReport, entry: Reaction) {
	if (entry.lasting !== undefined)
		return entry.lasting && !!(entry.view || entry.peerView || entry.mark?.shift);
	const t = r.later;
	return !!(
		entry.peerView &&
		(entry.mark?.shift ||
			(t?.response?.mark && (entry === t.closing || entry === t.response) && entry.view))
	);
}

export function lastingSocial(r: SceneReport, incoming: boolean) {
	return (
		!!(incoming && r.revisions?.some((v) => v.lasting)) ||
		perspective(r, incoming).some((entry) => lastingOutcome(r, entry))
	);
}

export function lastingEvent(event: HeardEvent, actor: string) {
	return lastingSocial(event, event.to === actor);
}

export async function directPolicy(id: string) {
	const [row, rules] = await Promise.all([
		appDB.state.get(accountKey(`memoryPins-${id}`)),
		memoryRules(id),
	]);
	const pins = new Set(row?.value as string[] | undefined);
	return (r: SceneReport) => {
		if (!r.impression) return false;
		const keys = [...(r.preceding ?? []), r.source, r.reply].map((id) => `direct:${id}`);
		if (keys.some((k) => pins.has(k))) return true;
		const importance = keys.map((k) => rules[k]?.at(-1)?.importance);
		if (importance.includes(0)) return false;
		return importance.includes(2) || !!r.lasting;
	};
}

export async function archiveReports(actor: string, removed: SceneReport[]) {
	if (!removed.length) return;
	const personal = await directPolicy(actor);
	const rows = removed
		.filter(
			(r) =>
				r.emotion || r.boundary || personal(r) || lastingSocial(r, false) || lastingSocial(r, true),
		)
		.map((r) => ({
			key: archiveKey(actor, r.reply),
			value: r,
		}));
	if (rows.length) await appDB.state.bulkPut(rows);
}

export function recallWeight(at: number, now: number, lasting: boolean, match: number) {
	const days = Math.max(0, (now - at) / day);
	const strength = lasting ? 4 + 3 / (1 + days / 45) : 6 / (1 + days / 3);
	return strength + Math.min(12, match * 2.5);
}

export function matchCount(terms: Set<string>, query: Set<string>) {
	let count = 0;
	for (const term of query)
		if (term.length >= 2 && !term.startsWith("#") && terms.has(term)) count++;
	return count;
}
