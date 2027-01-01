import i18n from "@/i18n";
import {
	localSettings,
	privateFollowUpsEnabled,
} from "@/pages/wechat/characters/automationPreferences";
import { getDialogueListValueSnapshot } from "@/stateV2/dialogueList";
import { activeAccount } from "@/stateV2/identity";
import { worldKey } from "@/stateV2/world";
import { type Calls, readCalls } from "./virtualCalls";

export type PushPrefs = {
	scope: string;
	preview: boolean;
	moments: boolean;
	publicKey: string;
	expired?: boolean;
};
const cacheName = "small-iphone-notices-v1";
const stateKey = "/.small-iphone-notices";
const ownerKey = worldKey("notificationOwner");
export const mutedIds = () =>
	getDialogueListValueSnapshot()
		.filter((d) => d.isMuted)
		.map((d) => d.friendId);
export const supportsPush = () =>
	window.isSecureContext &&
	"Notification" in window &&
	"PushManager" in window &&
	"serviceWorker" in navigator &&
	"caches" in window;
export const needsInstall = () =>
	(/iPad|iPhone|iPod/.test(navigator.userAgent) ||
		(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) &&
	!matchMedia("(display-mode: standalone)").matches &&
	!(navigator as Navigator & { standalone?: boolean }).standalone;
export async function syncPushState(prefs: PushPrefs, paused: boolean, snapshot?: Calls) {
	if (!supportsPush()) return;
	const muted = mutedIds();
	const labels = Object.fromEntries(
		["test", "video", "call", "initiative", "moment", "comment"].map((kind) => [
			kind,
			i18n.t(`notifications.body.${kind}`),
		]),
	);
	const cache = await caches.open(cacheName);
	const calls = snapshot ?? (await readCalls());
	const auto = calls.auto.filter(privateFollowUpsEnabled);
	const scheduled = calls.records.filter((c) => c.state === "scheduled").map((c) => c.id);
	const video = calls.video?.filter((id) => auto.includes(id)) ?? [];
	const state = {
		video,
		auto,
		scheduled,
		scope: prefs.scope,
		preview: prefs.preview,
		moments: prefs.moments,
		quiet: localSettings().quiet,
		muted,
		labels,
		paused: paused || prefs.expired,
	};
	await cache.put(stateKey, new Response(JSON.stringify(state)));
	localStorage.setItem(ownerKey, JSON.stringify({ scope: prefs.scope, account: activeAccount }));
	const registration = await navigator.serviceWorker.getRegistration("/");
	const notices = await registration?.getNotifications?.();
	for (const n of notices ?? []) {
		if (!n.tag.startsWith("small-iphone-")) continue;
		if (
			n.data?.scope !== prefs.scope ||
			(n.data?.kind === "call" &&
				(calls.records.some(
					(c) => c.id === n.data.id && c.state !== "scheduled" && c.state !== "ringing",
				) ||
					(n.data.scheduled
						? !scheduled.includes(n.data.id)
						: !auto.includes(n.data.actor) || !!n.data.video !== video.includes(n.data.actor)))) ||
			paused ||
			muted.includes(n.data.actor) ||
			(!prefs.moments && ["moment", "comment"].includes(n.data.kind)) ||
			(!prefs.preview && n.title !== "Small iPhone")
		)
			n.close();
	}
}
export async function forgetPush(scope?: string, unsubscribe = false) {
	if (!scope) return;
	localStorage.removeItem(ownerKey);
	if (!supportsPush()) return;
	const cache = await caches.open(cacheName);
	const previous = await (await cache.match(stateKey))?.json();
	if (previous && previous.scope !== scope) return;
	await caches.delete(cacheName);
	const registration = await navigator.serviceWorker.getRegistration("/");
	for (const n of (await registration?.getNotifications?.()) ?? [])
		if (n.data?.scope === scope) n.close();
	if (unsubscribe) await (await registration?.pushManager.getSubscription())?.unsubscribe();
}
export async function clearReadNotices(actors: Set<string>) {
	if (!supportsPush() || !localStorage.getItem(ownerKey)) return;
	const registration = await navigator.serviceWorker.getRegistration("/");
	for (const n of (await registration?.getNotifications?.()) ?? [])
		if (
			n.tag.startsWith("small-iphone-") &&
			n.data?.kind === "initiative" &&
			actors.has(n.data.actor)
		)
			n.close();
}
