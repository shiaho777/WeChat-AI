const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";
(async () => {
	const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL });
	try {
		const page = await browser.newPage({
			locale: "zh-CN",
			viewport: { width: 390, height: 844 },
			isMobile: true,
			hasTouch: true,
		});
		page.setDefaultTimeout(7000);
		await page.clock.setFixedTime(new Date("2030-06-12T09:00:00"));
		await page.goto(`${root}/wechat`);
		await page.getByText("添加第一位好友", { exact: true }).first().waitFor();
		await page.evaluate(async () => {
			const { saveContact } = await import("/src/services/contacts.ts");
			const { mainStore } = await import("/src/stateV2/store.ts");
			const { agentAutomationSettingsAtom } = await import(
				"/src/pages/wechat/characters/agentAutomation.ts"
			);
			mainStore.set(agentAutomationSettingsAtom, (s) => ({
				...s,
				dailyMode: undefined,
				paused: true,
				dailyLimit: 6,
			}));
			for (const [id, nickname] of [
				["a", "小夏"],
				["b", "阿雪"],
				["c", "阿阳"],
			]) {
				await saveContact(
					{ id, nickname, roleplay: { enabled: true, persona: "画家", replyMode: "pause" } },
					true,
				);
			}
		});
		await page.goto(`${root}/wechat/my/settings/agents`);
		const choose = async (label, name) => {
			const input = page.getByRole("combobox", { name: label, exact: true });
			const selector = input.locator("xpath=ancestor::div[contains(@class,'ant-select-selector')]");
			await selector.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
			await selector.click();
			const popup = await input.getAttribute("aria-controls");
			await page
				.locator(`[id="${popup}"]`)
				.locator("xpath=ancestor::div[contains(@class,'ant-select-dropdown')]")
				.locator(".ant-select-item-option-content")
				.filter({ hasText: name })
				.first()
				.click();
		};
		const settings = () => page.evaluate(() => JSON.parse(localStorage.agentAutomationSettings));
		await page.getByText("共享上限", { exact: true }).first().waitFor();
		await choose("每日额度", "按角色计算");
		const enter = async (label, n) => {
			const field = page.getByRole("spinbutton", { name: label, exact: true });
			await field.fill(String(n));
			await field.blur();
		};
		await enter("每人每天上限", 2);
		await choose("小夏的额度方式", "指定次数");
		await enter("小夏每天最多调用", 1);
		await choose("阿雪的额度方式", "不限次数");
		assert.equal((await settings()).characters.a.dailyLimit, 1);
		assert.equal((await settings()).characters.b.dailyLimit, 0);
		assert.equal((await settings()).individualLimit, 2);
		await page.reload();
		await page.getByText("每人每天上限", { exact: true }).first().waitFor();
		const result = await page.evaluate(async () => {
			const { claimAutomationAttempt, localRuntime, agentAutomationSettingsAtom } = await import(
				"/src/pages/wechat/characters/agentAutomation.ts"
			);
			const { mainStore } = await import("/src/stateV2/store.ts");
			mainStore.set(agentAutomationSettingsAtom, (s) => ({
				...s,
				paused: false,
				proactive: false,
			}));
			const outcomes = await Promise.all(
				["a", "b", "a", "c", "b", "c", "b", "c", "b"].map((id) => claimAutomationAttempt(id)),
			);
			const runtime = await localRuntime();
			return { outcomes, total: runtime.attempts, byActor: runtime.actorAttempts };
		});
		assert.deepEqual(result, {
			outcomes: [true, true, false, true, true, true, true, false, true],
			total: 7,
			byActor: { a: 1, b: 4, c: 2 },
		});
		await choose("每日额度", "共享上限");
		const attempt = () =>
			page.evaluate(async () =>
				(await import("/src/pages/wechat/characters/agentAutomation.ts")).claimAutomationAttempt(
					"a",
				),
			);
		assert.equal(await attempt(), false);
		await choose("每日额度", "不限次数");
		assert.equal(await attempt(), true);
		await choose("每日额度", "按角色计算");
		assert.equal(await attempt(), false);
		assert.equal((await settings()).characters.a.dailyLimit, 1);
		await choose("小夏的额度方式", "跟随默认");
		assert.equal((await settings()).characters.a.dailyLimit, undefined);
		await choose("每人默认额度", "不限次数");
		assert.equal(await attempt(), true);
		await choose("小夏的额度方式", "指定次数");
		await enter("小夏每天最多调用", 1);
		assert.equal(await attempt(), false);
		await page.clock.setFixedTime(new Date("2030-06-13T09:00:00"));
		assert.equal(await attempt(), true);
		assert.equal(await attempt(), false);
		console.log(
			"Mobile budget controls, legacy settings, persistence, interleaved attempts, switching modes and date rollover passed",
		);
	} finally {
		await browser.close();
	}
})().catch((e) => {
	console.error(e);
	process.exitCode = 1;
});
