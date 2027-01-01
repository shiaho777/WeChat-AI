const assert = require("node:assert/strict");
module.exports = async function checkHearsay({ page, respond, requests }) {
	const at = (date) => page.clock.setFixedTime(new Date(date));
	const turn = async (id, input, answer) => {
		respond(answer);
		const rows = await page.evaluate(
			async ({ id, input }) => {
				const { sendChatMessage } = await import("/src/services/chat.ts");
				const { plainChatContent } = await import("/src/services/chatStickers.ts");
				const { requestRoleplayReply } = await import("/src/pages/wechat/conversation/roleplay.ts");
				const { readDirectTail } = await import("/src/stateV2/conversation/core.ts");
				if (
					!(await sendChatMessage(
						{ kind: "direct", id },
						{ role: "mine", emojiPreview: "", content: plainChatContent(input) },
					)) ||
					!(await requestRoleplayReply(id))
				)
					throw Error("chat failed");
				return readDirectTail(id, 2);
			},
			{ id, input },
		);
		assert.doesNotMatch(JSON.stringify(rows), /H\d+\||转告:|印象:|铭记:/);
		return { source: rows.find((m) => m.role === "mine").id, system: requests.at(-1)[0].content };
	};
	const cue = (id, query = "排练厅") =>
		page.evaluate(
			async ([id, query]) => {
				const { sceneCue } = await import("/src/services/sceneReports.ts");
				return sceneCue(id, Date.now(), query, true);
			},
			[id, query],
		);
	const ignore = (id, source, hidden) =>
		page.evaluate(
			async ([id, source, hidden]) => {
				const { setContactMemoryIgnored } = await import("/src/stateV2/contactMemory.ts");
				await setContactMemoryIgnored(id, `direct:${source}`, hidden);
			},
			[id, source, hidden],
		);
	const original = await turn(
		"m",
		"排练前有人晕倒了，我在医务室陪她。",
		"我在排练厅等到关门。伞还在我这儿。[印象:我其实怕他出事][心情:心慌][转告:eren|我在排练厅等到关门|委屈]",
	);
	assert.doesNotMatch(await cue("e"), /排练厅/);
	await at("2030-06-12T10:03:00");
	assert.match(await cue("e"), /三笠告诉了你.*只听到.*委屈.*排练厅/);
	const initial = await turn(
		"e",
		"你怎么了？",
		"你让她等了多久？[印象:H1|我以为阿澄故意失约|三笠受委屈了]",
	);
	assert.match(initial.system, /H1.*排练厅/);
	assert.doesNotMatch(initial.system, /医务室|晕倒|伞还在|心慌|怕他出事/);
	assert.match(await cue("e"), /我以为阿澄故意失约/);
	assert.doesNotMatch(await cue("m"), /故意失约|三笠受委屈/);
	await at("2030-06-12T10:10:00");
	const second = await turn(
		"e",
		"排练厅那天，我陪同学去了急诊。",
		"……那你怎么没说？[铭记:H1|我可能误会了阿澄，但还不确定|三笠那天未必知道原因]",
	);
	assert.match(second.system, /故意失约/);
	const updated = await cue("e");
	assert.match(updated, /我可能误会了阿澄/);
	assert.match(updated, /三笠那天未必知道原因/);
	assert.match(updated, /陪同学去了急诊/);
	assert.doesNotMatch(updated, /故意失约|怕他出事|医务室/);
	for (const id of ["m", "other", "canon", "k"])
		assert.doesNotMatch(await cue(id), /急诊|误会了阿澄|未必知道原因/);
	await at("2030-06-12T10:11:00");
	const third = await turn("e", "排练厅的门卫也看到了救护车。", "知道了。");
	assert.match(await cue("e"), /门卫也看到了救护车/);
	await ignore("e", third.source, true);
	assert.doesNotMatch(await cue("e"), /救护车/);
	await ignore("e", second.source, true);
	const rolledBack = await cue("e");
	assert.match(rolledBack, /故意失约/);
	assert.doesNotMatch(rolledBack, /误会了阿澄|急诊|未必知道原因/);
	await ignore("e", second.source, false);
	await turn("e", "排练厅的钥匙在谁手里？", "找管理员。[印象:H77|不该存下来的猜测]");
	assert.doesNotMatch(await cue("e"), /不该存下来的猜测/);
	await page.evaluate(async () => {
		const { saveContact } = await import("/src/services/contacts.ts");
		const { makeStarter, starters, starterAvatar } = await import(
			"/src/pages/wechat/characters/starters.ts"
		);
		const { default: i18n } = await import("/src/i18n/index.ts");
		const item = starters.find((s) => s.key === "levi");
		const { name, ...roleplay } = makeStarter(i18n.t.bind(i18n), item, "0", "self");
		roleplay.replyMode = "manual";
		await saveContact(
			{ id: "levi", nickname: name, avatarInfo: starterAvatar(item), roleplay },
			true,
		);
	});
	await at("2030-06-12T10:12:00");
	await turn(
		"levi",
		"我忘在值班室的纸条呢？",
		"我在图书馆看见你了。信封我收着。[转告:eren|我在图书馆看见你了|平静]",
	);
	await at("2030-06-12T10:14:00");
	const conflicting = await turn(
		"e",
		"图书馆那是上午，下午才出的事。",
		"上午？[印象:H1|时间可能对得上|兵长看到的只是早些时候]",
	);
	assert.match(conflicting.system, /H1.*利威尔告诉了你.*图书馆.*H2.*三笠告诉了你.*排练厅/);
	assert.doesNotMatch(conflicting.system, /值班室|信封我收着/);
	const perspectives = await page.evaluate(async () => {
		const { sceneEvents, peerViews } = await import("/src/services/sceneReports.ts");
		const events = await sceneEvents("e", Date.now(), true);
		return Object.fromEntries(["m", "levi"].map((id) => [id, peerViews(events, "e", id)]));
	});
	assert.deepEqual(perspectives.levi, ["兵长看到的只是早些时候"]);
	assert.deepEqual(perspectives.m, ["长久的影响：三笠那天未必知道原因"]);
	assert.doesNotMatch(await cue("levi"), /时间可能对得上|兵长看到的只是|排练厅|急诊/);
	assert.doesNotMatch(await cue("m"), /图书馆|兵长看到的只是/);
	await at("2033-06-12T10:12:00");
	await page.evaluate(async () => {
		const { reports, saveReports, validReports } = await import("/src/services/sceneReports.ts");
		const items = await reports("m");
		if (!validReports(items) || validReports([{ ...items[0], tone: "任意泄露的文本" }]))
			throw Error("validation");
		await saveReports("m", items, Date.now());
	});
	await page.reload();
	await page.getByText("三笠", { exact: true }).first().waitFor();
	assert.match(await cue("e"), /误会了阿澄/);
	assert.match(await cue("e", "急诊"), /三笠告诉了你.*排练厅.*误会了阿澄.*急诊/);
	assert.doesNotMatch(await cue("e", "图书馆"), /排练厅|误会了阿澄|兵长看到/);
	assert.doesNotMatch(await cue("m"), /急诊|误会了阿澄/);
	await ignore("m", original.source, true);
	assert.doesNotMatch(await cue("e"), /误会了阿澄|排练厅|未必知道原因/);
	console.log(
		"Partial retelling, independent sources, listener-only belief changes, untagged evidence, withdrawal and long-term recall passed",
	);
};
