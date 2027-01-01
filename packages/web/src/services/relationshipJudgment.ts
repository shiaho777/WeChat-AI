import { directDirection } from "../../../shared/roleplayContext";
import { resumesExchange } from "./conversationTopic";
import type { EmotionTurn } from "./emotionalContinuity";
import { detailsForScene, similarity } from "./memoryClues";
import type { PersonalRecord, SceneReport } from "./sceneReports";

export type Boundary = { topic?: string; previous?: string; decision: string };

export const boundaryInstruction =
	"若相处方式确实变了，另附[分寸:具体事情|我今后的做法]。已有这件事就用它的B编号，重新放心时写[分寸:B编号|如常]。消气不自动改变分寸。";

export function readBoundary(
	tags: RegExpMatchArray[],
	refs: string[],
	clean: (v: unknown) => string | undefined,
): Boundary | undefined {
	const notes = tags.filter((t) => t[1] === "分寸");
	if (notes.length !== 1) return;
	const parts = notes[0][2].split(/[|｜]/).map((p) => p.trim());
	if (parts.length !== 2) return;
	const [key, decision] = parts;
	if (!decision || clean(decision) !== decision || decision === "我今后的做法") return;
	if (/^B[1-9]\d*$/i.test(key)) {
		const previous = refs[Number(key.slice(1)) - 1];
		if (previous) return { previous, decision };
		return;
	}
	if (!key || /^B(?:编号|編號|\d)|^\d+$/i.test(key) || clean(key) !== key || decision === "如常")
		return;
	return { topic: key, decision };
}

export function validBoundary(r: SceneReport, clean: (v: unknown) => string | undefined) {
	const b = r.boundary;
	if (b === undefined) return true;
	if (
		!b ||
		r.kind !== "impression" ||
		typeof r.stamp !== "string" ||
		!r.stamp ||
		!b.decision ||
		clean(b.decision) !== b.decision
	)
		return false;
	if (b.previous !== undefined)
		return (
			b.topic === undefined &&
			typeof b.previous === "string" &&
			!!b.previous &&
			b.previous !== r.reply
		);
	return !!b.topic && clean(b.topic) === b.topic && b.decision !== "如常";
}

type Thread = { topic: string; entries: PersonalRecord[]; explicit: boolean };

export function relationshipHistory(
	records: PersonalRecord[],
	settled: { first: SceneReport; last: SceneReport }[],
	query: string,
	source?: string,
) {
	const byReply = new Map(records.map((item) => [item.record.reply, item]));
	const threads = new Map<string, Thread>();
	const covered = new Set<string>();
	const closures = new Map(settled.map(({ first, last }) => [last.reply, first]));
	for (const item of records.slice().reverse()) {
		const r = item.record;
		const b = r.boundary;
		if (r.source === source) continue;
		if (!b) {
			const first = closures.get(r.reply);
			const start = first && byReply.get(first.reply);
			if (first && start && !covered.has(first.reply))
				threads.set(r.reply, {
					topic: first.emotion!.focus!,
					entries: [start, item],
					explicit: false,
				});
			continue;
		}
		const thread = b.previous
			? threads.get(b.previous)
			: { topic: b.topic!, entries: [], explicit: true };
		if (!thread) continue;
		if (b.previous) threads.delete(b.previous);
		thread.explicit = true;
		thread.entries.push(item);
		threads.set(r.reply, thread);
		covered.add(r.reply);
	}
	const clues = detailsForScene(query, true);
	const continuation = !query || resumesExchange(query);
	return Array.from(threads.values())
		.flatMap((thread) => {
			const { entries, topic, explicit } = thread;
			const first = entries[0];
			const last = entries[entries.length - 1];
			const decision = last.record.boundary?.decision;
			const theme = similarity(clues, { text: topic, impression: decision })?.score ?? 0;
			const overlap = (line: PersonalRecord) =>
				similarity(clues, { text: line.text, impression: line.answer })?.score ?? 0;
			const score = theme * 2 + Math.max(overlap(first), overlap(last));
			const relevant = theme > 0 || score >= 4;
			if (!relevant && (!explicit || decision === "如常" || last !== records[0] || !continuation))
				return [];
			return [{ ...thread, first, last, relevant, score }];
		})
		.sort((a, b) => b.score - a.score || b.last.record.at - a.last.record.at)
		.slice(0, 2);
}

const excerpt = (text: string) =>
	text.length <= 64 ? text : `${text.slice(0, 30)}…${text.slice(-30)}`;

export function relationshipContext(
	history: ReturnType<typeof relationshipHistory>,
	turn: EmotionTurn | undefined,
	recalled: ReadonlySet<string> | undefined,
	name: string,
	partner: string,
) {
	if (turn) turn.boundaries = history.map((t) => t.last.record.reply);
	if (!history.length) return "";
	const lines = history.map(({ topic, entries, first, last, relevant, explicit }, i) => {
		const detail = (
			entries.length > 2 ? [first, entries[entries.length - 2], last] : entries
		).filter(
			({ record }) =>
				!recalled?.has(`direct:${record.reply}`) || !recalled.has(`direct:${record.source}`),
		);
		return [
			`B${i + 1}`,
			topic,
			explicit ? last.record.boundary!.decision : "那次气已消，是否还信任由你决定",
			...(relevant
				? detail.map((item) => [
						new Date(item.record.at).toLocaleDateString("zh-CN"),
						[directDirection("user", name, partner), excerpt(item.text)],
						[directDirection("character", name, partner), excerpt(item.answer)],
					])
				: []),
		];
	});
	return [
		"只有你自己知道的分寸（编号、事情、你当时私下的决定，附带原话按日期列出）。",
		JSON.stringify(lines),
		"谁承诺就看谁后来的行动。你自己的决定只代表你当时的打算。分清误会、再犯和真实的改变，消气和恢复信任可以发生在不同的时候。",
	].join("\n");
}
