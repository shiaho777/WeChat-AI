const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";
async function run() {
	assert(["127.0.0.1", "localhost"].includes(new URL(root).hostname));
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	const page = await browser.newPage({
		...devices["iPhone 13"],
		deviceScaleFactor: 1,
		locale: "zh-CN",
	});
	page.setDefaultTimeout(9500);
	const errors = [];
	const exact = (t) => page.getByText(t, { exact: true }).last();
	const click = (t) => exact(t).click();
	const go = (path) => page.goto(`${root}/wechat/${path}`, { waitUntil: "domcontentloaded" });
	const capture = async (name) => {
		if (process.env.FIRST_CHAT_SCREENSHOTS)
			await page.screenshot({
				path: `${process.env.FIRST_CHAT_SCREENSHOTS}/${name}.png`,
				animations: "disabled",
			});
	};
	const calls = [];
	page.on("pageerror", (e) => {
		errors.push(e.message);
		console.error(e.message);
	});
	await page.addInitScript(() => {
		localStorage.roleplayApiSettings = JSON.stringify({
			defaultId: "p0",
			characterBindings: {},
			configs: [
				{
					id: "p0",
					name: "test",
					provider: "custom",
					protocol: "openai",
					model: "stub",
					apiKey: "test",
					baseUrl: `${location.origin}/p0`,
				},
			],
		});
		localStorage.agentAutomationSettings = JSON.stringify({
			paused: true,
			quiet: { enabled: false, start: "23:00", end: "08:00" },
			dailyLimit: 12,
			characters: {},
		});
	});
	await page.route(
		(url) => url.origin !== root,
		(r) => r.abort(),
	);
	await page.route("https://raw.githubusercontent.com/**", (r) =>
		r.fulfill({ headers: { "access-control-allow-origin": "*" }, json: { version: 1, items: [] } }),
	);
	await page.route("**/p0/chat/completions", async (r) => {
		const messages = r.request().postDataJSON().messages;
		const msg = messages.at(-1).content;
		calls.push(msg);
		const content = msg.includes("刚刚的试聊")
			? JSON.stringify({ action: "send", text: "下次一起聊书吗？" })
			: msg.includes("对方的好友申请")
				? JSON.stringify(
						msg.includes("想分享书单") ? { action: "send", text: "好啊。" } : { action: "wait" },
					)
				: "有空再聊。";
		await r.fulfill({ json: { choices: [{ message: { content } }] } });
	});
	try {
		await go("discover/home");
		await click("搜一搜");
		await page.locator("input[type=search]").first().fill("艾伦");
		const match = page.locator('a[href*="id=base.scouts"]');
		await match.waitFor();
		await capture("p0-search");
		await match.click();
		await exact("分享二维码").waitFor();
		assert.equal(new URL(page.url()).searchParams.get("slot"), "1");
		await click("分享二维码");
		await exact("保存二维码").waitFor();
		const qr = await page
			.locator(".ant-drawer canvas")
			.last()
			.screenshot({ animations: "disabled" });
		await go("my/profile-edit/qr/scan");
		await page
			.locator("input[type=file]")
			.last()
			.setInputFiles({ name: "friend.png", mimeType: "image/png", buffer: qr });
		await exact("查看详情").waitFor();
		await capture("p0-scan");
		await click("查看详情");
		await click("试聊");
		const box = page.locator(".mk-check input[type=checkbox]").last();
		assert.equal(await box.isChecked(), false);
		await box.check();
		await page.locator(".mk-foot textarea").fill("最近读了什么书？");
		await click("发送");
		await page.getByText(/去新的朋友查看申请/).click();
		await exact("下次一起聊书吗？").waitFor();
		await page.reload();
		await exact("接受").waitFor();
		await capture("p0-requests");
		await click("接受");
		await page.waitForFunction(
			async () =>
				(await (await import("/src/services/friendInbox.ts")).readRequests())[0]?.status ===
				"accepted",
		);
		assert.equal(
			await page.evaluate(
				async () =>
					(await (await import("/src/stateV2/profile/index.ts")).readProfiles()).filter(
						(p) => p.roleplay?.starterId === "eren",
					).length,
			),
			1,
		);
		await go("add-friend");
		await page.locator('a[href="/wechat/new-friends"]').waitFor();
		await capture("p0-add");
		await page.locator("input[type=search]").first().fill("三笠");
		await match.click();
		await click("发送好友申请");
		await page.getByPlaceholder("验证消息").fill("一起看书吗？");
		await click("发送申请");
		await page
			.getByText(/暂未通过/)
			.first()
			.waitFor();
		assert.equal(calls.length, 3);
		assert(!calls[2].includes("最近读了什么书"));
		await page.getByRole("button", { name: /暂未通过.*重新发送/ }).click();
		await page.getByPlaceholder("验证消息").fill("想分享书单");
		await click("发送申请");
		await page.waitForFunction(async () => {
			const { readRequests } = await import("/src/services/friendInbox.ts");
			const requests = await readRequests();
			return requests.length === 2 && requests.every((r) => r.status === "accepted" && r.friend);
		});
		await go("new-friends");
		await page
			.getByText(/好啊。/)
			.first()
			.waitFor();
		await go("my/profile-edit/qr/scan");
		await page
			.locator("input[type=file]")
			.last()
			.setInputFiles({
				name: "reader.json",
				mimeType: "application/json",
				buffer: Buffer.from(JSON.stringify({ name: "书客", description: "喜欢旧书。" })),
			});
		await click("查看详情");
		assert.equal(await page.getByLabel("角色名称", { exact: true }).inputValue(), "书客");
		await go("my/profile-edit/qr/scan");
		const paste = async (value) => {
			await page.getByRole("button", { name: "更多识别方式" }).click();
			await page.getByPlaceholder("粘贴二维码链接").fill(value);
			await click("读取");
		};
		await paste(
			`${page.url()}#${encodeURIComponent(JSON.stringify({ kind: "contact", name: "纸鸢", handle: "test-paper" }))}`,
		);
		await click("补充人设并添加");
		assert.equal(await page.getByLabel("角色名称", { exact: true }).inputValue(), "纸鸢");
		await go("my/profile-edit/qr/scan");
		await page.getByRole("button", { name: "更多识别方式" }).waitFor();
		await page.evaluate(async () => {
			const { saveFavorite } = await import("/src/services/favorites.ts");
			const { publishMoment } = await import("/src/services/moments.ts");
			const { plainChatContent } = await import("/src/services/chatStickers.ts");
			const { readProfiles } = await import("/src/stateV2/profile/index.ts");
			const { saveNotebookItem } = await import("/src/pages/wechat/index/notebookStore.ts");
			const friend = (await readProfiles()).find((p) => p.roleplay?.starterId === "eren");
			await saveFavorite({ id: "p0-fav", title: "旧书摊地址", detail: "南门" });
			await saveNotebookItem("旧书摊营业时间");
			for (const [id, userId, text, audience] of [
				["show", "0", "去旧书摊", undefined],
				["hide", friend.id, "旧书摊私信", { type: "private" }],
			]) {
				if (
					!(await publishMoment({
						id,
						userId,
						audience,
						sendTimestamp: Date.now(),
						content: { type: "text", text: plainChatContent(text) },
					}))
				)
					throw Error(id);
			}
		});
		await paste("旧书摊");
		await click("搜一搜");
		await page.locator('a[href*="/moments/show"]').waitFor();
		await page.locator('a[href*="file-transfer?message="]').waitFor();
		const fav = page.locator('a[href*="favorites?id=p0-fav"]');
		await fav.waitFor();
		assert.equal(await page.locator('a[href*="/moments/hide"]').count(), 0);
		await capture("p0-local");
		await fav.click();
		await page.getByText("南门", { exact: true }).first().waitFor();
		await page.goBack();
		await fav.waitFor();
		await go("wallet");
		await page.locator('a[href*="wallet/transfer"]').waitFor();
		await capture("p0-wallet");
		await page.locator('a[href*="wallet/transfer"]').click();
		await page.locator('a[href*="/send/transfer"]').first().click();
		await page.waitForURL(/send\/transfer/);
		assert.deepEqual(errors, []);
		console.log(
			"Search, QR import, trial isolation, persistent friend inbox and model decision passed",
		);
	} catch (e) {
		console.error(page.url(), (await page.locator("body").innerText()).slice(-420));
		await capture("p0-error");
		throw e;
	} finally {
		await browser.close();
	}
}
run().catch((e) => {
	console.error(e);
	process.exitCode = 1;
});
