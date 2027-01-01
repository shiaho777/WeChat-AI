import { worldNow } from "@/stateV2/world";
export function inboxTime(timestamp: number, locale?: string, today = new Date(worldNow())) {
	const date = new Date(timestamp);
	const calendarDay = (day: Date) => Date.UTC(day.getFullYear(), day.getMonth(), day.getDate());
	const daysAgo = (calendarDay(today) - calendarDay(date)) / 86_400_000;
	if (daysAgo === 1)
		return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-1, "day");
	const format: Intl.DateTimeFormatOptions =
		daysAgo === 0
			? { hour: "2-digit", minute: "2-digit" }
			: daysAgo > 1 && daysAgo < 7
				? { weekday: "short" }
				: {
						month: "short",
						day: "numeric",
						...(date.getFullYear() !== today.getFullYear() && { year: "numeric" }),
					};
	return new Intl.DateTimeFormat(locale, format).format(date);
}
