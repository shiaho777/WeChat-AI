const cacheName = "small-iphone-notices-v1";
const stateKey = "/.small-iphone-notices";
const identifier = /^[\w-]{12,64}$/;
const readState = async () => (await (await caches.open(cacheName)).match(stateKey))?.json();
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

async function receive(data) {
	const settings = await readState();
	if (!settings || !data || data.scope !== settings.scope || !identifier.test(data.scope)) return;
	const { scope, id, kind, actor } = data;
	const test = kind === "test" && id === "test";
	const chat = kind === "initiative" || kind === "group";
	const call = kind === "call";
	if (!test) {
		if (
			!identifier.test(id) ||
			typeof actor !== "string" ||
			settings.paused ||
			settings.muted.includes(actor)
		)
			return;
		if (
			call &&
			!(data.scheduled ? settings.scheduled?.includes(id) : settings.auto?.includes(actor))
		)
			return;
		if (call && !data.scheduled && !!data.video !== !!settings.video?.includes(actor)) return;
		if (!chat && !call && (!settings.moments || !["moment", "comment"].includes(kind))) return;
		const now = Date.now();
		if (!Number.isFinite(data.at) || now - data.at >= (call ? 75000 : 1800000)) return;
		const quiet = settings.quiet;
		if (
			quiet?.enabled &&
			quiet.start !== quiet.end &&
			[now, data.at].some((time) => {
				const at = new Date(time).toTimeString().slice(0, 5);
				return quiet.start < quiet.end
					? at >= quiet.start && at < quiet.end
					: at >= quiet.start || at < quiet.end;
			})
		)
			return;
	}
	const tag = `small-iphone-${scope}-${test ? "test" : call ? "call" : kind === "group" ? `group-${id}` : chat ? `chat-${actor}` : `moment-${id}`}`;
	const preview =
		!test &&
		settings.preview &&
		(call || typeof data.body === "string") &&
		typeof data.name === "string";
	if (!test) {
		const cache = await caches.open(cacheName);
		const key = `${stateKey}/${scope}/${id}`;
		if (await cache.match(key)) return;
		const keys = (await cache.keys()).filter((k) => new URL(k.url).pathname !== stateKey);
		await Promise.all(keys.slice(0, Math.max(0, keys.length - 63)).map((key) => cache.delete(key)));
		await cache.put(key, new Response("shown"));
	}
	try {
		await self.registration.showNotification(preview ? data.name : "Small iPhone", {
			body:
				preview && !call
					? data.body
					: settings.labels[call && data.video ? "video" : kind === "group" ? "initiative" : kind],
			...(call ? { vibrate: [250, 160, 250, 450, 250], renotify: true } : {}),
			tag,
			icon: "/app-192.png",
			badge: "/badge-96.png",
			data: { scope, id, kind, actor, video: data.video, scheduled: data.scheduled },
			timestamp: data.at,
		});
		if (chat && "setAppBadge" in navigator) await navigator.setAppBadge().catch(() => {});
	} catch (error) {
		if (!test) await (await caches.open(cacheName)).delete(`${stateKey}/${scope}/${id}`);
		throw error;
	}
}
let pending = Promise.resolve();
self.addEventListener("push", (event) => {
	if (!event.data) return;
	const payload = event.data.json();
	pending = pending.catch(() => {}).then(() => receive(payload));
	event.waitUntil(pending);
});
async function openNotice(data) {
	const settings = await readState();
	if (
		!data ||
		settings?.scope !== data.scope ||
		!identifier.test(data.scope) ||
		!(identifier.test(data.id) || data.id === "test")
	)
		return;
	const ref = `${data.scope}.${data.id}`;
	const target = new URL(`/wechat#notice=${ref}`, self.location.origin).href;
	const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
	const client = clients.find((c) => {
		const url = new URL(c.url);
		return url.origin === self.location.origin && /^\/wechat(?:\/|$)/.test(url.pathname);
	});
	if (!client) return self.clients.openWindow(target);
	const focused = await client.focus().catch(() => null);
	if (!focused) return self.clients.openWindow(target);
	const port = new MessageChannel();
	const accepted = new Promise((resolve) => {
		const timer = setTimeout(() => resolve(false), 1100);
		port.port1.onmessage = () => {
			clearTimeout(timer);
			resolve(true);
		};
	});
	focused.postMessage({ type: "small-iphone-notice", ref }, [port.port2]);
	if (!(await accepted)) await focused.navigate(target);
	port.port1.close();
}
self.addEventListener("notificationclick", (event) => {
	event.notification.close();
	event.waitUntil(openNotice(event.notification.data));
});
