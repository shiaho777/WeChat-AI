const assert = require("node:assert/strict");

module.exports = async function checkMemory({ page, root, requests, respond, shot }) {
	const at = async (date) => page.clock.setFixedTime(new Date(date));
	const turn = async (question, response) => {
		respond(response);
		const id = await page.evaluate(async (input) => {
			const { sendChatMessage } = await import("/src/services/chat.ts");
			const { plainChatContent } = await import("/src/services/chatStickers.ts");
			const { requestRoleplayReply, roleplayStatusAtom } = await import(
				"/src/pages/wechat/conversation/roleplay.ts"
			);
			const { readDirectTail } = await import("/src/stateV2/conversation/core.ts");
			const { mainStore } = await import("/src/stateV2/store.ts");
			if (
				!(await sendChatMessage(
					{ kind: "direct", id: "m" },
					{ role: "mine", emojiPreview: "", content: plainChatContent(input) },
				))
			)
				throw Error("send failed");
			if (!(await requestRoleplayReply("m")))
				throw Error(JSON.stringify(mainStore.get(roleplayStatusAtom)));
			return (await readDirectTail("m", 2)).find((m) => m.role === "mine").id;
		}, question);
		await page.getByText(response.split("[")[0], { exact: true }).first().waitFor();
		assert.equal(await page.getByText(/\[铭记|\[印象/).count(), 0);
		return id;
	};
	await page.goto(`${root}/wechat/conversation/m`);
	await page.getByText("三笠", { exact: true }).first().waitFor();
	const question = "你不想说就不用说。我把灯留在窗边，等你回来。";
	const memory = "从那盏窗灯起，我相信阿澄愿意安静地等我";
	const original = await turn(question, `嗯。我回来的时候，看见光了。[铭记:${memory}]`);
	assert.match(JSON.stringify(requests.at(-1)), /铭记/);
	await at("2030-06-13T10:02:00");
	const extra = await turn(
		"我带了两块面包，给你留了一块。",
		"好。放桌上吧。[印象:阿澄今天帮我留了面包]",
	);
	const cue = async (id, q = "") =>
		page.evaluate(
			async ({ id, q }) =>
				(await import("/src/services/sceneReports.ts")).sceneCue(id, Date.now(), q),
			{ id, q },
		);
	assert.match(await cue("m"), /帮我留了面包/);
	await turn(
		"如果我把钥匙交给你，你会收下吗？",
		"会的。[铭记:阿澄把钥匙交给我了][转告:eren|收下钥匙]",
	);
	assert.doesNotMatch(await cue("m", "钥匙"), /把钥匙交给我了/);
	assert.doesNotMatch(JSON.stringify(requests.at(-1)), /同伴代号|深远改变用/);
	await at("2030-06-24T10:00:00");
	assert.doesNotMatch(await cue("m", "训练结束了吗"), /帮我留了面包/);
	assert.match(await cue("m", "面包"), /帮我留了面包/);
	const keys = await page.evaluate(async (extra) => {
		const { sendDirectMessages } = await import("/src/services/chat.ts");
		const { plainChatContent } = await import("/src/services/chatStickers.ts");
		const { reports } = await import("/src/services/sceneReports.ts");
		const { appDB } = await import("/src/db/appDatabase.ts");
		const { pinContactMemory } = await import("/src/stateV2/contactMemory.ts");
		await pinContactMemory("m", `direct:${extra}`, true);
		for (let i = 0; i < 29; i++) {
			const source = `routine-${i}`;
			const send = async (row) => sendDirectMessages("m", [{ ...row, emojiPreview: "" }]);
			if (!(await send({ id: source, role: "mine", content: plainChatContent("买了一杯水。") })))
				throw Error(source);
			if (
				!(await send({
					id: `reply-${i}`,
					role: "friend",
					replyAnchor: source,
					content: plainChatContent("知道了。"),
					report: { source, kind: "impression", to: "m", word: "", impression: `今天的琐事${i}` },
				}))
			)
				throw Error("answer");
		}
		const hot = await reports("m");
		const archived = await appDB.state.where("key").startsWith("sceneHistory/m/").toArray();
		return {
			hot: hot.length,
			cold: archived.map((r) => r.value.source),
			raw: JSON.stringify(archived),
		};
	}, extra);
	assert.equal(keys.hot, 24);
	assert.deepEqual(keys.cold.sort(), [original, extra].sort());
	assert.doesNotMatch(keys.raw, /灯留在窗边|今天的琐事/);
	await at("2034-09-04T12:30:00");
	await page.goto(`${root}/wechat/friend/m/memory`);
	const filter = page.getByRole("button", { name: "只看长期记忆", exact: true });
	await filter.click();
	await page.locator("article").filter({ hasText: question }).waitFor();
	assert.equal(await page.locator("article").count(), 2);
	await shot("lasting-list");
	const bread = page.locator("article").filter({ hasText: "两块面包" });
	await bread.getByRole("button", { name: "取消优先", exact: true }).click();
	await bread.waitFor({ state: "detached" });
	const old = await cue("m", "晚安");
	assert.match(old, /那盏窗灯/);
	assert.doesNotMatch(old, /留了面包|琐事/);
	for (const id of ["e", "other", "canon", "k"])
		assert.doesNotMatch(await cue(id, "灯留在窗边"), /窗灯/);
	const check = await page.evaluate(async () => {
		const { prepareRecovery, exportApplicationData } = await import("/src/db/backup.ts");
		const { nextSceneJob } = await import("/src/pages/wechat/characters/sceneReaction.ts");
		const backup = await exportApplicationData();
		await prepareRecovery(JSON.parse(JSON.stringify(backup)));
		backup.tables.state.find((r) => r.key.startsWith("sceneHistory/")).value.lasting = "true";
		const rejected = await prepareRecovery(backup).then(
			() => false,
			() => true,
		);
		return { rejected, job: !!(await nextSceneJob(Date.now())) };
	});
	assert.deepEqual(check, { rejected: true, job: false });
	await page.goto(`${root}/wechat/conversation/m`);
	await page.getByText("三笠", { exact: true }).first().waitFor();
	await turn(
		"那盏窗灯，后来去哪儿了？",
		"还在我这里。那天我本来还在想，要怎么跟你解释。后来看到光，就往家走了。",
	);
	const recalled = JSON.stringify(requests.at(-1));
	assert.match(recalled, /从那盏窗灯起/);
	assert.match(recalled, /把灯留在窗边/);
	assert.doesNotMatch(recalled, /两块面包|今天的琐事|买了一杯水/);
	await shot("four-years");
	await at("2034-09-05T11:15:00");
	await turn("以后别等我，也别替我做决定。", "好。我会先问你。[铭记:我得尊重阿澄现在想要的距离]");
	assert.match(await cue("m"), /从那盏窗灯起.*尊重阿澄现在想要的距离/);
	const result = await page.evaluate(async (id) => {
		const { sceneCue } = await import("/src/services/sceneReports.ts");
		const { setContactMemoryIgnored } = await import("/src/stateV2/contactMemory.ts");
		const { reviseMemory } = await import("/src/stateV2/memoryLayers.ts");
		const key = `direct:${id}`;
		const cue = () => sceneCue("m", Date.now(), "窗灯");
		await setContactMemoryIgnored("m", key, true);
		const hidden = await cue();
		await setContactMemoryIgnored("m", key, false);
		const shown = await cue();
		await reviseMemory(
			"m",
			key,
			{ layer: "event", importance: 2, correction: "那盏灯是留给别人的。" },
			0,
		);
		return { hidden, shown, edited: await cue() };
	}, original);
	assert.doesNotMatch(result.hidden, /那盏窗灯起/);
	assert.match(result.shown, /那盏窗灯起/);
	assert.doesNotMatch(result.edited, /那盏窗灯起/);
	assert.match(result.edited, /尊重阿澄现在想要的距离/);
	console.log(
		"Lasting impressions, four-year recall, 24-record overflow, fading, privacy, manual controls, correction and recovery passed",
	);
};
