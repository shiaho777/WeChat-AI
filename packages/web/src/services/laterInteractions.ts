import type { ContactMemoryRecord } from "@/stateV2/contactMemory";
import type { DirectEntry } from "@/stateV2/directMemoryIndex";
import { detailsForScene, similarity } from "./memoryClues";

export type Concern = {
	at: number;
	anchors: Set<string>;
	nextConcern?: string;
	history?: string[][];
	reply: string;
	focus: string;
};
type Exchange = { ids: string[]; recent: boolean };
type Match = { exchange: Exchange; score: number; next?: Exchange };

function track(concern: Concern) {
	return {
		concern,
		topic: detailsForScene(concern.focus, true),
		found: false,
		start: [] as Exchange[],
		matches: [] as Match[],
	};
}

export function laterInteractions(concerns: Concern[], now: number) {
	const tracks = concerns.map(track);
	let answers: DirectEntry[] = [];
	let following: Exchange | undefined;
	function visit(row: DirectEntry, available: boolean, omitted?: ReadonlySet<string>) {
		if (row.at > now) {
			answers = [];
			return;
		}
		for (const t of tracks) {
			if (row.id === t.concern.reply) t.found = true;
			if (row.id === t.concern.nextConcern) t.start.length = 0;
		}
		if (tracks.every((t) => t.found || row.at < t.concern.at)) {
			answers = [];
			return;
		}
		if (!available) {
			answers = [];
			return;
		}
		if (!row.user && row.anchor) {
			if (answers[0]?.anchor !== row.anchor) answers = [];
			answers.push(row);
			return;
		}
		const pair = row.user && answers[0]?.anchor === row.id;
		const lines = pair ? [row, ...answers.reverse()] : [row];
		answers = [];
		if (row.user && !pair) return;
		const ids = lines.map((l) => `direct:${l.id}`);
		const exchange = { ids, recent: ids.every((id) => omitted?.has(id)) };
		if (!exchange.recent && ids.some((id) => omitted?.has(id))) return;
		const text = lines.map((l) => l.text).join("\n");

		for (const t of tracks) {
			const c = t.concern;
			if (t.found || row.at < c.at || c.anchors.has(row.id)) continue;
			if (pair && row.id !== c.nextConcern) {
				t.start.unshift(exchange);
				if (t.start.length > 3) t.start.pop();
			}
			const linked = lines.some((l) => l.reference && c.anchors.has(l.reference));
			const score = linked ? 100 : similarity(t.topic, { text })?.score ?? 0;
			if (!score) continue;
			t.matches.push({ exchange, score, next: following });
			if (t.matches.length > 4) {
				const best = t.matches.slice(1).sort((a, b) => b.score - a.score);
				t.matches = [t.matches[0], ...best.slice(0, 3)];
			}
		}
		following = exchange;
	}
	function candidates() {
		const valid = tracks.filter((t) => t.found);
		const gaps = valid.filter((t) => !t.matches.length);
		const strongest = valid.map((t) => t.matches.slice().sort((a, b) => b.score - a.score)[0]);
		return [
			...new Set(
				[
					...valid.flatMap(
						(t) =>
							t.concern.history?.map((pair) => ({
								ids: pair.map((id) => `direct:${id}`),
								recent: false,
							})) ?? [],
					),
					...valid.map((t) => t.matches[0]?.exchange ?? t.start[0]),
					...strongest.map((m) => m?.exchange),
					...valid.map((t) => t.matches[0]?.next),
					...valid.filter((t) => t.concern.history?.length).map((t) => t.start[0]),
					...valid.map((t) => t.matches[1]?.exchange),
					...gaps.map((t) => t.start[1]),
					...gaps.map((t) => t.start[2]),
				].filter((x): x is Exchange => !!x && !x.recent),
			),
		];
	}
	function social(records: ContactMemoryRecord[]) {
		let choice: ContactMemoryRecord | undefined;
		let best = 0;
		for (const record of records) {
			if (record.source !== "group" && record.source !== "moments") continue;
			if (record.at > now || record.originals.some((o) => o.at && o.at > now)) continue;
			const user = record.originals.some((o) => o.role === "user");
			const self = record.originals.some((o) => o.role === "character");
			if (!user && !self) continue;
			const text = record.originals.map((o) => o.text).join("\n");
			for (const t of tracks) {
				if (!t.found || record.at <= t.concern.at) continue;
				const match = similarity(t.topic, { text });
				if (!match) continue;
				const score = match.score + (user && self ? 5 : 0);
				if (score > best || (score === best && choice && record.at > choice.at)) {
					best = score;
					choice = record;
				}
			}
		}
		return choice;
	}
	function revisited(included: Set<string>) {
		const recalled = (turn: Exchange) =>
			turn.ids.length > 1 && turn.ids.every((id) => included.has(id));
		return tracks
			.filter(
				(t) =>
					t.found &&
					(t.matches.some(
						({ exchange }) => exchange.ids.length > 1 && (exchange.recent || recalled(exchange)),
					) ||
						(!t.matches.length && t.start.some(recalled))),
			)
			.map((t) => t.concern.reply);
	}
	return { visit, candidates, social, revisited };
}

export type LaterInteractions = ReturnType<typeof laterInteractions>;
