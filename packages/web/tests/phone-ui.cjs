const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";

async function checkInbox(page) {
	const button = (name) => page.getByRole("button", { name, exact: true });
	await button("添加第一位好友 · 三笠").tap();
	assert.equal(await page.getByLabel("角色名称", { exact: true }).inputValue(), "三笠");
	await page.reload();
	await button("添加第一位好友").waitFor();
	await page.evaluate(async () => {
		const { saveContact } = await import("/src/services/contacts.ts");
		const { sendChatMessage } = await import("/src/services/chat.ts");
		const { plainChatContent } = await import("/src/services/chatStickers.ts");
		for (let i = 0; i < 10; i++) {
			const id = `inbox-${i}`;
			await saveContact({ id, nickname: `联系人${i}`, avatarInfo: "" }, true);
			await sendChatMessage(
				{ kind: "direct", id },
				{
					content: plainChatContent("在吗"),
					role: "friend",
					emojiPreview: "",
					unread: i === 0 || i === 8,
				},
			);
		}
	});
	const row = page.locator(".wx-inbox-item").filter({ hasText: "联系人8" });
	await row.waitFor();
	const client = await page.context().newCDPSession(page);
	const swipe = async () => {
		const y = (await row.boundingBox()).y + 32;
		for (const x of [280, 250, 210, 160, 110]) {
			await client.send("Input.dispatchTouchEvent", {
				type: x === 280 ? "touchStart" : "touchMove",
				touchPoints: [{ x, y }],
			});
		}
		await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
	};
	await swipe();
	await button("标为已读").tap();
	await page.getByText("微信 (1)", { exact: true }).waitFor();
	await swipe();
	await button("标为未读").tap();
	await page.getByText("微信 (2)", { exact: true }).waitFor();
	await swipe();
	await button("置顶").tap();
	const pinned = page.locator(".wx-inbox-item").first().filter({ hasText: "联系人8" });
	await pinned.waitFor();
	await page.reload();
	await pinned.waitFor();
	assert.equal(await page.locator("[data-wx-unread]").count(), 2);
	await button("微信").dblclick();
	await button("微信").dblclick();
	await page.waitForFunction(() => document.querySelector(".wx-tab-content").scrollTop > 0);
	await page.goto(`${root}/wechat/conversation/inbox-8`);
	const message = page.locator("[data-conversation-id]").filter({ hasText: "在吗" }).first();
	await message.waitFor();
	const box = await message.boundingBox();
	await client.send("Input.dispatchTouchEvent", {
		type: "touchStart",
		touchPoints: [{ x: box.x + 85, y: box.y + 20 }],
	});
	const menu = page.getByRole("dialog", { name: "消息操作" });
	await menu.waitFor({ timeout: 3000 });
	await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
	const bounds = await menu.boundingBox();
	assert(
		bounds.x >= 0 &&
			bounds.x + bounds.width <= 320 &&
			bounds.y >= 0 &&
			bounds.y + bounds.height <= 740,
	);
	await page.touchscreen.tap(5, 5);
	await menu.waitFor({ state: "hidden" });
	await client.detach();
	await page.goto(`${root}/wechat/friend/inbox-8`);
	await button("设为星标朋友").tap();
	await button("取消星标朋友").waitFor();
	await button("备注和标签").tap();
	const notes = page.getByRole("dialog");
	await notes.getByLabel("备注", { exact: true }).fill("南风");
	await notes.getByLabel("标签", { exact: true }).fill("同学，朋友、同学");
	await notes.getByRole("button", { name: "保存" }).tap();
	await notes.waitFor({ state: "hidden" });
	await page.reload();
	await button("取消星标朋友").waitFor();
	await page.getByText("南风", { exact: true }).waitFor();
	await page.getByText("同学、朋友", { exact: true }).first().waitFor();
	await page.goto(`${root}/wechat/my/settings`);
	const search = page.getByRole("searchbox");
	await search.fill("来电铃声");
	await page.getByRole("link", { name: "来电铃声" }).tap();
	await page.waitForURL("**/profile-edit/ringtone");
	await button("返回").tap();
	assert.equal(await search.inputValue(), "来电铃声");
	await page.goto(`${root}/wechat`);
}

async function checkPhone(browser, width) {
	const context = await browser.newContext({
		...devices["iPhone 13"],
		viewport: { width, height: 740 },
	});
	try {
		await context.route(
			(url) => url.origin !== new URL(root).origin,
			(route) => route.abort(),
		);
		const page = await context.newPage();
		await page.goto(`${root}/wechat`);
		if (width === 320) await checkInbox(page);
		const nav = page.getByRole("navigation");
		await nav.getByRole("button", { name: "发现" }).click();
		await page.getByRole("link", { name: "朋友圈" }).click();
		const cover = page.locator('[data-wheel-id="wechatMomentsLayout"] > :first-child');
		assert((await cover.boundingBox()).height >= width * 0.6);
		await page.getByRole("button", { name: "返回" }).click();
		assert.equal(new URL(page.url()).pathname, "/wechat/discover/home");
		await nav.getByRole("button", { name: "通讯录" }).click();
		await page.getByRole("button", { name: "搜索", exact: true }).click();
		assert(await page.getByRole("searchbox").evaluate((input) => input === document.activeElement));

		await page.goto(`${root}/wechat/my/profile-edit/qr`);
		const readCode = () =>
			page.locator("canvas").evaluate(async (canvas) => {
				const { readQr } = await import("/src/pages/wechat/my/profile-edit/scanImage.ts");
				return readQr(canvas, canvas.width, canvas.height);
			});
		const original = await readCode();
		assert(original?.includes("/wechat/my/profile-edit/qr/scan"));
		await page.getByRole("button", { name: "换个样式" }).click();
		assert.equal(await readCode(), original);
		const download = page.waitForEvent("download");
		await page.getByRole("button", { name: "保存图片" }).click();
		const path = await (await download).path();
		const saved = await page.evaluate(
			async (base64) => {
				const { readQrPhoto } = await import("/src/pages/wechat/my/profile-edit/scanImage.ts");
				return readQrPhoto(
					new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], "qr.png", {
						type: "image/png",
					}),
				);
			},
			(await readFile(path)).toString("base64"),
		);
		assert.equal(saved, original);
		await page.goto(`${root}/wechat/my/settings/model`);
		await page.getByRole("button", { name: "新增方案" }).click();
		const drawer = page.getByRole("dialog");
		await drawer.waitFor();
		assert(await drawer.getByRole("button", { name: "保存" }).isVisible());
		assert(await drawer.evaluate((el) => el.getBoundingClientRect().right <= innerWidth + 1));
	} finally {
		await context.close();
	}
}

(async () => {
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	try {
		for (const width of [320, 430]) await checkPhone(browser, width);
		console.log(
			"Inbox gestures, message menu, contact notes, settings search, mobile navigation, cover size, contact index, QR export and settings sheet passed",
		);
	} finally {
		await browser.close();
	}
})().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
