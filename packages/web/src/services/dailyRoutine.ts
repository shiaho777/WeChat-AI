import { worldNow } from "@/stateV2/world";

const impulses = ["chat", "moment", "quiet"] as const;
export type Scene = {
	impulse?: (typeof impulses)[number];
	time: string;
	event: string;
	mood: string;
	share: boolean;
};
export type RoutineDay = { day: string; scenes: Scene[]; tomorrow: string };

export function localDay(at = worldNow()) {
	const d = new Date(at);
	return [
		d.getFullYear(),
		String(d.getMonth() + 1).padStart(2, "0"),
		String(d.getDate()).padStart(2, "0"),
	].join("-");
}

const clean = (s: unknown, n: number) =>
	typeof s === "string" && s.trim() && s.length <= n && !/[\r\n\[\]{}]/.test(s);
export function validRoutine(r: RoutineDay) {
	return (
		!!r &&
		/^\d{4}-\d\d-\d\d$/.test(r.day) &&
		Array.isArray(r.scenes) &&
		r.scenes.length >= 2 &&
		r.scenes.length <= 5 &&
		r.scenes.every(
			(s, i) =>
				s &&
				/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s.time) &&
				(!i || s.time > r.scenes[i - 1].time) &&
				clean(s.event, 100) &&
				clean(s.mood, 30) &&
				(s.impulse === undefined || impulses.includes(s.impulse)) &&
				typeof s.share === "boolean",
		) &&
		(r.tomorrow === "" || !!clean(r.tomorrow, 80))
	);
}

export function parseRoutine(raw: string, at: number): RoutineDay {
	const parsed = JSON.parse(
		raw
			.trim()
			.replace(/^```(?:json)?\s*/i, "")
			.replace(/\s*```$/, ""),
	);
	const scenes: Scene[] = parsed.scenes.map((s: Scene) => ({
		time: s.time,
		event: s.event,
		mood: s.mood,
		share: s.share === true,
		impulse: s.impulse && impulses.includes(s.impulse) ? s.impulse : undefined,
	}));
	const value = { day: localDay(at), scenes, tomorrow: parsed.tomorrow ?? "" };
	if (!validRoutine(value) || !elapsedScenes(value, at).length) throw new Error("Invalid routine");
	return value;
}

export function elapsedScenes(plan?: RoutineDay, now = worldNow()) {
	if (!plan || plan.day !== localDay(now)) return [];
	return plan.scenes.flatMap((s) => {
		const at = new Date(`${plan.day}T${s.time}`).getTime();
		return at <= now ? [{ ...s, at }] : [];
	});
}

export function pastScenes(days: RoutineDay[], query: string, now = worldNow()) {
	const date = new Date(now);
	date.setDate(date.getDate() - (/前天|day before yesterday/i.test(query) ? 2 : 1));
	const target = localDay(date.getTime());
	const explicit = /昨天|昨晚|昨日|前天|yesterday|last night/i.test(query);
	const words = new Set(query.toLowerCase().match(/[a-z]{3,}/g) ?? []);
	for (const phrase of query.match(/\p{Script=Han}+/gu) ?? [])
		for (let i = 0; i < phrase.length - 1; i++) words.add(phrase.slice(i, i + 2));
	const today = localDay(now);
	return days
		.filter((d) => d.day < today && (!explicit || d.day === target))
		.flatMap((d) =>
			d.scenes.map((s) => {
				const score = [...words].filter((w) => s.event.toLowerCase().includes(w)).length;
				return { score, day: d.day, scene: s };
			}),
		)
		.filter((r) => explicit || r.score >= 2)
		.sort((a, b) => b.score - a.score || b.scene.time.localeCompare(a.scene.time))
		.slice(0, 2)
		.map(({ day, scene }) => ({ 日期: day, 时刻: scene.time, 经历: scene.event }));
}
