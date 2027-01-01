const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";
const stickerLabel = "已深度思考";
const stickerId = "bqb:109-1";

async function seed(page) {
	await page.goto(`${root}/src/i18n/locales/zh-CN.json`);
	await page.evaluate(async (base) => {
		const { INIT_MY_PROFILE, INIT_FRIENDS } = await import("/src/faker/wechat/user/consts.ts");
		localStorage.setItem(
			"allProfiles",
			JSON.stringify([
				INIT_MY_PROFILE,
				...INIT_FRIENDS.map((profile) => ({
					...profile,
					roleplay: { enabled: true, persona: "在群里自然说话，喜欢用合适的表情。" },
				})),
			]),
		);
		localStorage.setItem(
			"agentAutomationSettings",
			JSON.stringify({
				paused: false,
				quiet: { enabled: false },
				dailyLimit: 12,
				characters: {},
			}),
		);
		localStorage.setItem(
			"roleplayApiSettings",
			JSON.stringify({
				defaultId: "stickers",
				characterBindings: {},
				configs: [
					{
						id: "stickers",
						name: "Sticker test",
						apiKey: "test-key",
						provider: "custom",
						protocol: "openai",
						model: "mock",
						baseUrl: `${base}/sticker-model`,
					},
				],
			}),
		);
	}, root);
	await page.goto(`${root}/wechat?lng=zh-CN`);
	await page.getByText("通讯录", { exact: true }).first().waitFor();
}

async function selectSticker(page, label) {
	await page.getByRole("button", { name: "表情", exact: true }).click();
	await page.getByRole("button", { name: "表情包", exact: true }).click();
	await page.getByRole("searchbox", { name: "搜索表情包" }).fill(label);
	await page.getByRole("button", { name: label, exact: true }).click();
}

async function sendText(page, value) {
	const input = page.getByRole("textbox", { name: "发消息" });
	if (!(await input.isVisible()))
		await page.getByRole("button", { name: "可按住 转文字", exact: true }).click();
	await input.fill(value);
	await page.getByRole("button", { name: "发送", exact: true }).click();
}

async function verifySticker(page, area) {
	const image = page.locator(area).getByRole("img", { name: stickerLabel, exact: true }).last();
	await image.waitFor();
	await image.scrollIntoViewIfNeeded();
	await image.evaluate((element) => element.decode());
	assert(
		await image.evaluate(
			(element) => element.naturalWidth > 0 && element.src.includes("/emoji/chinesebqb/"),
		),
	);
}

(async () => {
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	try {
		const context = await browser.newContext({
			viewport: { width: 393, height: 852 },
			isMobile: true,
			hasTouch: true,
		});
		const page = await context.newPage();
		page.setDefaultTimeout(15000);
		const errors = [];
		const turns = [];
		page.on("pageerror", (error) => errors.push(error.message));
		await context.route(
			(url) => url.origin !== new URL(root).origin,
			(route) => route.abort(),
		);
		await context.route("**/sticker-model/chat/completions", async (route) => {
			const { messages } = route.request().postDataJSON();
			const system = messages[0].content;
			const group = system.includes("群聊原文和已知事件");
			const indexing = system.includes("群聊事件记录员");
			const offered = system.includes(stickerId);
			if (!indexing) turns.push({ group, offered });
			const marker = `[表情包:${stickerId}]`;
			const text = group ? "群里这个梗我懂。" : "我懂这个梗。";
			const content = indexing
				? '{"events":[]}'
				: group
					? JSON.stringify(
							offered ? { action: "speak", text: `${text}\n${marker}` } : { action: "pass" },
						)
					: `${text}\n[表情包:https://not-allowed.invalid/fake.png]\n${marker}\n${marker}`;
			await route.fulfill({ json: { choices: [{ message: { content } }] } });
		});
		await seed(page);
		await page.goto(`${root}/wechat/conversation/2`);
		await sendText(page, "你已经深度思考了吗？来一个已深度思考的表情。");
		await page.getByText("我懂这个梗。", { exact: true }).waitFor();
		await verifySticker(page, "#conversation-list");
		assert.equal(
			await page
				.locator("#conversation-list")
				.getByRole("img", { name: stickerLabel, exact: true })
				.count(),
			1,
		);
		assert(!(await page.locator("#conversation-list").innerText()).includes("[表情包:"));
		await page.reload();
		await verifySticker(page, "#conversation-list");
		await page.goto(
			`${root}/wechat/conversation/2/history?category=historyStickers&q=${encodeURIComponent(stickerLabel)}`,
		);
		await verifySticker(page, "main");
		await page.goto(`${root}/wechat/file-transfer`);
		await selectSticker(page, stickerLabel);
		await verifySticker(page, "#conversation-list");
		const initiative = await page.evaluate(async () => {
			const { createAgentDraft, publishAgentDraft } = await import(
				"/src/pages/wechat/characters/agentWorkspace.ts"
			);
			const { startAgentSession } = await import("/src/services/agentJobs.ts");
			const { controller, close } = startAgentSession(9000);
			try {
				const draft = await createAgentDraft(
					"1",
					"聊聊已深度思考的 AI 梗",
					"initiative",
					controller.signal,
					true,
				);
				return { sticker: draft.sticker, published: await publishAgentDraft(draft) };
			} finally {
				close();
			}
		});
		assert.deepEqual(initiative, { sticker: stickerId, published: true });
		await page.goto(`${root}/wechat/conversation/1`);
		await verifySticker(page, "#conversation-list");
		const room = await page.evaluate(async () => {
			const { createGroupRoom } = await import("/src/pages/wechat/group/groupState.ts");
			return (await createGroupRoom("表情测试群", ["1", "2", "3"], true)).id;
		});
		await page.goto(`${root}/wechat/groups/${room}`);
		await sendText(page, "来一个已深度思考的表情。");
		await page.getByText("群里这个梗我懂。", { exact: true }).waitFor();
		await verifySticker(page, "ol");
		const messages = await page.evaluate(async (roomId) => {
			const { readGroupEvents } = await import("/src/pages/wechat/group/groupState.ts");
			const { messageSticker } = await import("/src/services/chatStickers.ts");
			return (await readGroupEvents(roomId).toArray()).map((event) => ({
				seq: event.seq,
				actor: event.actorId,
				text: event.text,
				sticker: messageSticker(event.textContent)?.symbol,
			}));
		}, room);
		assert.equal(messages[1].text, "群里这个梗我懂。");
		assert.equal(messages[2].sticker, stickerId);
		assert.equal(messages[2].actor, messages[1].actor);
		assert.equal(messages[2].seq, messages[1].seq + 1);
		assert(turns.some(({ group, offered }) => !group && offered));
		assert(turns.some(({ group, offered }) => group && offered));
		assert.deepEqual(errors, []);
		console.log(
			"Sticker picker, chat persistence, history, model allowlist and scheduled group writes passed",
		);
	} finally {
		await browser.close();
	}
})().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
