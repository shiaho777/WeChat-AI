const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";

async function main() {
	const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
	try {
		const context = await browser.newContext({ ...devices["iPhone 13"], locale: "zh-CN" });
		await require("./legacy-contacts.cjs")(context);
		await context.route(
			(url) => url.origin !== new URL(root).origin,
			(route) => route.abort(),
		);
		const page = await context.newPage();
		const errors = [];
		page.on("pageerror", (error) => errors.push(error.message));
		const button = (name) => page.getByRole("button", { name, exact: true });
		const input = page.locator(".wx-input-row [data-slate-editor]");
		await page.goto(root + "/wechat/conversation/1?lng=zh-CN");
		const cdp = await context.newCDPSession(page);
		const touch = (type, x, y) =>
			cdp.send("Input.dispatchTouchEvent", {
				type,
				touchPoints: x === undefined ? [] : [{ x, y }],
			});
		const slide = async (locator, dy) => {
			const rect = await locator.boundingBox();
			const x = rect.x + rect.width / 2,
				y = rect.y + rect.height / 2;
			await touch("touchStart", x, y);
			await touch("touchMove", x, y + dy / 2);
			await touch("touchMove", x, y + dy);
			await touch("touchEnd");
		};
		const draft = "明天见。\n记得带上围巾。\n还是老地方。\n我等你。";
		await button("可按住 转文字").tap();
		await input.fill(draft);
		await button("展开输入框").tap();
		await button("收起输入框").tap();
		await button("表情").tap();
		const expand = button("展开面板");
		await expand.waitFor();
		await slide(expand, -90);
		await button("收起面板").waitFor();
		await button("搜索表情").tap();
		await page.getByRole("searchbox", { name: "搜索表情" }).fill("旺柴");
		const item = button("旺柴").first();
		await item.waitFor();
		const rect = await item.boundingBox();
		await touch("touchStart", rect.x + rect.width / 2, rect.y + rect.height / 2);
		await button("添加到收藏").waitFor();
		await touch("touchEnd");
		await button("添加到收藏").tap();
		await button("收藏的表情").tap();
		await item.tap();
		await input.locator("img").waitFor();
		await button("添加附件").tap();
		await page
			.getByLabel("照片和视频", { exact: true })
			.setInputFiles(path.join(__dirname, "../public/demo/moments-sunset.mp4"));
		assert.ok((await input.innerText()).includes("记得带上围巾"));
		const thumb = page.locator(".wx-attachment-draft .wx-video-thumb");
		await thumb.tap();
		const player = page.locator(".wx-video-preview video");
		await page.waitForFunction(
			() => document.querySelector(".wx-video-preview video")?.currentTime > 0.04,
		);
		await player.tap();
		assert.ok(await player.evaluate((el) => el.paused));
		await button("播放速度").tap();
		assert.equal(await player.evaluate((el) => el.playbackRate), 1.5);
		await slide(player, 120);
		await player.waitFor({ state: "hidden" });
		await thumb.waitFor();
		assert.ok((await input.innerText()).includes("我等你"));
		assert.deepEqual(errors, []);
		console.log(
			"Composer draft, panel gestures, emoji preview, favorites and video controls passed",
		);
	} finally {
		await browser.close();
	}
}
main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
