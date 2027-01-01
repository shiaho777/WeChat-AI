const assert = require("node:assert/strict");
module.exports = async function companions({ page, root, respond, requests, shot }) {
	const at = async (minutes) => page.clock.setFixedTime(new Date(2030, 5, 12, 10, minutes));
	const label = (name) => page.getByLabel(name, { exact: true });
	const create = async (name, second) => {
		await page.goto(`${root}/wechat/contacts`);
		await page.getByRole("button", { name: "添加角色", exact: true }).click();
		await label("角色名称").fill(name);
		await label("角色设定").fill(second ? "花店学徒，怕被人当成小孩。" : "音响师，熟人面前话多。");
		const world = label("共同世界");
		if (!second) {
			await world.selectOption("new");
			await page.getByPlaceholder(/世界名称/).fill("白桦街");
			await page.getByPlaceholder(/这条街月底/).fill("老车站将在周末重开");
		} else {
			await world.selectOption({ label: "白桦街 · 许知" });
			assert.equal(await page.getByPlaceholder(/这条街月底/).inputValue(), "老车站将在周末重开");
			await label("认识许知").click();
			await page.getByPlaceholder(/同一剧社/).fill("从小一起长大的邻居");
			await label("陈芷眼中的许知").fill("我觉得他太逞强");
			await label("许知眼中的陈芷").fill("她总在偷偷照顾我");
			await label("允许两人主动私聊").click();
			await shot("custom-bonds");
		}
		await page.getByRole("button", { name: "添加并聊天" }).click();
		await page.waitForURL("**/wechat/conversation/*");
		return page.url().split("/").pop();
	};
	page.setDefaultTimeout(4200);
	const a = await create("许知", false);
	const b = await create("陈芷", true);
	await page.goto(`${root}/wechat/friend/${a}`);
	await page.getByRole("button", { name: "管理角色" }).click();
	assert.equal(await label("许知眼中的陈芷").inputValue(), "她总在偷偷照顾我");
	await page.getByPlaceholder(/这条街月底/).fill("老车站已恢复通车");
	await page.getByPlaceholder(/同一剧社/).fill("同巷的邻居");
	await page.getByRole("button", { name: "保存", exact: true }).click();
	await label("共同世界").waitFor({ state: "hidden" });
	await page.goto(`${root}/wechat/friend/${a}/together`);
	await page.getByText("同巷的邻居", { exact: true }).waitFor();
	await page.getByRole("switch", { name: "看到或听说后私下聊聊" }).waitFor();
	await page.evaluate(
		async ([a, b]) => {
			const { saveContact, updateContact } = await import("/src/services/contacts.ts");
			for (const id of [a, b])
				await updateContact(id, (p) => ({ roleplay: { ...p.roleplay, replyMode: "manual" } }));
			for (const [id, world] of [
				["outsider", "oc:白桦街"],
				["far", "oc:远海"],
			]) {
				await saveContact(
					{
						id,
						nickname: "林晏",
						roleplay: {
							enabled: true,
							persona: "裁缝",
							sceneIdentity: { world, owner: "0", mode: "self" },
						},
					},
					true,
				);
			}
			const { saveBond } = await import("/src/pages/wechat/characters/independentSocial.ts");
			if (await saveBond([a, "far"], "远房亲戚", 60, true)) throw Error("cross-world pair");
		},
		[a, b],
	);
	const turn = async (id, input, reply) => {
		respond(reply);
		await page.evaluate(
			async ([id, input]) => {
				const { sendChatMessage } = await import("/src/services/chat.ts");
				const { plainChatContent } = await import("/src/services/chatStickers.ts");
				const { requestRoleplayReply } = await import("/src/pages/wechat/conversation/roleplay.ts");
				if (
					!(await sendChatMessage(
						{ kind: "direct", id },
						{ role: "mine", emojiPreview: "", content: plainChatContent(input) },
					)) ||
					!(await requestRoleplayReply(id))
				)
					throw Error("no reply");
			},
			[id, input],
		);
		return requests.at(-1)[0].content;
	};
	const cue = (id) =>
		page.evaluate(
			async (id) =>
				(await import("/src/services/sceneReports.ts")).sceneCue(id, Date.now(), "花店"),
			id,
		);
	const peer = async (text) => {
		respond({ action: "speak", text, shift: "trust" });
		assert.equal(
			await page.evaluate(async () => {
				const { readBonds, runPeer } = await import(
					"/src/pages/wechat/characters/independentSocial.ts"
				);
				return runPeer((await readBonds())[0], new AbortController().signal, async () => true);
			}),
			true,
		);
		return JSON.stringify(requests.at(-1));
	};
	await at(2);
	const first = await peer("周末还去修车吗？");
	assert.match(first, /太逞强/);
	assert.match(first, /老车站已恢复通车/);
	assert.match(first, /同巷的邻居/);
	assert.doesNotMatch(first, /偷偷照顾我/);
	await at(6);
	const second = await peer("去。后轮又漏气了。");
	assert.match(second, /周末还去修车吗/);
	assert.match(second, /偷偷照顾我/);
	assert.doesNotMatch(second, /太逞强/);
	await at(7);
	const system = await turn(
		b,
		"我刚在药店买了绷带。",
		"我在花店等了半天。先回去了。[转告:P1|我在花店等了半天|委屈]",
	);
	assert.match(system, /P1.*许知/);
	assert.doesNotMatch(system, /林晏|偷偷照顾我/);
	await at(10);
	assert.match(await cue(a), /陈芷告诉了你.*委屈.*花店/);
	for (const id of ["far", "outsider", "m"]) assert.doesNotMatch(await cue(id), /花店|陈芷|许知/);
	const heard = await turn(a, "有事吗？", "她等了你好久。[印象:H1|阿澄没把约定当回事]");
	assert.doesNotMatch(heard, /绷带|先回去了|太逞强/);
	assert.match(await cue(a), /没把约定当回事/);
	await at(11);
	await turn(a, "去花店路上被猫挠了。", "伤口给我看下。[铭记:H1|我可能错怪了阿澄|她只知道人在等]");
	assert.match(await cue(a), /我可能错怪了阿澄/);
	assert.doesNotMatch(await cue(b), /猫挠|错怪|只知道人在等/);
	await page.reload();
	await page.getByText("同巷的邻居", { exact: true }).waitFor();
	assert.match(await cue(a), /我可能错怪了阿澄/);
	await at(14);
	await page.evaluate(
		async ([a, b]) => {
			const { updateContact } = await import("/src/services/contacts.ts");
			const { readBonds, saveBond } = await import(
				"/src/pages/wechat/characters/independentSocial.ts"
			);
			const { getProfileValueSnapshot: get } = await import("/src/stateV2/profile/index.ts");
			const { getMomentAudience } = await import("/src/stateV2/profile/index.ts");
			const visible = getMomentAudience();
			if (
				!visible(a, b, Date.now()) ||
				!visible("0", b, Date.now()) ||
				visible("far", b, Date.now()) ||
				visible("outsider", b, Date.now()) ||
				visible(a, b, Date.now() - 3600000)
			)
				throw Error("world audience");
			const { exportApplicationData, prepareRecovery } = await import("/src/db/backup.ts");
			await prepareRecovery(await exportApplicationData());
			const bond = (await readBonds())[0];
			if (
				!(await saveBond([a, b], "发小", 60, false, false, bond.id)) ||
				get(b).roleplay.scenePeers[a].label !== "发小"
			)
				throw Error("edit");
			await updateContact(
				b,
				(p) => ({
					roleplay: { ...p.roleplay, sceneIdentity: { world: "scouts", owner: "0", mode: "self" } },
				}),
				{ m: { label: "同队", view: "她不爱说话", other: "她会照料花草", chat: false } },
			);
			if (
				get(a).roleplay.scenePeers[b] ||
				(await readBonds()).some((pair) => pair.members.includes(a))
			)
				throw Error("stale relationship");
			if (getMomentAudience()(a, b, Date.now()) || !getMomentAudience()("m", b, Date.now()))
				throw Error("stale audience");
		},
		[a, b],
	);
	assert.doesNotMatch(await cue(a), /错怪|花店|陈芷/);
	assert.match(await cue("m"), /陈芷.*同队.*照料花草/);
	assert.doesNotMatch(await cue("other"), /陈芷/);
	console.log(
		"Custom world creation, two perspectives, private chat, hearsay, revision, isolation, backup and timeline switch passed",
	);
};
