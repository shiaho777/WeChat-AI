const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";
const chat = (id) => root + "/wechat/conversation/" + id;

(async () => {
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	try {
		const context = await browser.newContext({ ...devices["iPhone 13"] });
		await require("./legacy-contacts.cjs")(context);
		await context.route(
			(url) => url.origin !== new URL(root).origin && /^https?:/.test(url.protocol),
			(route) => route.abort(),
		);
		const page = await context.newPage();
		page.setDefaultTimeout(8000);
		const errors = [];
		page.on("pageerror", (e) => errors.push(e.message));
		const row = (id) => page.locator(`[data-conversation-id="${id}"]`);
		const button = (name) => page.getByRole("button", { name, exact: true });
		const back = async () => {
			await button("返回").click();
		};
		await page.goto(chat("1"));
		await row("4").getByRole("button", { name: "查看大图" }).click();
		await page.locator(".ant-image-preview-img").evaluate((image) => image.decode());
		await button("放大").click();
		await page.waitForFunction(() =>
			document.querySelector(".ant-image-preview-img")?.style.transform.includes("1.5"),
		);
		await button("关闭大图").click();
		await button("关闭大图").waitFor({ state: "hidden" });
		assert.equal(page.url(), chat("1"));
		await row("4").getByRole("button", { name: "查看大图" }).click();
		await button("放大").waitFor();
		await page.goBack();
		await button("放大").waitFor({ state: "hidden" });
		assert.equal(page.url(), chat("1"));
		await row("5").getByRole("button").click();
		await page.waitForFunction(
			() => document.querySelector('[data-conversation-id="5"] audio')?.currentTime > 0.1,
		);
		await button("停止播放").click();
		assert(
			await row("5")
				.locator("audio")
				.evaluate((audio) => audio.paused),
		);
		await page.reload();
		await page.waitForFunction(
			async () =>
				(await (await import("/src/stateV2/conversation/core.ts")).readDirectMessage("1", "5"))
					?.isRead,
		);
		await row("6").getByRole("button").click();
		await button("拆红包").click();
		await page.getByRole("heading", { name: "红包已领取" }).waitFor();
		await page.reload();
		await page.getByRole("heading", { name: "红包已领取" }).waitFor();
		await back();
		await row("accepted:6").getByRole("button").click();
		await page.getByRole("heading", { name: "红包已领取" }).waitFor();
		await back();
		await row("3").getByRole("button").click();
		await page.getByRole("heading", { name: "待收款" }).waitFor();
		assert.equal(await button("确认收款").count(), 0);
		await back();
		await row("7").getByRole("button").click();
		await button("添加到通讯录").click();
		await page.waitForURL("**/wechat/friend/card-*");
		await page.getByText("发消息", { exact: true }).click();
		await page.waitForURL("**/wechat/conversation/card-*");
		await page.goto(chat("1"));
		await row("7").getByRole("button").click();
		await page.waitForURL("**/wechat/friend/card-*");
		await back();
		assert.equal(page.url(), chat("1"));
		const switchAccount = async (account, peer) => {
			await page.goto(root + "/wechat/my/settings/accounts");
			const name = await page.evaluate(async (id) => {
				const { readProfiles } = await import("/src/stateV2/profile/core.ts");
				return (await readProfiles()).find((profile) => profile.id === id).nickname;
			}, account);
			await page.getByRole("button", { name, exact: false }).click();
			await page.waitForURL(root + "/wechat");
			await page.goto(chat(peer));
			await page.locator("#conversation-list").waitFor();
		};
		const send = async (kind, amount) => {
			await button("添加附件").click();
			await button(kind).click();
			const field = page.getByLabel("金额（元）");
			await field.fill(kind === "微信红包" ? "200.01" : "999999.99");
			assert(await button("发送").isDisabled());
			if (kind === "微信红包") {
				await button("¥8.88").click();
				assert.equal(await field.inputValue(), amount);
			} else await field.fill(amount);
			await button("发送").click();
			await page.waitForURL(chat("1"));
			const sent = page.locator("[data-conversation-id]").last();
			await sent.getByText(kind === "转账" ? "微信转账" : "微信红包", { exact: true }).waitFor();
			return sent.getAttribute("data-conversation-id");
		};
		const transfer = await send("转账", "12.34");
		const gift = await send("微信红包", "8.88");
		await page.evaluate(async () => {
			const { exportApplicationData, recoverApplicationData } = await import("/src/db/backup.ts");
			await recoverApplicationData(await exportApplicationData());
		});
		await switchAccount("1", "0");
		await row(transfer).getByRole("button").click();
		await button("退还转账").click();
		await page.getByRole("heading", { name: "已退还" }).waitFor();
		await back();
		await row(gift).getByRole("button").click();
		await button("拆红包").click();
		await page.getByRole("heading", { name: "红包已领取" }).waitFor();
		await back();
		await row("3").getByRole("button").click();
		await button("确认收款").click();
		await page.getByRole("heading", { name: "已收款" }).waitFor();
		const result = await page.evaluate(async (gift) => {
			const { settleChatPayment } = await import("/src/services/chatCards.ts");
			const repeated = await Promise.all([
				settleChatPayment("0", gift, "accepted"),
				settleChatPayment("0", gift, "accepted"),
			]);
			const { appDB } = await import("/src/db/appDatabase.ts");
			const wallets = await appDB.state.bulkGet(["wallet", "account/1/wallet"]);
			return { repeated, balances: wallets.map((row) => row.value.balance) };
		}, gift);
		assert.deepEqual(result, { repeated: [false, false], balances: ["511.12", "528.88"] });
		await page.goto(root + "/wechat/wallet/bills");
		await page.getByRole("link", { name: /微信红包/ }).click();
		await page.getByRole("link", { name: "消息详情" }).click();
		await page.getByRole("heading", { name: "红包已领取" }).waitFor();
		await switchAccount("0", "1");
		const insufficient = await page.evaluate(async () => {
			const { sendChatPayment } = await import("/src/services/chatCards.ts");
			const { readDirectMessage } = await import("/src/stateV2/conversation/core.ts");
			return [
				await sendChatPayment("1", "transfer", "999999.99", "", "too-much"),
				!!(await readDirectMessage("1", "too-much")),
			];
		});
		assert.deepEqual(insufficient, [false, false]);
		await button("添加附件").click();
		await button("个人名片").click();
		const search = page.getByRole("searchbox");
		await search.fill("no-contact-will-match-this");
		assert.equal(await page.getByRole("radio").count(), 0);
		await search.clear();
		await page.getByRole("radio").last().check();
		await button("取消选择").click();
		assert(await button("发送").isDisabled());
		await page.getByRole("radio").last().check();
		await button("发送").click();
		const shared = page.locator("[data-conversation-id]").last();
		await shared.getByText("个人名片", { exact: true }).click();
		await page.waitForURL("**/wechat/friend/card-*");
		await back();
		const originalAudio = await row("5").locator("audio").getAttribute("src");
		const restored = await page.evaluate(async (source) => {
			const { exportApplicationData, recoverApplicationData } = await import("/src/db/backup.ts");
			const { appDB } = await import("/src/db/appDatabase.ts");
			const { assetReference, storeAttachment } = await import("/src/db/messageRepository.ts");
			const { mainStore } = await import("/src/stateV2/store.ts");
			const { conversationListAtom } = await import("/src/stateV2/conversation/core.ts");
			const { flushDatabaseWrites } = await import("/src/stateV2/databaseAtom.ts");
			const file = new File([await (await fetch(source)).blob()], "原声.m4a", {
				type: "audio/mp4",
			});
			const ref = await assetReference(file);
			await storeAttachment(ref, file);
			mainStore.set(conversationListAtom("1"), (items) => [
				...items,
				{ id: "voice-original", type: "voice", role: "friend", duration: 2, audioInfo: ref.id },
				{ id: "voice-missing", type: "voice", role: "friend", duration: 10 },
			]);
			await flushDatabaseWrites();
			const backup = await exportApplicationData();
			await recoverApplicationData(backup);
			return (await appDB.state.bulkGet(["wallet", "account/1/wallet"])).map(
				(row) => row.value.balance,
			);
		}, originalAudio);
		assert.deepEqual(restored, ["511.12", "528.88"]);
		await page.reload();
		await row("voice-original").getByRole("button", { name: "播放语音" }).click();
		await page.waitForFunction(
			() =>
				document.querySelector('[data-conversation-id="voice-original"] audio')?.currentTime > 0.1,
		);
		await row("5").getByRole("button").click();
		assert(
			await row("voice-original")
				.locator("audio")
				.evaluate((audio) => audio.paused),
		);
		await row("voice-missing").getByRole("button").click();
		await page.getByText(/这条旧语音只保存了时长/).waitFor();
		const room = await page.evaluate(async () => {
			const { createGroupRoom } = await import("/src/pages/wechat/group/groupState.ts");
			return (await createGroupRoom("图片验收", ["1", "2"], false)).id;
		});
		for (const route of [
			"/wechat/groups/" + room,
			"/wechat/file-transfer",
			"/wechat/conversation/1",
		]) {
			await page.goto(root + route);
			await button("添加附件").click();
			await page.getByLabel("照片和视频", { exact: true }).setInputFiles({
				name: "照片.webp",
				mimeType: "image/webp",
				buffer: await require("node:fs/promises").readFile(
					require("node:path").join(__dirname, "../src/assets/demo/sunset.webp"),
				),
			});
			await button("发送").click();
			await page.getByRole("img", { name: "照片.webp", exact: true }).click();
			await button("放大").click();
			await button("关闭大图").click();
			await button("放大").waitFor({ state: "hidden" });
			assert.equal(page.url(), root + route);
		}
		assert.deepEqual(errors, []);
		console.log("Chat image zoom, voice playback, shared contacts and two-account payments passed");
	} finally {
		await browser.close();
	}
})().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
