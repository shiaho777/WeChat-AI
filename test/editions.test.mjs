import assert from "node:assert/strict";
import test from "node:test";
import { catalogue, marketPack, overview, thumbnailBytes } from "../scripts/schema.ts";
import { catalogueV2, marketPackV2, overviewV2 } from "../scripts/market-v2.ts";
import { reviewV2Update, submission, submissionV2 } from "../scripts/review.ts";
import { prepareExport } from "../scripts/preview.ts";
import solo from "./fixtures/solo.json" with { type: "json" };
import group from "./fixtures/group.json" with { type: "json" };
import privateData from "./fixtures/invalid-private.json" with { type: "json" };
import invalidBond from "./fixtures/invalid-bond.json" with { type: "json" };

const edition = {
	...group,
	version: 2,
	members: group.members.map((member, i) => ({ ...member, memberId: `person-${i}` })),
	bonds: [{ ...group.bonds[0], a: "person-0", b: "person-1" }],
	legacySlots: ["person-0", "person-1"],
	tags: ["日常"],
	updatedAt: "2027-01-01T08:00:00Z",
};

test("V1 共享样本严格隔离私人存档和越界关系，允许日间与跨午夜时段", () => {
	for (const value of [solo, group]) assert.equal(submission.safeParse(value).success, true);
	for (const value of [privateData, invalidBond]) assert.equal(submission.safeParse(value).success, false);
	const draft = structuredClone(solo);
	draft.members[0].activeHours = { start: "16:00", end: "01:30" };
	assert.ok(submission.safeParse(draft).success);
	draft.members[0].activeHours.end = "24:00";
	assert.equal(submission.safeParse(draft).success, false);
});

test("V1 缩略图只影响目录，V2 目录保留人数但不内嵌头像", () => {
	const avatar = "data:image/jpeg;base64,/9j/".padEnd(thumbnailBytes, "A");
	const pack = structuredClone(solo);
	pack.members[0].avatar = avatar;
	assert.equal(overview(pack).avatar, avatar);
	pack.members[0].avatar += "AAAA";
	assert.equal(overview(pack).avatar, undefined);
	assert.equal(prepareExport(pack).avatars[0].omitted, true);
	assert.equal(prepareExport(pack).pack.members[0].avatar, avatar + "AAAA");
	const large = structuredClone(edition);
	large.members[0].avatar = avatar;
	const card = overviewV2(large);
	assert.equal(card.memberCount, 2);
	assert.equal(card.count, 1);
	assert.ok(!JSON.stringify(card).includes("base64"));
});

test("双版作品及目录相互独立，V2 上限与重复分享码检查", () => {
	assert.ok(submissionV2.safeParse(edition).success);
	assert.equal(marketPack.safeParse(edition).success, false);
	assert.equal(marketPackV2.safeParse(group).success, false);
	const items = Array.from({ length: 5000 }, (_, i) => ({ ...overviewV2(edition), revision: "0".repeat(64), id: `art-${i}` }));
	assert.equal(catalogueV2.parse({ version: 2, items }).items.length, 5000);
	assert.equal(catalogue.safeParse({ version: 2, items: [items[0]] }).success, false);
	assert.equal(catalogueV2.safeParse({ version: 2, items: [...items, { ...items[0], id: "extra" }] }).success, false);
	assert.equal(catalogueV2.safeParse({ version: 2, items: [items[0], items[0]] }).success, false);
});

test("V2 拒绝悬空或重复 ID、关系、槽位、错误时间、外部封面及不合规标签", () => {
	const [a,b] = edition.members;
	const [r] = edition.bonds;
	for (const change of [
		{ members: [a, a] }, { members: [a, { ...b, memberId: "bad/id" }] },
		{ bonds: [{ ...r, b: "absent" }] }, { bonds: [{ ...r, b: r.a }] },
		{ bonds: [r, { ...r, a: r.b, b: r.a }] }, { bonds: group.bonds },
		{ legacySlots: [r.a, r.a] }, { legacySlots: ["missing"] },
		{ updatedAt: "2027-02-31" }, { cover: "../../avatar.jpg" }, { cover: "data:image/jpeg;base64,/9j/" },
		{ tags: ["不限"] }, { tags: ["音乐", "音乐"] }, { tags: ["音乐", "旅行", "职场", "校园", "历史"] },
		{ author: "tester@example.invalid" },
	]) assert.equal(submissionV2.safeParse({ ...edition, ...change }).success, false);
});

test("V2 显示顺序可变，原成员 ID 与旧序号映射不能改绑", () => {
	const updatedAt = "2027-01-02T08:00:00Z";
	const changed = { ...edition, updatedAt, members: [...edition.members].reverse() };
	assert.deepEqual(reviewV2Update(edition, changed).errors, []);
	assert.match(reviewV2Update(edition, { ...changed, legacySlots: [...edition.legacySlots].reverse() }).errors.join(), /legacySlots/);
	assert.match(reviewV2Update(edition, { ...changed, legacySlots: undefined }).errors.join(), /legacySlots/);
	assert.match(reviewV2Update(edition, { ...changed, members: [edition.members[0]] }).errors.join(), /已有 ID/);
	assert.match(reviewV2Update(edition, { ...edition, updatedAt }).errors.join(), /内容未变/);
	assert.match(reviewV2Update(edition, { ...edition, title: "变更" }).errors.join(), /内容已变/);
});

test("V1 选人成员按原方向重映射，预览和导出字节一致，只保留双方都在的关系", () => {
	const members = [...group.members, solo.members[0]];
	const pack = { ...group, members, bonds: [...group.bonds, { ...group.bonds[0], a: 1, b: 2 }] };
	const draft = prepareExport(pack, [2, 1]);
	assert.equal(draft.size, Buffer.byteLength(draft.json));
	assert.deepEqual(draft.pack, marketPack.parse(JSON.parse(draft.json)));
	assert.deepEqual(draft.pack.bonds, [{ ...group.bonds[0], a: 1, b: 0 }]);
	assert.deepEqual(prepareExport(pack, [1]).pack.bonds, []);
	for (const slots of [[], [0,0], [3], [-1]]) assert.throws(() => prepareExport(pack, slots), /序号/);
	assert.throws(() => prepareExport(privateData));
});

test("V2 导出按 ID 关联，部分成员导出不携带旧映射和原封面", () => {
	const full = { ...edition, cover: `covers/${"a".repeat(64)}.jpg` };
	const draft = prepareExport(full, [1, 0]);
	assert.deepEqual(draft.pack.bonds, edition.bonds);
	assert.deepEqual(draft.pack.legacySlots, edition.legacySlots);
	assert.equal(draft.pack.cover, full.cover);
	const single = JSON.parse(prepareExport(full, [1]).json);
	assert.equal(single.members[0].memberId, "person-1");
	assert.equal(single.legacySlots, undefined);
	assert.equal(single.cover, undefined);
	assert.deepEqual(single.bonds, []);
});
