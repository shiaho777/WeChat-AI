import type { AccountRef } from "./hearsay";
import { detailsForScene, similarity } from "./memoryClues";
import { day } from "./sceneMemory";
import type { SceneReport } from "./sceneReports";
import type { StoryMark } from "./socialStory";

export type EmotionalChange = {
	weight: number;
	focus?: string;
	previous?: string;
};
export type EmotionTurn = {
	accounts?: AccountRef[];
	accountLines?: string[];
	source: string;
	references: string[];
	boundaries: string[];
};

export const feelingInstruction =
	"私记只写在消息末尾。按你的个性、这件事的分量和后来的实际行动判断。短暂感受用[心情:感受]。还有放不下的事用[心情:感受|分量|在意的点]。分量1到5，由轻到重。没变化就不写。";

export function validChange(record: SceneReport, clean: (value: unknown) => string | undefined) {
	const change = record.emotion;
	if (change === undefined) return true;
	if (!change || !Number.isInteger(change.weight) || change.weight < 0 || change.weight > 5)
		return false;
	if (
		change.previous !== undefined &&
		(typeof change.previous !== "string" || !change.previous || change.previous === record.reply)
	)
		return false;
	if (change.weight === 0) return !!change.previous && !record.mood && !change.focus;
	return !!record.mood && !!change.focus && clean(change.focus) === change.focus;
}

export function readFeeling(
	tags: RegExpMatchArray[],
	references: string[],
	clean: (value: unknown, minimum?: number) => string | undefined,
): Pick<SceneReport, "mood" | "emotion"> {
	const changes = tags.filter((t) =>
		["心情", "心情变化", "心情變化", "释怀", "釋懷"].includes(t[1]),
	);
	if (changes.length !== 1) return {};
	const [, kind, raw] = changes[0];
	const parts = raw.split(/[|｜]/).map((p) => p.trim());
	const previous = kind === "心情" ? undefined : references[Number(parts.shift()) - 1];
	if (kind !== "心情" && !previous) return {};
	if (kind === "释怀" || kind === "釋懷")
		return parts.length ? {} : { emotion: { weight: 0, previous } };
	const mood = clean(parts[0], 1);
	if (!mood) return {};
	if (!previous && parts.length === 1) return { mood };
	const weight = Number(parts[1]);
	const focus = clean(parts[2]);
	if (!Number.isInteger(weight) || weight < 1 || weight > 5 || !focus || parts.length !== 3)
		return {};
	return { mood, emotion: { weight, focus, previous } };
}

export function salience(at: number, now: number, weight: number) {
	const days = Math.max(0, (now - at) / day);
	return weight / (1 + (days * 6) / (weight * weight));
}

export function socialFeeling(mark: StoryMark, now: number) {
	if (!mark.feeling || mark.at > now) return false;
	const weight =
		mark.shift === "disagree" || mark.shift === "distance"
			? mark.lasting
				? 4
				: 3
			: mark.move === "propose"
				? 2
				: 1;
	return salience(mark.at, now, weight) > 0.1;
}

export function pastFeelings(records: SceneReport[], now: number, query: string, source?: string) {
	const candidates = records.filter(
		(r) => r.at <= now && r.source !== source && (r.mood || r.emotion),
	);
	const pending = new Map<string, { record: SceneReport; origin: SceneReport }>();
	const settled: { first: SceneReport; last: SceneReport }[] = [];
	let passing: SceneReport | undefined;
	for (const r of candidates.reverse()) {
		if (!r.emotion) {
			passing = r;
			continue;
		}
		const previous = r.emotion.previous;
		const prior = previous ? pending.get(previous) : undefined;
		if (previous && !prior) continue;
		if (previous) pending.delete(previous);
		if (r.emotion.weight) pending.set(r.reply, { record: r, origin: prior?.origin ?? r });
		if (!r.emotion.weight && prior) settled.push({ first: prior.origin, last: r });
		passing = undefined;
	}
	const topic = detailsForScene(query);
	const active = Array.from(pending.values())
		.map(({ record: r, origin: first }) => {
			const origin = first.emotion!.focus!;
			const emotion = r.emotion!;
			const focus = origin === emotion.focus ? origin : [origin, emotion.focus!];
			const relevant = similarity(topic, { text: [origin, emotion.focus].join(" ") })?.score ?? 0;
			return { r, first, focus, score: salience(r.at, now, emotion.weight) + relevant };
		})
		.sort((a, b) => b.score - a.score || b.r.at - a.r.at)
		.slice(0, 3);
	return { active, passing, settled };
}

export function emotionalContext(
	state: ReturnType<typeof pastFeelings>,
	turn?: EmotionTurn,
	lastSceneAt = 0,
	revisited?: string[],
) {
	const { active, passing } = state;
	if (turn) turn.references = active.map(({ r }) => r.reply);
	const when = (at: number) =>
		new Date(at).toLocaleString("zh-CN", { dateStyle: "short", timeStyle: "short" });
	const brief = passing && passing.at >= lastSceneAt ? passing : undefined;
	if (!active.length && !brief) return "";
	const lines = active.map(({ r, focus }, i) => [
		i + 1,
		when(r.at),
		...(revisited?.includes(r.reply) ? [] : [r.mood]),
		r.emotion!.weight,
		focus,
	]);
	return [
		lines.length &&
			`过去在意过的事（编号、时间、当时的感受（有后续则省略）、当时的分量、缘由）${JSON.stringify(lines)}`,
		lines.length &&
			(revisited?.length
				? "你后来怎么回应、双方做了什么，都比旧印象更重要。说出口的话有时会留余地，结合自己的性格判断真实感受。"
				: "按你们后来的对话和行动判断现在的关系。已经说开的事别再翻账，还介意也不用勉强。只在相关时影响言行，别念私记。"),
		turn &&
			lines.length &&
			"只更新确实变化的那一件。仍有介意用[心情变化:编号|感受|分量|还在意的点]，自己真放下才用[释怀:编号]，同样写在私记里。",
		brief && `${when(brief.at)} 一时的感受 ${JSON.stringify(brief.mood)}，别当作现在的定论。`,
	]
		.filter(Boolean)
		.join("\n");
}
