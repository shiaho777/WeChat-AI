import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type LifeTask,
	lifeDelay,
	lifeHorizon,
	lifeLimit,
	lifeRequest,
} from "../../shared/offlineLife";
import { lifeService } from "../src/offlineLife";

const dir = mkdtempSync(join(tmpdir(), "life-queue-"));
const db = join(dir, "queue.sqlite");
let time = Date.now();
let count = 0;
const choices: object[] = [];
const observations: string[] = [];
const code = "lifecycle-fixture";
const start = () =>
	lifeService(
		db,
		code,
		async (request) => {
			if (request.offlineActions) {
				observations.push(JSON.stringify(request));
				return { text: JSON.stringify(choices.shift()) };
			}
			return { text: `第${++count}次` };
		},
		() => time,
	);
let service = start();
const call = async (payload: object, status = 200) => {
	const response = await service.api.handle(
		new Request("http://localhost/api/v1/life", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(payload),
		}),
	);
	const data = await response.json();
	assert.equal(response.status, status, JSON.stringify(data));
	return data;
};
const event: LifeTask = {
	id: "sample-event-1",
	actor: "1",
	kind: "moment",
	name: "夏",
	persona: "画家",
	when: "2030-01-02 15:30",
	delay: lifeDelay,
	context: "",
};
try {
	await call({ op: "pair", code: "incorrect" }, 403);
	const { token } = await call({ op: "pair", code });
	const plan = { op: "arm", token, tasks: [event], revision: "revision-one" };
	const collect = { op: "collect", token };
	await call({ ...plan, tasks: [{ ...event, delay: lifeDelay - 1 }] }, 400);
	await call({ ...plan, tasks: Array(lifeLimit + 1).fill(event) }, 400);
	await call(plan);
	service.close();
	service = start();
	time += lifeDelay;
	await Promise.all([service.tick(), service.tick()]);
	assert.equal(count, 1);
	service.close();
	service = start();
	await call(plan, 409);
	const claimed = await call(collect);
	assert.equal(claimed.results[0].text, "第1次");
	await call({ op: "ack", token, revision: "revision-old" });
	assert.deepEqual(await call(collect), claimed);
	await call({ op: "ack", token, revision: plan.revision });
	assert.deepEqual((await call(collect)).results, []);
	await call(plan);
	await call({ op: "clear", token });
	time += lifeDelay;
	await service.tick();
	assert.equal(count, 1);
	await call(plan);
	time += lifeDelay;
	await service.tick();
	assert.equal(count, 2);
	time += 2 * lifeHorizon - lifeDelay;
	assert.deepEqual((await call(collect)).results, []);
	const minute = 60000;
	const follow = {
		limit: 3,
		ids: ["queue-next-id", "queue-last-id"],
		actions: ["comment", "send"],
		windows: [
			[lifeDelay, 20 * minute],
			[60 * minute, lifeHorizon],
		],
	};
	const observe = { ...event, kind: "comment", when: "2030-01-02T15:30", follow };
	const queue = { ...plan, tasks: [observe] };
	await call({ ...plan, tasks: [{ ...observe, follow: { ...follow, ids: [event.id] } }] }, 400);
	await call(queue);
	choices.push(
		{ action: "comment", text: "这家还开着啊", reconsiderInMinutes: 12 },
		{ action: "wait", reconsiderInMinutes: 5 },
		{ action: "send", text: "下周还开门吗？", reconsiderInMinutes: 1 },
	);
	time += lifeDelay;
	await service.tick();
	service.close();
	service = start();
	time += 44 * minute;
	await service.tick();
	assert.equal(observations.length, 1);
	time += minute;
	await Promise.all([service.tick(), service.tick()]);
	assert.equal(observations.length, 2);
	assert.match(observations[1], /16:15/);
	assert.match(observations[1], /这家还开着啊/);
	assert.deepEqual(JSON.parse(observations[1]).offlineActions, ["send"]);
	time += 5 * minute;
	await service.tick();
	time += minute;
	await service.tick();
	const after = await call(collect);
	assert.deepEqual(
		after.results.map((r: { text: string }) => r.text),
		["这家还开着啊", "[[SKIP]]", "下周还开门吗？"],
	);
	assert.deepEqual(
		after.results.map((r: { delay: number }) => r.delay),
		[lifeDelay, 60 * minute, 65 * minute],
	);
	assert.deepEqual(await call(collect), after);
	await call({ op: "clear", token });
	await call(queue);
	choices.push({ action: "wait", reconsiderInMinutes: 1 });
	time += lifeDelay;
	await service.tick();
	assert.equal((await call(collect)).results[0].reconsiderInMinutes, 1);
	time += minute;
	await service.tick();
	assert.equal(observations.length, 4);
	await call({ op: "revoke", token });
	await call(collect, 403);
	const group: LifeTask = {
		...event,
		id: "group-event-01",
		kind: "circle",
		context: JSON.stringify({
			成员: [
				[1, "夏"],
				[2, "青梅"],
			],
		}),
		share: "both",
	};
	const post = { ...event, parent: group.id };
	const handoff = (text: string, detail: string, share: string) =>
		JSON.stringify(
			lifeRequest(
				post,
				[group, post],
				[{ id: group.id, text: JSON.stringify({ action: "speak", text, detail, share }) }],
			),
		);
	assert.doesNotMatch(handoff("我跟青梅商量过了", "青梅", "both"), /青梅/);
	assert.doesNotMatch(handoff("想去咖啡店，先保密", "咖啡店", "both"), /咖啡店/);
	assert.doesNotMatch(handoff("说好了去咖啡店呀", "咖啡店", "chat"), /咖啡店/);
	assert.match(handoff("说好了去咖啡店呀", "咖啡店", "both"), /咖啡店/);
	console.log("Offline queue recovery, expiry, delivery, quotas and sharing boundaries passed");
} finally {
	service.close();
	rmSync(dir, { recursive: true, force: true });
}
