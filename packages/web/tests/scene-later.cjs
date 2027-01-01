const assert = require("node:assert/strict");

module.exports = async function later({ page, root, requests, shot, respond }) {
	const tick = async (time, output) => {
		respond(output);
		await page.clock.setFixedTime(new Date(`2030-06-${time}`));
	};
	const toggle = async (id, name, on) => {
		await page.goto(`${root}/wechat/friend/${id}/together`);
		await page.getByRole("switch", { name, checked: !on, exact: true }).click();
		await page.getByRole("switch", { name, checked: on, exact: true }).waitFor();
	};
	const state = () =>
		page.evaluate(async () => {
			const { sceneEvents, sceneCue } = await import("/src/services/sceneReports.ts");
			const { peerSnapshot } = await import("/src/services/peerConversation.ts");
			const { nextSceneJob } = await import("/src/pages/wechat/characters/sceneReaction.ts");
			const { localRuntime } = await import("/src/pages/wechat/characters/agentAutomation.ts");
			const { readFeedList } = await import("/src/stateV2/moments/index.ts");
			const { readGroupRooms } = await import("/src/pages/wechat/group/groupState.ts");
			const room = (await readGroupRooms())[0];
			const lookup = async (id) => (await sceneEvents(id)).find((e) => e.source === "steps");
			const now = Date.now();
			return {
				head: room?.head,
				group: room && (await sceneEvents("m")).find((e) => e.source === room.id)?.later,
				activity: (await localRuntime()).activity[0],
				post: (await readFeedList()).find((p) => p.id === "steps")?.comments?.length,
				lines: (await peerSnapshot("m", "e", [])).lines,
				pending: (await nextSceneJob(now))?.step,
				m: (await lookup("m"))?.later,
				e: (await lookup("e"))?.later,
				memory: await sceneCue("m", now, "海边的脚印"),
				eren: await sceneCue("e", now, "海边的脚印"),
			};
		});
	const until = async (done) => {
		let s;
		for (let i = 0; i < 70; i++) {
			s = await state();
			if (done(s)) return s;
			await page.evaluate(() => {
				window.dispatchEvent(new Event("world-change"));
				window.dispatchEvent(new Event("online"));
			});
			await page.waitForTimeout(65);
		}
		throw Error(
			`Delayed scene did not advance ${JSON.stringify(s).slice(0, 790)} ${requests.at(-1)?.at(-1).content.slice(-270)}`,
		);
	};
	const comments = "点赞、评论和回复";
	const inquiry = "看到或听说后私下聊聊";
	await toggle("e", comments, true);
	await toggle("m", comments, true);
	await toggle("m", inquiry, true);
	await tick("12T10:00:12", { action: "pass" });
	await page.evaluate(async () => {
		const { publishMoment, postMomentComment } = await import("/src/services/moments.ts");
		const { plainChatContent: text } = await import("/src/services/chatStickers.ts");
		const now = Date.now();
		assertPost(
			await publishMoment({
				id: "steps",
				userId: "0",
				sendTimestamp: now - 8000,
				content: { type: "text", text: text("海边留下两排脚印。") },
			}),
		);
		assertPost(
			await postMomentComment("steps", {
				id: "m1",
				fromUserId: "m",
				text: text("没关系，我可以等你。"),
				sendTimestamp: now - 3000,
			}),
		);
		assertPost(
			await postMomentComment("steps", {
				id: "u1",
				fromUserId: "0",
				text: text("下次去海边，还想和你一起踩脚印。"),
				sendTimestamp: now,
				replyCommentId: "m1",
				replyUserId: "m",
			}),
		);
		function assertPost(ok) {
			if (!ok) throw Error("post failed");
		}
	});
	await page.goto(`${root}/wechat/moments/steps`);
	const remark = "三笠，原来你也会停下来等人啊。";
	await tick("12T10:02:00", { action: "speak", text: remark, view: "阿澄让三笠放松了不少" });
	await until((s) => s.post === 3);
	await tick("12T10:04:00", {
		action: "pass",
		revisitAfter: 40,
		peerView: "艾伦好像有话没说完",
		view: "阿澄今天可能心情不好",
		lasting: false,
	});
	const held = await until((s) => s.m?.dueAt);
	assert.match(requests.at(-1).at(-1).content, /revisitAfter/);
	assert.equal(held.m.dueAt, new Date("2030-06-12T10:44:00").getTime());
	assert.equal(held.e, undefined);
	assert.equal(held.post, 3);
	assert.equal(held.lines.length, 0);
	assert.doesNotMatch(held.eren, /有话没说完/);
	await page.getByText(remark).first().waitFor();
	await shot("left-unanswered");
	await toggle("e", comments, false);
	await toggle("m", comments, false);
	await page.reload();
	await page.getByRole("switch", { name: inquiry, checked: true, exact: true }).waitFor();
	await tick("12T10:42:00", { action: "pass" });
	const before = await state();
	assert.equal(before.pending, undefined);
	assert.equal(before.lines.length, 0);
	const guard = await page.evaluate(async () => {
		const { setContactMemoryIgnored } = await import("/src/stateV2/contactMemory.ts");
		const { nextSceneJob } = await import("/src/pages/wechat/characters/sceneReaction.ts");
		const { sceneEvents } = await import("/src/services/sceneReports.ts");
		const item = (await sceneEvents("m")).find((e) => e.source === "steps");
		const key = `comment:steps:${item.reaction.mark.id}`;
		const scheduled = async () => (await nextSceneJob(item.later.dueAt))?.step;
		const due = await scheduled();
		await setContactMemoryIgnored("m", key, true);
		const blocked = await scheduled();
		await setContactMemoryIgnored("m", key, false);
		return { due, blocked };
	});
	assert.deepEqual(guard, { due: "question", blocked: undefined });
	await toggle("m", inquiry, false);
	await tick("12T10:45:00", { action: "pass" });
	assert.equal((await state()).pending, undefined);
	assert.equal(requests.length, 2);
	const ask = "你那句话，是在怪我走得太快吗？";
	respond({
		action: "speak",
		text: ask,
		shift: "disagree",
		peerView: "我想听艾伦自己说清楚",
		lasting: false,
	});
	await toggle("m", inquiry, true);
	const questioned = await until((s) => s.lines.length === 1);
	assert.equal(questioned.lines[0].actor, "m");
	assert.equal(questioned.lines[0].text, ask);
	assert.equal(questioned.post, 3);
	assert.match(requests.at(-1).at(-1).content, /有话没说完.*原来你也会停下来等人/);
	assert.doesNotMatch(JSON.stringify(requests.at(-1)), /阿澄让三笠放松了不少/);
	const explanation = "以前在训练场，总是我追着你的背影跑。刚才只是有点意外。";
	const erenView = "阿澄愿意陪她慢慢走，我也放心些了";
	await tick("12T10:48:00", {
		action: "speak",
		text: explanation,
		view: erenView,
		lasting: false,
		shift: "repair",
	});
	const answered = await until((s) => s.lines.length === 2);
	assert.equal(answered.lines[1].actor, "e");
	assert.match(JSON.stringify(requests.at(-1)), /在怪我走得太快/);
	assert.doesNotMatch(JSON.stringify(requests.at(-1)), /我想听艾伦自己说清楚|有话没说完/);
	assert.match(answered.eren, /放心些了/);
	assert.doesNotMatch(answered.memory, /放心些了|训练场/);
	const finalView = "比起让阿澄跟上我，我更想和阿澄并肩走";
	await tick("12T10:55:00", {
		action: "pass",
		view: finalView,
		lasting: true,
		peerView: "我之前误会了艾伦的意思",
		contact: true,
	});
	const closed = await until((s) => s.m?.closing);
	assert.match(JSON.stringify(requests.at(-1)), /以前在训练场/);
	assert.equal(closed.lines.length, 2);
	assert.equal(closed.post, 3);
	assert.equal(closed.pending, undefined);
	assert.match(closed.memory, /更想和阿澄并肩走/);
	assert.doesNotMatch(closed.eren, /更想和阿澄并肩走|误会了艾伦/);
	assert.equal(requests.length, 5);
	const after = await page.evaluate(async () => {
		const { prepareRecovery, exportApplicationData } = await import("/src/db/backup.ts");
		const { eventFor } = await import("/src/pages/wechat/characters/eventTriggers.ts");
		const { socialGraph } = await import("/src/services/socialGraph.ts");
		const { sharedMomentContext } = await import("/src/services/sceneReports.ts");
		await prepareRecovery(await exportApplicationData());
		const contact = async (minutes) =>
			(await eventFor("m", "initiative", 0, Date.now() + minutes * 60000, true))?.scene;
		return {
			early: await contact(1),
			later: await contact(16),
			shifts: (await socialGraph())
				.find((p) => p.members.includes("m") && p.members.includes("e"))
				.changes.map((c) => c.shift),
			hint: await sharedMomentContext("m", ["m", "e"], "那条朋友圈", Date.now()),
		};
	});
	assert.equal(after.early, undefined);
	assert.match(after.later, /后来聊过/);
	assert.deepEqual(after.shifts, ["repair", "disagree"]);
	assert.doesNotMatch(after.hint, /训练场|放心些了|并肩走|怪我走得太快/);
	await toggle("m", inquiry, false);
	await tick("16T12:00:00", { action: "pass" });
	await page.goto(`${root}/wechat/conversation/m`);
	await page.evaluate(async () => {
		const { publishMoment, postMomentComment } = await import("/src/services/moments.ts");
		const { plainChatContent: text } = await import("/src/services/chatStickers.ts");
		for (let i = 0; i < 5; i++) {
			const sendTimestamp = Date.now() - (i + 1) * 120000;
			const id = `other${i}`;
			await publishMoment({
				id,
				userId: "e",
				sendTimestamp,
				content: { type: "text", text: text(`准备训练${i}`) },
			});
			await postMomentComment(id, {
				id: `c${i}`,
				fromUserId: "0",
				sendTimestamp: sendTimestamp + 1000,
				text: text("好，等会儿见。"),
			});
		}
	});
	await page.reload();
	await page.getByText("三笠", { exact: true }).first().waitFor();
	const rank = await page.evaluate(async () =>
		(await (await import("/src/services/sceneReports.ts")).sceneEvents("m")).findIndex(
			(e) => e.source === "steps",
		),
	);
	assert(rank >= 5);
	const response = "嗯。这次我跟你并排走。你不用赶。";
	respond(response);
	await page.evaluate(async () => {
		const { sendChatMessage } = await import("/src/services/chat.ts");
		const { plainChatContent } = await import("/src/services/chatStickers.ts");
		const { mainStore } = await import("/src/stateV2/store.ts");
		const { requestRoleplayReply, roleplayStatusAtom } = await import(
			"/src/pages/wechat/conversation/roleplay.ts"
		);
		const sent = await sendChatMessage(
			{ kind: "direct", id: "m" },
			{
				role: "mine",
				emojiPreview: "",
				content: plainChatContent("还记得那天海边的脚印吗？下次一起去吧。"),
			},
		);
		if (!sent) throw Error("send failed");
		if (!(await requestRoleplayReply("m")))
			throw Error(`reply failed ${JSON.stringify(mainStore.get(roleplayStatusAtom))}`);
	});
	const recalled = JSON.stringify(requests.at(-1));
	assert.match(recalled, /还想和你一起踩脚印.*原来你也会停下来等人/);
	assert.match(recalled, /更想和阿澄并肩走/);
	assert.doesNotMatch(recalled, /训练场，总是我追着|我追着你的背影跑|放心些了|怪我走得太快/);
	await page.getByText(response).first().waitFor();
	await shot("days-later");
	const distant = await page.evaluate(async () => {
		const { sceneCue, sceneEvents, peerViews, saveReports, reports, groupTone } = await import(
			"/src/services/sceneReports.ts"
		);
		const future = Date.now() + 4 * 365 * 86400000;
		await saveReports("m", await reports("m"), future);
		const remembered = await sceneEvents("m", future, true);
		return {
			m: await sceneCue("m", future, "海边的脚印"),
			e: await sceneCue("e", future, "海边的脚印"),
			peer: peerViews(remembered, "m", "e", future),
			tone: await groupTone("m", ["m", "e"], future),
			pending: (await sceneEvents("m", future)).length,
			replay: (await sceneEvents("e", Date.now())).some((e) => e.source === "steps"),
		};
	});
	assert.match(distant.m, /更想和阿澄并肩走/);
	assert.doesNotMatch(
		distant.m,
		/我追着你的背影跑|放心些了|心情不好|有话没说完|想听艾伦自己说清楚/,
	);
	assert.doesNotMatch(distant.peer.join(" "), /有话没说完|想听艾伦自己说清楚/);
	assert.doesNotMatch(distant.e, /并肩走|误会了艾伦|停下来等人|放心些了/);
	assert.match(distant.peer.join(" "), /误会了艾伦/);
	assert.match(distant.tone, /尝试和好/);
	assert.doesNotMatch(distant.tone, /分歧|并肩走|误会了艾伦|脚印/);
	assert.equal(distant.pending, 0);
	assert.equal(distant.replay, false);
	const invalidated = await page.evaluate(async (id) => {
		const { appDB } = await import("/src/db/appDatabase.ts");
		const { accountKey } = await import("/src/stateV2/identity.ts");
		const { sceneCue } = await import("/src/services/sceneReports.ts");
		const { changeMomentAudience } = await import("/src/services/moments.ts");
		const cue = async () =>
			[
				await sceneCue("m", Date.now(), "海边的脚印"),
				await sceneCue("e", Date.now(), "海边的脚印"),
			].join(" ");
		const key = accountKey("m", "e");
		await appDB.ignored.put({ contactId: key, recordId: `direct:${id}` });
		const missing = await cue();
		await appDB.ignored.delete([key, `direct:${id}`]);
		const visible = await cue();
		await changeMomentAudience("steps", { type: "exclude", ids: ["e"] });
		return { missing, visible, hidden: await cue() };
	}, closed.lines[1].id);
	assert.doesNotMatch(invalidated.missing, /并肩走|放心些了|误会了艾伦/);
	assert.match(invalidated.visible, /并肩走/);
	assert.doesNotMatch(invalidated.hidden, /并肩走|放心些了|停下来等人/);
	await tick("18T10:00:00", { action: "pass" });
	await toggle("m", inquiry, true);
	const groupId = await page.evaluate(async () => {
		const { createGroupRoom, sendGroupMessage } = await import(
			"/src/pages/wechat/group/groupState.ts"
		);
		const room = await createGroupRoom("归队", ["m", "e"], true);
		await sendGroupMessage(room.id, "阿澄", "@三笠 回去的时候一起走好吗？", "back");
		return room.id;
	});
	await tick("18T10:00:01", { action: "speak", text: "好。我在门口等你。" });
	await until((s) => s.head === 2);
	await tick("18T10:00:07", { action: "speak", text: "你们还真是什么都商量好了。" });
	await until((s) => s.head === 3);
	await tick("18T10:00:14", { action: "pass", revisitAfter: 30 });
	const silent = await until((s) => s.group?.dueAt);
	assert.equal(silent.head, 3);
	await page.evaluate(
		async (id) =>
			(await import("/src/pages/wechat/group/groupState.ts")).updateGroupRoom(id, {
				enabled: false,
			}),
		groupId,
	);
	await tick("18T10:32:00", {
		action: "speak",
		text: "群里那句，你也想一起吗？",
		peerView: "我应该留给艾伦选择的余地",
		lasting: true,
	});
	const direct = await until((s) => s.group?.question?.mark);
	assert.equal(direct.lines.at(-1).actor, "m");
	assert.match(requests.at(-1).at(-1).content, /什么都商量好了/);
	await tick("18T10:36:00", {
		action: "speak",
		text: "别再问了，我想自己走一会儿。",
		contact: true,
	});
	const stopped = await until((s) => s.group?.response?.mark);
	assert.equal(stopped.group.response.advice, "stop");
	assert.equal(stopped.head, 3);
	const years = await page.evaluate(async () => {
		const { sceneEvents, peerViews } = await import("/src/services/sceneReports.ts");
		const future = Date.now() + 3 * 365 * 86400000;
		return peerViews(await sceneEvents("m", future, true), "m", "e", future);
	});
	assert.match(years.join(" "), /留给艾伦选择的余地/);
	const afterRefusal = await page.evaluate(async () => {
		const { nextSceneJob } = await import("/src/pages/wechat/characters/sceneReaction.ts");
		const { eventFor } = await import("/src/pages/wechat/characters/eventTriggers.ts");
		const now = Date.now() + 25 * 60000;
		return [
			(await nextSceneJob(now))?.step,
			(await eventFor("e", "initiative", 0, now, true))?.scene,
		];
	});
	assert.deepEqual(afterRefusal, [undefined, undefined]);
	console.log(
		"Delayed group clarification, respected refusal, delayed private question, two perspectives, quiet resolution, later outreach, day-four recall and revocation passed",
	);
};
