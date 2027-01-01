const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";

(async () => {
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	try {
		const context = await browser.newContext(devices["iPhone 13"]);
		await require("./legacy-contacts.cjs")(context);
		await context.route(
			(url) => url.origin !== new URL(root).origin,
			(route) => route.abort(),
		);
		const page = await context.newPage();
		page.setDefaultTimeout(10000);
		const errors = [];
		page.on("pageerror", (error) => errors.push(error.message));
		const button = (name) => page.getByRole("button", { name, exact: true });
		await page.goto(root + "/src/i18n/locales/zh-CN.json");
		await page.evaluate(async () => {
			const { appDB } = await import("/src/db/appDatabase.ts");
			await appDB.meta.put({
				key: "legacy-import-lock",
				value: { owner: "closed-tab", until: Date.now() + 3000 },
			});
		});
		await page.goto(root + "/wechat");
		await page.getByText("通讯录", { exact: true }).first().waitFor();
		const room = await page.evaluate(async () => {
			const { createGroupRoom } = await import("/src/pages/wechat/group/groupState.ts");
			return (await createGroupRoom("夜宵群", ["1", "2", "3"], false)).id;
		});
		const group = root + "/wechat/groups/" + room;
		await page.goto(group);
		await button("添加附件").click();
		await button("个人名片").click();
		await page.getByRole("radio").nth(1).check();
		await button("发送").click();
		await page.getByRole("link", { name: /个人名片/ }).click();
		await page.waitForURL("**/wechat/friend/1");
		await button("返回").click();
		await page.waitForURL(group);
		await button("添加附件").click();
		await button("微信红包").click();
		await page.getByLabel("金额（元）").fill("3.01");
		await page.getByLabel("红包个数").fill("4");
		assert(await button("发送").isDisabled());
		await page.getByLabel("红包个数").fill("3");
		await page.locator("main input").last().fill("夜宵钱");
		await button("发送").click();
		await page.getByRole("link", { name: /夜宵钱/ }).click();
		await page.getByRole("heading", { name: "夜宵钱" }).waitFor();
		const url = page.url();
		const seq = Number(new URL(url).pathname.split("/").at(-1));
		assert(Number.isSafeInteger(seq) && seq > 0);
		assert.equal(await button("拆红包").count(), 0);
		async function switchTo(id) {
			await page.goto(root + "/wechat/my/settings/accounts");
			const name = await page.evaluate(async (id) => {
				const { readProfiles } = await import("/src/stateV2/profile/core.ts");
				return (await readProfiles()).find((p) => p.id === id).nickname;
			}, id);
			await page.getByRole("button", { name }).click();
			await page.waitForURL(root + "/wechat");
			await page.goto(url);
		}
		await switchTo("1");
		await button("拆红包").click();
		await page.getByText(/已领取 1\/3/).waitFor();
		await switchTo("2");
		const twice = await page.evaluate(
			async ([room, seq]) => {
				const { claimGroupGift } = await import("/src/services/groupCards.ts");
				return Promise.all([claimGroupGift(room, seq), claimGroupGift(room, seq)]);
			},
			[room, seq],
		);
		assert.deepEqual(twice.sort(), [false, true]);
		await switchTo("4");
		assert.equal(
			await page.evaluate(
				async ([room, seq]) => {
					const { readGroupCard, claimGroupGift } = await import("/src/services/groupCards.ts");
					return !!(await readGroupCard(room, seq)) || (await claimGroupGift(room, seq));
				},
				[room, seq],
			),
			false,
		);
		await switchTo("3");
		await page.clock.setFixedTime(new Date(Date.now() + 25 * 3600000));
		const settled = await page.evaluate(
			async ([room, seq]) => {
				const { settleExpiredGroupGifts, claimGroupGift, readGroupCard } = await import(
					"/src/services/groupCards.ts"
				);
				const { appDB } = await import("/src/db/appDatabase.ts");
				const { exportApplicationData, recoverApplicationData } = await import("/src/db/backup.ts");
				await Promise.all([settleExpiredGroupGifts(), settleExpiredGroupGifts()]);
				const late = await claimGroupGift(room, seq);
				await recoverApplicationData(await exportApplicationData());
				return {
					late,
					card: (await readGroupCard(room, seq)).card,
					balances: (
						await appDB.state.bulkGet(["wallet", "account/1/wallet", "account/2/wallet"])
					).map((row) => row.value.balance),
				};
			},
			[room, seq],
		);
		assert.deepEqual(settled.balances, ["517.99", "521.01", "521.00"]);
		assert.equal(settled.late, false);
		assert.deepEqual(
			settled.card.claims.map(({ user, cents }) => [user, cents]),
			[
				["1", 101],
				["2", 100],
			],
		);
		assert.equal(settled.card.refunded, 100);
		await page.reload();
		await page.getByText(/已退回零钱/).waitFor();
		await switchTo("0");
		await page.goto(root + "/wechat/wallet/bills");
		await page
			.getByRole("link", { name: /夜宵群/ })
			.first()
			.click();
		await page.getByRole("link", { name: "消息详情" }).click();
		await page.waitForURL(url);
		await page.getByText(/已退回零钱/).waitFor();
		assert.deepEqual(errors, []);
		console.log(
			"Mobile group contact cards, wallet links, per-account gift claims, expiration and backup round trip passed.",
		);
	} finally {
		await browser.close();
	}
})().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
