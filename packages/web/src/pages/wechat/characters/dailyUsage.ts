import type { AutomationSettings } from "./automationPreferences";

export type DailyUsage = {
	day: string;
	attempts: number;
	actorAttempts?: Record<string, number>;
};
export const localDay = (now: number) => {
	const date = new Date(now);
	return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
};
export const dailyMode = (settings: AutomationSettings) => settings.dailyMode ?? "shared";
export function dailyLimitFor(settings: AutomationSettings, id: string) {
	switch (dailyMode(settings)) {
		case "unlimited":
			return 0;
		case "individual":
			return settings.characters[id]?.dailyLimit ?? settings.individualLimit ?? settings.dailyLimit;
		default:
			return settings.dailyLimit;
	}
}
export function agentAttemptsToday(runtime: DailyUsage, now: number, id?: string) {
	if (runtime.day !== localDay(now)) return 0;
	if (id === undefined) return runtime.attempts;
	const value = runtime.actorAttempts?.[id];
	return typeof value === "number" ? value : 0;
}
export function availableAttempts(
	settings: AutomationSettings,
	runtime: DailyUsage,
	now: number,
	id: string,
) {
	const limit = dailyLimitFor(settings, id);
	if (limit === 0) return Number.POSITIVE_INFINITY;
	const used = agentAttemptsToday(runtime, now, dailyMode(settings) === "shared" ? undefined : id);
	return Math.max(0, limit - used);
}
export function countAttempt(runtime: DailyUsage, now: number, id: string): DailyUsage {
	const day = localDay(now);
	return {
		day,
		attempts: agentAttemptsToday(runtime, now) + 1,
		actorAttempts: {
			...(runtime.day === day ? runtime.actorAttempts : {}),
			[id]: agentAttemptsToday(runtime, now, id) + 1,
		},
	};
}
