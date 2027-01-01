import { ENV_API_BASE_URL } from "@/consts";
import { appDB } from "@/db/appDatabase";
import { localSettings, noticeHours } from "@/pages/wechat/characters/automationPreferences";
import { dailyLimitFor, dailyMode } from "@/pages/wechat/characters/dailyUsage";
import type { HostedOptions } from "@/pages/wechat/characters/hostedSocial";
import type { LifeSlot } from "@/pages/wechat/characters/offlinePlan";
import { accountKey, activeAccount } from "@/stateV2/identity";
import { getModeValueSnapshot } from "@/stateV2/mode";
import { getProfileValueSnapshot } from "@/stateV2/profile";
import { worldNow, worldSpeed } from "@/stateV2/world";
import { liveQuery } from "dexie";
import { nanoid } from "nanoid";
import {
	type CallAlarm,
	type LifeResult,
	type LifeTask,
	lifeDelay,
	lifeHorizon,
	lifeLimit,
	remainingActions,
} from "../../../shared/offlineLife";
import { awayKey, awayLimit, readAway } from "./away";
import { localDay } from "./dailyRoutine";
import { availableForCall, canInvite, readCalls, scheduledCallAllowed } from "./virtualCalls";

import { type PushPrefs, forgetPush, mutedIds, syncPushState } from "./pushPrefs";
export type Target = Pick<
	LifeSlot,
	"kind" | "actor" | "id" | "parent" | "publicPost" | "room" | "at" | "call"
> & {
	message?: string;
};
export type Device = HostedOptions & {
	publicMoments?: boolean;
	push?: PushPrefs;
	recent?: Target[];
	token: string;
	address: string;
	revision?: string;
	from?: number;
	slots?: LifeSlot[];
	alarms?: string[];
	error?: boolean;
};
type Delivery = { revision: string; results: LifeResult[] };
let departing: Pick<Device, "address" | "token" | "revision"> | undefined;
function depart() {
	const d = departing;
	if (!d?.revision || suspending) return;
	void post(d.address, { op: "depart", token: d.token, revision: d.revision }, true).catch(
		() => {},
	);
}
let suspending = false;
const key = accountKey("hostedLife");
export const defaultAddress = ENV_API_BASE_URL || location.origin;
export const readDevice = async () => (await appDB.meta.get(key))?.value as Device | undefined;
const store = async (value: Device) => appDB.meta.put({ key, value });
async function post(address: string, command: object, closing = false) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), closing ? 1800 : 8500);
	try {
		const result = await fetch(`${address}/api/v1/life`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(command),
			credentials: "omit",
			keepalive: closing,
			redirect: "error",
			cache: "no-store",
			signal: controller.signal,
		});
		if (!result.ok) throw Error(String(result.status));
		return await result.json();
	} finally {
		clearTimeout(timer);
	}
}
export async function pairDevice(url: string, code: string) {
	const origin = new URL(url.trim());
	if (
		origin.username ||
		origin.password ||
		origin.search ||
		origin.hash ||
		(origin.protocol !== "https:" &&
			!(
				origin.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)
			))
	)
		throw Error("address");
	const address = origin.href.replace(/\/+$/, "");
	const response = await post(address, { op: "pair", code });
	if (typeof response?.token !== "string" || !/^[-\w]{40}$/.test(response.token))
		throw Error("token");
	await store({ address, token: response.token });
	window.dispatchEvent(new Event("life-change"));
}
export const sendHosted = (device: Device, op: string, params: object = {}) =>
	post(device.address, { op, token: device.token, ...params });
export async function removeDevice() {
	const device = await readDevice();
	if (!device) return;
	try {
		await sendHosted(device, "revoke");
	} catch (error) {
		if (!(error instanceof Error && error.message === "403")) throw error;
	}
	await forgetPush(device.push?.scope, true).catch(() => {});
	await appDB.meta.delete(key);
}
export async function suspendHosted(reset = false) {
	suspending = true;
	const rows = reset ? await appDB.meta.toArray() : [await appDB.meta.get(key)];
	const devices = rows.flatMap((r) =>
		r && /(^|\/)hostedLife$/.test(r.key) ? [r.value as Device] : [],
	);
	await Promise.allSettled(
		devices.map(async (device) => {
			await forgetPush(device.push?.scope, reset).catch(() => {});
			if (navigator.onLine)
				await post(device.address, { op: reset ? "revoke" : "clear", token: device.token }, true);
		}),
	);
	if (reset)
		await appDB.meta.bulkDelete(
			rows.flatMap((r) => (r && /(^|\/)(hostedLife|worldLastSeen)$/.test(r.key) ? [r.key] : [])),
		);
	else {
		const current = await readDevice();
		if (current)
			await update(current, { revision: undefined, slots: [], alarms: [], from: undefined });
	}
}
export async function collectLife(device: Device) {
	const delivery: Delivery = await sendHosted(device, "collect");
	if (!Array.isArray(delivery.results)) throw Error("delivery");
	if (delivery.revision !== device.revision) {
		if (device.continuous && delivery.results.length) throw Error("revision");
		return [];
	}
	const results = resolveDelivery(device, delivery.results);
	if (device.push)
		await rememberTargets(
			device,
			results
				.filter((r) => r.result.text !== "[[SKIP]]")
				.map((r) => r.slot)
				.reverse(),
		);
	return results;
}
export function resolveDelivery(device: Device, received: LifeResult[]) {
	const resolved: { slot: LifeSlot; result: LifeResult; ringAt?: number }[] = [];
	const from = device.from ?? 0;
	if (device.continuous) {
		const templates = new Map(device.slots?.map((s) => [s.id, s]));
		const known = new Map<string, LifeSlot>();
		const latest = new Map<string, string>();
		const seen = new Set<string>();
		for (const raw of received) {
			const root = templates.get(raw.template ?? "");
			if (
				!root?.lane ||
				!from ||
				!/^[-\w]{12,64}$/.test(raw.id) ||
				seen.has(raw.id) ||
				raw.delay === undefined ||
				!Number.isSafeInteger(raw.delay) ||
				raw.delay < root.at - from ||
				typeof raw.text !== "string" ||
				raw.text.length > 3000 ||
				(raw.command !== undefined &&
					(!root.grant || typeof raw.command !== "string" || raw.command.length > 380)) ||
				(!["circle", "routine", "meeting"].includes(root.kind) &&
					/[【［\[]\s*微信\s*[:：]/.test(raw.text)) ||
				((root.publicPost || root.momentMeeting) && !device.publicMoments) ||
				(["group", "meeting", "dialogue"].includes(root.kind) && !device.hostedSocial)
			)
				continue;
			const at = from + raw.delay;
			const parent = raw.parent ? known.get(raw.parent) : undefined;
			const slot: LifeSlot = {
				...root,
				id: raw.id,
				template: root.id,
				slot: `live:${raw.id}`,
				at,
				parent: parent?.id,
				exchange: undefined,
			};
			seen.add(raw.id);
			if (raw.text !== "[[SKIP]]" && !raw.failed) {
				if (raw.parent && !parent) continue;
				if (root.kind === "routine") slot.schedule = localDay(at);
				if (
					root.kind === "group" &&
					parent &&
					(parent.room !== root.room || parent.kind !== "group")
				)
					continue;
				if (root.kind === "circle" && root.parent !== parent?.template) continue;
				if (root.kind === "comment") {
					if (root.publicPost) {
						if (!root.lane.actions?.includes(raw.liked ? "like" : "comment")) continue;
						slot.liked = raw.liked;
						slot.previous = latest.get(root.id);
					} else if (!parent || parent.template !== root.parent || parent.kind !== "moment")
						continue;
				}
				if (root.kind === "meeting" || root.kind === "dialogue") {
					if (
						parent &&
						(!["meeting", "dialogue"].includes(parent.kind) ||
							!(
								(parent.actor === root.peer && parent.peer === root.actor) ||
								(root.kind === "dialogue" &&
									parent.kind === "meeting" &&
									parent.answering &&
									parent.actor === root.actor &&
									parent.peer === root.peer)
							))
					)
						continue;
					if (root.exchange) {
						if (
							!Array.isArray(raw.exchange) ||
							raw.exchange.length !== 2 ||
							root.exchange.some((t, i) => known.get(raw.exchange![i])?.template !== t)
						)
							continue;
						slot.exchange = raw.exchange;
					}
					if (root.kind === "dialogue") {
						if (!root.schedule && (!parent || (parent.kind === "meeting" && !parent.answering)))
							continue;
						slot.answering = parent?.kind === "dialogue";
					}
				}
				known.set(raw.id, slot);
				latest.set(root.id, raw.id);
			}
			resolved.push({ slot, result: raw, ringAt: slot.call ? at : undefined });
		}
		return resolved;
	}
	for (const root of device.slots ?? []) {
		if ((root.publicPost || root.momentMeeting) && !device.publicMoments) continue;
		if (
			(root.kind === "dialogue" || root.kind === "group" || root.kind === "meeting") &&
			!device.hostedSocial
		)
			continue;
		const follow = root.call ? undefined : root.follow;
		let actions = follow?.actions ?? [];
		let previous: (typeof resolved)[number] | undefined;
		let contact = root.contact;
		for (const id of [root.id, ...(follow?.ids ?? [])]) {
			const raw = received.find((r) => r.id === id);
			if (
				!raw ||
				typeof raw.text !== "string" ||
				raw.text.length > 3000 ||
				raw.previous !== previous?.slot.id
			)
				break;
			if (
				(raw.command !== undefined &&
					(typeof raw.command !== "string" ||
						!root.grant ||
						root.call ||
						raw.command.length > 380)) ||
				(!["circle", "routine", "meeting"].includes(root.kind) &&
					/[【［\[]\s*微信\s*[:：]/.test(raw.text))
			)
				break;
			const result = { ...raw };
			const slot = { ...root, id, contact, previous: previous?.slot.id };
			if (
				result.reconsiderInMinutes !== undefined &&
				(!Number.isFinite(result.reconsiderInMinutes) ||
					result.reconsiderInMinutes < 0 ||
					(result.text === "[[SKIP]]" && !result.reconsiderInMinutes))
			)
				result.reconsiderInMinutes = undefined;
			if (follow) {
				const delay = result.delay;
				const due = previous
					? previous.slot.at -
						from +
						Math.ceil((previous.result.reconsiderInMinutes ?? Number.POSITIVE_INFINITY) * 60000)
					: root.at - from;
				if (
					!Number.isSafeInteger(delay) ||
					delay === undefined ||
					delay < due ||
					!follow.windows.some(([a, b]) => a <= delay && delay < b)
				)
					break;
				slot.at = from + delay;
				slot.waiting = result.text === "[[SKIP]]";
				if (previous) slot.slot = `revisit:${id}`;
				if (!result.failed && result.text !== "[[SKIP]]") {
					const action = result.liked
						? "like"
						: result.publishedAs === "initiative"
							? "send"
							: result.publishedAs;
					if (
						!action ||
						!actions.includes(action) ||
						(result.liked && (result.publishedAs !== "comment" || result.text !== "[[LIKE]]"))
					)
						break;
					if (action === "send") {
						slot.kind = "initiative";
						slot.schedule = root.chatSchedule ?? root.schedule;
					} else if (action === "moment") {
						if (!root.momentSchedule) break;
						slot.kind = "moment";
						slot.schedule = root.momentSchedule;
					} else slot.liked = result.liked;
					if (contact) {
						const steps = contact.thought?.steps ?? [];
						contact = {
							...contact,
							thought: {
								due: slot.at,
								occasion: contact.thought?.occasion,
								steps: [...steps, { action, at: slot.at }],
							},
						};
					}
				} else if (result.liked || result.publishedAs) break;
				actions = remainingActions(actions, result);
			} else if (result.publishedAs) {
				if (
					result.publishedAs !== "moment" ||
					slot.kind !== "initiative" ||
					slot.call ||
					!slot.momentSchedule ||
					slot.parent
				)
					break;
				slot.kind = "moment";
				slot.schedule = slot.momentSchedule;
				slot.tail = undefined;
			}
			if (previous && !result.failed) previous.result.reconsiderInMinutes = undefined;
			const ringAt =
				slot.call &&
				from &&
				typeof result.rangAfter === "number" &&
				Number.isFinite(result.rangAfter)
					? from + result.rangAfter
					: undefined;
			previous = { slot, result, ringAt };
			resolved.push(previous);
			if (!actions.length || result.reconsiderInMinutes === undefined || result.failed) break;
		}
	}
	return resolved.sort((a, b) => a.slot.at - b.slot.at);
}
export async function acknowledge(device: Device) {
	if (!device.revision) return;
	await sendHosted(device, "ack", { revision: device.revision });
}
const validMode = () =>
	!localSettings().paused &&
	awayLimit() > 0 &&
	worldSpeed() === 1 &&
	getModeValueSnapshot() === "preview";
const update = async (device: Device, patch: Partial<Device>) =>
	appDB.transaction("rw", appDB.meta, async () => {
		const previous = await readDevice();
		if (previous?.token === device.token && previous.revision === device.revision)
			await store({ ...previous, ...patch });
	});
export async function rememberTargets(device: Device, targets: Target[]) {
	return appDB.transaction("rw", appDB.meta, async () => {
		const saved = await readDevice();
		if (!saved || device.token !== saved.token || !saved.push) return;
		const recent = [
			...targets.map(({ kind, id, actor, parent, room, publicPost, at, message, call }) => ({
				room,
				kind,
				id,
				actor,
				parent,
				publicPost,
				at,
				message,
				call,
			})),
			...(saved.recent ?? []),
		].slice(0, saved.continuous ? Math.max(targets.length, 48) : 48);
		await store({ ...saved, recent });
	});
}
export async function savePush(device: Device, push?: PushPrefs) {
	await appDB.transaction("rw", appDB.meta, async () => {
		const saved = await readDevice();
		if (!saved || saved.token !== device.token) throw Error("disconnected");
		await store({ ...saved, push, recent: push ? saved.recent : [] });
	});
	if (push && !push.expired) await refreshPlan();
	else window.dispatchEvent(new Event("life-change"));
}
export const setHostedMoments = (enabled: boolean) => setHostedOption("publicMoments", enabled);
export async function setHostedOption(
	option: keyof HostedOptions | "publicMoments",
	enabled: boolean,
) {
	const change = async () => {
		const device = await readDevice();
		if (!device) return;
		if (!enabled) {
			await sendHosted(device, "clear");
			departing = undefined;
		}
		await update(
			device,
			enabled
				? { [option]: true }
				: { [option]: false, revision: undefined, from: undefined, slots: [], alarms: [] },
		);
		window.dispatchEvent(new Event("life-change"));
	};
	if (!navigator.locks) return change();
	return navigator.locks.request(`small-iphone-${appDB.name}-${key}`, change);
}
async function refreshPlan(skipBusy = false) {
	if (!navigator.locks) return arm();
	return navigator.locks.request(
		`small-iphone-${appDB.name}-${key}`,
		{ ifAvailable: skipBusy },
		(lock) => (lock ? arm() : undefined),
	);
}
async function arm() {
	const device = await readDevice();
	if (suspending || !device) return;
	const calls = device.push && !device.push.expired ? await readCalls() : undefined;
	if (device.push) {
		if (!device.push.expired && "Notification" in window && Notification.permission !== "granted") {
			await forgetPush(device.push.scope).catch(() => {});
			await savePush(device, { ...device.push, expired: true });
			if (navigator.onLine) await sendHosted(device, "unsubscribe").catch(() => {});
			return;
		}
		if (!device.push.expired) await syncPushState(device.push, !validMode(), calls).catch(() => {});
	}
	if (!navigator.onLine) return;
	try {
		if (!validMode()) {
			departing = undefined;
			await sendHosted(device, "clear");
			await update(device, {
				slots: [],
				alarms: [],
				from: undefined,
				revision: undefined,
				error: false,
			});
			return;
		}
		if (document.hidden || (await readAway())?.replay) return;
		const { planLife, makeLifeTask } = await import("@/pages/wechat/characters/offlinePlan");
		const from = worldNow();
		const slots = await planLife(from, from + lifeHorizon, true, device.publicMoments, device);
		const alarms: CallAlarm[] = [];
		const push = device.push && !device.push.expired ? device.push : undefined;
		if (push && calls) {
			const upcoming = calls.records
				.filter((c) => c.state === "scheduled" && c.at > from && c.at <= from + lifeHorizon)
				.sort((a, b) => a.at - b.at);
			for (const c of upcoming) {
				if (alarms.length >= lifeLimit) break;
				if (
					!scheduledCallAllowed(calls, c) ||
					c.at - from - (alarms.at(-1)?.delay ?? -60000) < 60000 ||
					!(await availableForCall(c.peer, c.at))
				)
					continue;
				const profile = getProfileValueSnapshot(c.peer);
				if (profile)
					alarms.push({
						id: c.id,
						actor: c.peer,
						video: c.video,
						name: push.preview ? profile.nickname.slice(0, 120) : "",
						delay: c.at - from,
					});
			}
			const invite = slots.find(
				(s) => s.kind === "initiative" && !s.contact?.thought && canInvite(calls, s.actor, s.at),
			);
			if (invite) {
				if (device.continuous) {
					slots.push({
						...invite,
						id: nanoid(),
						grant: undefined,
						call: true,
						video: calls.video?.includes(invite.actor),
					});
				} else {
					invite.follow = undefined;
					invite.call = true;
					invite.video = calls.video?.includes(invite.actor);
				}
			}
		}
		const tasks = (await Promise.all(slots.map((s) => makeLifeTask(s, from)))).filter(
			(t): t is LifeTask => !!t,
		);
		const muted = new Set(mutedIds());
		if (device.push && !device.push.expired) {
			for (const task of tasks)
				if (
					!muted.has(task.actor) &&
					((task.kind === "group" && !slots.find((s) => s.id === task.id)?.muted) ||
						task.kind === "initiative" ||
						task.follow?.actions.includes("send") ||
						(device.push.moments && ["moment", "comment"].includes(task.kind)))
				)
					task.notify = true;
		}
		const revision = nanoid();
		if (
			document.hidden ||
			!validMode() ||
			(await readDevice())?.token !== device.token ||
			suspending ||
			(await readAway())?.replay
		)
			return;
		const settings = localSettings();
		const { agentAttemptsToday, localRuntime } = await import(
			"@/pages/wechat/characters/agentAutomation"
		);
		const runtime = await localRuntime();
		const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
		const shared = dailyMode(settings) === "shared";
		const allowance = (id: string) => ({
			limit: dailyLimitFor(settings, id),
			used: agentAttemptsToday(runtime, from, id),
		});
		if (!device.continuous) {
			for (const task of tasks) {
				const awake = getProfileValueSnapshot(task.actor)?.roleplay?.activeHours;
				const budget = shared ? { limit: 0, used: 0 } : allowance(task.actor);
				if (budget.limit || awake) task.allowance = { ...budget, zone, worldAt: from, awake };
			}
		}
		const stream = device.continuous
			? {
					zone,
					worldAt: from,
					daily: shared ? settings.dailyLimit : 0,
					used: shared ? Math.min(settings.dailyLimit, agentAttemptsToday(runtime, from)) : 0,
					personal: shared
						? undefined
						: [...new Set(tasks.map((t) => t.actor))].map((actor) => ({
								actor,
								...allowance(actor),
							})),
				}
			: undefined;
		const armed = await sendHosted(device, "arm", {
			revision,
			tasks,
			alarms,
			stream,
			silence: noticeHours(settings.quiet),
		});
		if (stream && !armed.continuous) {
			await sendHosted(device, "clear");
			throw Error("upgrade");
		}
		departing = stream ? { token: device.token, address: device.address, revision } : undefined;
		if (document.hidden) depart();
		if (
			device.push &&
			!device.push.expired &&
			armed.subscribed === false &&
			(await readDevice())?.push?.scope === device.push.scope
		)
			await savePush(device, { ...device.push, expired: true });
		await update(device, {
			revision,
			slots,
			alarms: armed.subscribed ? alarms.map((a) => a.id) : [],
			from,
			error: false,
		});
	} catch (error) {
		if (error instanceof Error && error.message === "409") {
			const from = device.from;
			const last = await readAway();
			if (last?.replay) return;
			if (!from || (!device.continuous && last && last.to >= from + lifeDelay)) {
				await sendHosted(device, "clear");
				await update(device, { revision: undefined, slots: [], alarms: [], from: undefined });
				window.dispatchEvent(new Event("life-change"));
				return;
			}
			await appDB.transaction("rw", appDB.state, async () => {
				const old = await readAway();
				if (!old?.replay && (device.continuous || from + lifeDelay > (old?.to ?? 0)))
					await appDB.state.put({
						key: awayKey,
						value: {
							continuous: device.continuous,
							from,
							to: worldNow(),
							replay: true,
							limit: awayLimit(),
							attempts: [],
						},
					});
			});
			window.dispatchEvent(new Event("world-present"));
		} else await update(device, { error: true });
	}
}
export function maintainHostedLife() {
	let stopped = false;
	let pending = false;
	let running = false;
	const refresh = async () => {
		if (stopped) return;
		if (running) {
			pending = true;
			return;
		}
		running = true;
		try {
			await refreshPlan(true);
		} catch {
		} finally {
			running = false;
			if (pending) {
				pending = false;
				void refresh();
			}
		}
	};
	const timer = window.setInterval(refresh, 90000);
	let defer = 0;
	const changed = () => {
		clearTimeout(defer);
		defer = window.setTimeout(refresh, 350);
	};
	let lastPlan: string | undefined;
	const watch = liveQuery(async () => {
		const device = await readDevice();
		if (!device) return;
		const usage = (await appDB.state.get(accountKey("agentAutomationRuntime")))?.value as
			| { day: string; attempts: number; actorAttempts?: Record<string, number> }
			| undefined;
		const counts = [usage?.day, usage?.attempts, usage?.actorAttempts];
		const rooms = (await appDB.rooms.toArray())
			.filter((r) => r.circle || device.hostedSocial)
			.map((r) => [r.id, r.revision, r.enabled, r.mutedByAccount?.[activeAccount]]);
		const thoughts = await appDB.state
			.where("key")
			.startsWith(accountKey("firstContact/"))
			.toArray();
		const grants =
			device.hostedSocial || device.hostedMoney ? await appDB.state.get("allProfiles") : undefined;
		const budgets = device.hostedMoney
			? (
					await appDB.state.bulkGet(
						((grants?.value ?? []) as { id: string }[])
							.filter((p) => p.id !== activeAccount)
							.map((p) => accountKey("wallet", p.id)),
					)
				).map((r) => (r?.value as { balance?: string } | undefined)?.balance)
			: undefined;
		if (!device.publicMoments) return JSON.stringify([counts, rooms, thoughts, grants, budgets]);
		return JSON.stringify([
			counts,
			rooms,
			budgets,
			thoughts,
			await appDB.state.bulkGet(["feedList", "allProfiles"]),
		]);
	}).subscribe({
		next(value) {
			if (value !== lastPlan) changed();
			lastPlan = value;
		},
		error: () => {},
	});
	const visibility = () => {
		if (document.hidden) depart();
		else changed();
	};
	document.addEventListener("visibilitychange", visibility);
	window.addEventListener("pagehide", depart);
	window.addEventListener("life-change", changed);
	window.addEventListener("world-change", changed);
	window.addEventListener("online", changed);
	window.addEventListener("storage", changed);
	changed();
	return () => {
		stopped = true;
		departing = undefined;
		document.removeEventListener("visibilitychange", visibility);
		window.removeEventListener("pagehide", depart);
		watch.unsubscribe();
		clearInterval(timer);
		clearTimeout(defer);
		window.removeEventListener("life-change", changed);
		window.removeEventListener("world-change", changed);
		window.removeEventListener("online", changed);
		window.removeEventListener("storage", changed);
	};
}

export async function hostedGroupLine(roomId: string, id: string) {
	const { groupMessageById } = await import("@/db/messageRepository");
	const { readGroupRoom } = await import("@/pages/wechat/group/groupState");
	const room = await readGroupRoom(roomId);
	const row = await groupMessageById(id);
	if (
		!room ||
		row?.kind !== "group" ||
		row.roomId !== roomId ||
		row.seq <= (room.joinedAfter?.[activeAccount] ?? 0)
	)
		return;
	return row;
}
