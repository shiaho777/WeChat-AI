import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileRoleplaySystem } from "../../shared/roleplayContext";
import { lifeService } from "../src/offlineLife";

const dir = mkdtempSync(join(tmpdir(), "living-world-"));
const file = join(dir, "state.sqlite");
const code = "living-world-test";
const start = Date.parse("2030-06-12T21:59:00+08:00");
const minute = 60000;
const day = 1440 * minute;
let now = start;
const calls: string[] = [];
const create = () =>
	lifeService(
		file,
		code,
		async (request) => {
			assert.match(compileRoleplaySystem(request), /reconsiderInMinutes/);
			calls.push(request.messages[0].content);
			if (calls.length === 1)
				return { text: JSON.stringify({ action: "wait", reconsiderInMinutes: 2880 }) };
			return {
				text: JSON.stringify({
					action: calls.length % 2 ? "moment" : "send",
					text: `第${calls.length}条`,
					reconsiderInMinutes: 1,
				}),
			};
		},
		() => now,
	);
let service = create();
async function call(body: object) {
	const response = await service.api.handle(
		new Request("http://localhost/api/v1/life", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		}),
	);
	const data = await response.json();
	assert.equal(response.status, 200, JSON.stringify(data));
	return data;
}
try {
	const { token } = await call({ op: "pair", code });
	const revision = "living-world-test";
	const tasks = ["initiative", "moment"].map((kind) => ({
		id: `living-world-${kind}`,
		actor: "a",
		name: "甲",
		kind,
		persona: "独立",
		when: "2030-06-12T21:59",
		delay: 0,
		context: "",
		lane: { awake: { start: "09:00", end: "22:30" } },
	}));
	const plan = {
		op: "arm",
		revision,
		token,
		tasks,
		stream: { daily: 3, used: 0, zone: "Asia/Shanghai", quiet: { start: "22:00", end: "08:00" } },
	};
	assert.equal((await call(plan)).continuous, true);
	await service.tick();
	await call({ op: "depart", token, revision: "other-revision" });
	await service.tick();
	assert.equal(calls.length, 0);
	await call({ op: "depart", token, revision });
	await Promise.all([service.tick(), service.tick()]);
	assert.equal(calls.length, 1);
	service.close();
	service = create();
	now += day;
	await service.tick();
	assert.equal(calls.length, 1);
	now += day;
	await service.tick();
	assert.equal(calls.length, 2);
	now += minute;
	await service.tick();
	assert.equal(calls.length, 3);
	now += 30 * minute;
	await service.tick();
	assert.equal(calls.length, 3);
	now = Date.parse("2030-06-15T08:30:00+08:00");
	await service.tick();
	assert.equal(calls.length, 3);
	now += 30 * minute;
	for (let n = 0; n < 4; n++) {
		for (let j = 0; j < 5; j++) {
			await service.tick();
			now += minute;
		}
		assert.equal(calls.length, 3 + 3 * (n + 1));
		now += day;
	}
	now += 31 * day;
	service.close();
	service = create();
	await service.tick();
	assert.equal(calls.length, 16);
	assert.match(calls.at(-1)!, /第15条/);
	const collect = { op: "collect", token };
	const delivery = await call(collect);
	assert.equal(delivery.results.length, 16);
	assert.equal(new Set(delivery.results.map((r: { id: string }) => r.id)).size, 16);
	assert.equal(delivery.results[0].text, "[[SKIP]]");
	assert.equal(delivery.results[1].delay, 2 * day);
	assert.equal(delivery.results[2].template, tasks[1].id);
	now += 2 * day;
	await service.tick();
	assert.deepEqual(await call(collect), delivery);
	await call({ op: "ack", revision, token });
	assert.equal((await call(collect)).results.length, 0);
	await call(plan);
	now += 3 * minute;
	await service.tick();
	assert.equal(calls.length, 17);
	await call({ op: "clear", token });
	now += day;
	await service.tick();
	assert.equal(calls.length, 17);
	assert.deepEqual((await call(collect)).results, []);
	console.log(
		"Living world: departure, lease fallback, restart, two-day wait, local limits, quiet hours, long absence and retry passed",
	);
} finally {
	service.close();
	rmSync(dir, { recursive: true, force: true });
}
