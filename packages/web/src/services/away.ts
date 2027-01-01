import { appDB } from "@/db/appDatabase";
import { localSettings } from "@/pages/wechat/characters/automationPreferences";
import { accountKey } from "@/stateV2/identity";
import { worldNow } from "@/stateV2/world";
import { nanoid } from "nanoid";

export const awayLimits = [0, 3, 6, 9];
export function awayLimit(value = localSettings().awayLimit) {
	return value !== undefined && awayLimits.includes(value) ? value : 3;
}
export type Away = {
	continuous?: boolean;
	replay?: boolean;
	limit?: number;
	acknowledged?: boolean;
	from: number;
	to: number;
	attempts: {
		id: string;
		kind: string;
		actor: string;
		at: number;
		result: string;
		source?: "local" | "hosted";
		item?: string;
		slot?: string;
	}[];
};
export const awayKey = accountKey("worldAway");
const key = awayKey;
const last = accountKey("worldLastSeen");
export const readAway = async () =>
	((await appDB.state.get(key))?.value as Away | undefined) ?? null;
export async function visitWorld(jump = false, arriving = true) {
	if (!navigator.onLine || document.hidden) return;
	await appDB.transaction("rw", appDB.meta, appDB.state, async () => {
		const now = worldNow();
		const mark = (await appDB.meta.get(last))?.value as { at: number; real: number } | undefined;
		const device = (await appDB.meta.get(accountKey("hostedLife")))?.value as
			| { continuous?: boolean; from?: number; revision?: string }
			| undefined;
		const continuous = !!(
			arriving &&
			!jump &&
			device?.continuous &&
			device.from &&
			device.revision
		);
		const previous = continuous ? device!.from! : mark?.at ?? Number.NaN;
		if (
			Number.isFinite(previous) &&
			!(await readAway())?.replay &&
			(continuous ||
				(now - previous >= 15 * 60000 && (jump || Date.now() - (mark?.real ?? 0) > 45000)))
		) {
			const settings = localSettings();
			const limit = awayLimit(settings.awayLimit);
			await appDB.state.put({
				key,
				value: {
					continuous: continuous || undefined,
					from: previous,
					to: now,
					attempts: [],
					limit,
					replay: !jump && !settings.paused && limit > 0,
				},
			});
		}
		await appDB.meta.put({ key: last, value: { at: now, real: Date.now() } });
	});
}
export function startPresence() {
	const visit = (event?: Event) =>
		void visitWorld(false, !!event)
			.then(() => window.dispatchEvent(new Event("world-present")))
			.catch(() => {});
	const jumped = () => void visitWorld(true).catch(() => {});
	const timer = window.setInterval(visit, 30000);
	window.addEventListener("online", visit);
	window.addEventListener("world-change", jumped);
	document.addEventListener("visibilitychange", visit);
	return () => {
		clearInterval(timer);
		window.removeEventListener("online", visit);
		window.removeEventListener("world-change", jumped);
		document.removeEventListener("visibilitychange", visit);
	};
}
export function awayBlocked(record: Away | null, due: number, now: number, minutes: number) {
	return (
		!!record &&
		due <= record.to &&
		now < record.to + Math.max(15, minutes) * 60000 &&
		(record.replay === true ||
			(!record.continuous && record.attempts.length >= Math.min(record.limit ?? 3, awayLimit())))
	);
}
export function reserveAway(
	due: number,
	kind: string,
	actor: string,
	minutes: number,
	reminder = false,
) {
	return appDB.transaction("rw", appDB.state, async () => {
		const record = await readAway();
		const now = worldNow();
		if (!record || due > record.to || now >= record.to + Math.max(15, minutes) * 60000) return "";
		if (
			record.replay === true ||
			(!record.continuous && record.attempts.length >= Math.min(record.limit ?? 3, awayLimit()))
		)
			return reminder ? "" : null;
		const id = nanoid();
		record.attempts.push({ id, kind, actor, at: now, result: "started" });
		await appDB.state.put({ key, value: record });
		return id;
	});
}
export async function finishAway(id: string | null, result: string) {
	if (!id) return;
	await appDB.transaction("rw", appDB.state, async () => {
		const record = await readAway();
		const entry = record?.attempts.find((r) => r.id === id);
		if (!entry) return;
		entry.result = result;
		await appDB.state.put({ key, value: record });
	});
}

export function dismissAway(to: number) {
	return appDB.transaction("rw", appDB.state, async () => {
		const away = await readAway();
		if (away?.to === to) await appDB.state.put({ key, value: { ...away, acknowledged: true } });
	});
}
