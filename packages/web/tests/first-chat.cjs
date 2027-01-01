const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";

function pngCard(image, data) {
	const payload = Buffer.from(`tEXtccv3\0${Buffer.from(JSON.stringify(data)).toString("base64")}`);
	const chunk = Buffer.alloc(payload.length + 8);
	chunk.writeUInt32BE(payload.length - 4);
	payload.copy(chunk, 4);
	chunk.writeUInt32BE(require("node:zlib").crc32(payload), payload.length + 4);
	return Buffer.concat([image.subarray(0, -12), chunk, image.subarray(-12)]);
}

async function check() {
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	const context = await browser.newContext({ ...devices["iPhone 13"], locale: "zh-CN" });
	const page = await context.newPage();
	page.setDefaultTimeout(10000);
	const calls = [];
	const errors = [];
	page.on("pageerror", (e) => errors.push(e.message));
	await context.route(
		(url) => url.origin !== new URL(root).origin,
		(route) => route.abort(),
	);
	let content = "我听见了。[下一条]艾伦，别松开缰绳。";
	await context.route("**/first-chat-test/chat/completions", async (route) => {
		calls.push(route.request().postDataJSON().messages);
		await route.fulfill({ json: { choices: [{ message: { content } }] } });
	});
	const button = (name) => page.getByRole("button", { name, exact: true });
	const text = (name) => page.getByText(name, { exact: true });
	const shot = async (name) => {
		if (process.env.FIRST_CHAT_SCREENSHOTS)
			await page.screenshot({ path: `${process.env.FIRST_CHAT_SCREENSHOTS}/${name}.png` });
	};
	const send = async (value) => {
		const input = page.getByRole("textbox", { name: "发消息", exact: true });
		if (!(await input.isVisible())) await button("可按住 转文字").click();
		await input.fill(value);
		await button("发送").click();
		await text(value).waitFor();
	};
	try {
		await page.goto(`${root}/wechat`);
		await button("添加第一位好友").waitFor();
		assert.doesNotMatch(
			await page.locator("body").innerText(),
			/老婆|小绿帽|iPad|Agent|微信 \(13\)/,
		);
		await shot("home");
		await page.getByRole("button", { name: /我的资料/ }).click();
		await page.getByLabel("我的昵称").fill("阿澄");
		await text("动漫头像").click();
		await button("艾伦").click();
		await button("艾伦").and(page.locator('[aria-pressed="true"]')).waitFor();
		await shot("me-avatar");
		await page.getByLabel("关于我（选填）").fill("我在旧书店打工");
		await button("保存").click();
		await text("阿澄").waitFor();
		await page.locator('button:has-text("阿澄") img[src$="/eren-avatar.webp"]').waitFor();
		await button("添加第一位好友").click();
		const inputName = page.getByLabel("角色名称", { exact: true });
		for (const [name, image, story] of [
			["利威尔", "levi", "进击的巨人"],
			["雷姆", "rem", "Re:Zero"],
			["L", "l", "死亡笔记"],
			["三笠", "mikasa", "进击的巨人"],
			["艾伦", "eren", "进击的巨人"],
			["夜神月", "light", "死亡笔记"],
			["佐助", "sasuke", "火影忍者"],
		]) {
			const starter = page.getByRole("button", { name: new RegExp(`${name}.*${story}`) });
			await starter.click();
			assert.equal(await inputName.inputValue(), name);
			assert.equal(
				await starter.locator("img").getAttribute("src"),
				`/portraits/anime/${image}-avatar.webp`,
			);
			const { start } = require("../src/i18n/locales/zh-CN.json");
			const storyData = start[image];
			const background = page.getByLabel("个人经历与世界观", { exact: true });
			assert.equal(await page.getByLabel("开场白", { exact: true }).count(), 0);
			assert.equal(await button("做自己").getAttribute("aria-pressed"), "true");
			assert.ok((await background.inputValue()).length > 12);
			if (image === "mikasa") {
				await shot("self");
				await page.getByText("编辑我的资料").click();
				assert.equal(await page.getByLabel("我的昵称").inputValue(), "阿澄");
				await button("保存").click();
				await button("保存").waitFor({ state: "hidden" });
				await background.fill("保留我自己写的角色背景");
			}
			const play = button(`扮演${storyData.partner}`);
			await play.click();
			assert.equal(await play.getAttribute("aria-pressed"), "true");
			assert.equal(await button("开场 2").count(), 0);
			assert.equal(
				await page.getByLabel("角色设定", { exact: true }).inputValue(),
				storyData.persona,
			);
			if (image === "mikasa") {
				await shot("canon");
				await button("做自己").click();
				assert.equal(await background.inputValue(), "保留我自己写的角色背景");
				await play.click();
			}
			if (["eren", "mikasa", "levi", "rem"].includes(image)) {
				await button("添加并聊天").evaluate((el) => el.getAnimations().forEach((a) => a.finish()));
				await shot(image);
			}
			assert.ok(!(await background.inputValue()).includes("相识"));
		}
		await inputName.fill("我取的名字");
		await page.getByRole("button", { name: /雷姆.*Re:Zero/ }).click();
		await page.getByRole("button", { name: /佐助.*火影忍者/ }).click();
		assert.equal(await inputName.inputValue(), "我取的名字");
		await button("自己创建").click();
		await text("动漫头像").click();
		await button("利威尔").click();
		assert.equal(await page.getByLabel("角色名称", { exact: true }).inputValue(), "利威尔");
		await page.getByLabel("角色名称", { exact: true }).fill("我的草稿");
		await button("三笠").click();
		await shot("avatars");
		await page.getByRole("button", { name: /利威尔.*进击的巨人/ }).click();
		await button("自己创建").click();
		assert.equal(await page.getByLabel("角色名称", { exact: true }).inputValue(), "我的草稿");
		await page.getByRole("button", { name: /利威尔.*进击的巨人/ }).click();
		await page
			.getByRole("button", { name: "添加并聊天" })
			.evaluate((el) => el.getAnimations().forEach((a) => a.finish()));
		await shot("add");
		await button("添加并聊天").click();
		await page.waitForURL("**/wechat/conversation/*");
		await text("暂无聊天记录").waitFor();
		const chat = page.url();
		await page.reload();
		await text("暂无聊天记录").waitFor();
		if (await page.getByText("连接模型后，角色才能回复").isVisible()) {
			await send("等一下");
			await button("连接模型").click();
		} else {
			await page.goto(`${root}/wechat/my/settings/model`);
			await button("新增方案").click();
		}
		await page.getByLabel("API 地址", { exact: true }).fill(`${root}/first-chat-test`);
		await page.getByLabel("模型 ID", { exact: true }).fill("test-model");
		await button("测试连接").click();
		await page.getByText(/连接成功，模型回复/).waitFor();
		assert.equal(calls.length, 1);
		calls.length = 0;
		await button("保存").click();
		await button("保存").waitFor({ state: "hidden" });
		if (page.url() !== chat) await page.goto(chat);
		await send("兵长");
		await send("后面还有我们的人");
		await text("艾伦，别松开缰绳。").waitFor();
		assert.equal(calls.length, 1);
		assert.doesNotMatch(calls[0][0].content, /旧书店/);
		assert.match(calls[0][0].content, /玛利亚之墙/);
		assert.match(calls[0][0].content, /对方扮演艾伦/);
		assert.match(calls[0][0].content, /利威尔/);
		assert.match(calls[0][0].content, /兵长/);
		assert.match(calls[0][0].content, /言简意赅/);
		assert.doesNotMatch(calls[0][0].content, /林舟|以前的同桌|建筑模型/);
		assert.match(JSON.stringify(calls[0]), /兵长.*后面还有我们的人/);
		await page.locator('img[src$="/eren-avatar.webp"]').first().waitFor();
		await shot("chat");
		await button("角色回复设置").click();
		await button("手动回复").click();
		await button("保存").click();
		await send("明天你有空吗");
		await button("让 TA 回复").waitFor();
		assert.equal(calls.length, 1);
		content = "有。[下一条]这条要被打断";
		await button("让 TA 回复").click();
		await text("有。").waitFor();
		await send("我改主意了");
		await button("让 TA 回复").waitFor();
		content = "好，听你的。";
		await button("让 TA 回复").click();
		await text(content).waitFor();
		await page.reload();
		await text(content).waitFor();
		assert.equal(await text("这条要被打断").count(), 0);
		assert.equal(calls.length, 3);
		const result = await page.evaluate(async () => {
			const { readProfiles } = await import("/src/stateV2/profile/core.ts");
			const { readFeedList } = await import("/src/stateV2/moments/core.ts");
			const { buildCharacterRequest } = await import("/src/pages/wechat/conversation/roleplay.ts");
			const profiles = await readProfiles();
			const p = profiles[1];
			const { request } = await buildCharacterRequest(p, p.roleplay, [], "moment");
			return {
				names: profiles.map((p) => p.nickname),
				feed: (await readFeedList()).length,
				request,
			};
		});
		assert.deepEqual(result.names, ["阿澄", "利威尔"]);
		assert.equal(result.feed, 0);
		assert.doesNotMatch(JSON.stringify(result.request), /旧书店|由你负责看管的艾伦/);
		await button("角色回复设置").click();
		await button("换个身份添加好友").click();
		assert.equal(await button("做自己").getAttribute("aria-pressed"), "true");
		assert.equal(await button("开场 2").count(), 0);
		await button("添加并聊天").click();
		await text("暂无聊天记录").waitFor();
		assert.notEqual(page.url(), chat);
		await page.reload();
		await text("暂无聊天记录").waitFor();
		content = "阿澄，站远点，浪过来了。";
		await send("我是阿澄，能听见。");
		await text(content).waitFor();
		await shot("self-chat");
		const prompt = calls.at(-1)[0].content;
		assert.match(prompt, /我在旧书店打工/);
		assert.match(prompt, /对方以自己的身份/);
		assert.doesNotMatch(prompt, /由你负责看管的艾伦|你是要回头跟女巨人打|我改主意了/);
		const stories = await page.evaluate(async () => {
			const { readProfiles } = await import("/src/stateV2/profile/core.ts");
			const { buildCharacterRequest } = await import("/src/pages/wechat/conversation/roleplay.ts");
			const people = (await readProfiles()).filter((p) => p.roleplay?.starterId === "levi");
			return Promise.all(
				people.map(async (p) => ({
					mode: p.roleplay.sceneIdentity.mode,
					partner: (await buildCharacterRequest(p, p.roleplay, [], "initiative")).request.partner,
					public: (await buildCharacterRequest(p, p.roleplay, [], "moment")).request,
				})),
			);
		});
		assert.deepEqual(
			stories.map((p) => [p.mode, p.partner.name, p.partner.introduction]),
			[
				["canon", "艾伦", undefined],
				["self", "阿澄", "我在旧书店打工"],
			],
		);
		assert.doesNotMatch(
			JSON.stringify(stories.map((p) => p.public)),
			/旧书店|对方以自己的身份|由你负责看管的艾伦/,
		);
		await page.goto(`${root}/wechat`);
		await text("扮演艾伦").waitFor();
		await text("做自己").waitFor();
		await shot("stories");
		await page.goto(chat);
		await text("我改主意了").waitFor();
		assert.equal(await page.getByText(/这段剧情中/).count(), 0);
		await page.goto(`${root}/wechat/contacts`);
		await button("添加角色").click();
		const upload = page.locator('input[accept*=".json"]');
		await upload.setInputFiles({
			name: "invalid.png",
			mimeType: "image/png",
			buffer: Buffer.from("broken"),
		});
		await page.getByText(/请选择 5 MB/).waitFor();
		const data = {
			spec: "chara_card_v3",
			data: {
				name: "小满",
				description: "自由撰稿人",
				first_mes: "第一句",
				alternate_greetings: ["{{user}}，外面下雪了。"],
			},
		};
		const image = Buffer.from(
			await page.evaluate(() => document.createElement("canvas").toDataURL().split(",")[1]),
			"base64",
		);
		await upload.setInputFiles({
			name: "guest.png",
			mimeType: "image/png",
			buffer: pngCard(image, data),
		});
		assert.equal(await button("开场 2").count(), 0);
		await button("添加并聊天").click();
		await page.waitForURL("**/wechat/conversation/*");
		await text("暂无聊天记录").waitFor();
		const avatar = await page.evaluate(async () => {
			const { readProfiles } = await import("/src/stateV2/profile/core.ts");
			const { appDB } = await import("/src/db/appDatabase.ts");
			const contact = (await readProfiles()).find((p) => p.nickname === "小满");
			const { file } = await appDB.assets.get(contact.avatarInfo);
			return { size: file.size, count: contact.roleplay.greetings?.length ?? 0 };
		});
		assert.deepEqual(avatar, { size: image.length, count: 0 });
		assert.deepEqual(errors, []);
		console.log("First conversation passed");
	} catch (error) {
		console.error(page.url(), (await page.locator("body").innerText()).slice(0, 750), errors);
		await shot("error");
		throw error;
	} finally {
		await browser.close();
	}
}
check().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
