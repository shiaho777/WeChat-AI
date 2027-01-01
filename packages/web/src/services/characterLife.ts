import { appDB } from "@/db/appDatabase";
import { accountKey } from "@/stateV2/identity";
import type { RoleplayRequest } from "@/stateV2/modelRequest";
import { worldNow } from "@/stateV2/world";

import { type RoutineDay, elapsedScenes, localDay, pastScenes } from "./dailyRoutine";
import { detailsForScene, similarity } from "./memoryClues";

export const lifeFields = ["location", "mood", "event", "focus", "goal", "tomorrow"] as const;
export type LifeState = Partial<Record<(typeof lifeFields)[number], string>> & {
	busyUntil?: number;
	share?: boolean;
	at: number;
	status?: string;
	completed?: boolean;
};
export type Recollection = { at: number; memoryId: string; cue: string; momentStamp?: string };
export type LifeLog = {
	recollections?: Recollection[];
	current: LifeState;
	history: LifeState[];
	days?: RoutineDay[];
};
export const lifeKey = (id: string) => accountKey(`life/${encodeURIComponent(id)}`);
export const readLife = async (id: string) =>
	(await appDB.state.get(lifeKey(id)))?.value as LifeLog | undefined;
export function lifeToday(state: LifeState, now = worldNow()) {
	const today = new Date(now);
	today.setHours(0, 0, 0, 0);
	if (state.at >= today.getTime()) return state;
	today.setDate(today.getDate() - 1);
	return {
		...state,
		event: "",
		goal: state.at >= today.getTime() ? state.tomorrow : "",
		tomorrow: "",
		completed: false,
		mood: "",
		location: "",
		busyUntil: state.busyUntil && state.busyUntil > now ? state.busyUntil : undefined,
	};
}
export async function saveLife(id: string, value: Partial<LifeState>, expected?: number) {
	return appDB.transaction("rw", appDB.state, async () => {
		const log = await readLife(id);
		if (expected !== undefined && expected !== (log?.current.at ?? 0)) return false;
		const current = {
			...(log ? lifeToday(log.current) : {}),
			...value,
			at: Math.max(worldNow(), (log?.current.at ?? 0) + 1),
		};
		const history = log?.current.at ? [log.current, ...log.history].slice(0, 90) : [];
		await appDB.state.put({ key: lifeKey(id), value: { ...log, current, history } });
		return true;
	});
}
export async function rememberRest(id: string, at: number, minutes?: number) {
	if (typeof minutes !== "number" || minutes <= 0) return;
	const busyUntil = at + Math.ceil(minutes * 60000);
	if (!Number.isSafeInteger(busyUntil) || busyUntil <= worldNow()) return;
	const current = (await readLife(id))?.current;
	if ((current?.at ?? 0) > at || (current?.busyUntil ?? 0) >= busyUntil) return;
	if (await saveLife(id, { busyUntil }, current?.at ?? 0))
		window.dispatchEvent(new Event("life-change"));
}

export async function storeRoutine(
	id: string,
	day: RoutineDay,
	allowed: () => boolean,
	at = worldNow(),
) {
	return appDB.transaction("rw", appDB.state, async () => {
		const log = await readLife(id);
		if (
			!allowed() ||
			day.day !== localDay(at) ||
			at > worldNow() ||
			log?.days?.some((d) => d.day === day.day)
		)
			return false;
		const days = [day, ...(log?.days ?? [])]
			.sort((a, b) => b.day.localeCompare(a.day))
			.slice(0, 14);
		await appDB.state.put({
			key: lifeKey(id),
			value: { ...log, current: log?.current ?? { at: 0 }, history: log?.history ?? [], days },
		});
		return true;
	});
}
export function lifeScenario(
	request: RoleplayRequest,
	log?: LifeLog,
	shared = false,
	daily = false,
	topic?: string,
	lastReplyAt?: number,
) {
	if (!log) return request;
	const visible = !shared || log.current.share;
	const scenes = daily ? elapsedScenes(log.days?.find((d) => d.day === localDay())) : [];
	const current = scenes.at(-1);
	const direct = !request.purpose || request.purpose === "reply";
	const details = detailsForScene(topic ?? "");
	const specific =
		direct && topic !== undefined && (details.terms.size > 0 || details.single.size > 1);
	const inFocus = (text: string) => !specific || !!similarity(details, { text });
	const routine = scenes
		.filter((s) => (!shared || s.share) && inFocus(s.event))
		.slice(-2)
		.map((s) => ({ 时刻: s.time, 经历: s.event, 内在感受: s.mood, 当前: s === current }));
	const past =
		daily && log.days && !shared
			? pastScenes(
					log.days,
					topic ??
						request.messages
							.filter((m) => m.role === "user")
							.at(-1)
							?.content.slice(-500) ??
						"",
				)
			: [];
	const state = lifeToday(log.current);
	const manualMood = visible && state.mood;
	const currentMood = manualMood || (current && (!shared || current.share) && current.mood);
	const moodAt = manualMood ? state.at : current?.at;
	if (!routine.length && !past.length && !currentMood && (!visible || !log.current.at))
		return request;
	const previous = shared
		? undefined
		: log.history
				.filter((item) => item.at <= worldNow() && item.event && item.event !== state.event)
				.map((item) => ({
					item,
					score: similarity(details, { text: item.event!, impression: item.mood })?.score ?? 0,
				}))
				.filter(({ score }) => topic === undefined || score > 0)
				.sort((a, b) => b.score - a.score || b.item.at - a.item.at)[0]?.item;
	const scene = {
		地点: state.location,
		今天: state.event,
		关注: state.focus,
		目标: state.goal,
		完成: state.goal ? state.completed : undefined,
		明天: state.tomorrow,
		忙到:
			state.busyUntil && state.busyUntil > worldNow()
				? new Date(state.busyUntil).toLocaleString()
				: undefined,
		曾经的经历和当时心情: previous && [
			new Date(previous.at).toLocaleDateString(),
			previous.event,
			previous.mood,
		],
	};
	const entries = Object.entries(scene).filter(([, value]) => value !== undefined && value !== "");
	const context = [
		currentMood &&
			(moodAt && lastReplyAt && lastReplyAt >= moodAt
				? `${new Date(moodAt).toLocaleString("zh-CN")} 当时的感受 ${JSON.stringify(currentMood)}。此后你们聊过，按后来的互动判断还有没有影响，别照说。`
				: `你此时的状态 ${JSON.stringify(currentMood)}（只带进语气）`),
		routine.length &&
			`今天经历的事。结合手动近况判断此刻的状态，不把这些片段串起来讲。\n${JSON.stringify(routine)}`,
		past.length && `曾经历过的事，注意日期，不是今天的新进展：${JSON.stringify(past)}`,
		visible &&
			log.current.at &&
			entries.length &&
			inFocus(entries.flatMap(([, value]) => value).join(" ")) &&
			`生活背景（与眼下的话无关就不提，私事不公开）\n${entries
				.map(([key, value]) => `${key} ${JSON.stringify(value)}`)
				.join("\n")}`,
	]
		.filter(Boolean)
		.join("\n");
	return {
		...request,
		scenario: [request.scenario?.slice(0, Math.max(600, 1999 - context.length)), context]
			.filter(Boolean)
			.join("\n")
			.slice(0, 2000),
	};
}
