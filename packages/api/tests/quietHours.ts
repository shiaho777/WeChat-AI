import assert from "node:assert/strict";
import { generateVAPIDKeys } from "web-push";
import { type LifeTask, lifeDecision, lifeDelay } from "../../shared/offlineLife";
import type { Transport } from "../src/lifePush";
import { afterTurn, nextTurn, shortStayAvailable, startWorld } from "../src/livingWorld";
import { lifeService } from "../src/offlineLife";
const sub = {
	endpoint: "https://fcm.googleapis.com/fcm/send/fixture",
	keys: { auth: "A".repeat(22), p256dh: generateVAPIDKeys().publicKey },
};

const from = Date.parse("2030-02-04T23:01:00+08:00");
const tasks: LifeTask[] = ["a", "b", "c"].map((actor, i) => ({
	id: `group-task-000${i}`,
	name: actor,
	actor,
	kind: "group",
	delay: 0,
	when: "2030-02-04T23:01",
	persona: "普通朋友",
	context: "",
	lane: {
		room: 1,
		awake: i === 2 ? { start: "09:00", end: "21:00" } : { start: "21:00", end: "04:00" },
	},
}));
const world = startWorld(
	{ zone: "Asia/Shanghai", daily: 10, used: 0, quiet: { start: "23:00", end: "08:00" } },
	tasks,
	from,
);
const shifted = startWorld(
	{ zone: "Asia/Shanghai", worldAt: from + 12 * 3600000, daily: 10, used: 0 },
	tasks,
	from,
);
assert.equal(nextTurn(shifted, tasks, [], from, from)?.timer.actor, "c");
assert.equal(
	shortStayAvailable(
		{
			...tasks[0],
			allowance: {
				zone: "Asia/Shanghai",
				worldAt: from + 12 * 3600000,
				awake: tasks[0].lane?.awake,
				limit: 0,
				used: 0,
			},
		},
		tasks,
		[],
		from,
		from,
	),
	false,
);
const first = nextTurn(world, tasks, [], from, from)!;
const raw = JSON.stringify({ action: "wait", rest: true, reconsiderInMinutes: 90 });
const rest = first.resolve(raw);
assert.ok("restMinutes" in rest.result);
assert.equal(rest.result.restMinutes, 90);
assert.equal(lifeDecision(first.request, raw).restMinutes, 90);
assert.equal(
	lifeDecision(first.request, JSON.stringify({ action: "wait", reconsiderInMinutes: 90 }))
		.restMinutes,
	undefined,
);
afterTurn(world, tasks, first.timer, rest.task, rest.result, from, rest.minutes);
const second = nextTurn(world, tasks, [], from, from)!;
assert.equal(second.timer.actor, "b");
const post = second.resolve(
	JSON.stringify({ action: "group", target: 1, text: "明天见", reconsiderInMinutes: 180 }),
);
assert.equal(post.result.text, "明天见");
afterTurn(world, tasks, second.timer, post.task, post.result, from, post.minutes);
assert.equal(nextTurn(world, tasks, [], from, from + 89 * 60000), undefined);
assert.equal(nextTurn(world, tasks, [], from, from + 90 * 60000)?.timer.actor, "a");
const history = [{ ...rest.result, id: tasks[0].id, delay: 0 }];
assert.equal(shortStayAvailable(tasks[0], tasks, history, from, from + 60000), false);
assert.equal(shortStayAvailable(tasks[1], tasks, history, from, from + 60000), true);

let now = Date.parse("2030-02-04T22:00:00+08:00");
const silence = { zone: "Asia/Shanghai", start: "23:00", end: "08:00" };
let response = 201;
const generated = "一大早就闻到了面包香。";
const sent: Parameters<Transport["send"]>[1][] = [];
const host = lifeService(
	":memory:",
	"test-push-code",
	async (request) => ({
		text: request.contactDecision ? JSON.stringify({ action: "send", text: generated }) : generated,
	}),
	() => now,
	undefined,
	{
		publicKey: generateVAPIDKeys().publicKey,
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

	await connect({ ...prefs, moments: true });
	let revision = 0;
	const queue = async (kind: string, voice = false) => {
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
			notify: true,
			call: voice,
		};
		await call({ op: "arm", token, revision: `push-revision-${revision}`, tasks: [task], silence });
		now += lifeDelay;
		await host.tick();
	};

	const alarm = { id: "scheduled-alarm", video: true, delay: 40000, actor: "2", name: "苏柠" };
	const schedule = () =>
		call({
			op: "arm",
			token,
			revision: "appointment-schedule",
			tasks: [],
			alarms: [alarm],
			silence,
		});

	const count = sent.length;

	now = Date.parse("2030-02-04T23:00:00+08:00") - lifeDelay;
	await queue("initiative");
	assert.equal((await call({ op: "collect", token })).results[0].text, generated);
	await queue("moment");
	await queue("initiative", true);
	assert.equal((await call({ op: "collect", token })).results[0].rangAfter, lifeDelay);
	now = Date.parse("2030-02-05T07:59:10+08:00");
	await call({ op: "clear", token });
	await schedule();
	now += 50000;
	await host.tick();
	assert.equal(sent.length, count);
	await queue("initiative");
	assert.equal(sent.length, count + 1);
	response = 503;
	now = Date.parse("2030-02-05T22:59:00+08:00") - lifeDelay;
	await queue("initiative");
	response = 201;
	now += 60000;
	await host.tick();
	assert.equal(sent.length, count + 2);

	console.log(
		"Quiet hours: overnight messages, posts, missed calls, stale alarms and retry suppression passed",
	);
} finally {
	host.close();
}
