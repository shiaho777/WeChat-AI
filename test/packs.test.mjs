import assert from "node:assert/strict";
import test from "node:test";
import { catalogue, marketPack, overview } from "../scripts/schema.ts";
import { reviewUpdate, submission } from "../scripts/review.ts";
import solo from "./fixtures/solo.json" with { type: "json" };
import group from "./fixtures/group.json" with { type: "json" };

function rejectsAt(schema, value, path) {
	const result = schema.safeParse(value);
	assert.equal(result.success, false);
	assert.ok(result.error.issues.some(issue => issue.path.join(".") === path), path);
}

test("单人与多人样本可投稿，目录不携带人物私有设定", () => {
	assert.equal(submission.parse(solo).members.length, 1);
	const card = overview(submission.parse(group));
	assert.deepEqual(card.faces, ["阿晴", "老柯"]);
	assert.equal(card.count, 1);
	assert.ok(!("members" in card) && !("bonds" in card) && !("setting" in card));
});

test("允许 8 位成员与 28 条不同关系，拒绝 0、9 位成员和多余关系", () => {
	const members = Array.from({ length: 8 }, (_, i) => ({ name: `角色${i}`, persona: `设定${i}` }));
	const bonds = members.flatMap((_, a) => members.slice(0, a).map((_, b) => ({ ...group.bonds[0], a, b })));
	assert.equal(marketPack.parse({ ...group, members, bonds }).bonds.length, 28);
	rejectsAt(marketPack, { ...solo, members: [] }, "members");
	rejectsAt(marketPack, { ...group, members: [...members, members[0]] }, "members");
	rejectsAt(marketPack, { ...group, members, bonds: [...bonds, bonds[0]] }, "bonds");
});

test("多人世界、关系自指、端点越界和正反重复均有字段路径", () => {
	rejectsAt(marketPack, { ...group, world: undefined }, "world");
	const relation = group.bonds[0];
	for (const [change, field] of [[{ b: 0 }, "b"], [{ b: 2 }, "b"], [{ a: 2 }, "a"], [{ a: -1 }, "a"]]) {
		rejectsAt(marketPack, { ...group, bonds: [{ ...relation, ...change }] }, `bonds.0.${field}`);
	}
	for (const next of [relation, { ...relation, a: 1, b: 0 }]) {
		rejectsAt(marketPack, { ...group, bonds: [relation, next] }, "bonds.1");
	}
});

test("V1 拒绝预设相遇、开场和未知扩展字段", () => {
	for (const key of ["scenario", "greeting", "greetings", "memberId"]) {
		rejectsAt(marketPack, { ...solo, members: [{ ...solo.members[0], [key]: "旧字段" }] }, "members.0");
	}
	rejectsAt(marketPack, { ...solo, tags: ["新字段"] }, "");
});

test("重复分享码指向重复项，最多收录 5000 件作品", () => {
	const listing = { ...overview(solo), id: "abc", revision: "0".repeat(64) };
	rejectsAt(catalogue, { version: 1, items: [listing, listing] }, "items.1.id");
	const items = Array.from({ length: 5000 }, (_, i) => ({ ...listing, id: `art-${i}` }));
	assert.equal(catalogue.parse({ version: 1, items }).items.length, 5000);
	rejectsAt(catalogue, { version: 1, items: [...items, listing] }, "items");
});

test("公开预检覆盖署名、原句、世界书、关系视角与嵌套关键词", () => {
	const pack = structuredClone(group);
	pack.author = "tester@example.invalid";
	pack.members[0].voiceOriginals = ["手机号 １３８ ００００ ００００"];
	pack.members[0].worldBook[0].content = "API_KEY: example-only";
	pack.members[0].worldBook[0].secondaryKeys = ["微信号：example_only"];
	pack.bonds[0].other = "Bearer example-not-a-key";
	const result = submission.safeParse(pack);
	assert.equal(result.success, false);
	assert.deepEqual(result.error.issues.map(issue => issue.path.join(".")).sort(), [
		"author", "bonds.0.other", "members.0.voiceOriginals.0", "members.0.worldBook.0.content",
		"members.0.worldBook.0.secondaryKeys.0",
	]);
});

test("末尾追加能通过，交换、插入、删除成员不能静默改变旧序号", () => {
	const third = { name: "青竹", persona: "擅长修表。" };
	const appended = { ...group, members: [...group.members, third] };
	assert.deepEqual(reviewUpdate(group, appended), { errors: [], warnings: [] });
	const [a, b] = group.members;
	for (const members of [[b, a], [a, third, b]]) {
		assert.match(reviewUpdate(group, { ...group, members }).errors.join(""), /重排/);
	}
	assert.match(reviewUpdate(appended, { ...group, members: [a, third] }).errors.join(""), /删除原成员/);
	assert.match(reviewUpdate(appended, group).errors.join(""), /删除原成员/);
});

test("成员同名时仍可识别整项调换；改名、背景改变和疑似换人提示人工复核", () => {
	const [a, b] = group.members;
	const sameName = { ...b, name: a.name };
	const before = { ...group, members: [a, sameName] };
	assert.ok(reviewUpdate(before, { ...group, members: [sameName, a] }).errors.length);
	for (const change of [{ name: "小晴" }, { background: "新的经历" }, { name: "小晴", persona: "另一人" }]) {
		const result = reviewUpdate(group, { ...group, members: [{ ...a, ...change }, b] });
		assert.deepEqual(result.errors, []);
		assert.match(result.warnings.join(""), /members\[0\].*人工核对/);
	}
});

test("关系仅换行序无需复核，调转方向、移除和更换端点都需复核", () => {
	const first = group.bonds[0];
	const second = { ...first, b: 2 };
	const before = { ...group, members: [...group.members, { name: "青竹", persona: "修表。" }], bonds: [first, second] };
	assert.deepEqual(reviewUpdate(before, { ...before, bonds: [second, first] }).warnings, []);
	for (const bonds of [[second], [{ ...first, a: 1, b: 0 }, second], [first, { ...second, a: 1 }]]) {
		assert.match(reviewUpdate(before, { ...before, bonds }).warnings.join(""), /bonds.*view.*other/);
	}
});
