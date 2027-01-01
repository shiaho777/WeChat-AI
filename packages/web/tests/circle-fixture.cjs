const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";

module.exports = async function circleFixture(test) {
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	try {
		const context = await browser.newContext({ ...devices["iPhone 13"], locale: "zh-CN" });
		await context.route(
			(url) => url.origin !== new URL(root).origin,
			(route) => route.abort(),
		);
		const page = await context.newPage();
		const errors = [];
		const requests = [];
		const model = { content: "[[SKIP]]" };
		page.setDefaultTimeout(12000);
		page.on("pageerror", (error) => errors.push(error.message));
		await context.route("**/facts-model/chat/completions", async (route) => {
			requests.push(route.request().postDataJSON().messages);
			if (model.intercept) await model.intercept();
			await route.fulfill({
				json: {
					model: "actual",
					usage: { prompt_tokens: 100, completion_tokens: 25 },
					choices: [{ message: { content: model.content } }],
				},
			});
		});
		await page.clock.setFixedTime(new Date("2030-06-12T10:00:00"));
		await page.goto(`${root}/src/i18n/locales/zh-CN.json`);
		await page.evaluate(
			async ({ base, locale }) => {
				const { INIT_MY_PROFILE, INIT_FRIENDS } = await import("/src/faker/wechat/user/consts.ts");
				const { makeStarter, starters, starterAvatar } = await import(
					"/src/pages/wechat/characters/starters.ts"
				);
				const cast = ["levi", "rem", "l", "mikasa"].map((key, i) => {
					const item = starters.find((starter) => starter.key === key);
					const card = makeStarter((key) => key.split(".").reduce((v, k) => v[k], locale), item);
					return {
						...INIT_FRIENDS[i],
						nickname: card.name,
						avatarInfo: starterAvatar(item),
						remark: "",
						roleplay: card,
					};
				});
				localStorage.setItem("dialogueList", "[]");
				localStorage.setItem("feedList", "[]");
				for (const friend of cast) localStorage.setItem(`conversationList-${friend.id}`, "[]");
				localStorage.setItem(
					"allProfiles",
					JSON.stringify([{ ...INIT_MY_PROFILE, nickname: "小满", avatarInfo: "" }, ...cast]),
				);
				localStorage.setItem(
					"roleplayApiSettings",
					JSON.stringify({
						defaultId: "facts",
						characterBindings: {},
						configs: [
							{
								id: "facts",
								name: "facts",
								model: "test",
								provider: "custom",
								protocol: "openai",
								apiKey: "test",
								baseUrl: `${base}/facts-model`,
							},
						],
					}),
				);
			},
			{ base: root, locale: require("../src/i18n/locales/zh-CN.json") },
		);

		const shot = async (name) => {
			if (process.env.CIRCLE_SCREENSHOTS)
				await page.screenshot({
					path: `${process.env.CIRCLE_SCREENSHOTS}/${name}.png`,
					animations: "disabled",
				});
		};
		const button = (name) => page.getByRole("button", { name, exact: true });
		await page.goto(`${root}/wechat/contacts`);
		await page.getByRole("link", { name: "小圈子" }).click();
		await button("＋ 新建小圈子").click();
		await button("同人赶稿组").click();
		const form = page.locator("form").first();
		for (const name of ["利威尔", "雷姆", "L"])
			await form.getByRole("checkbox", { name: new RegExp(name) }).check();
		const tick = async (time, turn, expected = "published") => {
			model.content = typeof turn === "string" ? turn : JSON.stringify(turn);
			const before = requests.length;
			await page.clock.setFixedTime(new Date(`2030-06-${time}:00`));
			await page.evaluate(() => window.dispatchEvent(new Event("world-change")));
			for (let i = 0; i < 120; i++) {
				const result = await page.evaluate(async () => {
					const { appDB } = await import("/src/db/appDatabase.ts");
					return (await appDB.state.get("agentAutomationRuntime"))?.value.activity[0];
				});
				if (requests.length > before && result?.at === new Date(`2030-06-${time}:00`).getTime()) {
					assert.equal(result.result, expected, JSON.stringify(result));
					return JSON.stringify(requests.at(-1));
				}
				await page.waitForTimeout(100);
			}
			throw Error(
				JSON.stringify([
					requests.length,
					errors,
					await page.locator("body").innerText(),
					await page.evaluate(async () => {
						const { appDB } = await import("/src/db/appDatabase.ts");
						return [
							(await appDB.state.get("agentAutomationRuntime"))?.value,
							(await appDB.rooms.toArray()).map((r) => r.circle),
						];
					}),
				]),
			);
		};
		await test({ page, button, form, tick, model, requests, errors, shot, root });
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
};
