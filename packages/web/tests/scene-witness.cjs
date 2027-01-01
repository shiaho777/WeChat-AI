const assert = require("node:assert/strict");

module.exports = async function checkWitness({
	page,
	root,
	levi,
	advance,
	turn,
	cue,
	shot,
	run,
	requests,
	contact,
}) {
	await turn("e", "我晚上有空。你到时候再说吧。", "嗯，等你。");
	await advance("13:40");
	await page.evaluate(async () => {
		const { publishMoment, postMomentComment } = await import("/src/services/moments.ts");
		const { plainChatContent: text } = await import("/src/services/chatStickers.ts");
		const now = Date.now();
		const post = {
			id: "sea-walk",
			userId: "0",
			sendTimestamp: now - 10000,
			content: { type: "text", text: text("海边的风好大。") },
			audience: { type: "include", ids: ["m"] },
		};
		if (!(await publishMoment(post))) throw Error("post");
		const close = text("那我就再靠近你一点。");
		close[0].children.push(
			{ type: "emoji", emojiSymbol: "wechat:ahpblhnphemb", children: [{ text: "" }] },
			{ text: "" },
		);
		if (
			!(await postMomentComment(post.id, {
				id: "scarf",
				fromUserId: "m",
				text: text("靠我这边，风会小一点。"),
				sendTimestamp: now - 2000,
			}))
		)
			throw Error("comment");
		if (
			!(await postMomentComment(post.id, {
				id: "close",
				fromUserId: "0",
				replyUserId: "m",
				replyCommentId: "scarf",
				text: close,
				sendTimestamp: now,
			}))
		)
			throw Error("reply");
	});
	assert.doesNotMatch(await cue("e"), /靠我这边|再靠近/);
	const audience = (ids) =>
		page.evaluate(
			async (ids) =>
				(await import("/src/services/moments.ts")).changeMomentAudience("sea-walk", {
					type: "include",
					ids,
				}),
			ids,
		);
	assert(await audience(["e", "m"]));
	const witnessed = await cue("e");
	assert.match(witnessed, /你亲眼看到.*朋友圈评论区.*三笠.*靠我这边.*聊天对象.*再靠近.*\[害羞\]/);
	assert.doesNotMatch(witnessed, /三笠告诉了你.{0,40}靠我这边/);
	assert.match(witnessed, /阿澄（聊天对象）→三笠","那我就再靠近/);
	assert.doesNotMatch(witnessed, /→艾伦（你）","那我就再靠近/);
	for (const id of ["other", "canon", levi, "k", "m"])
		assert.doesNotMatch(await cue(id), /靠我这边|再靠近/);
	const ignore = async (recordId, hidden) =>
		page.evaluate(
			async ({ recordId, hidden }) => {
				const { setContactMemoryIgnored } = await import("/src/stateV2/contactMemory.ts");
				await setContactMemoryIgnored("e", recordId, hidden);
			},
			{ recordId, hidden },
		);
	await ignore("comment:sea-walk:scarf", true);
	assert.doesNotMatch(await cue("e"), /靠我这边|再靠近/);
	await ignore("comment:sea-walk:scarf", false);
	await page.goto(`${root}/wechat/moments/sea-walk`);
	await page
		.getByText(/那我就再靠近你一点/)
		.first()
		.waitFor();
	await shot("observed-moment");
	const silent = await run(
		"13:43",
		{
			action: "pass",
			view: "我有点在意阿澄和三笠间的默契",
			peerView: "三笠愿意让人靠近了",
			contact: true,
		},
		7,
	);
	assert.equal(silent.result, "skipped", JSON.stringify(silent));
	const observedRequest = JSON.stringify(requests.at(-1));
	assert.match(observedRequest, /亲眼看到.*朋友圈评论区.*再靠近/);
	assert.doesNotMatch(observedRequest, /这位同伴刚向你提起/);
	assert.match(await cue("e"), /我有点在意阿澄/);
	assert.doesNotMatch(await cue("m"), /我有点在意阿澄|艾伦看到了你/);
	await advance("13:45");
	assert.match((await contact()).scene, /朋友圈.*亲眼看到/);
	const ask = "刚刷到你们在海边那条评论。你跟三笠……最近经常一块儿走？";
	const sent = await run("13:46", ask, 8);
	assert.equal(sent.result, "published", JSON.stringify(sent));
	assert.match(JSON.stringify(requests.at(-1)), /我有点在意阿澄.*再靠近/);
	await page.goto(`${root}/wechat/conversation/e`);
	await page.getByText(ask).waitFor();
	await shot("observed-outreach");
	await advance("14:50");
	const group = await page.evaluate(async (levi) => {
		const { appDB } = await import("/src/db/appDatabase.ts");
		const { groupMessageRow } = await import("/src/db/messageRepository.ts");
		const { createGroupRoom, sendGroupMessage, updateAfterMessage } = await import(
			"/src/pages/wechat/group/groupState.ts"
		);
		const { changeGroup } = await import("/src/pages/wechat/group/groupManagement.ts");
		const room = await createGroupRoom("海边散步", ["m", levi], false);
		const add = async (actorId, text, replyTo) => {
			const current = await appDB.rooms.get(room.id);
			const event = {
				actorId,
				actorName: actorId === "m" ? "三笠" : "利威尔",
				roomId: room.id,
				id: `added-${current.head}`,
				seq: current.head + 1,
				at: Date.now(),
				text,
				replyTo,
			};
			await appDB.messages.add(groupMessageRow(event));
			await appDB.rooms.put(updateAfterMessage(current, event, current.plan));
		};
		await sendGroupMessage(room.id, "阿澄", "刚才那朵云像不像兔子？", "before-join");
		await add("m", "像。耳朵还动了一下。", 1);
		if ((await changeGroup(room.id, { kind: "invite", member: "e" })) !== "ok")
			throw Error("invite");
		await sendGroupMessage(room.id, "阿澄", "刚才谁给我留了靠窗的位置？", "window-seat");
		await add(levi, "别把沙子带进来。");
		await add("m", "我留的。和昨天一样，坐我旁边。", 3);
		return room.id;
	}, levi);
	const shared = await cue("e");
	assert.match(shared, /群聊「海边散步」.*直接回应.*靠窗的位置.*坐我旁边/);
	assert.doesNotMatch(shared, /兔子|耳朵|沙子/);
	await ignore(`group-line:${group}:3`, true);
	assert.doesNotMatch(await cue("e"), /靠窗的位置|坐我旁边/);
	await ignore(`group-line:${group}:3`, false);
	const question = "你们昨天也坐在一块儿？";
	const reaction = await run(
		"14:53",
		{
			action: "speak",
			text: question,
			view: "我开始好奇阿澄对三笠的态度",
			peerView: "三笠最近很放松",
			shift: "trust",
			contact: false,
		},
		9,
	);
	assert.equal(reaction.result, "published", JSON.stringify(reaction));
	const inquiry = JSON.stringify(requests.at(-1));
	assert.match(inquiry, /在意阿澄.*朋友圈评论区.*群聊「海边散步」/);
	assert.doesNotMatch(inquiry, /兔子|耳朵|沙子/);
	assert.match(await cue("m"), /艾伦看到了你.*靠窗的位置/);
	const answer = await run(
		"14:56",
		{ action: "speak", text: "嗯。他说坐在窗边能看见海。", shift: "support" },
		10,
	);
	assert.equal(answer.result, "published", JSON.stringify(answer));
	const reply = JSON.stringify(requests.at(-1));
	assert.match(reply, /你们昨天也坐在一块儿/);
	assert.doesNotMatch(reply, /在意阿澄|好奇阿澄|再靠近/);
	await page.evaluate(async () => {
		const { exportApplicationData, prepareRecovery } = await import("/src/db/backup.ts");
		await prepareRecovery(await exportApplicationData());
	});
	await page.reload();
	await page.getByText(ask).waitFor();
	assert.match(await cue("e"), /好奇阿澄/);
	await advance("15:00");
	assert.equal(await contact(), undefined);
	assert(await audience(["m"]));
	assert.doesNotMatch(await cue("e"), /再靠近|在意阿澄/);
	assert.match(await cue("e"), /好奇阿澄/);
	assert.equal(
		await page.evaluate(
			async (group) =>
				(await import("/src/pages/wechat/group/groupManagement.ts")).changeGroup(group, {
					kind: "remove",
					member: "e",
				}),
			group,
		),
		"ok",
	);
	assert.doesNotMatch(await cue("e"), /好奇阿澄|靠窗的位置|坐我旁边/);
	assert.doesNotMatch(await cue("m"), /艾伦看到了你/);
	const plain = await page.evaluate(async (group) => {
		const { changeGroup } = await import("/src/pages/wechat/group/groupManagement.ts");
		const { appDB } = await import("/src/db/appDatabase.ts");
		const { groupMessageRow } = await import("/src/db/messageRepository.ts");
		const { sendGroupMessage, updateAfterMessage } = await import(
			"/src/pages/wechat/group/groupState.ts"
		);
		const { sceneCue } = await import("/src/services/sceneReports.ts");
		const { publishMoment, postMomentComment } = await import("/src/services/moments.ts");
		const { plainChatContent: text } = await import("/src/services/chatStickers.ts");
		if ((await changeGroup(group, { kind: "invite", member: "e" })) !== "ok") throw Error("rejoin");
		const afterRejoin = await sceneCue("e", Date.now());
		if (
			!(await publishMoment({
				id: "parallel",
				userId: "e",
				sendTimestamp: Date.now(),
				content: { type: "text", text: text("今天休息。") },
			}))
		)
			throw Error("post");
		for (const [author, line] of [
			["m", "围巾晾好了"],
			["0", "我去洗衣服"],
		])
			if (
				!(await postMomentComment("parallel", {
					id: `unrelated-${author}`,
					fromUserId: author,
					text: text(line),
					sendTimestamp: Date.now(),
				}))
			)
				throw Error("comment");
		const unrelated = await sceneCue("e", Date.now());
		const exchange = async (id, prompt, reply) => {
			if (!(await sendGroupMessage(group, "阿澄", prompt, id))) throw Error("send");
			const current = await appDB.rooms.get(group);
			const event = {
				actorId: "m",
				actorName: "三笠",
				roomId: group,
				id: `${id}-reply`,
				seq: current.head + 1,
				at: Date.now(),
				text: reply,
			};
			await appDB.messages.add(groupMessageRow(event));
			await appDB.rooms.put(updateAfterMessage(current, event, current.plan));
			return sceneCue("e", Date.now());
		};
		const addressedElsewhere = await exchange("unrelated", "@利威尔 兵长在吗？", "等一下。");
		const adjacent = await exchange("adjacent", "你想去哪儿？", "想和你去看海。");
		const tagged = await exchange("tagged", "@三笠 手还冷吗？", "不冷了。");
		return { afterRejoin, unrelated, addressedElsewhere, adjacent, tagged };
	}, group);
	assert.doesNotMatch(plain.afterRejoin, /好奇阿澄|靠窗的位置|坐我旁边/);
	assert.doesNotMatch(plain.unrelated, /围巾晾好了|我去洗衣服/);
	assert.doesNotMatch(plain.addressedElsewhere, /兵长在吗/);
	assert.match(plain.adjacent, /相邻发言，未必在回应彼此.*你想去哪儿.*想和你去看海/);
	assert.match(plain.tagged, /有点名.*手还冷吗.*不冷了/);
	assert.doesNotMatch(plain.adjacent, /→[^"]+","(?:你想去哪儿|想和你去看海)/);
	console.log(
		"Witnessed Moments, proactive contact, group replies, membership, private questions and changing visibility passed",
	);
};
