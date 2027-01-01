const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";
const target = `${root}/wechat/discover/market`;
const click = (page, text) => page.getByText(text, { exact: true }).last().click();
const capture = async (page, name) => {
	if (process.env.FIRST_CHAT_SCREENSHOTS)
		await page.screenshot({
			path: `${process.env.FIRST_CHAT_SCREENSHOTS}/${name}.png`,
			animations: "disabled",
		});
};
async function friends(page) {
	return page.evaluate(async () => {
		const { readProfiles } = await import("/src/stateV2/profile/index.ts");
		return (await readProfiles()).filter((p) => p.marketSource);
	});
}
async function check() {
	assert(["127.0.0.1", "localhost"].includes(new URL(root).hostname));
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	const errors = [];
	const requests = [];
	const name = "河岸唱片行";
	const raw = "https://raw.githubusercontent.com/shiaho777/WeChat-AI/main/";
	const id = "riverbank-records";
	const fetches = [];
	let bytes;
	let revision;
	let items = [];
	let corrupt = false;
	async function start() {
		const p = await browser.newPage({
			...devices["iPhone 13"],
			deviceScaleFactor: 1,
			locale: "zh-CN",
		});
		p.setDefaultTimeout(18000);
		p.setDefaultNavigationTimeout(90000);
		p.on("pageerror", (e) => {
			errors.push(e.message);
			console.error(e.message);
		});
		await p.route(
			(url) => url.origin !== root,
			(r) => r.abort(),
		);
		await p.route(`${raw}**`, (r) => {
			const req = r.request();
			fetches.push([req.method(), req.url()]);
			const headers = { "access-control-allow-origin": "*", "Content-Type": "application/json" };
			if (req.url() === `${raw}index.json`)
				return r.fulfill({ headers, json: { version: 1, items } });
			if (req.url() === `${raw}packs/${id}.json?v=${revision}`)
				return r.fulfill({ headers, body: corrupt ? "{}" : bytes });
			return r.abort();
		});
		await p.route("**/market-test-model/chat/completions", async (r) => {
			requests.push(r.request().postDataJSON().messages);
			await r.fulfill({
				json: { choices: [{ message: { content: "那家店周六才开。要一起去吗？" } }] },
			});
		});
		await p.addInitScript(() => {
			localStorage.roleplayApiSettings = JSON.stringify({
				defaultId: "test",
				characterBindings: {},
				configs: [
					{
						id: "test",
						name: "本地测试",
						apiKey: "test-only",
						provider: "custom",
						protocol: "openai",
						model: "stub",
						baseUrl: `${location.origin}/market-test-model`,
					},
				],
			});
		});
		await p.goto(`${root}/wechat/discover/home`);
		await click(p, "角色市场");
		await p.locator(".mk-cover").first().waitFor();
		return p;
	}
	const pages = [];
	try {
		const a = await start();
		pages.push(a);
		await a.evaluate(async () => {
			const { saveContact } = await import("/src/services/contacts.ts");
			const { saveImageToDB } = await import("/src/db/hashAssets.ts");
			const portrait = await (await fetch("/portraits/anime/eren-avatar.webp")).blob();
			const customAvatar = await saveImageToDB(
				new File([portrait], "SECRET.webp", { type: "image/webp" }),
			);
			const roleplay = {
				enabled: true,
				persona: "周末会去淘唱片。",
				greeting: "你也来翻唱片？",
				scenario: "我们一起参加过比赛",
				background: "青山町的摄影师",
				sceneIdentity: {
					owner: "0",
					mode: "self",
					world: "oc:青山町",
					track: 1,
					setting: "周六的河岸有个旧货市场。",
				},
				relationships: { 0: "SECRET" },
			};
			await saveContact(
				{ id: "alice", nickname: "初音", roleplay, avatarInfo: "/portraits/anime/rem-avatar.webp" },
				true,
			);
			await saveContact(
				{
					id: "bob",
					nickname: "阳生",
					avatarInfo: customAvatar,
					roleplay: { ...roleplay, greeting: "到了吗？" },
				},
				true,
				{
					alice: {
						label: "唱片店的老熟人",
						view: "她总能找到好东西",
						other: "他对价格很敏感",
						chat: true,
					},
				},
			);
		});
		await click(a, "贡献");
		await click(a, "初音");
		await click(a, "阳生");
		await a.getByLabel("作品名").fill(name);
		await a.getByLabel("署名").fill("青禾");
		await a.getByLabel("简介").fill("初音和阳生都在找同一张绝版唱片，老板却说早就卖了。");
		await click(a, "预览贡献内容");
		await a.getByText("唱片店的老熟人").waitFor();
		assert.equal(
			await a.getByText("去 GitHub 投稿").getAttribute("href"),
			"https://github.com/shiaho777/WeChat-AI/issues/new?template=submit.md",
		);
		await a.evaluate(() => Object.defineProperty(navigator, "canShare", { value: () => false }));
		const downloading = a.waitForEvent("download");
		await click(a, "导出文件");
		const file = await (await downloading).path();
		bytes = require("node:fs").readFileSync(file);
		const post = JSON.parse(bytes.toString());
		revision = require("node:crypto").createHash("sha256").update(bytes).digest("hex");
		items = [
			{
				id,
				revision,
				title: post.title,
				author: post.author,
				summary: post.summary,
				world: post.world,
				faces: post.members.map((m) => m.name),
				count: 1,
			},
		];
		assert.doesNotMatch(
			JSON.stringify(post),
			/SECRET|alice|bob|test-only|secret|sceneIdentity|greeting|scenario/,
		);
		assert.match(post.members[1].avatar, /^data:image\/jpeg/);
		assert.equal(post.bonds[0].view, "他对价格很敏感");
		fetches.length = 0;
		const b = await start();
		pages.push(b);
		await b.getByText(name).waitFor();
		await capture(b, "market");
		await b.getByRole("searchbox").fill("阳生");
		await click(b, name);
		await b.getByText("唱片店的老熟人").waitFor();
		await capture(b, "world");
		await b.getByText("唱片店的老熟人").scrollIntoViewIfNeeded();
		await capture(b, "ties");
		await click(b, "试聊");
		assert.equal(await b.locator(".mk-line").count(), 0);
		await b.locator(".mk-foot textarea").fill("去看看二手唱片吗？");
		await click(b, "发送");
		await b.getByText("那家店周六才开。要一起去吗？").waitFor();
		assert.equal((await friends(b)).length, 0);
		assert.match(JSON.stringify(requests[0]), /他对价格很敏感/);
		assert.match(requests[0][0].content, /青山町的摄影师/);
		assert.equal(requests[0].filter((m) => m.role === "assistant").length, 0);
		assert.doesNotMatch(JSON.stringify(requests[0]), /她总能找到好东西|SECRET/);
		await capture(b, "trial");
		assert.deepEqual(fetches, [
			["GET", `${raw}index.json`],
			["GET", `${raw}packs/${id}.json?v=${revision}`],
		]);
		await click(b, "添加好友");
		await b.waitForURL("**/wechat/conversation/*");
		await b.locator(".mk").waitFor({ state: "detached" });
		await b.getByText("暂无聊天记录").waitFor();
		assert.equal(await b.getByText("去看看二手唱片吗？").count(), 0);
		const [first] = await friends(b);
		const history = await b.evaluate(async (id) => {
			const { directThread, messagesFor } = await import("/src/db/messageRepository.ts");
			return messagesFor(directThread(id)).toArray();
		}, first.id);
		assert.equal(history.length, 0);
		assert.doesNotMatch(JSON.stringify(history), /去看看二手唱片吗|那家店周六/);
		await b.goto(target);
		await b.getByRole("searchbox").fill(id);
		await click(b, name);
		await b.getByRole("checkbox").check();
		await click(b, "补齐 1 人");
		await b.getByText(/已添加到通讯录/).waitFor();
		const cast = await friends(b);
		assert.equal(cast.length, 2);
		const other = cast.find((p) => p.id !== first.id);
		assert.equal(
			cast.find((p) => p.id === first.id).roleplay.scenePeers[other.id].view,
			"他对价格很敏感",
		);
		assert.equal(other.roleplay.scenePeers[first.id].view, "她总能找到好东西");
		assert.equal(other.roleplay.scenePeers[first.id].chat, true);
		assert.equal(
			await b.evaluate(async () => {
				const { readBonds } = await import("/src/pages/wechat/characters/independentSocial.ts");
				return (await readBonds()).filter((v) => v.enabled).length;
			}),
			1,
		);
		items = [];
		await b.goto(target);
		await b.getByText("河岸唱片行").waitFor({ state: "detached" });
		await b.goto(`${target}?id=${id}`);
		await b.getByText("作品不存在或已下架").waitFor();
		assert.equal((await friends(b)).length, 2);
		await b.goto(target);
		await click(b, "调查兵团");
		await click(b, "全部添加");
		await b.getByText(/已添加到通讯录/).waitFor();
		assert.equal((await friends(b)).length, 5);
		const c = await start();
		pages.push(c);
		corrupt = true;
		items = [
			{
				id,
				revision,
				title: name,
				summary: post.summary,
				author: post.author,
				faces: ["初音", "阳生"],
				count: 1,
			},
		];
		await c.goto(`${target}?id=${id}`);
		await c.getByText(/目录和文件还没同步/).waitFor();
		assert.equal((await friends(c)).length, 0);
		await c.goto(target);
		await click(c, "导入");
		await c.locator(".mk input[type=file]").setInputFiles(file);
		await c.getByText("唱片店的老熟人").waitFor();
		await click(c, "全部添加");
		await c.getByText(/已添加到通讯录/).waitFor();
		const offline = await friends(c);
		assert.equal(offline.length, 2);
		assert.equal(offline[0].roleplay.scenePeers[offline[1].id].chat, false);
		assert.ok(offline[1].avatarInfo);
		assert.deepEqual(errors, []);
		console.log(
			"Search, trial isolation, import, reciprocal ties, delisting, digest mismatch, starters passed",
		);
	} catch (e) {
		for (const [i, page] of pages.entries()) {
			console.log(page.url(), (await page.locator("body").innerText()).slice(-300));
			await capture(page, `failure${i}`);
		}
		throw e;
	} finally {
		await browser.close();
	}
}
check().catch((e) => {
	console.error(e);
	process.exitCode = 1;
});
