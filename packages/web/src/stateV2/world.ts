export const worldPointer = "smallIPhone.currentWorld";
export const homeWorld = "home";
const selected = localStorage.getItem(worldPointer);
export const worldId = selected && /^[A-Za-z0-9_-]{21}$/.test(selected) ? selected : homeWorld;
export const worldPrefix = (id = worldId) => (id === homeWorld ? "" : `world/${id}/`);
export const worldKey = (key: string) => worldPrefix() + key;
export const clockKey = "worldClock";
export type Clock = { anchor: number; since: number; speed: number };
export const speeds = [0, 1, 2, 6, 12, 24, 60];
export function validClock(value: unknown): value is Clock {
	const c = value as Clock;
	return (
		!!c &&
		Number.isFinite(c.since) &&
		Number.isFinite(c.anchor) &&
		Math.abs(c.anchor) < 8e15 &&
		speeds.includes(c.speed)
	);
}
let clock: Clock | undefined;
export const clockStamp = () => JSON.stringify(clock);
export function setClockValue(value: unknown) {
	clock = validClock(value) ? value : undefined;
}
export function worldNow() {
	return clock ? Math.floor(clock.anchor + (Date.now() - clock.since) * clock.speed) : Date.now();
}
export const pausedWorld = () => clock?.speed === 0;
export const worldSpeed = () => clock?.speed ?? 1;
