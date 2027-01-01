const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const run = require("node:util").promisify(require("node:child_process").execFile);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";
const direct = "今晚早点回来，我给你留了灯。";
const group = "听见啦，我们在群里等你。";

async function voiceServer(directory) {
	const requests = [];
	const state = { status: 200 };
	const server = http.createServer(async (req, res) => {
		res.setHeader("Access-Control-Allow-Origin", new URL(root).origin);
		res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
		res.setHeader("Access-Control-Allow-Headers", "content-type, authorization");
		res.setHeader("Access-Control-Allow-Private-Network", "true");
		if (req.method === "OPTIONS") {
			res.writeHead(204).end();
			return;
		}
		try {
			const chunks = [];
			for await (const chunk of req) chunks.push(chunk);
			const body = JSON.parse(Buffer.concat(chunks));
			const minimax = req.url === "/v1/t2a_v2";
			assert(minimax || req.url === "/v1/audio/speech");
			requests.push({ body, auth: req.headers.authorization, path: req.url });
			if (state.status !== 200) {
				res.writeHead(state.status).end();
				return;
			}
			const text = minimax ? body.text : body.input;
			const file = path.join(directory, `${requests.length}.wav`);
			if (process.platform === "darwin")
				await run("say", [
					"-v",
					"Tingting",
					"--file-format=WAVE",
					"--data-format=LEI16@22050",
					"-o",
					file,
					text,
				]);
			else await run("espeak-ng", ["-v", "cmn", "-w", file, text]);
			const audio = await fs.readFile(file);
			if (minimax)
				res.writeHead(200, { "Content-Type": "application/json" }).end(
					JSON.stringify({
						base_resp: { status_code: 0 },
						data: { audio: audio.toString("hex") },
					}),
				);
			else res.writeHead(200, { "Content-Type": "audio/wav" }).end(audio);
		} catch (error) {
			console.error(error);
			res.writeHead(500).end();
		}
	});
	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	return { server, state, requests, url: `http://127.0.0.1:${server.address().port}/v1` };
}

async function send(page, text) {
	const input = page.getByRole("textbox", { name: "发消息" });
	if (!(await input.isVisible()))
		await page.getByRole("button", { name: "可按住 转文字", exact: true }).click();
	await input.fill(text);
	await page.getByRole("button", { name: "发送", exact: true }).click();
}

async function choose(page, label, option) {
	await page.getByRole("combobox", { name: label, exact: true }).press("ArrowDown");
	await page.getByRole("option", { name: option, exact: true }).click();
}

async function hear(page, button) {
	const before = await page.evaluate(() => window.speechPlayed);
	await button.click();
	await page.waitForFunction((last) => window.speechPlayed > last, before);
}

async function main() {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "small-iphone-speech-"));
	const api = await voiceServer(dir);
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	const page = await browser.newPage({
		viewport: { width: 393, height: 852 },
		isMobile: true,
		hasTouch: true,
	});
	try {
		const errors = [];
		page.on("pageerror", (e) => errors.push(e.message));
		page.setDefaultTimeout(12000);
		await page.addInitScript(() => {
			window.speechPlayed = 0;
			const original = AudioBufferSourceNode.prototype.start;
			AudioBufferSourceNode.prototype.start = function (...args) {
				if (
					this.context.state === "running" &&
					this.buffer?.duration > 0 &&
					this.buffer.getChannelData(0).some((v) => Math.abs(v) > 0.01)
				)
					window.speechPlayed++;
				return original.apply(this, args);
			};
		});
		await page.route(
			(url) => ![new URL(root).origin, new URL(api.url).origin].includes(url.origin),
			(route) => route.abort(),
		);
		await page.route("**/test-chat/chat/completions", (route) => {
			const system = route.request().postDataJSON().messages[0].content;
			const content = system.includes("群聊事件记录员")
				? '{"events":[]}'
				: system.includes("群聊原文和已知事件")
					? JSON.stringify({ action: "speak", text: group })
					: direct;
			return route.fulfill({ json: { choices: [{ message: { content } }] } });
		});
		await page.goto(`${root}/src/i18n/locales/zh-CN.json`);
		await page.evaluate(async (base) => {
			const { INIT_MY_PROFILE, INIT_FRIENDS } = await import("/src/faker/wechat/user/consts.ts");
			localStorage.setItem(
				"allProfiles",
				JSON.stringify([
					INIT_MY_PROFILE,
					...INIT_FRIENDS.map((p) => ({
						...p,
						roleplay: { enabled: true, persona: "合租的老朋友" },
					})),
				]),
			);
			localStorage.setItem(
				"roleplayApiSettings",
				JSON.stringify({
					defaultId: "chat",
					characterBindings: {},
					configs: [
						{
							id: "chat",
							name: "test",
							model: "test",
							provider: "custom",
							protocol: "openai",
							apiKey: "chat-only",
							baseUrl: `${base}/test-chat`,
						},
					],
				}),
			);
		}, root);
		await page.goto(`${root}/wechat/my/settings/model?lng=zh-CN`);
		await page.getByRole("link", { name: /语音合成/ }).click();
		await page.getByRole("switch", { name: "启用语音合成" }).click();
		assert(await page.getByRole("button", { name: "保存", exact: true }).isDisabled());
		await page.getByLabel("接口地址", { exact: true }).fill(api.url);
		await page.getByLabel("API 密钥", { exact: true }).fill("minimax-test-credential");
		await page.getByLabel("试听文字").fill("我给你念一段今天的日记。");
		await hear(page, page.getByRole("button", { name: "试听", exact: true }));
		assert.equal(api.requests.at(-1).body.text, "我给你念一段今天的日记。");
		assert.equal(api.requests.at(-1).body.voice_setting.voice_id, "female-shaonv");
		assert.equal(api.requests.at(-1).body.output_format, "hex");
		assert.equal(api.requests.at(-1).auth, "Bearer minimax-test-credential");
		await choose(page, "服务商", "OpenAI 兼容接口");
		await page.getByLabel("接口地址", { exact: true }).fill(api.url);
		await page.getByLabel("API 密钥", { exact: true }).fill("speech-test-credential");
		await page.getByLabel("模型名称", { exact: true }).fill("test-tts");
		await choose(page, "选择角色", "老婆");
		await page.getByLabel("角色音色 ID", { exact: true }).fill("role-1-voice");
		await choose(page, "语速", "1.25×");
		await page.getByRole("button", { name: "保存", exact: true }).click();
		await page.goto(`${root}/wechat/conversation/1`);
		await send(page, "今天还要等我吗？");
		await page.getByRole("button", { name: "展开文字", exact: true }).last().waitFor();
		const id = await page.evaluate(
			async (expected) =>
				(await (await import("/src/stateV2/conversation/core.ts")).readConversationList("1")).find(
					(x) => x.stt === expected,
				).id,
			direct,
		);
		const row = page.locator(`[data-conversation-id="${id}"]`);
		await row.getByRole("button", { name: "展开文字" }).click();
		await row.getByText(direct, { exact: true }).waitFor();
		assert.equal(api.requests.length, 1);
		api.state.status = 401;
		await row.getByRole("button", { name: "播放语音" }).click();
		await row.getByRole("alert").filter({ hasText: "密钥" }).waitFor();
		api.state.status = 200;
		await hear(page, row.getByRole("button", { name: "播放语音" }));
		const request = api.requests.at(-1);
		assert.deepEqual(request.body, {
			model: "test-tts",
			input: direct,
			voice: "role-1-voice",
			speed: 1.25,
			response_format: "mp3",
		});
		assert.equal(request.auth, "Bearer speech-test-credential");
		const backupData = await page.evaluate(async (id) => {
			const { readDirectMessage } = await import("/src/stateV2/conversation/core.ts");
			const { directOriginal } = await import("/src/services/messageFacts.ts");
			const item = await readDirectMessage("1", id);
			const { exportApplicationData, recoverApplicationData } = await import("/src/db/backup.ts");
			const backup = await exportApplicationData();
			const bytes = backup.tables.assets.find((asset) => asset.id === item.audioInfo)?.file.data
				.length;
			await recoverApplicationData(backup);
			return {
				duration: item.duration,
				bytes,
				text: directOriginal(item).text,
				secret: JSON.stringify(backup).includes("test-credential"),
			};
		}, id);
		assert(backupData.duration > 0 && backupData.bytes > 1000 && !backupData.secret);
		assert.equal(backupData.text, direct);
		const count = api.requests.length;
		api.state.status = 503;
		await page.reload();
		await hear(page, row.getByRole("button", { name: "播放语音" }));
		assert.equal(api.requests.length, count);
		api.state.status = 200;
		const room = await page.evaluate(
			async () =>
				(
					await (
						await import("/src/pages/wechat/group/groupState.ts")
					).createGroupRoom("语音回归", ["1", "2", "3"], true)
				).id,
		);
		await page.goto(`${root}/wechat/groups/${room}`);
		await send(page, "群里听得见我吗？");
		const groupButton = page.getByRole("button", { name: "播放语音", exact: true }).first();
		await hear(page, groupButton);
		assert.equal(api.requests.at(-1).body.input, group);
		const event = await page.evaluate(
			async ({ room, group }) =>
				(
					await (
						await import("/src/pages/wechat/group/groupState.ts")
					)
						.readGroupEvents(room)
						.toArray()
				).find((e) => e.text === group && e.attachment),
			{ room, group },
		);
		assert(event.speech.seconds > 0);
		assert.equal(api.requests.at(-1).body.voice, event.actorId === "1" ? "role-1-voice" : "coral");
		await page.goto(`${root}/wechat/friend/1`);
		await page.getByRole("link", { name: "角色声音", exact: true }).click();
		assert.equal(
			await page.getByLabel("角色音色 ID", { exact: true }).inputValue(),
			"role-1-voice",
		);
		await choose(page, "回复形式", "文字");
		await page.getByRole("button", { name: "保存", exact: true }).click();
		await page.goto(`${root}/wechat/conversation/1`);
		await send(page, "再说一遍好吗？");
		const line = page
			.locator("[data-conversation-id]")
			.filter({ has: page.getByText(direct, { exact: true }) })
			.last();
		await hear(page, line.getByRole("button", { name: "朗读", exact: true }));
		await page.reload();
		const replayCount = api.requests.length;
		await hear(page, line.getByRole("button", { name: "朗读", exact: true }));
		assert.equal(api.requests.length, replayCount);
		await page.goto(`${root}/wechat/my/settings/worlds?tab=calls&peer=1`);
		await hear(page, page.getByRole("button", { name: "语音通话", exact: true }));
		assert.equal(api.requests.at(-1).body.voice, "role-1-voice");
		assert.equal(api.requests.at(-1).body.input, direct);
		await page.getByRole("button", { name: "挂断", exact: true }).click();
		await page.getByRole("dialog").waitFor({ state: "hidden" });
		const afterCall = api.requests.length;
		api.state.status = 503;
		await page.goto(`${root}/wechat/friend/1`);
		await page.getByRole("button", { name: "进入这个微信" }).click();
		await page.waitForURL(`${root}/wechat`);
		await page.goto(`${root}/wechat/conversation/0`);
		await hear(page, row.getByRole("button", { name: "播放语音", exact: true }));
		assert.equal(api.requests.length, afterCall);
		const mirrored = await page.evaluate(
			async (id) =>
				(await (await import("/src/stateV2/conversation/core.ts")).readDirectMessage("0", id)).role,
			id,
		);
		assert.equal(mirrored, "mine");
		assert.deepEqual(errors, []);
		console.log(
			"Mobile speech passed: settings, both protocols, character voice, actual playback, retry, backup, offline replay, group, call audio and text narration.",
		);
	} catch (error) {
		console.error(page.url(), (await page.locator("body").innerText()).slice(-1900));
		throw error;
	} finally {
		await browser.close();
		api.server.closeAllConnections();
		await new Promise((resolve) => api.server.close(resolve));
		await fs.rm(dir, { recursive: true, force: true });
	}
}
main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
