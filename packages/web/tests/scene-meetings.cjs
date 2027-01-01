const assert = require("node:assert/strict");
module.exports = async function meetings({ page, root, respond, requests, scenario }) {
	const at = (minute) => page.clock.setFixedTime(new Date(2030, 5, 12, 10, minute));
	await page.evaluate(async () => {
		const { mainStore } = await import("/src/stateV2/store.ts");
		const { agentAutomationSettingsAtom } = await import(
			"/src/pages/wechat/characters/automationPreferences.ts"
		);
		mainStore.set(agentAutomationSettingsAtom, (settings) => ({ ...settings, dailyLimit: 30 }));
		const { saveContact } = await import("/src/services/contacts.ts");
		for (const [id, nickname, persona] of [
			["a", "初音", "开花店，怕水"],
			["b", "阳生", "爱逛旧货市场"],
			["c", "小溪", "慢热，修钢琴"],
			["d", "阿榕", "编剧"],
			["f", "闻风", "很安静"],
		])
			await saveContact(
				{
					id,
					nickname,
					roleplay: {
						enabled: true,
						persona,
						replyMode: "manual",
						sceneIdentity: {
							mode: "self",
							owner: "0",
							world: id === "f" ? "oc:彼岸" : "oc:白桦街",
						},
					},
				},
				true,
			);
	});
	await page.goto(`${root}/wechat/friend/a`);
	await page.getByRole("button", { name: "管理角色" }).click();
	const toggle = page.getByRole("switch", { name: "允许这个世界的角色自己加好友" });
	await toggle.click();
	await page.getByRole("button", { name: "保存", exact: true }).click();
	await toggle.waitFor({ state: "hidden" });
	await at(1);
	const post = async (id, from, second) =>
		page.evaluate(
			async ([id, from, second]) => {
				const { publishMoment, postMomentComment } = await import("/src/services/moments.ts");
				const { plainChatContent: text } = await import("/src/services/chatStickers.ts");
				const sendTimestamp = Date.now();
				if (
					!(await publishMoment({
						id,
						userId: "0",
						sendTimestamp,
						content: { type: "text", text: text("今天又逛了旧货市场。") },
					}))
				)
					throw Error("moment");
				const add = (key, actor, value, parent) =>
					postMomentComment(id, {
						id: key,
						fromUserId: actor,
						sendTimestamp,
						generated: true,
						text: text(value),
						replyCommentId: parent,
						replyUserId: parent && from,
					});
				if (!(await add("first", from, "那台蓝色打字机还在吗？"))) throw Error("first");
				if (second && !(await add("second", second, "在呢，老板说缺了几个键。", "first")))
					throw Error("second");
			},
			[id, from, second],
		);
	const state = () =>
		page.evaluate(async () => {
			const { localRuntime } = await import("/src/pages/wechat/characters/agentAutomation.ts");
			const { meetingHistory } = await import("/src/services/encounters.ts");
			const { readBonds } = await import("/src/pages/wechat/characters/independentSocial.ts");
			const { peerSnapshot } = await import("/src/services/peerConversation.ts");
			const { getProfileValueSnapshot: get } = await import("/src/stateV2/profile/index.ts");
			return {
				events: (await localRuntime()).activity.filter((event) => event.meeting),
				log: await meetingHistory(),
				bonds: await readBonds(),
				lines: (await peerSnapshot("a", "b", [])).lines.map((l) => [l.actor, l.text]),
				a: get("a").roleplay.scenePeers?.b,
				b: get("b").roleplay.scenePeers?.a,
			};
		});
	const run = async (minute, output, count) => {
		respond(() =>
			JSON.stringify(
				JSON.stringify(requests.at(-1)).includes("可选行动") ? { action: "wait" } : output,
			),
		);
		await at(minute);
		for (let i = 0; i < 65; i++) {
			await page.evaluate(() => window.dispatchEvent(new Event("world-change")));
			await page.waitForTimeout(65);
			const result = await state();
			if (result.events.length >= count) {
				assert.notEqual(result.events[0].result, "failed", JSON.stringify(result));
				return result;
			}
		}
		throw Error(JSON.stringify(await state()).slice(0, 800));
	};
	await post("vintage", "a");
	respond("在呢，老板说缺了几个键。");
	const published = await page.evaluate(async () => {
		const { findAgentCommentTarget, createAgentComment, publishAgentComment } = await import(
			"/src/pages/wechat/characters/agentWorkspace.ts"
		);
		const find = (id) => findAgentCommentTarget(id, Date.now(), new Set());
		const target = await find("b");
		if (target?.reply?.authorId !== "a" || (await find("f"))?.reply)
			throw Error(JSON.stringify(target));
		const draft = await createAgentComment("b", target, new AbortController().signal);
		return publishAgentComment(draft, target);
	});
	assert.equal(published, true);
	assert.doesNotMatch(JSON.stringify(requests.at(-1)), /怕水/);
	const invite = {
		action: "speak",
		add: true,
		text: "那台机器的照片要吗？",
		view: "她对老物件很上心",
	};
	const meetingRequest = () =>
		JSON.stringify(
			requests.findLast((messages) => JSON.stringify(messages).includes("你们还不是好友")),
		);
	const sent = await run(3, invite, 1);
	assert.equal(sent.log[0]?.state, "asked", JSON.stringify(sent));
	assert.deepEqual(sent.lines, []);
	assert.equal(sent.bonds.length, 0);
	assert.doesNotMatch(meetingRequest(), /怕水/);
	await page.evaluate(async () => {
		const { exportApplicationData, prepareRecovery } = await import("/src/db/backup.ts");
		await prepareRecovery(await exportApplicationData());
	});
	await page.reload();
	await page.getByRole("button", { name: "管理角色" }).waitFor();
	const accept = { action: "speak", add: true, text: "好呀，想看它的键帽。", view: "这人还挺细心" };
	const joined = await run(5, accept, 2);
	assert.match(meetingRequest(), /那台机器的照片要吗/);
	assert.doesNotMatch(meetingRequest(), /上心|爱逛旧货市场/);
	assert.deepEqual(joined.events[0].meeting, { stage: "answer", peer: "b" });
	assert.equal(joined.a.view, accept.view);
	assert.equal(joined.b.view, invite.view);
	assert.equal(joined.bonds.length, 1);
	assert.deepEqual(joined.lines, [
		["b", invite.text],
		["a", accept.text],
	]);
	assert.equal(joined.bonds[0].met.source, "vintage");
	if (scenario === "discovery")
		return require("./scene-discovery.cjs")({ page, requests, respond, at });
	await at(6);
	await page.evaluate(async () => {
		const { readBonds, saveBond } = await import(
			"/src/pages/wechat/characters/independentSocial.ts"
		);
		const bond = (await readBonds())[0];
		if (!(await saveBond(bond.members, bond.note, 60, false, true, bond.id))) throw Error("remove");
	});
	await post("again", "a", "b");
	await post("gone", "c", "a");
	const next = () =>
		page.evaluate(async () => {
			const { nextMeeting } = await import("/src/pages/wechat/characters/meetingJob.ts");
			return (await nextMeeting(Date.now()))?.members;
		});
	assert.deepEqual((await run(8, invite, 3)).log[0].members, ["a", "c"]);
	await page.evaluate(async () => {
		const { updateFeedList } = await import("/src/stateV2/moments/index.ts");
		await updateFeedList((items) =>
			items.map((p) => (p.id === "gone" ? { ...p, comments: p.comments.slice(0, 1) } : p)),
		);
	});
	await at(10);
	assert.equal(await next(), undefined);
	const group = await page.evaluate(async () => {
		const { appDB } = await import("/src/db/appDatabase.ts");
		const { groupMessageRow } = await import("/src/db/messageRepository.ts");
		const { createGroupRoom } = await import("/src/pages/wechat/group/groupState.ts");
		const room = await createGroupRoom("修琴小组", ["c", "d"], false);
		const now = Date.now();
		const lines = ["你的琴是在哪修的？", "我开的店，过来试试？"];
		await appDB.transaction("rw", appDB.rooms, appDB.messages, async () => {
			await appDB.messages.bulkAdd(
				lines.map((text, i) =>
					groupMessageRow({
						roomId: room.id,
						actorId: i ? "c" : "d",
						actorName: i ? "小溪" : "阿榕",
						id: `key${i}`,
						seq: i + 1,
						at: now,
						text,
						replyTo: i ? 1 : undefined,
					}),
				),
			);
			await appDB.rooms.put({
				...room,
				head: 2,
				enabled: true,
				lastAt: now,
				plan: { ...room.plan, remaining: 0, at: now + 86400000 },
				index: { ...room.index, through: 2 },
			});
		});
		return room.id;
	});
	await at(12);
	assert.deepEqual(await next(), ["c", "d"]);
	const asked = await run(12, { ...invite, text: "想看看店里有哪些旧琴吗？" }, 4);
	assert.equal(asked.log[0].state, "asked", group);
	assert.deepEqual(asked.log[0].members, ["c", "d"]);
	assert.match(meetingRequest(), /修琴小组.*我开的店/);
	const declined = await run(14, { action: "pass" }, 5);
	assert.equal(declined.log[0].state, "declined");
	assert.deepEqual(declined.bonds, []);
	await at(18);
	assert.equal(await next(), undefined);
	await post("boundary", "d", "b");
	await run(20, invite, 6);
	await at(21);
	await page.evaluate(async () => {
		const { postMomentComment } = await import("/src/services/moments.ts");
		const { plainChatContent } = await import("/src/services/chatStickers.ts");
		if (
			!(await postMomentComment("boundary", {
				id: "stop",
				fromUserId: "d",
				generated: true,
				replyUserId: "b",
				replyCommentId: "second",
				sendTimestamp: Date.now(),
				text: plainChatContent("在评论里聊就好，别加我。"),
			}))
		)
			throw Error("comment");
	});
	await at(22);
	assert.equal(await next(), undefined);
	await page.evaluate(async () => {
		const { appDB } = await import("/src/db/appDatabase.ts");
		const { groupMessageRow } = await import("/src/db/messageRepository.ts");
		const { newGroup } = await import("/src/pages/wechat/group/groupState.ts");
		const now = Date.now();
		const ids = ["b", "c", "d"];
		const room = newGroup("夜读会", ids.slice(1), true, ids[0]);
		const lines = ["谁手上有第二册？", "我有，多一套，借你啊。"];
		await appDB.transaction("rw", appDB.rooms, appDB.messages, async () => {
			await appDB.messages.bulkAdd(
				lines.map((text, i) =>
					groupMessageRow({
						roomId: room.id,
						actorId: ids[i],
						actorName: i ? "小溪" : "阳生",
						id: `books${i}`,
						seq: i + 1,
						at: now,
						text,
					}),
				),
			);
			await appDB.rooms.put({
				...room,
				head: 2,
				lastAt: now,
				circle: {
					owner: "0",
					premise: "读书",
					publicTopic: "",
					sideChats: true,
					next: now + 86400000,
					remaining: 0,
					marks: [],
				},
				index: { ...room.index, through: 2 },
			});
		});
	});
	const circle = await run(24, { ...invite, engaged: true, text: "留给你，哪天来拿？" }, 7);
	assert.deepEqual(circle.log[0].members, ["c", "b"]);
	const friends = await run(26, { ...accept, text: "这周六可以吗？" }, 8);
	assert.match(friends.bonds[0].note, /夜读会/);
	assert.ok(friends.bonds[0].origin);
	assert.equal(friends.bonds[0].turns, 2);
	console.log(
		"World opt-in, public comment reply, two private decisions, reload, profile isolation, removal, revocation and group refusal, later boundary and circle friendship passed",
	);
};
