import assert from "node:assert/strict";
import { ringWindow } from "../../shared/offlineLife";
import { lifeService } from "../src/offlineLife";
let now = Date.parse("2030-06-12T11:00:00+08:00");
const sent: string[] = [];
let code = 200;
const host = lifeService(
	":memory:",
	"pair-call",
	undefined,
	() => now,
	undefined,
	undefined,
	async (invite) => {
		assert.deepEqual(Object.keys(invite).sort(), ["apns", "at", "id"]);
		sent.push(invite.id);
		return code;
	},
);
const call = async (body: object, status = 200) => {
	const response = await host.api.handle(
		new Request("http://localhost/api/v1/life", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		}),
	);
	assert.equal(response.status, status);
	return response.json();
};
try {
	const { token } = await call({ op: "pair", code: "pair-call" });
	const plan = { op: "voip", token, apns: "a".repeat(64) };
	const id = "test-call-12345";
	const calls = [{ id, at: now + 3000 }];
	await call({ ...plan, calls, token: "missing-user-12345" }, 403);
	await call({ ...plan, calls, apns: "bad" }, 400);
	await call({ ...plan, calls: [...calls, ...calls] }, 400);
	await call({ ...plan, calls });
	await host.tick();
	assert.equal(sent.length, 0);
	now += 3100;
	await Promise.all([host.tick(), host.tick()]);
	await call({ ...plan, calls });
	await host.tick();
	assert.deepEqual(sent, [id]);
	await call({ ...plan, calls: [{ id: "second-call-123", at: now + 2000 }] });
	code = 503;
	now += 2100;
	await host.tick();
	now += 13000;
	code = 200;
	await host.tick();
	assert.deepEqual(sent, [id, "second-call-123", "second-call-123"]);
	await call({ ...plan, calls: [{ id: "expired-call-123", at: now + 2000 }] });
	now += ringWindow + 3000;
	await host.tick();
	await call({ ...plan, calls: [{ id: "cancelled-call-123", at: now + 2000 }] });
	await call({ op: "voip", token, calls: [] });
	now += 3000;
	await host.tick();
	assert.equal(sent.length, 3);
	now = Date.parse("2030-06-12T12:30:00+08:00");
	const silence = { zone: "Asia/Shanghai", start: "12:30", end: "13:00" };
	await call({
		...plan,
		silence,
		calls: [
			{ id, at: now + 1000 },
			{ id: "after-quiet-123", at: now + 1800000 },
		],
	});
	now += 1000;
	await host.tick();
	assert.equal(sent.length, 3);
	now += 1799000;
	await host.tick();
	assert.equal(sent.at(-1), "after-quiet-123");
	console.log(
		"VoIP queue: authorization, validation, dispatch, deduplication, retry, expiry, cancel passed",
	);
} finally {
	host.close();
}
