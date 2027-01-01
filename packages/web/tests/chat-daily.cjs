const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";

(async () => {
	const browser = await chromium.launch({
		channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
		args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
	});
	try {
		const context = await browser.newContext({
			...devices["iPhone 13"],
			permissions: ["microphone"],
		});
		await require("./legacy-contacts.cjs")(context);
		await context.route(
			(url) => /^https?:/.test(url.protocol) && url.origin !== new URL(root).origin,
			(route) => route.abort(),
		);
		const page = await context.newPage();
		const errors = [];
		page.on("pageerror", (e) => errors.push(e.message));
		page.setDefaultTimeout(8000);
		const button = (name) => page.getByRole("button", { name, exact: true });
		const row = (text) => page.locator("[data-conversation-id]").filter({ hasText: text }).last();
		const dialog = page.getByRole("dialog");
		const choose = async (name) => {
			await dialog.getByRole("button", { name, exact: true }).click();
		};
		const menu = async (text) => {
			await row(text).click({ button: "right" });
			await dialog.getByText("消息操作").waitFor();
		};
		const go = async (path) => {
			await page.goto(`${root}/wechat${path}`);
			await page.locator("#screen").waitFor();
		};
		await go("/conversation/1");
		await row("halo halo").waitFor();
		const room = await page.evaluate(async () => {
			const { sendDirectMessages } = await import("/src/services/chat.ts");
			const { plainChatContent } = await import("/src/services/chatStickers.ts");
			const { createGroupRoom } = await import("/src/pages/wechat/group/groupState.ts");
			await sendDirectMessages(
				"1",
				["甲的原文", "乙的原文"].map((text, index) => ({
					id: `fixture${index}`,
					content: plainChatContent(text),
					emojiPreview: "",
				})),
			);
			return (await createGroupRoom("日常交互测试", ["1", "2"], false)).id;
		});
		await row("甲的原文").click({ delay: 610 });
		await choose("引用");
		await page.getByRole("textbox", { name: "发消息" }).fill("这是我的引用");
		await button("发送").click();
		await row("这是我的引用").getByText("甲的原文", { exact: true }).waitFor();
		await menu("这是我的引用");
		await choose("撤回");
		await choose("确定");
		await row("一条消息已撤回").waitFor();
		await menu("甲的原文");
		await choose("多选");
		await row("乙的原文").click();
		await button("转发").click();
		await dialog.getByRole("combobox").selectOption(JSON.stringify(["group", room]));
		await choose("确定");
		await dialog.waitFor({ state: "hidden" });
		await menu("乙的原文");
		await choose("删除");
		await choose("确定");
		await row("乙的原文").waitFor({ state: "detached" });
		await menu("甲的原文");
		await choose("置顶");
		await page.getByText("置顶消息 · 甲的原文", { exact: true }).waitFor();
		await button("取消置顶").click();
		await menu("甲的原文");
		await choose("收藏");
		await dialog.waitFor({ state: "hidden" });
		await menu("甲的原文");
		await choose("存为长期记忆");
		await choose("确定");
		await dialog.waitFor({ state: "hidden" });
		assert.deepEqual(
			await page.evaluate(async () => {
				const { appDB } = await import("/src/db/appDatabase.ts");
				const [favorite, memory] = await appDB.state.bulkGet(["myFavorites", "agentMemories"]);
				return [favorite.value[0].detail, memory.value[0].text, memory.value[0].characterIds];
			}),
			["甲的原文", "甲的原文", ["1"]],
		);
		assert.equal(
			await page.evaluate(async () => {
				const { readDirectMessage, readConversationList, readDirectMatches, readDirectContext } =
					await import("/src/stateV2/conversation/core.ts");
				return (
					!!(await readDirectMessage("1", "fixture1")) ||
					[
						...(await readConversationList("1")),
						...(await readDirectMatches("1", () => true, 50)),
						...(await readDirectContext("1", () => 1)),
					].some((m) => m.id === "fixture1")
				);
			}),
			false,
		);
		await button("语音转文字").click();
		const record = button("按住录音");
		await record.waitFor();
		const press = async (cancel) => {
			const box = await record.boundingBox();
			const x = box.x + box.width / 2;
			const y = box.y + box.height / 2;
			await page.mouse.move(x, y);
			await page.mouse.down();
			await page.getByText(/1s · 上滑取消/).waitFor();
			if (cancel) await page.mouse.move(x, y - 90);
			await page.mouse.up();
		};
		await press(true);
		await record.waitFor();
		assert.equal(await page.locator("audio[data-recording]").count(), 0);
		await press(false);
		await page.locator("audio[data-recording]").waitFor({ state: "attached" });
		await page.getByLabel("发送前试听").check();
		await press(false);
		await button("发送语音").click();
		const audio = page.locator("audio[data-recording]").last();
		await page.locator("audio[data-recording]").nth(1).waitFor({ state: "attached" });
		await page.reload();
		await audio.waitFor({ state: "attached" });
		assert.ok(
			await audio.evaluate(async (element) => (await (await fetch(element.src)).blob()).size > 0),
		);
		await page.getByRole("link", { name: "聊天信息" }).click();
		await page.getByRole("link", { name: "发起群聊" }).click();
		await page.locator('input[type="checkbox"]:checked').first().waitFor({ state: "attached" });
		assert.equal(await page.locator('input[type="checkbox"]:checked').count(), 1);
		await go(`/groups/${room}`);
		await page.getByText("甲的原文", { exact: true }).waitFor();
		await page.getByText("乙的原文", { exact: true }).waitFor();
		await button("添加附件").click();
		await page.getByRole("combobox", { name: "提及成员" }).selectOption({ label: "所有人" });
		await button("发送").click();
		await page.locator("#group-message-3").getByText("@所有人").waitFor();
		await go(`/groups/${room}/settings`);
		await button("管理群成员").click();
		await page.locator(".wx-member-edit").first().waitFor();
		await button("确定").click();
		await button("邀请成员").click();
		await choose("确定");
		const state = () =>
			page.evaluate(async (id) => {
				const { readGroupRoom } = await import("/src/pages/wechat/group/groupState.ts");
				return readGroupRoom(id);
			}, room);
		await page.waitForFunction(
			async (id) =>
				(await (await import("/src/pages/wechat/group/groupState.ts")).readGroupRoom(id)).memberIds
					.length === 3,
			room,
		);
		const current = await state();
		assert.equal(current.mentionByAccount["1"], 3);
		assert.equal(current.mentionByAccount["2"], 3);
		const invited = current.memberIds.at(-1);
		const change = (kind, member) =>
			page.evaluate(
				async ({ room, kind, member }) =>
					(await import("/src/pages/wechat/group/groupManagement.ts")).changeGroup(room, {
						kind,
						member,
					}),
				{ room, kind, member },
			);
		const switchTo = async (user) => {
			await page.evaluate((id) => sessionStorage.setItem("smallIPhone.activeAccount", id), user);
			await go(`/groups/${room}`);
		};
		await switchTo(invited);
		assert.equal(await change("dissolve"), "denied");
		assert.equal(await change("remove", "1"), "denied");
		await switchTo("0");
		assert.equal(await change("grant", invited), "ok");
		await switchTo(invited);
		assert.equal(await change("remove", "2"), "ok");
		assert.equal(await change("remove", "0"), "denied");
		assert.equal(await change("leave"), "ok");
		assert.equal(await state(), undefined);
		await switchTo("0");
		assert.equal(await change("transfer", "1"), "ok");
		assert.equal(await change("dissolve"), "denied");
		await switchTo("1");
		assert.equal(
			await page.evaluate(async () => {
				const { readDirectMessage } = await import("/src/stateV2/conversation/core.ts");
				return (await readDirectMessage("0", "fixture1"))?.role;
			}),
			"friend",
		);
		assert.equal(await change("dissolve"), "ok");
		assert.equal(await state(), undefined);
		await switchTo("0");
		await context.route("**/daily-model/chat/completions", (route) =>
			route.fulfill({ json: { choices: [{ message: { content: "重新生成的答案" } }] } }),
		);
		await page.evaluate(
			(base) =>
				localStorage.setItem(
					"roleplayApiSettings",
					JSON.stringify({
						defaultId: "daily",
						characterBindings: {},
						configs: [
							{
								id: "daily",
								name: "test",
								apiKey: "test-only",
								provider: "custom",
								protocol: "openai",
								model: "stub",
								baseUrl: `${base}/daily-model`,
							},
						],
					}),
				),
			root,
		);
		await go("/conversation/2");
		await page.evaluate(async () => {
			const { sendDirectMessages } = await import("/src/services/chat.ts");
			const { plainChatContent } = await import("/src/services/chatStickers.ts");
			const { appendCharacterMessage } = await import("/src/pages/wechat/conversation/roleplay.ts");
			await sendDirectMessages("2", [
				{ id: "ask", content: plainChatContent("今天去哪里"), emojiPreview: "" },
			]);
			await appendCharacterMessage("2", "initial", "原回复第一句[下一条]原回复末句", "ask");
		});
		await menu("原回复末句");
		await choose("重新生成");
		await choose("确定");
		await row("重新生成的答案").waitFor();
		assert.equal(await row("原回复第一句").count(), 0);
		assert.deepEqual(errors, []);
		console.log(
			"Message menu, quote, recall, batch forwarding, deletion, microphone, persisted audio and group permissions passed",
		);
	} finally {
		await browser.close();
	}
})().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
