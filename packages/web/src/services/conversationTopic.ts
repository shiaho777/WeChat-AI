import { detailsForScene, similarity } from "./memoryClues";

type Line = { role: "user" | "assistant"; content: string; at?: number };

function information(text: string) {
	const clues = detailsForScene(text);
	const size = text.replace(/[\p{P}\s]/gu, "").length;
	const weight = clues.terms.size * 2 + clues.single.size;
	return { clues, size, weight };
}

export function resumesExchange(text: string) {
	const { size, weight } = information(text);
	return size > 0 && size <= 32 && weight <= 1;
}

function follows(text: string, previous: string) {
	const { clues, size, weight } = information(text);
	if (size <= 32 && weight <= 1) return true;
	const overlap = similarity(clues, { text: previous });
	return !!overlap && overlap.score >= Math.max(2, weight);
}

function wordsOf(line: Line) {
	const value = line.content.trim();
	if (!value.startsWith("{")) return value;
	try {
		const { text, message, quoted, visualObservation } = JSON.parse(value);
		return [text, message, quoted?.text, visualObservation]
			.filter((v) => typeof v === "string")
			.join(" ");
	} catch {
		return value;
	}
}

export function burstStart(lines: Line[], end = lines.length) {
	const last = lines[end - 1];
	let start = end - 1;
	while (start > 0 && end - start < 10) {
		const before = lines[start - 1];
		if (before.role !== last.role || (last.at && before.at && last.at - before.at > 90000)) break;
		start--;
	}
	return start;
}

export function conversationContext<T extends Line>(lines: T[]) {
	const last = lines.at(-1);
	if (!last) return { topic: "", context: [] as T[] };
	let start = burstStart(lines, lines.length);
	let thought = lines.slice(start).map(wordsOf).filter(Boolean).join("\n");
	for (let i = 0; last.role === "user" && start > 0 && i < 3; i++) {
		const reply = lines[start - 1];
		if (reply.role !== "assistant" || (last.at && reply.at && last.at - reply.at > 86400000)) break;
		const end = burstStart(lines, start);
		const prior = end > 0 && lines[end - 1].role === "user" ? burstStart(lines, end) : end;
		if (!follows(thought, lines.slice(prior, start).map(wordsOf).join("\n"))) break;
		if (prior === end) {
			start = end;
			break;
		}
		start = prior;
		thought = lines.slice(start, end).map(wordsOf).join("\n");
	}
	const context = lines.slice(start);
	const topic = context.map(wordsOf).filter(Boolean).join("\n").slice(-600);
	return { context, topic };
}

export const conversationTopic = (lines: Line[]) => conversationContext(lines).topic;
