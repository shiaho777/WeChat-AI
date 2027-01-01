import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { packBytes } from "../scripts/schema.ts";
import solo from "./fixtures/solo.json" with { type: "json" };
import group from "./fixtures/group.json" with { type: "json" };

const cli = fileURLToPath(new URL("../scripts/catalogue.mjs", import.meta.url));
function workspace(t) {
	const cwd = mkdtempSync(join(tmpdir(), "market-test-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	mkdirSync(join(cwd, "packs"));
	return {
		cwd,
		put: (file, text) => writeFileSync(join(cwd, file), text),
		index: () => readFileSync(join(cwd, "index.json"), "utf8"),
		run(...args) {
			const { status, stdout, stderr, error } = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8" });
			if (error) throw error;
			return { status, output: stdout + stderr };
		},
	};
}

test("按分享码排序、原始字节生成摘要；校验只读且能检测目录过期", t => {
	const { put, run, index } = workspace(t);
	const original = JSON.stringify(solo, null, 2) + "\n";
	put("packs/z-1.json", original);
	put("packs/a-1.json", JSON.stringify(group));
	assert.match(run().output, /npm run index/);
	assert.equal(run("--write").status, 0);
	const previous = index();
	const { items } = JSON.parse(previous);
	assert.deepEqual(items.map(i => i.id), ["a-1", "z-1"]);
	assert.equal(items[1].revision, createHash("sha256").update(original).digest("hex"));
	assert.equal(run("--write").status, 0);
	assert.equal(index(), previous);
	assert.equal(run().status, 0);
	put("packs/z-1.json", JSON.stringify(solo));
	const stale = run();
	assert.equal(stale.status, 1);
	assert.match(stale.output, /npm run index/);
	assert.equal(index(), previous);
});

test("中文文件按 UTF-8 字节计量，900000 通过，900001 拒绝且保留旧目录", t => {
	const { put, run, index } = workspace(t);
	const json = JSON.stringify(solo);
	const exact = json + " ".repeat(900000 - Buffer.byteLength(json));
	assert.equal(Buffer.byteLength(exact), packBytes);
	put("packs/limit.json", exact);
	assert.equal(run("--write").status, 0);
	const previous = index();
	put("packs/limit.json", exact + " ");
	const result = run("--write");
	assert.equal(result.status, 1);
	assert.match(result.output, /packs\/limit.json.*900000/);
	assert.equal(index(), previous);
});

test("大量封面超过 8 MiB 时拒绝生成目录", t => {
	const { put, run } = workspace(t);
	const avatar = "data:image/jpeg;base64,/9j/" + "A".repeat(16000);
	const pack = JSON.stringify({ ...solo, members: [{ ...solo.members[0], avatar }] });
	for (let i = 0; i < 530; i++) put(`packs/art-${i}.json`, pack);
	const result = run("--write");
	assert.equal(result.status, 1);
	assert.match(result.output, /索引超过 8 MiB/);
});

test("双版目录可重复构建，旧序号未映射或缺少封面时不写入半套目录", t => {
	const { cwd, put, run, index } = workspace(t);
	mkdirSync(join(cwd, "v2/packs"), { recursive: true });
	const v2 = { ...solo, version: 2, members: [{ ...solo.members[0], memberId: "one" }],
		tags: ["日常"], updatedAt: "2027-01-01T01:00:00Z" };
	put("packs/umbrella.json", JSON.stringify(solo));
	put("v2/packs/umbrella.json", JSON.stringify(v2));
	assert.match(run("--write").output, /legacySlots/);
	assert.ok(!readdirSync(cwd).includes("index.json"));
	v2.legacySlots = ["one"];
	const source = JSON.stringify(v2);
	put("v2/packs/umbrella.json", source);
	assert.equal(run("--write").status, 0);
	const before = index();
	const current = () => readFileSync(join(cwd, "v2/index.json"), "utf8");
	const generated = current();
	assert.equal(JSON.parse(generated).items[0].revision, createHash("sha256").update(source).digest("hex"));
	assert.equal(run("--write").status, 0);
	assert.equal(current(), generated);
	put("v2/index.json", "{}");
	assert.match(run().output, /v2\/index.json.*npm run index/);
	put("v2/index.json", generated);
	put("packs/umbrella.json", JSON.stringify({ ...solo, title: "另一个标题" }));
	put("v2/packs/umbrella.json", JSON.stringify({ ...v2, cover: `covers/${"0".repeat(64)}.jpg` }));
	assert.match(run("--write").output, /缺少封面/);
	assert.equal(index(), before);
	assert.equal(current(), generated);
});

test("本地预检不发布、不改写目录，错误不回显个人信息或 JSON 原文", t => {
	const { cwd, put, run } = workspace(t);
	const marker = "private-example@example.invalid";
	put("draft.json", JSON.stringify(solo));
	assert.equal(run("--check", "draft.json").status, 0);
	for (const [input, expected] of [
		[JSON.stringify({ ...group, author: marker }), /author.*邮箱/],
		[JSON.stringify({ ...solo, members: [{ ...solo.members[0], voice: marker }] }), /members\[0\]\.voice/],
		[JSON.stringify({ ...solo, [marker]: true }), /V1/],
		[`{"name":${marker}}`, /JSON 语法/],
		[Buffer.from([0xff]), /UTF-8/],
	]) {
		put("draft.json", input);
		const result = run("--check", "draft.json");
		assert.equal(result.status, 1);
		assert.match(result.output, expected);
		assert.ok(!result.output.includes(marker));
	}
	assert.deepEqual(readdirSync(cwd).sort(), ["draft.json", "packs"]);
	assert.deepEqual(readdirSync(join(cwd, "packs")), []);
});

test("生成和校验均拒绝敏感文本，指出具体字段而不暴露原文", t => {
	const { put, run } = workspace(t);
	const pack = structuredClone(group);
	pack.members[0].worldBook[0].content = "微信号: example_only";
	put("packs/group.json", JSON.stringify(pack));
	for (const args of [[], ["--write"]]) {
		const result = run(...args);
		assert.equal(result.status, 1);
		assert.match(result.output, /packs\/group.json members\[0\]\.worldBook\[0\]\.content.*联系方式/);
		assert.doesNotMatch(result.output, /example_only/);
	}
});

for (const [name, error] of [["readme.txt", /只能提交 JSON/], ["-abc.json", /分享码/], ["AB.json", /分享码/]]) {
	test(`拒绝不合规的文件 ${name}`, t => {
		const { put, run } = workspace(t);
		put(`packs/${name}`, JSON.stringify(solo));
		const result = run("--write");
		assert.equal(result.status, 1);
		assert.match(result.output, error);
	});
}
