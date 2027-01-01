import assert from "node:assert/strict";
import { generateVAPIDKeys } from "web-push";
import { lifeDelay, ringWindow } from "../../shared/offlineLife";
import { type Transport, webPushTransport } from "../src/lifePush";
import { lifeService } from "../src/offlineLife";
const sub = {
	endpoint: "https://fcm.googleapis.com/fcm/send/fixture",
	keys: { auth: "A".repeat(22), p256dh: generateVAPIDKeys().publicKey },
};
const keys = { ...generateVAPIDKeys(), subject: "mailto:notifications@example.com" };
let encrypted = false;
let checkCall = false;
const transport = webPushTransport(keys, (async (url: string, init: RequestInit) => {
	assert.equal(url, sub.endpoint);
	assert.equal(init.redirect, "error");
	const headers = new Headers(init.headers);
	if (checkCall) {
		assert.equal(headers.get("ttl"), String(ringWindow / 1000));
		assert.equal(headers.get("urgency"), "high");
	}
	assert.equal(headers.get("content-encoding"), "aes128gcm");
	assert.match(headers.get("authorization") ?? "", /^vapid /);
	const body = init.body as Buffer;
	assert(body.length > 100);
	assert(!body.includes("hello-world"));
	encrypted = true;
	return new Response(null, { status: 201 });
}) as typeof fetch);
assert(transport);
await transport.send(sub, {
	id: "hello-world",
	kind: "test",
	scope: "test-scope-key",
	at: Date.now(),
});
assert(encrypted);
checkCall = true;
await transport.send(sub, {
	id: "phone-call-1",
	kind: "call",
	scope: "test-scope-key",
	at: Date.now(),
});
let now = Date.now();
let response = 201;
let generated = "一大早就闻到了面包香。";
const sent: Parameters<Transport["send"]>[1][] = [];
const host = lifeService(
	":memory:",
	"test-push-code",
	async (request) => ({
		text: request.contactDecision
			? JSON.stringify(
					generated === "[[SKIP]]"
						? { action: "wait" }
						: {
								action: request.sharedLifeChoice ? "moment" : "send",
								text: generated,
								reconsiderInMinutes: 17,
							},
				)
			: generated,
	}),
	() => now,
	undefined,
	{
		publicKey: keys.publicKey,
		send: async (_sub, notice) => {
			sent.push(notice);
			return response;
		},
	},
);
const call = async (data: object, status = 200) => {
	const r = await host.api.handle(
		new Request("http://localhost/api/v1/life", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(data),
		}),
	);
	assert.equal(r.status, status);
	return r.json();
};
try {
	const { token } = await call({ op: "pair", code: "test-push-code" });
	const prefs = { subscription: sub, scope: "push-instance-1", preview: false, moments: false };
	const connect = (settings: object, status = 200) =>
		call({ op: "subscribe", token, settings }, status);
	await connect(
		{ ...prefs, subscription: { ...sub, endpoint: "https://example.invalid/unavailable" } },
		400,
	);
	await connect(prefs);
	assert.equal((await call({ op: "pushKey", token })).publicKey, keys.publicKey);
	await call({ op: "test", token });
	await call({ op: "test", token }, 429);
	let revision = 0;
	const queue = async (kind: string, notify = true, voice = false, share = false) => {
		await call({ op: "clear", token });
		const task = {
			actor: "1",
			id: `message-slot-${++revision}`,
			name: "林舟",
			kind,
			delay: lifeDelay,
			when: "2030-02-03T11:30",
			context: "",
			persona: "画师",
			notify,
			call: voice,
			share: share ? "both" : undefined,
		};
		await call({ op: "arm", token, revision: `push-revision-${revision}`, tasks: [task] });
		now += lifeDelay;
		await host.tick();
	};
	await queue("circle");
	await queue("moment");
	await queue("initiative", false);
	generated = "[[SKIP]]";
	await queue("initiative");
	assert.equal(sent.length, 1);
	generated = "想去买面包了";
	response = 503;
	await queue("initiative");
	assert.equal(sent[1].body, undefined);
	assert.equal(sent[1].name, undefined);
	response = 201;
	now += 60000;
	await Promise.all([host.tick(), host.tick()]);
	assert.deepEqual(sent[1], sent[2]);
	await connect({ ...prefs, preview: true, moments: true });
	await queue("moment");
	assert.equal(sent[3].name, "林舟");
	assert.equal(sent[3].body, generated);
	response = 410;
	await queue("initiative");
	assert.equal((await call({ op: "pushKey", token })).subscribed, false);
	await queue("initiative");
	assert.equal(sent.length, 5);
	assert.equal((await call({ op: "collect", token })).results[0].text, generated);
	response = 201;
	await connect({ ...prefs, preview: true });
	await queue("initiative", true, true);
	assert.equal(sent.at(-1)?.kind, "call");
	assert.equal(sent.at(-1)?.name, "林舟");
	assert.equal(sent.at(-1)?.body, undefined);
	assert.equal((await call({ op: "collect", token })).results[0].rangAfter, lifeDelay);
	await call({ op: "clear", token });
	const alarm = { id: "scheduled-alarm", video: true, delay: 40000, actor: "2", name: "苏柠" };
	const schedule = () =>
		call({ op: "arm", token, revision: "appointment-schedule", tasks: [], alarms: [alarm] });
	await schedule();
	await call({ op: "clear", token });
	now += 40000;
	await host.tick();
	assert.equal(sent.length, 6);
	await schedule();
	now += ringWindow + 40000;
	await host.tick();
	assert.equal(sent.length, 6);
	await schedule();
	now += 40000;
	await Promise.all([host.tick(), host.tick()]);
	assert.equal(sent.length, 7);
	assert.equal(sent.at(-1)?.scheduled, true);
	assert.equal(sent.at(-1)?.id, alarm.id);
	assert.equal(sent.at(-1)?.video, true);
	assert.equal(sent.at(-1)?.body, undefined);
	await queue("initiative", true, false, true);
	assert.equal(sent.length, 7);
	const post = (await call({ op: "collect", token })).results[0];
	assert.equal(post.publishedAs, "moment");
	assert.equal(post.reconsiderInMinutes, 17);
	await connect({ ...prefs, moments: true });
	await queue("initiative", true, false, true);
	assert.equal(sent.at(-1)?.kind, "moment");
	console.log(
		"Web Push payload, opt-in, delivery retry, stale endpoints and private defaults passed",
	);
} finally {
	host.close();
}
