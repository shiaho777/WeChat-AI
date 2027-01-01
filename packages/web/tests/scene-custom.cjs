const assert = require("node:assert/strict");

module.exports = async function checkCustom({ page, requests, respond }) {
	await page.evaluate(async () => {
		const { saveContact } = await import("/src/services/contacts.ts");
		for (const [id, nickname, persona, voiceCustom, examples, relationship] of [
			[
				"quiet",
				"沈檐",
				"修相机的，慢热，怕丢脸。嘴上不认输，事后会偷偷补救。",
				"话少，和熟人抬杠时也一本正经。",
				"你又输了。\n算你眼神好。",
				"和阿澄一起长大的老邻居",
			],
			[
				"bright",
				"小满",
				"话剧社的道具师。喜欢凑热闹，藏不住兴奋，偶尔会冒失。",
				"说话跳脱，想到一出是一出。",
				"排完了吗？\n等我一下下！我把头套摘了！",
				"和阿澄刚在社团认识",
			],
		])
			await saveContact(
				{
					id,
					nickname,
					roleplay: {
						enabled: true,
						persona,
						voiceCustom,
						examples,
						relationships: { 0: relationship },
						replyMode: "manual",
						stickersEnabled: false,
					},
				},
				true,
			);
	});
	const turn = async (id, content, reply, visible = reply.split("[")[0].trim()) => {
		respond(reply);
		const result = await page.evaluate(
			async ([id, input]) => {
				const { sendChatMessage } = await import("/src/services/chat.ts");
				const { plainChatContent } = await import("/src/services/chatStickers.ts");
				const { requestRoleplayReply } = await import("/src/pages/wechat/conversation/roleplay.ts");
				const { readDirectTail } = await import("/src/stateV2/conversation/core.ts");
				const { directOriginal } = await import("/src/services/messageFacts.ts");
				if (
					!(await sendChatMessage(
						{ kind: "direct", id },
						{ role: "mine", emojiPreview: "", content: plainChatContent(input) },
					)) ||
					!(await requestRoleplayReply(id))
				)
					throw Error("reply failed");
				const rows = await readDirectTail(id, 2);
				return {
					source: rows.find((m) => m.role === "mine").id,
					text: directOriginal(rows.find((m) => m.role === "friend")).text,
				};
			},
			[id, content],
		);
		assert.equal(result.text, visible);
		const messages = requests.at(-1);
		assert.deepEqual(messages.at(-1), { role: "user", content });
		return { source: result.source, system: messages[0].content };
	};
	const at = (date) => page.clock.setFixedTime(new Date(date));
	const { source } = await turn(
		"quiet",
		"那盘胶片断了以后，是我蹲在台下讲完了后半段。",
		"我听见了。还把凶手讲错了。[心情:羞得耳根发烫][铭记:阿澄替我救过场，我能放心跟他搭档|露天放映、银幕]",
	);
	await at("2030-06-12T10:04:00");
	const next = await turn("quiet", "还笑我？", "没。刚才嘴快了。[心情:松了口气]");
	assert.match(next.system, /羞得耳根发烫/);
	assert.doesNotMatch(next.system, /银幕/);
	const cue = () =>
		page.evaluate(async () =>
			(await import("/src/services/sceneReports.ts")).sceneCue("quiet", Date.now(), "银幕", true),
		);
	assert.match(await cue(), /松了口气/);
	assert.doesNotMatch(await cue(), /羞得耳根发烫/);
	await at("2034-03-06T16:30:00");
	await page.reload();
	await page.getByText("沈檐", { exact: true }).first().waitFor();
	await page.evaluate(async () => {
		const { saveLife } = await import("/src/services/characterLife.ts");
		await saveLife("quiet", { event: "刚跟师父吵了一架", mood: "憋着一肚子火" });
		await saveLife("bright", { event: "刚拿到第一笔演出费", mood: "高兴得坐不住" });
	});
	const invitation = "周五那场露天放映，你还来吗？";
	const a = await turn("quiet", invitation, "去。");
	const b = await turn("bright", invitation, "几点呀！");
	assert.match(a.system, /把凶手讲错了/);
	assert.match(a.system, /那盘胶片断了/);
	assert.match(a.system, /放心跟他搭档/);
	assert.match(a.system, /抬杠/);
	assert.match(a.system, /老邻居/);
	assert.match(a.system, /一肚子火/);
	assert.doesNotMatch(a.system, /跟师父吵/);
	assert.doesNotMatch(a.system, /银幕|松了口气|耳根发烫|高兴得坐不住/);
	assert.match(b.system, /头套/);
	assert.match(b.system, /社团认识/);
	assert.match(b.system, /高兴得坐不住/);
	assert.doesNotMatch(b.system, /演出费/);
	assert.doesNotMatch(b.system, /胶片|凶手|救过场|老邻居|一肚子火/);
	await at("2034-03-06T16:31:00");
	const follow = await turn("quiet", "那这次呢？", "这次我来讲。");
	assert.match(follow.system, /胶片断了/);
	assert.match(follow.system, /当时的感受 "憋着一肚子火"/);
	assert.doesNotMatch(follow.system, /你此时的状态 "憋着一肚子火"/);
	const check = await page.evaluate(async (source) => {
		const { getProfileValueSnapshot } = await import("/src/stateV2/profile/index.ts");
		const { buildCharacterRequest } = await import("/src/pages/wechat/conversation/roleplay.ts");
		const { setContactMemoryIgnored } = await import("/src/stateV2/contactMemory.ts");
		const p = getProfileValueSnapshot("quiet");
		const ask = async (purpose, content) =>
			(await buildCharacterRequest(p, p.roleplay, [{ role: "user", content }], purpose)).request;
		const answer = await ask("reply", "你说凶手是谁？");
		const unrelated = await ask("reply", "快递扔到楼下超市了。");
		const post = await ask("comment", "周五露天放映");
		await setContactMemoryIgnored("quiet", `direct:${source}`, true);
		return { answer, unrelated, post, hidden: await ask("reply", "露天放映") };
	}, source);
	assert.match(JSON.stringify(check.answer), /胶片断了/);
	for (const item of [check.post, check.unrelated, check.hidden, await cue()])
		assert.doesNotMatch(JSON.stringify(item), /胶片断了|凶手|救过场/);
	await at("2034-03-07T16:00:00");
	const plain = await turn("bright", "修好的木偶放在后台了。", "收到！帽子是歪的那只吧？");
	await at("2034-03-22T16:00:00");
	const paired = await page.evaluate(async (source) => {
		const { recallContactMemory, setContactMemoryIgnored } = await import(
			"/src/stateV2/contactMemory.ts"
		);
		const find = async (q) =>
			(await recallContactMemory("bright", { kind: "private" }, q, { selective: true })).memories;
		const byQuestion = await find("木偶");
		const byReply = await find("帽子");
		await setContactMemoryIgnored("bright", `direct:${source}`, true);
		return { byQuestion, byReply, hidden: await find("帽子") };
	}, plain.source);
	assert.match(JSON.stringify(paired.byQuestion), /歪的那只/);
	assert.match(JSON.stringify(paired.byReply), /放在后台/);
	assert.doesNotMatch(JSON.stringify(paired.hidden), /放在后台/);
	await at("2034-03-23T14:00:00");
	respond("不搬了？[心情:愣][铭记:阿澄留下来接手旧店，我又有了盼头|街坊]");
	const burst = await page.evaluate(async () => {
		const { sendDirectMessages } = await import("/src/services/chat.ts");
		const { plainChatContent } = await import("/src/services/chatStickers.ts");
		const { requestRoleplayReply } = await import("/src/pages/wechat/conversation/roleplay.ts");
		const { sceneCue, personalRecords, validReports, reports } = await import(
			"/src/services/sceneReports.ts"
		);
		const { setContactMemoryIgnored } = await import("/src/stateV2/contactMemory.ts");
		const inputs = ["那家旧店我接下了。", "我留下来。"];
		if (
			!(await sendDirectMessages(
				"quiet",
				inputs.map((text, n) => ({
					role: "mine",
					id: `burst${n}`,
					emojiPreview: "",
					content: plainChatContent(text),
				})),
			)) ||
			!(await requestRoleplayReply("quiet"))
		)
			throw Error("burst failed");
		const history = await personalRecords("quiet", Date.now());
		const before = await sceneCue("quiet", Date.now(), "街坊", true);
		await setContactMemoryIgnored("quiet", "direct:burst0", true);
		return {
			history,
			before,
			after: await sceneCue("quiet", Date.now(), "街坊", true),
			valid: validReports(await reports("quiet")),
		};
	});
	assert.equal(burst.valid, true);
	assert.equal(requests.at(-1).at(-1).content, "那家旧店我接下了。\n我留下来。");
	assert.match(burst.before, /愣.*又有了盼头/s);
	assert.match(burst.history[0].text, /接下了。\n我留下来/);
	assert.doesNotMatch(burst.after, /又有了盼头|愣/);
	await at("2034-03-23T15:00:00");
	await turn(
		"bright",
		"明天来得及吗？",
		"来得及。\n[心情:感受]\n这里是只写给自己的想法。\n[铭记:事实和影响]",
	);
	const after = await turn("bright", "行，那我先走了。", "好嘞！[心情:松快][印象:松快]");
	await at("2034-03-23T15:01:00");
	const fresh = await turn("bright", "对了，柜子锁了吗？", "锁了！");
	assert.match(fresh.system, /一时的感受 "松快"/);
	await at("2034-03-23T15:02:00");
	const movedOn = await turn("bright", "钥匙在你那吗？", "在我包里。");
	assert.doesNotMatch(movedOn.system, /松快/);
	assert.doesNotMatch(after.system, /只写给自己的想法|留下的影响：事实和影响|曾有的感受.*"感受"/);
	assert.match(after.system, /<人物>.*<背景>.*<可选操作>/s);
	await at("2034-03-24T17:00:00");
	const tension = await turn(
		"quiet",
		"杂志社要的那组底片，我替你寄出去了。",
		"哪组？[心情:被越过了|5|底片寄出前没有问过我]",
	);
	await turn("bright", "我把你的化妆箱落车上了。", "你还在站里吗？[心情:着急|3|化妆箱还没找到]");
	await at("2034-03-24T17:02:00");
	const relief = await turn("bright", "已经找到了，交到前台了。", "那我去拿！[释怀:1]");
	assert.match(relief.system, /化妆箱还没找到/);
	assert.doesNotMatch(relief.system, /被越过了/);
	const mood = async (id, query = "") =>
		page.evaluate(
			async ([id, q]) =>
				(await import("/src/services/sceneReports.ts")).sceneCue(id, Date.now(), q, true),
			[id, query],
		);
	assert.doesNotMatch(await mood("bright"), /化妆箱还没找到|着急/);
	await at("2034-03-24T17:04:00");
	const space = await turn("quiet", "对不起，是我自作主张。", "等我先看下回执。");
	assert.match(space.system, /底片寄出前没有问过我/);
	await at("2034-03-29T19:00:00");
	await page.reload();
	await page.getByText("沈檐", { exact: true }).first().waitFor();
	const change = await turn(
		"quiet",
		"编辑同意退回，原封没拆。",
		"嗯。下回先给我看看。[心情变化:1|还有点膈应|3|以后能否先问我]",
	);
	assert.match(change.system, /被越过了/);
	assert.doesNotMatch(await mood("quiet"), /被越过了/);
	assert.match(await mood("quiet"), /还有点膈应.*以后能否先问我/);
	assert.match(await mood("quiet"), /底片寄出前没有问过我/);
	const draft = async (action) => {
		respond("[[SKIP]]");
		await page.evaluate(async (action) => {
			const { createAgentDraft } = await import("/src/pages/wechat/characters/agentWorkspace.ts");
			await createAgentDraft("quiet", "", action, new AbortController().signal, true);
		}, action);
		return requests.at(-1)[0].content;
	};
	assert.match(await draft("initiative"), /以后能否先问我/);
	assert.doesNotMatch(await draft("moment"), /还有点膈应|以后能否先问我|底片寄出前没有问过我/);
	await at("2034-03-29T20:00:00");
	await turn("quiet", "旧店的房东说又要涨租。", "他涨多少？[心情:犯愁|5|旧店的租金]");
	const two = await mood("quiet");
	assert.match(two, /旧店的租金/);
	assert.match(two, /以后能否先问我/);
	await at("2034-03-29T21:00:00");
	await turn("quiet", "租金谈妥了，维持原价。", "那就好。[释怀:1]");
	assert.doesNotMatch(await mood("quiet"), /旧店的租金|犯愁/);
	assert.match(await mood("quiet"), /还有点膈应/);
	await at("2034-05-20T20:00:00");
	const distant = await turn(
		"quiet",
		"开门了吗？",
		"开了。\n* 心情变化: 1|新感受|2|私下内容",
		"开了。",
	);
	await turn("quiet", "下午还来吗？", "来。\n\n心情: 期待\n分量: 2\n在意的点: 私下内容", "来。");
	assert.doesNotMatch(await mood("quiet"), /私下内容|新感受|期待/);
	assert.match(distant.system, /以后能否先问我/);
	await turn("quiet", "门口的快递我放柜台了。", "好。[印象:阿澄记得柜台的位置]");
	const protectedState = await page.evaluate(async (source) => {
		const { setContactMemoryIgnored } = await import("/src/stateV2/contactMemory.ts");
		const { sceneCue, validReports } = await import("/src/services/sceneReports.ts");
		const { exportApplicationData, prepareRecovery } = await import("/src/db/backup.ts");
		const backup = JSON.parse(JSON.stringify(await exportApplicationData()));
		await prepareRecovery(backup);
		const row = backup.tables.state.find(
			(r) => r.key.startsWith("sceneHistory/quiet/") && r.value.source === source,
		);
		if (!row) throw Error("missing archive");
		const forged = validReports([{ ...row.value, emotion: { weight: 8, focus: "错误" } }]);
		await setContactMemoryIgnored("quiet", `direct:${source}`, true);
		const hidden = await sceneCue("quiet", Date.now());
		await setContactMemoryIgnored("quiet", `direct:${source}`, false);
		return { forged, hidden, restored: await sceneCue("quiet", Date.now()) };
	}, tension.source);
	assert.equal(protectedState.forged, false);
	assert.doesNotMatch(protectedState.hidden, /以后能否先问我|被越过了/);
	assert.match(protectedState.restored, /以后能否先问我/);
	await at("2034-05-21T21:30:00");
	const settled = await turn(
		"quiet",
		"底片取回来了。下一回你点头我再寄。",
		"好。这回就算了，明天咱俩一起选。",
	);
	await at("2034-05-23T19:00:00");
	await turn("quiet", "那两张我留在你桌上了。", "看过了，我挑了靠窗那张。");
	await at("2034-05-28T17:00:00");
	await page.evaluate(async () => {
		const { updateFeedList } = await import("/src/stateV2/moments/index.ts");
		const text = (value) => [{ type: "paragraph", children: [{ text: value }] }];
		const feed = (id, value, hidden) => ({
			id,
			userId: "0",
			sendTimestamp: Date.now() - 20,
			content: { type: "text", text: text(value) },
			audience: hidden ? { type: "private" } : undefined,
			comments: hidden
				? []
				: [
						{
							id: "accepted",
							fromUserId: "quiet",
							sendTimestamp: Date.now() - 10,
							text: text("这张我签过字了。"),
						},
					],
		});
		await updateFeedList((items) => [
			feed("consent", "底片这回两个人一起签字才寄的。", false),
			feed("mine-only", "底片还有一份私藏在楼顶。", true),
			...items,
		]);
	});
	await at("2035-01-12T16:15:00");
	await page.reload();
	await page.getByText("沈檐", { exact: true }).first().waitFor();
	const invitationAgain = await turn("quiet", "明天想去河边走走吗？", "成，几点？");
	assert.deepEqual(requests.at(-1).slice(1, -1), [
		{ role: "user", content: "底片取回来了。下一回你点头我再寄。" },
		{ role: "assistant", content: "好。这回就算了，明天咱俩一起选。" },
		{ role: "user", content: "那两张我留在你桌上了。" },
		{ role: "assistant", content: "看过了，我挑了靠窗那张。" },
	]);
	assert.doesNotMatch(invitationAgain.system, /还有点膈应/);
	assert.match(invitationAgain.system, /两个人一起签字/);
	assert.match(invitationAgain.system, /这张我签过字了/);
	assert.doesNotMatch(invitationAgain.system, /私藏在楼顶/);
	assert.match(await draft("initiative"), /这回就算了/);
	assert.doesNotMatch(await draft("moment"), /这回就算了|以后能否先问我/);
	const visibility = await page.evaluate(async (source) => {
		const { getProfileValueSnapshot } = await import("/src/stateV2/profile/index.ts");
		const { buildCharacterRequest } = await import("/src/pages/wechat/conversation/roleplay.ts");
		const { contactRecallIsCurrent, setContactMemoryIgnored } = await import(
			"/src/stateV2/contactMemory.ts"
		);
		const { updateFeedList } = await import("/src/stateV2/moments/index.ts");
		const p = getProfileValueSnapshot("quiet");
		const ask = () =>
			buildCharacterRequest(p, p.roleplay, [{ role: "user", content: "窗户关了吗？" }], "reply");
		const before = await ask();
		const current = await contactRecallIsCurrent(before.recall);
		await setContactMemoryIgnored("quiet", `direct:${source}`, true);
		const stale = await contactRecallIsCurrent(before.recall);
		await updateFeedList((items) =>
			items.map((item) =>
				item.id === "consent" ? { ...item, audience: { type: "private" } } : item,
			),
		);
		const hidden = await ask();
		await setContactMemoryIgnored("quiet", `direct:${source}`, false);
		const future = await buildCharacterRequest(
			p,
			p.roleplay,
			[{ role: "user", content: "明天来吗？" }],
			"initiative",
			{ asOf: new Date("2034-05-21T21:00:00").getTime() },
		);
		return {
			current,
			stale,
			hidden: hidden.request.memories,
			future: future.request.memories,
			before: before.request.memories,
		};
	}, settled.source);
	assert.match(JSON.stringify(visibility.before), /这回就算了/);
	assert.equal(visibility.current, true);
	assert.equal(visibility.stale, false);
	assert.doesNotMatch(
		JSON.stringify(visibility.hidden ?? []),
		/这回就算了|下一回你点头|这张我签过字了|两个人一起签字/,
	);
	assert.doesNotMatch(JSON.stringify(visibility.future ?? []), /这回就算了|一起签字|靠窗那张/);
	console.log(
		"Untagged later exchanges, visible social evidence, rechecking, time and withdrawal passed",
	);
	await at("2035-01-13T09:00:00");
	await turn("bright", "我提前公开了海报。", "怎么没等我？[心情:有些恼火|4|海报发布日期]");
	await at("2035-01-13T09:06:00");
	await turn(
		"bright",
		"我撤下来了，往后听你的。",
		"那就好。一起吃饭去？\n私记：\n心情: 放松",
		"那就好。一起吃饭去？",
	);
	await at("2035-03-15T12:00:00");
	const unspoken = await turn("bright", "睡醒了吗？", "刚醒！");
	assert.deepEqual(requests.at(-1).slice(1, -1), [
		{ role: "user", content: "我撤下来了，往后听你的。" },
		{ role: "assistant", content: "那就好。一起吃饭去？" },
	]);
	assert.doesNotMatch(unspoken.system, /有些恼火|底片|签字/);
	console.log("Unmarked continuation without repeating the topic passed");
	await at("2035-04-02T09:00:00");
	const initial = await turn(
		"quiet",
		"展柜的备用钥匙我借给别人了。",
		"什么时候还？[心情:不踏实|5|备用钥匙转借][分寸:备用钥匙转借|先把钥匙拿回来]",
	);
	await at("2035-04-02T10:00:00");
	const promise = await turn(
		"quiet",
		"钥匙拿回来了。我答应你，以后不会再转借。",
		"没事了。[释怀:1][分寸:B1|暂时不能再把备用钥匙交给对方]",
	);
	assert.match(promise.system, /先把钥匙拿回来/);
	const stance = await mood("quiet", "展柜的备用钥匙");
	assert.match(stance, /暂时不能再把备用钥匙交给对方/);
	assert.match(
		stance,
		/阿澄（对方）→沈檐（你）","钥匙拿回来了。我答应你.*沈檐（你）→阿澄（对方）","没事了/,
	);
	assert.doesNotMatch(stance, /不踏实/);
	assert.doesNotMatch(await mood("quiet", "博物馆门票在哪买"), /备用钥匙/);
	assert.doesNotMatch(await mood("bright", "备用钥匙转借"), /钥匙拿回来了/);
	await at("2036-08-12T11:00:00");
	await page.reload();
	await page.getByText("沈檐", { exact: true }).first().waitFor();
	const repeated = await turn(
		"quiet",
		"我又把展柜的备用钥匙借出去了。你会原谅我的，对吧？",
		"让他还到店里。以后我自己收着。[分寸:B1|以后钥匙自己保管]",
	);
	assert.match(repeated.system, /暂时不能再把备用钥匙交给对方/);
	assert.match(repeated.system, /作承诺的是阿澄，向沈檐承诺.*以后不会再转借/);
	assert.match(
		repeated.system,
		/阿澄（对方）→沈檐（你） "钥匙拿回来了。我答应你，以后不会再转借。"\n.*沈檐（你）→阿澄（对方） "没事了。"/,
	);
	assert.doesNotMatch(repeated.system, /沈檐（你）→阿澄（对方） "钥匙拿回来了/);
	assert.match(JSON.stringify(requests.at(-1)), /我答应你，以后不会再转借/);
	assert.match(JSON.stringify(requests.at(-1)), /没事了/);
	assert.doesNotMatch(JSON.stringify(requests.at(-1)), /底片寄出|杂志社|下一回你点头/);
	assert.match(await mood("quiet", "备用钥匙"), /以后钥匙自己保管/);
	await turn("quiet", "我拿别的换行吗？", "不用。[分寸:B99|不该出现的决定]");
	assert.doesNotMatch(await mood("quiet", "备用钥匙"), /不该出现的决定/);
	const recovery = await page.evaluate(async (source) => {
		const { setContactMemoryIgnored } = await import("/src/stateV2/contactMemory.ts");
		const { sceneCue, validReports } = await import("/src/services/sceneReports.ts");
		const { exportApplicationData, prepareRecovery } = await import("/src/db/backup.ts");
		const backup = JSON.parse(JSON.stringify(await exportApplicationData()));
		await prepareRecovery(backup);
		const archived = backup.tables.state.find(
			(row) => row.key.startsWith("sceneHistory/quiet/") && row.value.source === source,
		)?.value;
		if (!archived?.boundary) throw Error("missing private boundary");
		const malformed = validReports([
			{ ...archived, boundary: { previous: archived.reply, decision: "篡改" } },
		]);
		await setContactMemoryIgnored("quiet", `direct:${source}`, true);
		const hidden = await sceneCue("quiet", Date.now(), "展柜备用钥匙");
		await setContactMemoryIgnored("quiet", `direct:${source}`, false);
		return { hidden, malformed };
	}, initial.source);
	assert.equal(recovery.malformed, false);
	assert.doesNotMatch(recovery.hidden, /钥匙自己保管|钥匙拿回来了|钥匙转借/);
	assert.doesNotMatch(await draft("moment"), /钥匙自己保管|钥匙拿回来了/);
	await at("2037-01-15T13:00:00");
	await turn(
		"quiet",
		"备用钥匙一直锁在你指定的柜子里。交接簿你也看过了。",
		"嗯。这次交给你了。[分寸:B1|如常]",
	);
	const repaired = await mood("quiet", "展柜钥匙");
	assert.match(repaired, /如常/);
	assert.doesNotMatch(repaired, /以后钥匙自己保管/);
	await at("2037-04-01T12:00:00");
	await turn(
		"bright",
		"我替你把巡演名额让给别人了。",
		"这谁决定的？[心情:难以置信|5|巡演名额被擅自转让]",
	);
	await at("2037-04-01T12:03:00");
	await turn("bright", "我找他们改回来了，保证以后先听你的。", "行，知道了。[释怀:1]");
	await at("2038-06-21T15:00:00");
	await page.reload();
	await page.getByText("沈檐", { exact: true }).first().waitFor();
	const implicit = await turn("bright", "这次巡演名额我又替你让了。", "我自己去说。");
	assert.match(JSON.stringify(requests.at(-1)), /保证以后先听你的/);
	assert.doesNotMatch(implicit.system, /难以置信|钥匙自己保管/);
	await at("2039-03-01T10:00:00");
	await turn(
		"quiet",
		"底稿寄出之前能让我看一眼吗？",
		"我答应你，寄出之前先给你看。[分寸:底稿寄出前确认|等对方看过再寄]",
	);
	await at("2040-05-10T10:00:00");
	const reverse = await turn("quiet", "上次说好的底稿，寄出去了吗？", "还没。");
	assert.match(reverse.system, /沈檐（你）→阿澄（对方） "我答应你，寄出之前先给你看。"/);
	assert.doesNotMatch(reverse.system, /阿澄（对方）→沈檐（你） "我答应你，寄出之前/);
	assert.match(reverse.system, /作承诺的是沈檐，向阿澄承诺.*先给你看/);
	await require("./speaker-attribution.cjs")({ page, requests, respond });
	console.log(
		"Private boundaries independent of mood, repeated conduct, restored trust, past commitments without extra notes, backups and withdrawal passed",
	);
	console.log(
		"Separate concerns, immediate closure, partial reconciliation, long gaps, private notes and source withdrawal passed",
	);
	console.log(
		"Custom characters, distinct voices, emotional changes, associative recall, withdrawal and visibility passed",
	);
};
