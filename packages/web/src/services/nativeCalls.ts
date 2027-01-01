import { appDB } from "@/db/appDatabase";
import { localSettings, noticeHours } from "@/pages/wechat/characters/automationPreferences";
import { accountKey } from "@/stateV2/identity";
import { getModeValueSnapshot } from "@/stateV2/mode";
import { worldKey, worldNow, worldSpeed } from "@/stateV2/world";
import { ringWindow } from "../../../shared/offlineLife";
import { readDevice, sendHosted } from "./hostedLife";
import { type SystemEvent, native, nativePlatform, systemEvents } from "./nativeVoice";
import {
	type Calls,
	availableForCall,
	liveCall,
	readCalls,
	scheduledCallAllowed,
	session,
} from "./virtualCalls";

type Plan = { id: string; at: number; peer: string; schedule?: string; video?: boolean };
const key = worldKey(accountKey("nativeCallPlan"));
export const nativeEnabled = () => localStorage.getItem(`${key}.enabled`) === "yes";
export function enableNative(on: boolean) {
	localStorage.setItem(`${key}.enabled`, on ? "yes" : "no");
	native(on ? "permit" : "disable");
	window.dispatchEvent(new Event("life-change"));
}
const allowed = () =>
	worldSpeed() === 1 && getModeValueSnapshot() === "preview" && !localSettings().paused;
const previous = (): Plan[] => JSON.parse(localStorage.getItem(key) ?? "[]");
let status: SystemEvent = { op: "status", id: "" };
let detail = "";
export const nativeInfo = () => ({ status, detail });
function report(text: string) {
	detail = text;
	window.dispatchEvent(new Event("native-state"));
}
async function plan() {
	const book = await readCalls();
	const from = worldNow();
	const items: Plan[] = [];
	if (allowed() && nativeEnabled() && status.enabled) {
		for (const c of book.records) {
			if (
				c.state === "scheduled" &&
				c.at > from &&
				scheduledCallAllowed(book, c) &&
				(await availableForCall(c.peer, c.at))
			)
				items.push({ id: c.id, at: c.at, peer: c.peer, video: c.video });
		}
	}
	return items.sort((a, b) => a.at - b.at).slice(0, 32);
}
async function sync() {
	const plans = await plan();
	if (!nativeEnabled() || !allowed()) plans.length = 0;
	const recent = previous().filter(
		(p) => !p.schedule && p.at <= worldNow() && worldNow() - p.at < ringWindow,
	);
	localStorage.setItem(key, JSON.stringify([...recent, ...plans]));
	const offset = Date.now() - worldNow();
	const calls = plans.map(({ id, at }) => ({ id, at: at + offset }));
	if (nativePlatform === "ios") {
		let last = 0;
		for (let n = 0; n < calls.length; ) {
			const { at } = calls[n];
			if (at - last < 60000 || at > Date.now() + 365 * 86400000) calls.splice(n, 1);
			else {
				last = at;
				n++;
			}
		}
	}
	const silence = noticeHours();
	native("plan", { calls, silence });
	if (nativePlatform === "ios") {
		const device = await readDevice();
		if (!device) return report("pair");
		if (!status.token && nativeEnabled()) return report("token");
		if (!nativeEnabled() && !localStorage.getItem(`${key}.sent`)) return report("");
		await sendHosted(device, "voip", {
			apns: nativeEnabled() ? status.token : undefined,
			calls,
			silence,
		});
		if (nativeEnabled()) localStorage.setItem(`${key}.sent`, "yes");
		else localStorage.removeItem(`${key}.sent`);
	}
	report("");
}
async function invite(id: string) {
	if (!allowed() || !nativeEnabled()) return false;
	const item = previous().find((p) => p.id === id);
	const now = worldNow();
	if (
		!item ||
		now < item.at - 2000 ||
		now - item.at >= ringWindow ||
		!(await availableForCall(item.peer, item.at)) ||
		!(await availableForCall(item.peer, now))
	)
		return false;
	if (item.schedule) return false;
	return appDB.transaction("rw", appDB.state, async () => {
		const book: Calls = await readCalls();
		if (book.records.some((c) => liveCall(c) && c.id !== id)) return false;
		const call = book.records.find((c) => c.id === id);
		if (call?.state === "ringing" && call.session === session) return true;
		if (
			!call ||
			!scheduledCallAllowed(book, call) ||
			call.state !== "scheduled" ||
			call.peer !== item.peer ||
			call.at !== item.at
		)
			return false;
		Object.assign(call, {
			state: "ringing",
			session,
			ping: Date.now(),
			expires: Date.now() + ringWindow - (now - item.at),
		});
		await appDB.state.put({ key: accountKey("virtualCalls"), value: book });
		return true;
	});
}
export function startNativeCalls() {
	if (!nativePlatform) return;
	let pending = 0;
	let queue = Promise.resolve();
	const refresh = () => {
		clearTimeout(pending);
		pending = window.setTimeout(() => {
			queue = queue.then(sync).catch(() => report("error"));
		}, 250);
	};
	systemEvents((e) => {
		if (e.op === "status") {
			status = e;
			report("");
			refresh();
		}
		if (e.op === "invite")
			void invite(e.id)
				.catch(() => false)
				.then((ok) => {
					if (!ok) native("end", { id: e.id });
				});
	});
	for (const name of ["life-change", "online", "world-change", "pageshow"])
		window.addEventListener(name, refresh);
	document.addEventListener("visibilitychange", refresh);
	native("ready", { enabled: nativeEnabled() });
}
