const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";

async function check() {
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	const page = await browser.newPage({ ...devices["iPhone 13"], locale: "zh-CN" });
	page.setDefaultTimeout(8000);
	const errors = [];
	page.on("pageerror", (err) => errors.push(err.message));
	await page.route(
		(url) => url.origin !== new URL(root).origin,
		(route) => route.abort(),
	);
	const button = (name) => page.getByRole("button", { name, exact: true });
	const link = (name) => page.getByRole("link", { name });
	const shot = async (name) => {
		if (process.env.CIRCLE_SCREENSHOTS)
			await page.screenshot({
				path: `${process.env.CIRCLE_SCREENSHOTS}/${name}.png`,
				animations: "disabled",
			});
	};
	const add = async (query, title) => {
		await page.goto(`${root}/wechat/add-friend`);
		if (query === "Rem") {
			await page.getByRole("button", { name: /佐助.*火影忍者/ }).waitFor();
			await shot("add-friend");
		}
		await page.getByRole("searchbox").fill(query);
		await page.getByRole("button", { name: title }).click();
		await button("添加并聊天").click();
		await page.waitForURL("**/wechat/conversation/*");
		await page.getByText("暂无聊天记录").waitFor();
		return new URL(page.url()).pathname.split("/").pop();
	};
	try {
		const other = await add("Rem", /雷姆.*Re:Zero/);
		const id = await add("兵长", /利威尔.*进击/);
		const chat = `${root}/wechat/conversation/${id}`;
		const post = "右翼的索敌队形已经乱了。都盯紧信号弹。";
		await page.evaluate(
			async ({ id, post }) => {
				const { publishMoment } = await import("/src/services/moments.ts");
				const { plainChatContent } = await import("/src/services/chatStickers.ts");
				for (const [key, text, offset, audience] of [
					["visible", post, -720000],
					["hidden", "不可见的动态", -20000, { type: "private" }],
					["later", "未来的动态", 3600000],
				]) {
					await publishMoment({
						id: key,
						userId: id,
						sendTimestamp: Date.now() + offset,
						audience,
						content: { type: "text", text: plainChatContent(text) },
					});
				}
			},
			{ id, post },
		);
		await link("查看利威尔的资料").click();
		await page.getByText(post).waitFor();
		assert.doesNotMatch(await page.locator("body").innerText(), /不可见的动态|未来的动态/);
		for (const name of ["发消息", "语音通话", "视频通话"])
			assert((await button(name).boundingBox()).y < 360);
		await shot("profile");
		await button("私聊").click();
		await link(new RegExp(post)).waitFor();
		await shot("moment-chat");
		await page.goto(`${root}/wechat/add-friend`);
		await page.getByRole("searchbox").fill("进击的巨人");
		await link(/利威尔.*levi_blacktea/).waitFor();
		await page.getByRole("button", { name: /三笠.*进击/ }).waitFor();
		assert.equal(await page.getByRole("button", { name: /利威尔.*进击/ }).count(), 0);
		await page.getByRole("searchbox").fill("Levi");
		await link(/利威尔/).waitFor();
		assert.equal(await page.getByText("推荐角色").count(), 0);
		await page.getByRole("searchbox").fill("");
		await page.getByRole("button", { name: /创建或导入角色/ }).click();
		await page.getByRole("button", { name: /利威尔.*已添加/ }).click();
		await button("添加为新好友").waitFor();
		await shot("resume");
		await button("添加为新好友").click();
		await button("添加并聊天").waitFor();
		await button("查看已有会话").click();
		await page.getByRole("button", { name: /利威尔.*去聊天/ }).click();
		await page.waitForURL(chat);
		await page.getByText("暂无聊天记录").waitFor();
		const count = await page.locator("[data-conversation-id]").count();
		await page.goto(`${root}/wechat`);
		await page.clock.setFixedTime(new Date(Date.now() + 3600000));
		await page.evaluate(
			async ({ id, other }) => {
				const { appDB } = await import("/src/db/appDatabase.ts");
				const call = (key, peer, minutes, state, video = false) => ({
					id: key,
					peer,
					at: Date.now() - minutes * 60000,
					incoming: state !== "ended",
					video,
					state,
					lines: [],
				});
				const records = [
					call("old", id, 32, "missed"),
					call("rem", other, 5, "missed"),
					call("new", id, 3, "missed", true),
					{
						...call("ended", id, 21, "ended"),
						seconds: 73,
						lines: [{ role: "assistant", content: "别让马停下来。" }],
					},
					call("future", id, -180, "scheduled"),
				];
				await appDB.state.put({ key: "virtualCalls", value: { auto: [], records } });
			},
			{ id, other },
		);
		await page.getByRole("button", { name: /利威尔.*未接来电.*\(2\)/ }).waitFor();
		await page.getByRole("button", { name: /雷姆.*未接语音通话/ }).waitFor();
		assert.equal(await button("回拨").count(), 2);
		assert.equal(await page.locator(".wx-chat-row").filter({ hasText: "利威尔" }).count(), 1);
		await shot("missed");
		await page.getByRole("button", { name: /利威尔.*未接来电/ }).click();
		await page.waitForURL(chat);
		await button("语音通话 · 01:13").waitFor();
		const timeline = page.locator("[data-chat-timeline]");
		assert.match(
			(await timeline.innerText()).replace(/\s+/g, ""),
			/未接语音通话.*语音通话·01:13.*未接视频通话/,
		);
		assert.equal(await timeline.locator("[data-conversation-id]").count(), count);
		assert.doesNotMatch(await timeline.innerText(), /别让马停下来|雷姆|已预约/);
		await shot("call-timeline");
		await button("语音通话 · 01:13").click();
		await page.getByText(/别让马停下来/).waitFor();
		await page.waitForFunction(
			() =>
				document.querySelector('[role="dialog"]')?.getBoundingClientRect().bottom <=
				window.innerHeight + 2,
		);
		await shot("call-details");
		await link(/查看与利威尔的通话记录/).click();
		await page.getByRole("checkbox", { name: "只看当前好友" }).waitFor();
		assert(await page.getByRole("checkbox", { name: "只看当前好友" }).isChecked());
		assert.equal(await page.locator("article").filter({ hasText: "雷姆" }).count(), 0);
		await page.getByRole("checkbox", { name: "只看当前好友" }).uncheck();
		await page.locator("article").filter({ hasText: "雷姆" }).first().waitFor();
		await page.goto(`${root}/wechat`);
		await page.getByRole("button", { name: /雷姆.*未接语音通话/ }).waitFor();
		assert.equal(await button("回拨").count(), 1);
		await page.locator(".wx-chat-row").filter({ hasText: "视频通话 · 未接听" }).waitFor();
		await page.goto(chat);
		await button("语音通话 · 01:13").click();
		await button("删除").click();
		await button("永久删除").click();
		await button("语音通话 · 01:13").waitFor({ state: "hidden" });
		assert.equal(await timeline.locator("[data-conversation-id]").count(), count);
		await page.goto(`${root}/wechat/add-friend`);
		await page.getByRole("button", { name: /创建或导入角色/ }).click();
		await page.getByRole("button", { name: /利威尔.*已添加/ }).click();
		await button("添加为新好友").click();

		await button("添加并聊天").click();
		await page.waitForURL("**/wechat/conversation/*");
		assert.notEqual(page.url(), chat);
		await page.getByText("暂无聊天记录").waitFor();
		assert.doesNotMatch(await timeline.innerText(), /未接语音通话|未接视频通话/);
		await page.goto(chat);
		await button("未接视频通话").waitFor();
		assert.deepEqual(errors, []);
		console.log(
			"Alias search, resume, visible post, quote, per-peer missed calls, timeline, transcript and log passed",
		);
	} catch (error) {
		console.error(page.url(), (await page.locator("body").innerText()).slice(0, 460), errors);
		throw error;
	} finally {
		await browser.close();
	}
}
check().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
