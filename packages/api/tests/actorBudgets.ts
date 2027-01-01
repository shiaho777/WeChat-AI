import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lifeService } from "../src/offlineLife";
const dir = mkdtempSync(join(tmpdir(), "actor-budgets-"));
const file = join(dir, "world.sqlite");
const code = "test-personal-budgets";
let now = Date.parse("2030-09-20T09:00:00+08:00");
const events: string[] = [];
const start = () =>
	lifeService(
		file,
		code,
		async (request) => {
			events.push(request.name);
			return { text: JSON.stringify({ action: "wait", reconsiderInMinutes: 1 }) };
		},
		() => now,
	);
let service = start();
async function call(payload: object, status = 200) {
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
}
try {
	const { token } = await call({ op: "pair", code });
	const zone = "Asia/Shanghai";
	const tasks = ["a", "b", "c"].map((actor) => ({
		id: `budget-task-${actor}`,
		actor,
		name: actor,
		kind: "initiative",
		persona: "独立",
		when: "2030-09-20T09:00",
		context: "",
		delay: 0,
		lane: {},
	}));
	const personal = tasks.map(({ actor }, i) => ({
		actor,
		limit: [1, 3, 0][i],
		used: [1, 1, 200][i],
	}));
	const revision = "actor-budget-test";
	const plan = { op: "arm", token, revision, tasks, stream: { zone, personal, used: 0, daily: 0 } };
	await call({ ...plan, stream: { ...plan.stream, personal: personal.slice(1) } }, 400);
	await call(plan);
	await call({ op: "depart", token, revision });
	for (let i = 0; i < 55; i++) {
		if (i === 3) {
			service.close();
			service = start();
		}
		await service.tick();
		now += 60000;
	}
	assert.equal(events.filter((n) => n === "a").length, 0);
	assert.equal(events.filter((n) => n === "b").length, 2);
	assert.equal(events.filter((n) => n === "c").length, 53);
	now = Date.parse("2030-09-21T00:01:00+08:00");
	for (let i = 0; i < 9; i++) {
		await service.tick();
		now += 60000;
	}
	assert.equal(events.filter((n) => n === "a").length, 1);
	assert.equal(events.filter((n) => n === "b").length, 5);
	assert.equal((await call({ op: "collect", token })).results.length, 64);
	await call({ op: "ack", token, revision });
	events.length = 0;
	await call({
		op: "arm",
		token,
		revision,
		tasks: [0, 0, 1].map((i, j) => ({
			...tasks[i],
			lane: undefined,
			id: `budget-short-${j}`,
			delay: (15 + j) * 60000,
			allowance: { zone, limit: 1, used: 0 },
		})),
	});
	now += 900000;
	for (let i = 0; i < 3; i++) {
		await service.tick();
		now += 60000;
	}
	assert.deepEqual(events, ["a", "b"]);
	const delivery = await call({ op: "collect", token });
	assert.equal(delivery.results[1].uncharged, true);
	console.log("Personal, unlimited, exhausted, midnight, restart and short stays passed");
} finally {
	service.close();
	rmSync(dir, { recursive: true, force: true });
}
