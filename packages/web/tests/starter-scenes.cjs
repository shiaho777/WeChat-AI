const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";

async function check() {
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	try {
		const page = await browser.newPage({ ...devices["iPhone 13"], locale: "zh-CN" });
		page.setDefaultTimeout(10000);
		await page.goto(`${root}/wechat`);
		await page.getByRole("button", { name: "添加第一位好友", exact: true }).waitFor();
		await page.evaluate(async () => {
			const { default: previous } = await import("/src/db/starterDefaultsV2.json?import");
			const { appDB } = await import("/src/db/appDatabase.ts");
			const { saveContact } = await import("/src/services/contacts.ts");
			const { sendChatMessage } = await import("/src/services/chat.ts");
			const send = (id, text) =>
				sendChatMessage(
					{ kind: "direct", id },
					{
						role: "friend",
						id: `greeting:${id}`,
						content: [{ type: "paragraph", children: [{ text }] }],
						emojiPreview: "",
					},
				);
			for (const [id, key, lang] of [
				["a", "levi", "zh-CN"],
				["b", "mikasa", "zh-CN"],
				["c", "rem", "en-US"],
				["d", "light", "zh-TW"],
				["e", "eren", "zh-CN"],
				["f", "sasuke", "zh-CN"],
			]) {
				const old = previous[lang][key];
				const greeting = id === "b" ? old.alternate : old.greeting;
				await saveContact(
					{
						id,
						nickname: key,
						wechat: `old_${id}`,
						roleplay: {
							enabled: false,
							starterId: key,
							persona: id === "d" ? "手写的人设" : old.persona,
							voiceCustom: old.voice,
							scenario: old.scenario,
							greeting,
							greetings: [old.greeting, old.alternate],
							voiceOriginals: [old.line, old.reply],
							relationships: { 0: old.bond },
						},
					},
					true,
				);
				await send(id, id === "f" ? "我修改了消息" : greeting);
				if (id === "e")
					await sendChatMessage(
						{ kind: "direct", id },
						{
							content: [{ type: "paragraph", children: [{ text: "继续原来的故事" }] }],
							emojiPreview: "",
						},
					);
			}
			await appDB.state.put({ key: "starterNamesVersion", value: 2 });
		});
		await page.reload();
		await page.getByText("levi", { exact: true }).first().waitFor();
		assert.equal(
			await page.evaluate(async () => {
				const { appDB } = await import("/src/db/appDatabase.ts");
				return (await appDB.state.get("starterNamesVersion"))?.value;
			}),
			7,
		);
		const verified = await page.evaluate(async () => {
			const { default: previous } = await import("/src/db/starterDefaultsV2.json?import");
			const { appDB } = await import("/src/db/appDatabase.ts");
			const { readDirectTail } = await import("/src/stateV2/conversation/core.ts");
			const { readProfiles } = await import("/src/stateV2/profile/core.ts");
			const { buildCharacterRequest } = await import("/src/pages/wechat/conversation/roleplay.ts");
			const { scenePartner } = await import("/src/pages/wechat/characters/starters.ts");
			const { default: i18n } = await import("/src/i18n/index.ts");
			const profiles = await readProfiles();
			const list = (await appDB.state.get("dialogueList")).value;
			const verified = [];
			for (const [id, key, lang] of [
				["a", "levi", "zh-CN"],
				["b", "mikasa", "zh-CN"],
				["c", "rem", "en-US"],
			]) {
				const p = profiles.find((person) => person.id === id);
				const t = i18n.getFixedT(lang);
				const { request } = await buildCharacterRequest(p, p.roleplay, [], "reply", {
					query: previous[lang][key].greeting,
					asOf: Date.now() + 864000000,
					previousTurn: Date.now(),
				});
				const role = p.roleplay;
				const peerList = (await appDB.state.get(`account/${id}/dialogueList`)).value;
				const [msg] = await readDirectTail(id, 1);
				const expected = previous[lang][key][id === "b" ? "alternate" : "greeting"];
				if (
					![
						msg.textContent[0].children[0].text,
						role.greeting,
						list.find((item) => item.friendId === id).lastMessage,
						peerList.find((item) => item.friendId === "0").lastMessage,
					].every((value) => value === expected)
				)
					throw Error(`preview lost ${id}`);
				if (
					!request.background ||
					request.persona !== role.persona ||
					JSON.stringify(request).includes(expected) ||
					JSON.stringify(request).includes(previous[lang][key].scenario) ||
					request.partner.name === t(`start.${key}.partner`) ||
					request.partner.relationship ||
					role.enabled ||
					p.wechat !== `old_${id}`
				)
					throw Error(
						`wrong role ${id} ${JSON.stringify([request.background, request.partner, role.enabled, p.wechat, role.sceneIdentity, role.persona?.slice(0, 35)])}`,
					);
				if (
					scenePartner({ ...role, relationships: { 0: "我自己的设定" } }) ||
					scenePartner(role, "new")
				)
					throw Error("wrong account");
				verified.push(id);
			}
			const {
				default: [oldMarket],
			} = await import("/src/db/marketDefaultsV1.json?import");
			const { upgradeWorlds } = await import("/src/db/starterWorlds.ts");
			const oldPack = oldMarket.members.map((m, i) => ({
				id: `member${i}`,
				marketSource: { slot: i },
				roleplay: {
					persona: i ? "我的修改" : m.persona[0],
					voiceOriginals: [...m.lines, "我的例句"],
					sceneIdentity: { setting: oldMarket.setting[0] },
				},
			}));
			const [a, b] = upgradeWorlds(oldPack).map((p) => p.roleplay);
			if (
				a.persona !== oldMarket.members[0].persona[1] ||
				b.persona !== "我的修改" ||
				b.sceneIdentity.setting !== oldMarket.setting[1] ||
				b.voiceOriginals.join("") !== "我的例句"
			)
				throw Error("market migration");
			const role = (id) => profiles.find((p) => p.id === id).roleplay;
			if (
				role("d").persona !== "手写的人设" ||
				role("d").background !== i18n.getFixedT("zh-TW")("start.world.toOh") ||
				role("e").scenario !== previous["zh-CN"].eren.scenario ||
				role("f").greeting !== previous["zh-CN"].sasuke.greeting
			)
				throw Error("overwrote an edited story");
			if ((await readDirectTail("f", 1))[0].textContent[0].children[0].text !== "我修改了消息")
				throw Error("edited message");
			return verified;
		});
		assert.deepEqual(verified, ["a", "b", "c"]);
		console.log(
			"Original messages, no scripted context, both inboxes, active chat, edits and private identity passed",
		);
	} finally {
		await browser.close();
	}
}
check().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
