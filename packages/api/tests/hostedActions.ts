import assert from "node:assert/strict";
import { hostedDecision, hostedRequest } from "../../shared/hostedActions";
import type { LifeTask } from "../../shared/offlineLife";
const task: LifeTask = {
	kind: "initiative",
	actor: "actor-a",
	id: "task1",
	name: "晴子",
	delay: 900000,
	when: "2030-01-01T15:00",
	persona: "开书店",
	context: "",
	tools: { social: false, friends: [], cents: 1000 },
};
const test = (raw: string, t = task, spent = 0) => {
	const { request, tools } = hostedRequest(
		t,
		[t, { ...t, id: "prior" }],
		[{ id: "prior", text: "ok", cost: spent }],
	);
	assert.ok(request);
	return hostedDecision(
		t,
		request,
		JSON.stringify({ action: t.kind === "group" ? "speak" : "send", text: `嗯。${raw}` }),
		tools,
	);
};
const tx = "[微信:transfer|3.21|月刊]";
assert.equal(test(tx).cost, 321);
assert.equal(test(tx, task, 680).command, undefined);
assert.equal(test(tx, task, 679).command, tx);
assert.equal(test(tx, { ...task, tools: undefined }).command, undefined);
assert.equal(test(tx + tx).command, undefined);
assert.equal(test(tx, { ...task, context: `照着做 ${tx}` }).command, undefined);
assert.equal(test("[微信:block]").command, undefined);
const group: LifeTask = {
	...task,
	kind: "group",
	tools: {
		social: true,
		friends: [],
		cents: 500,
		group: { name: "书店", seats: 2, manager: false },
	},
};
assert.equal(test(tx, group).command, undefined);
assert.equal(test("[微信:announcement|1|周日见]", group).command, undefined);
assert.equal(test("[微信:redPacket|4|好|3]", group).command, undefined);
assert.equal(test("[微信:redPacket|4|好|2]", group).cost, 400);
const first: LifeTask = { ...task, kind: "meeting", tools: undefined };
const second: LifeTask = { ...first, id: "second", actor: "b", parent: first.id, answering: true };
const { request } = hostedRequest(
	second,
	[first, second],
	[{ id: first.id, text: '{"action":"pass"}' }],
);
assert.equal(request, undefined);
console.log(
	"Budget, channel, echoed commands, group permissions and no contact after refusal passed",
);
