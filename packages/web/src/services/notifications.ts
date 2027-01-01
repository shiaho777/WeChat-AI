import { appDB } from "@/db/appDatabase";
import i18n from "@/i18n";
import { localSettings, notificationsQuiet } from "@/pages/wechat/characters/automationPreferences";
import { conversationPath, groupMessagePath, momentPath } from "@/router/paths";
import atomWithStorage from "@/stateV2/atomWithStorage";
import { readDirectMessage } from "@/stateV2/conversation";
import { accountKey } from "@/stateV2/identity";
import { getModeValueSnapshot } from "@/stateV2/mode";
import { storedMoment } from "@/stateV2/moments";
import { getProfileValueSnapshot } from "@/stateV2/profile";
import { worldNow, worldSpeed } from "@/stateV2/world";
import { nanoid } from "nanoid";
import { awayKey, awayLimit, readAway, visitWorld } from "./away";
import {
	type Device,
	type Target,
	readDevice,
	rememberTargets,
	savePush,
	sendHosted,
} from "./hostedLife";
import { type PushPrefs, forgetPush, supportsPush, syncPushState } from "./pushPrefs";
import { checkIncoming, claimRinging, readCalls } from "./virtualCalls";

export const notificationPath = "/wechat/my/settings/notifications";
export type Registration = {
	registration: ServiceWorkerRegistration;
	publicKey: string;
	subscribed: boolean;
};
export async function preparePush(device: Device): Promise<Registration> {
	if (!supportsPush()) throw Error("unsupported");
	const info = await sendHosted(device, "pushKey");
	if (!/^B[\w-]{86}$/.test(info.publicKey)) throw Error("503");
	await navigator.serviceWorker.register("/wechat-push.js", { scope: "/", updateViaCache: "none" });
	const registration = await navigator.serviceWorker.ready;
	const sub = await registration.pushManager.getSubscription();
	return {
		registration,
		publicKey: info.publicKey,
		subscribed: !!(
			sub &&
			info.subscribed &&
			device.push?.publicKey === info.publicKey &&
			Notification.permission === "granted"
		),
	};
}
function keyBytes(key: string) {
	return Uint8Array.from(atob(`${key.replace(/-/g, "+").replace(/_/g, "/")}=`), (c) =>
		c.charCodeAt(0),
	);
}
async function attach(device: Device, subscription: PushSubscription, prefs: PushPrefs) {
	const json = subscription.toJSON();
	if (!json.endpoint || !json.keys?.auth || !json.keys.p256dh) throw Error("subscription");
	await sendHosted(device, "subscribe", {
		settings: {
			subscription: json,
			scope: prefs.scope,
			preview: prefs.preview,
			moments: prefs.moments,
		},
	});
	await savePush(device, prefs);
	await syncPushState(
		prefs,
		localSettings().paused ||
			!awayLimit() ||
			worldSpeed() !== 1 ||
			getModeValueSnapshot() !== "preview",
	);
}
export async function enablePush(device: Device, setup: Registration) {
	if (Notification.permission === "denied") throw Error("denied");
	const { registration, publicKey } = setup;
	const subscribe = () =>
		registration.pushManager.subscribe({
			userVisibleOnly: true,
			applicationServerKey: keyBytes(publicKey),
		});
	let subscription: PushSubscription;
	try {
		subscription = await subscribe();
	} catch (e) {
		if (!(e instanceof DOMException && e.name === "InvalidStateError")) throw e;
		const old = await registration.pushManager.getSubscription();
		if (!old || !(await old.unsubscribe())) throw e;
		subscription = await subscribe();
	}
	const prefs = {
		scope: nanoid(),
		publicKey,
		preview: device.push?.preview ?? false,
		moments: device.push?.moments ?? false,
	};
	await attach(device, subscription, prefs);
}
export async function changePush(
	device: Device,
	setup: Registration,
	patch: Partial<Pick<PushPrefs, "preview" | "moments">>,
) {
	const sub = await setup.registration.pushManager.getSubscription();
	if (!sub || !device.push) throw Error("410");
	await attach(device, sub, { ...device.push, ...patch });
}
export async function disablePush(device: Device) {
	await sendHosted(device, "unsubscribe");
	await savePush(device);
	await forgetPush(device.push?.scope, true);
}
export const testPush = (device: Device) => sendHosted(device, "test");
export async function openNotice(ref: string, signal: AbortSignal): Promise<string> {
	const [scope, id] = ref.split(".");
	const device = await readDevice();
	if (!device?.push || device.push.scope !== scope || !id) throw Error("unavailable");
	if (id === "test") return notificationPath;
	const callPath = async () => {
		const call = (await readCalls()).records.find((c) => c.incoming && c.id === id);
		if (!call || call.state === "cancelled" || !getProfileValueSnapshot(call.peer)) return;
		if (call.state === "scheduled" || call.state === "ringing") {
			await checkIncoming();
			await claimRinging(call.id);
		}
		return "/wechat";
	};
	const existingCall = await callPath();
	if (existingCall) return existingCall;
	const pending = device.slots?.find((s) => s.id === id || s.follow?.ids.includes(id));
	let target = device.recent?.find((s) => s.id === id) ?? pending;
	if (!target && device.continuous && device.revision && /^[-\w]{12,64}$/.test(id)) {
		if (!navigator.onLine) throw Error("offline");
		await visitWorld();
		window.dispatchEvent(new Event("world-present"));
		for (let n = 0; n < 180 && !signal.aborted; n++) {
			target = (await readDevice())?.recent?.find((s) => s.id === id);
			if ((target || n > 3) && !(await readAway())?.replay) break;
			await new Promise((resolve) => setTimeout(resolve, 150));
		}
	}
	if (
		!target ||
		!["group", "initiative", "moment", "comment"].includes(target.kind) ||
		!getProfileValueSnapshot(target.actor)
	)
		throw Error("unavailable");
	const ready = async (t: Target) => {
		if (t.call) return callPath();
		if (t.kind === "group" && t.room) {
			const { hostedGroupLine } = await import("./hostedLife");
			const row = await hostedGroupLine(t.room, `agent-auto-${id}`);
			return row ? groupMessagePath(t.room, row.seq) : undefined;
		}
		if (t.kind === "initiative" || pending?.follow) {
			const message = await readDirectMessage(t.actor, t.message ?? `agent-auto-${id}`);
			if (message?.role === "friend") return conversationPath(t.actor);
			if (
				pending?.momentSchedule &&
				(await storedMoment(`agent-auto-${id}`, t.actor))?.userId === t.actor
			)
				return momentPath(`agent-auto-${id}`);
			if (t.kind === "initiative") return;
		}
		const postId = t.publicPost ?? `agent-auto-${t.kind === "comment" ? t.parent : id}`;
		const post = await storedMoment(postId, t.actor);
		if (!post) return;
		if (t.kind === "moment" && post.userId === t.actor) return momentPath(postId);
		const comment = post.comments?.find(
			(c) => c.id === `agent-auto-${id}` && c.fromUserId === t.actor,
		);
		if (comment) return momentPath(postId, comment.id);
	};
	if (device.continuous) {
		for (let n = 0; n < 180 && !signal.aborted && (await readAway())?.replay; n++)
			await new Promise((resolve) => setTimeout(resolve, 150));
	}
	const existing = await ready(target);
	if (existing) return existing;
	if (
		(!pending && !device.continuous) ||
		!device.from ||
		!device.revision ||
		worldSpeed() !== 1 ||
		localSettings().paused ||
		!awayLimit() ||
		getModeValueSnapshot() !== "preview"
	)
		throw Error("unavailable");
	if (!navigator.onLine) throw Error("offline");
	await visitWorld();
	const from = device.from;
	await appDB.transaction("rw", appDB.meta, appDB.state, async () => {
		const latest = await readDevice();
		const old = await readAway();
		const to = worldNow();
		if (
			latest?.revision !== device.revision ||
			old?.replay ||
			!pending ||
			pending.at > to ||
			(old && old.to >= pending.at)
		)
			return;
		await appDB.state.put({
			key: awayKey,
			value: { from, to, replay: true, limit: awayLimit(), attempts: [] },
		});
	});
	window.dispatchEvent(new Event("world-present"));
	for (let n = 0; n < 120 && !signal.aborted; n++) {
		const path = await ready(target);
		if (path) return path;
		const away = await readAway();
		if (!away?.replay && n > 2) break;
		await new Promise((resolve) => setTimeout(resolve, 150));
	}
	throw Error("unavailable");
}

export const bannerAtom = atomWithStorage(accountKey("messageBanners"), true);
export type Incoming = { actor: string; message: string; body: string };
export async function backgroundReply({ actor, message, body }: Incoming) {
	if (!supportsPush() || Notification.permission !== "granted") return;
	const device = await readDevice();
	const prefs = device?.push;
	if (!device || !prefs || prefs.expired || !document.hidden || !awayLimit() || worldSpeed() !== 1)
		return;
	const registration = await navigator.serviceWorker.getRegistration("/");
	if (!registration) return;
	const id = nanoid();
	await rememberTargets(device, [{ id, actor, message, kind: "initiative", at: worldNow() }]);
	const profile = getProfileValueSnapshot(actor);
	if (!profile || !document.hidden || (await readDevice())?.push?.scope !== prefs.scope) return;
	if (notificationsQuiet()) return;
	await registration.showNotification(
		prefs.preview ? profile.remark || profile.nickname : "Small iPhone",
		{
			body: prefs.preview ? body.slice(0, 100) : i18n.t("notifications.body.initiative"),
			tag: `small-iphone-${prefs.scope}-chat-${actor}`,
			icon: "/app-192.png",
			badge: "/badge-96.png",
			data: { id, actor, scope: prefs.scope, kind: "initiative" },
		},
	);
}
