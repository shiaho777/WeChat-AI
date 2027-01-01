const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";

async function check() {
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	try {
		const page = await browser.newPage({ ...devices["iPhone 13"], locale: "zh-CN" });
		page.setDefaultTimeout(9000);
		await page.goto(`${root}/src/i18n/locales/zh-CN.json`);
		await page.evaluate(async (start) => {
			const { blankInbox } = await import("/src/db/firstRun.ts");
			const me = blankInbox().find((row) => row.key === "allProfiles").value[0];
			const friends = [
				["zhou", "林舟", "/portraits/bluehour.svg"],
				["ning", "苏柠", "/portraits/anime/rem-avatar.webp"],
				["lan", "岑澜", "/portraits/moon.svg"],
				["qiu", "秋禾", "/portraits/anime/mikasa-avatar.webp"],
			].map(([id, nickname, avatarInfo]) => ({
				...me,
				id,
				nickname,
				wechat: `role_${id}`,
				avatarInfo,
				roleplay: {
					enabled: true,
					persona: start[id].persona,
					greeting: start[id].greeting,
					relationships: { 0: start[id].bond },
					voiceOriginals: [start[id].line],
				},
			}));
			friends[0].roleplay.persona = friends[0].roleplay.persona.replace("模型，", "模型的林舟，");
			friends[1].contactViews = { zhou: { remark: "插画师" } };
			localStorage.setItem("allProfiles", JSON.stringify([me, ...friends]));
			localStorage.setItem("dialogueList", "[]");
			localStorage.setItem("feedList", "[]");
		}, require("../src/db/previousStarters.json")["zh-CN"]);
		await page.goto(`${root}/wechat/contacts`);
		for (const name of ["利威尔", "雷姆", "L", "三笠"])
			await page.getByText(name, { exact: true }).first().waitFor();
		await page.locator("#contacts-container").evaluate((el) => {
			el.scrollTop = el.scrollHeight;
		});
		if (process.env.FIRST_CHAT_SCREENSHOTS)
			await page.screenshot({
				path: `${process.env.FIRST_CHAT_SCREENSHOTS}/contacts.png`,
				animations: "disabled",
			});
		const result = await page.evaluate(async (oldGreeting) => {
			const { appDB } = await import("/src/db/appDatabase.ts");
			const { upgradeStarterName } = await import("/src/db/starterNames.ts");
			const { updateContact } = await import("/src/services/contacts.ts");
			const [, levi, rem] = (await appDB.state.get("allProfiles")).value;
			const old = {
				...rem,
				roleplay: { persona: "自由插画师", greeting: oldGreeting },
				nickname: "苏柠",
				remark: "画友",
			};
			const untouched = [
				{ ...old, id: "0" },
				{ ...old, nickname: "我给她的名字" },
				{ ...old, avatarInfo: "my-photo.jpg" },
				{ ...old, roleplay: { persona: "自己写的角色" } },
			].every((p) => upgradeStarterName(p) === p);
			await updateContact(rem.id, { nickname: "苏柠" });
			return [
				levi.roleplay.persona,
				rem.contactViews.zhou.remark,
				upgradeStarterName(old).remark,
				untouched,
				levi.roleplay.relationships["0"],
				levi.roleplay.greetings?.length ?? 0,
				rem.roleplay.voice,
				levi.roleplay.relationships.qiu,
			];
		}, require("../src/db/previousStarters.json")["zh-CN"].ning.greeting);
		assert.doesNotMatch(result[0], /林舟/);
		assert.match(result[0], /兵长/);
		assert.deepEqual(result.slice(1, 4), ["插画师", "画友", true]);
		assert.ok(!result[4]);
		assert.equal(result[5], 0);
		assert.equal(result[6], "warm");
		assert.match(result[7], /三笠/);
		await page.reload();
		await page.getByText("苏柠", { exact: true }).first().waitFor();
		const upgraded = await page.evaluate(async (start) => {
			const { appDB } = await import("/src/db/appDatabase.ts");
			const { initializeInbox } = await import("/src/db/firstRun.ts");
			const row = await appDB.state.get("allProfiles");
			const rem = row.value.find((p) => p.id === "ning");
			rem.nickname = "雷姆";
			rem.roleplay = {
				enabled: false,
				voice: "lively",
				voiceCustom: "保留的说话习惯",
				persona: start.ning.persona,
				greeting: "保留的问候",
				relationships: { 0: "保留的经历" },
				voiceOriginals: [start.ning.line, "我喜欢的例句"],
			};
			await appDB.state.bulkPut([row, { key: "starterNamesVersion", value: 1 }]);
			await initializeInbox();
			return (await appDB.state.get("allProfiles")).value.find((p) => p.id === "ning").roleplay;
		}, require("../src/db/previousStarters.json")["zh-CN"]);
		assert.equal(upgraded.starterId, "rem");
		assert.match(upgraded.persona, /拉姆/);
		assert.equal(upgraded.enabled, false);
		assert.equal(upgraded.voice, "warm");
		assert.equal(upgraded.voiceCustom, "保留的说话习惯");
		assert.equal(upgraded.greeting, "保留的问候");
		assert.equal(upgraded.relationships[0], "保留的经历");
		assert.deepEqual(upgraded.voiceOriginals, ["我喜欢的例句"]);
		console.log(
			"Upgraded four original names once and preserved custom profiles, remarks and later edits",
		);
	} finally {
		await browser.close();
	}
}

check().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
