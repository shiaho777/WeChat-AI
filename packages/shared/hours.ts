export function insideHours(time: string, hours?: { start: string; end: string }) {
	if (!hours || hours.start === hours.end) return false;
	return hours.start < hours.end
		? time >= hours.start && time < hours.end
		: time >= hours.start || time < hours.end;
}
