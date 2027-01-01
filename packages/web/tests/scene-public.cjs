const assert = require("node:assert/strict");
module.exports = async function publicScenes({ page, root, requests, shot, respond }) {
	const tick = async (time, output) => {
		respond(output);
		await page.clock.setFixedTime(new Date(`2030-06-12T${time}`));
	};
	const until = async (get, done) => {
		let progress;
		for (let i = 0; i < 80; i++) {
			progress = await get();
			if (done(progress)) return progress;
			await page.evaluate(() => {
				window.dispatchEvent(new Event("world-change"));
				window.dispatchEvent(new Event("online"));
			});
			await page.waitForTimeout(65);
		}
		throw Error(
			`public exchange did not advance ${JSON.stringify(progress).slice(0, 640)} ${requests.at(-1)?.at(-1).content.slice(-330)}`,
		);
	};
	const commentSwitch = async (id, enabled) => {
		await page.goto(`${root}/wechat/friend/${id}/together`);
		const props = { name: "点赞、评论和回复", exact: true };
		await page.getByRole("switch", { ...props, checked: !enabled }).click();
		await page.getByRole("switch", { ...props, checked: enabled }).waitFor();
	};
	const timeline = async () =>
		page.evaluate(async () => {
			const { readFeedList } = await import("/src/stateV2/moments/index.ts");
			const { localRuntime } = await import("/src/pages/wechat/characters/agentAutomation.ts");
			const { sceneCue } = await import("/src/services/sceneReports.ts");
			const { getSlateText } = await import("/src/wechatComponents/SlateText/utils.tsx");
			const post = (await readFeedList()).find((p) => p.id === "tide");
			return {
				activity: (await localRuntime()).activity.slice(0, 3),
				comments: post.comments.map((c) => ({
					id: c.id,
					from: c.fromUserId,
					to: c.replyUserId,
					reply: c.replyCommentId,
					text: getSlateText(c.text),
				})),
				e: await sceneCue("e", Date.now()),
				m: await sceneCue("m", Date.now()),
			};
		});
	await commentSwitch("e", true);
	await commentSwitch("m", true);
	await tick("10:00:12", { action: "pass" });
	await page.evaluate(async () => {
		const { publishMoment, postMomentComment } = await import("/src/services/moments.ts");
		const { plainChatContent: text } = await import("/src/services/chatStickers.ts");
		const now = Date.now();
		if (
			!(await publishMoment({
				id: "tide",
				content: { type: "text", text: text("第一次见到海。") },
				userId: "0",
				sendTimestamp: now - 5000,
			}))
		)
			throw Error("post");
		if (
			!(await postMomentComment("tide", {
				id: "m1",
				fromUserId: "m",
				sendTimestamp: now - 2000,
				text: text("风大。往我这边站一点。"),
			}))
		)
			throw Error("comment");
		if (
			!(await postMomentComment("tide", {
				id: "u1",
				fromUserId: "0",
				replyUserId: "m",
				replyCommentId: "m1",
				sendTimestamp: now,
				text: text("再近一点就要牵到你的手了。"),
			}))
		)
			throw Error("reply");
	});
	await page.goto(`${root}/wechat/moments/tide`);
	await page
		.getByText(/再近一点就要牵到你的手/)
		.first()
		.waitFor();
	const join = "你们两个，就不怕下一道浪过来？";
	await tick("10:02:00", {
		action: "speak",
		text: join,
		view: "阿澄似乎很在意三笠",
		peerView: "我没见过三笠这样放松",
		feeling: "curious",
		shift: "disagree",
	});
	const one = await until(timeline, (t) => t.comments.length === 3);
	assert.equal(one.comments[2].reply, "u1");
	assert.equal(one.comments[2].from, "e");
	assert.match(one.e, /阿澄似乎很在意三笠/);
	assert.doesNotMatch(one.m, /我没见过三笠这样放松|阿澄似乎很在意三笠/);
	assert.match(one.m, /当场接了话.*下一道浪/);
	assert.match(one.m, /阿澄（聊天对象）→三笠（你）","再近一点.*艾伦→阿澄（聊天对象）",".*下一道浪/);
	assert.match(one.e, /艾伦（你）→阿澄（聊天对象）",".*下一道浪/);
	assert.match(
		JSON.stringify(requests.at(-1)),
		/朋友圈评论区.*第一次见到海.*公开回复对象.{1,10}阿澄.*牵到你的手/,
	);
	const answer = "艾伦，你刚才躲得比我们还快。鞋子干了吗？";
	await tick("10:04:00", {
		action: "speak",
		text: answer,
		view: "阿澄让我能开个玩笑了",
		peerView: "艾伦说这话是在担心我们",
		shift: "trust",
		invite: true,
	});
	const two = await until(timeline, (t) => t.comments.length === 4);
	assert.match(JSON.stringify(requests.at(-1)), /公开回复对象.{1,10}艾伦.*下一道浪/);
	assert.doesNotMatch(JSON.stringify(requests.at(-1)), /阿澄似乎很在意三笠|我没见过三笠这样放松/);
	assert.equal(two.comments[3].reply, two.comments[2].id);
	assert.equal(two.comments[3].from, "m");
	assert.match(two.m, /担心我们/);
	assert.match(two.e, /三笠→艾伦（你）","艾伦，你刚才躲得/);
	assert.match(two.m, /三笠（你）→艾伦","艾伦，你刚才躲得/);
	assert.doesNotMatch(two.e, /担心我们|阿澄让我能开个玩笑了/);
	const finish = "……还在滴水。别跟阿尔敏说。";
	await tick("10:06:00", {
		action: "speak",
		text: finish,
		peerView: "三笠还有心思笑我",
		shift: "repair",
		invite: true,
	});
	const three = await until(timeline, (t) => t.comments.length === 5);
	assert.deepEqual(
		three.comments.slice(-3).map((c) => [c.from, c.to]),
		[
			["e", "0"],
			["m", "e"],
			["e", "m"],
		],
	);
	assert.equal(three.comments[4].reply, three.comments[3].id);
	assert.match(JSON.stringify(requests.at(-1)), /公开回复对象.{1,10}三笠.*你上次开口时的心情/);
	assert.match(three.e, /三笠还有心思笑我/);
	assert.equal(requests.length, 3);
	await page.getByText(finish).first().waitFor();
	await shot("moment-exchange");
	await page.reload();
	await page.getByText(finish).first().waitFor();
	const state = await page.evaluate(async () => {
		const { sharedMomentContext } = await import("/src/services/sceneReports.ts");
		const { findAgentCommentTarget } = await import(
			"/src/pages/wechat/characters/agentWorkspace.ts"
		);
		const { socialGraph } = await import("/src/services/socialGraph.ts");
		const { peerSnapshot } = await import("/src/services/peerConversation.ts");
		const { nextSceneJob } = await import("/src/pages/wechat/characters/sceneReaction.ts");
		const { exportApplicationData, prepareRecovery } = await import("/src/db/backup.ts");
		await prepareRecovery(await exportApplicationData());
		return {
			late: await findAgentCommentTarget("m", Date.now() + 3600000, new Set()),
			shared: await sharedMomentContext("e", ["m", "e"], "我刚刚那条朋友圈", Date.now()),
			others: await sharedMomentContext("e", ["m", "e", "k"], "我刚刚那条朋友圈", Date.now()),
			unrelated: await sharedMomentContext("e", ["m", "e"], "今天天气怎么样", Date.now()),
			edge: (await socialGraph()).find((p) => p.members.includes("m") && p.members.includes("e")),
			privateChat: await peerSnapshot("m", "e", []),
			pending: await nextSceneJob(Date.now() + 100000),
		};
	});
	assert.equal(state.pending, undefined);
	assert.equal(state.late, undefined);
	assert.match(state.shared, /再近一点.*下一道浪.*鞋子干了吗/);
	assert.doesNotMatch(state.shared, /别跟阿尔敏说|三笠还有心思笑我|开个玩笑/);
	assert.equal(state.unrelated, undefined);
	assert.equal(state.others, undefined);
	assert.equal(state.privateChat.lines.length, 0);
	assert.deepEqual(
		state.edge.changes.map((c) => c.shift),
		["repair", "trust", "disagree"],
	);
	await page.evaluate(async () =>
		(await import("/src/services/moments.ts")).changeMomentAudience("tide", {
			type: "exclude",
			ids: ["e"],
		}),
	);
	assert.equal(
		await page.evaluate(async () =>
			(await import("/src/services/sceneReports.ts")).sharedMomentContext(
				"e",
				["m", "e"],
				"我刚刚那条朋友圈",
				Date.now(),
			),
		),
		undefined,
	);
	const hidden = await timeline();
	assert.doesNotMatch(hidden.e + hidden.m, /滴水|下一道浪|开个玩笑|笑我/);
	await commentSwitch("e", false);
	await commentSwitch("m", false);
	await tick("10:15:00", { action: "pass" });
	const roomId = await page.evaluate(async () => {
		const { createGroupRoom, sendGroupMessage } = await import(
			"/src/pages/wechat/group/groupState.ts"
		);
		const room = await createGroupRoom("去海边的路上", ["m", "e"], true);
		if (!(await sendGroupMessage(room.id, "阿澄", "@三笠 你旁边的位子有人吗？", "ask-seat")))
			throw Error("group");
		return room.id;
	});
	const group = () =>
		page.evaluate(async (id) => {
			const { appDB } = await import("/src/db/appDatabase.ts");
			const { readGroupEvents } = await import("/src/pages/wechat/group/groupState.ts");
			const room = await appDB.rooms.get(id);
			return {
				plan: room.plan,
				failures: room.turnFailures,
				lines: (await readGroupEvents(id).toArray()).map((e) => [e.actorId, e.text, e.replyTo]),
			};
		}, roomId);
	await page.goto(`${root}/wechat/groups/${roomId}`);
	await page
		.getByText(/旁边的位子有人吗/)
		.first()
		.waitFor();
	await tick("10:15:01", { action: "speak", text: "给你留的。过来吧。" });
	await until(group, (t) => t.lines.length === 2);
	await tick("10:15:07", {
		action: "speak",
		text: "原来那个包是给你占位的啊。",
		view: "他们俩好像很有默契",
		shift: "disagree",
	});
	const interjection = await until(group, (t) => t.lines.length === 3);
	assert.equal(interjection.plan.responding, "m");
	assert.match(JSON.stringify(requests.at(-1)), /共同群聊.*给你留的/);
	await tick("10:15:14", {
		action: "speak",
		text: "嗯。艾伦，你的包在另一边。",
		peerView: "我知道艾伦也在意这件事",
		shift: "support",
	});
	const result = await until(group, (t) => t.lines.length === 4);
	assert.deepEqual(
		result.lines.map((l) => [l[0], l[2]]),
		[
			["0", undefined],
			["m", 1],
			["e", 2],
			["m", 3],
		],
	);
	assert.equal(result.plan.kind, "opening");
	assert.match(JSON.stringify(requests.at(-1)), /那个包是给你占位/);
	assert.doesNotMatch(JSON.stringify(requests.at(-1)), /他们俩好像很有默契|下一道浪|开个玩笑/);
	await page
		.getByText(/你的包在另一边/)
		.first()
		.waitFor();
	await shot("group-exchange");
	const seen = await timeline();
	assert.match(seen.m, /艾伦也在意这件事/);
	assert.doesNotMatch(seen.e, /我知道艾伦也在意/);
	await page.evaluate(
		async (id) =>
			(await import("/src/pages/wechat/group/groupState.ts")).updateGroupRoom(id, {
				enabled: false,
			}),
		roomId,
	);
	const postPair = async (id) =>
		page.evaluate(async (id) => {
			const { publishMoment, postMomentComment } = await import("/src/services/moments.ts");
			const { plainChatContent: text } = await import("/src/services/chatStickers.ts");
			const now = Date.now();
			if (
				!(await publishMoment({
					id,
					content: { type: "text", text: text("明早还要去吗？") },
					userId: "m",
					sendTimestamp: now - 5000,
				}))
			)
				throw Error("post");
			if (
				!(await postMomentComment(id, {
					id: `${id}-user`,
					fromUserId: "0",
					sendTimestamp: now,
					text: text("我们两个去就好了。"),
				}))
			)
				throw Error("comment");
		}, id);
	const replies = async (id) =>
		page.evaluate(
			async (id) =>
				(await (await import("/src/stateV2/moments/index.ts")).readFeedList()).find(
					(p) => p.id === id,
				).comments,
			id,
		);
	await tick("11:30:00", { action: "pass" });
	await postPair("walk");
	await commentSwitch("e", true);
	await commentSwitch("m", true);
	await tick("11:32:00", { action: "speak", text: "怎么就把我落下了？" });
	const comments = await until(
		() => replies("walk"),
		(cs) => cs.length === 2,
	);
	assert.equal(comments[1].fromUserId, "e");
	const interrupted = await page.evaluate(async (parent) => {
		const { postMomentComment } = await import("/src/services/moments.ts");
		const { plainChatContent: text } = await import("/src/services/chatStickers.ts");
		const { nextSceneJob } = await import("/src/pages/wechat/characters/sceneReaction.ts");
		const { findAgentCommentTarget } = await import(
			"/src/pages/wechat/characters/agentWorkspace.ts"
		);
		const now = Date.now();
		const pending = await nextSceneJob(now + 70000);
		if (
			!(await postMomentComment("walk", {
				id: "takeover",
				fromUserId: "0",
				replyCommentId: parent,
				replyUserId: "e",
				sendTimestamp: now,
				text: text("也给你留了位置。"),
			}))
		)
			throw Error("takeover");
		return {
			before: pending?.step,
			after: (await nextSceneJob(now + 70000))?.step,
			target: (await findAgentCommentTarget("e", now, new Set()))?.reply?.id,
		};
	}, comments[1].id);
	assert.equal(interrupted.before, "answer");
	assert.equal(interrupted.after, undefined);
	assert.equal(interrupted.target, "takeover");
	await commentSwitch("m", false);
	await commentSwitch("e", false);
	await tick("12:45:00", { action: "pass" });
	await postPair("alone");
	await commentSwitch("e", true);
	const inquiry = { name: "看到或听说后私下聊聊", exact: true };
	await page.getByRole("switch", { ...inquiry, checked: false }).click();
	await page.getByRole("switch", { ...inquiry, checked: true }).waitFor();
	await tick("12:47:00", {
		action: "private",
		to: 1,
		text: "我在评论里没好意思问。你们明早要去哪里？",
	});
	const whispered = await until(
		() =>
			page.evaluate(
				async () =>
					(await (await import("/src/services/peerConversation.ts")).peerSnapshot("e", "m", []))
						.lines,
			),
		(lines) => lines.length === 1,
	);
	assert.match(whispered[0].text, /没好意思问/);
	assert.equal((await replies("alone")).length, 1);
	assert.match((await timeline()).m, /并私下找过你/);
	await tick("12:50:00", { action: "pass", peerView: "艾伦其实想一起去" });
	await until(timeline, (t) => t.m.includes("艾伦其实想一起去"));
	assert.equal((await replies("alone")).length, 1);
	console.log(
		"Public threads, group interruptions, participant perspectives, exact reply targets and audience changes passed",
	);
};
