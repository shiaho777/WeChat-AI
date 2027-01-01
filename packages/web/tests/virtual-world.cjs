const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";

(async () => {
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	try {
		const context = await browser.newContext(devices["iPhone 13"]);
		await context.route(
			(url) => url.origin !== new URL(root).origin,
			(route) => route.abort(),
		);
		const page = await context.newPage();
		const errors = [];
		const requests = [];
		let content = "早上好，今天还顺利吗？";
		page.setDefaultTimeout(25000);
		page.on("pageerror", (error) => errors.push(error.message));
		await context.route("**/facts-model/chat/completions", async (route) => {
			requests.push(route.request().postDataJSON().messages);
			if (content === "limited")
				return route.fulfill({ status: 429, json: { error: "restricted" } });
			await route.fulfill({
				json: {
					model: "actual",
					usage: { prompt_tokens: 100, completion_tokens: 25 },
					choices: [{ message: { content } }],
				},
			});
		});
		await page.clock.setFixedTime(new Date("2030-06-12T10:00:00"));
		await page.goto(`${root}/src/i18n/locales/zh-CN.json`);
		await page.evaluate(async (base) => {
			const { INIT_MY_PROFILE, INIT_FRIENDS } = await import("/src/faker/wechat/user/consts.ts");
			localStorage.setItem(
				"allProfiles",
				JSON.stringify([
					INIT_MY_PROFILE,
					...INIT_FRIENDS.map((profile) => ({
						...profile,
						roleplay: { enabled: true, persona: "爱和朋友吃夜宵。" },
					})),
				]),
			);
			localStorage.setItem(
				"roleplayApiSettings",
				JSON.stringify({
					defaultId: "facts",
					characterBindings: {},
					configs: [
						{
							id: "facts",
							name: "facts",
							model: "test",
							provider: "custom",
							protocol: "openai",
							apiKey: "test",
							baseUrl: `${base}/facts-model`,
						},
					],
				}),
			);
		}, root);
		const url = `${root}/wechat/my/settings/worlds`;
		const button = (name) => page.getByRole("button", { name, exact: true });
		const go = async (path = url) => {
			await page.goto(path);
			await page.locator("#screen").waitFor();
		};
		const waitText = (text) => page.getByText(text, { exact: true }).last().waitFor();
		const until = async (fn) => {
			for (let n = 0; n < 90; n++) {
				if (await page.evaluate(fn)) return;
				await new Promise((resolve) => setTimeout(resolve, 150));
			}
			throw new Error(JSON.stringify([errors, await page.locator("body").innerText()]));
		};
		await go();
		await button("关系图谱").click();
		const graph = page.locator('svg[viewBox="0 0 100 100"]');
		assert((await graph.boundingBox()).height > 250);
		await button("以此人为中心").click();
		await page.getByLabel("中心人物").selectOption("0");
		await button("时间").click();
		await page.getByLabel("时间流速").selectOption("0");
		await button("+24 h").click();
		await button("应用").click();
		await waitText("已保存");
		await page.clock.setFixedTime(new Date("2030-06-12T10:10:00"));
		await page.getByText(/初始世界 · 暂停时间/).waitFor();
		await waitText("10:00:00");
		await page.getByText(/2030年6月13日/).waitFor();
		await button("跟随系统时间").click();
		await page.getByText(/初始世界 · 1×/).waitFor();
		await button("通话").click();
		await page.getByLabel("模拟来电时间").fill("2030-06-12T10:11");
		await button("预约来电").click();
		await page.getByText(/来电 · 已预约/).waitFor();
		await page.clock.setFixedTime(new Date("2030-06-12T10:12:00"));
		await button("拒绝").click();
		await page.getByText(/来电 · 已拒绝/).waitFor();
		assert.equal(requests.length, 0);
		await page.evaluate(() => {
			window.SpeechRecognition = class {
				start() {
					setTimeout(() => this.onresult({ results: [[{ transcript: "语音输入测试" }]] }), 10);
				}
				stop() {
					this.onend?.();
				}
				abort() {}
			};
		});
		await button("语音通话").click();
		await waitText(content);
		content = "下午见，带上水。";
		await page.getByLabel("输入通话内容").fill("我们下午见");
		await button("发送").click();
		await waitText(content);
		assert.match(JSON.stringify(requests.at(-1)), /语音通话.*我们下午见/);
		content = "听见你的声音啦。";
		await button("说话").click();
		await waitText(content);
		assert.match(JSON.stringify(requests.at(-1)), /语音输入测试/);
		await button("挂断").click();
		await page.getByText(/呼出 · 已结束/).waitFor();
		await page.locator("summary").filter({ hasText: "通话字幕" }).click();
		await page.locator("details[open]").getByText(content).waitFor();
		await page.getByLabel("模拟来电时间").fill("2030-06-12T10:14");
		await button("预约来电").click();
		await page.getByText(/来电 · 已预约/).waitFor();
		await page.clock.setFixedTime(new Date("2030-06-12T10:14:00"));
		content = "电话接通啦。";
		await button("接听").click();
		await page.getByRole("dialog").getByText(content).waitFor();
		await button("挂断").click();
		await page.getByText(/来电 · 已结束/).waitFor();
		await page.evaluate(async () => {
			const { sendDirectMessages } = await import("/src/services/chat.ts");
			const { plainChatContent } = await import("/src/services/chatStickers.ts");
			const { scheduleMessage } = await import("/src/services/privateFollowUp.ts");
			await sendDirectMessages(
				"1",
				["聊天切点", "只在原档的未来消息"].map((text, i) => ({
					id: `point${i}`,
					content: plainChatContent(text),
					emojiPreview: "",
				})),
			);
			await scheduleMessage("1", "point1", Date.now() + 3600000, "once");
			if (
				!(await (
					await import("/src/services/chatCards.ts")
				).sendChatPayment("1", "transfer", "8.00", "分支测试", "pending-fork"))
			)
				throw new Error("Payment not saved");
		});
		await go(`${root}/wechat/conversation/1`);
		await page.locator('[data-conversation-id="point0"]').click({ button: "right" });
		await button("从此处分支").click();
		await page.getByLabel("存档名称").fill("另一条路线");
		await Promise.all([
			page.waitForEvent("framenavigated", (frame) => frame === page.mainFrame()),
			button("确定").click(),
		]);
		await waitText("聊天切点");
		assert.equal(await page.getByText("只在原档的未来消息", { exact: true }).count(), 0);
		assert.deepEqual(
			await page.evaluate(async () => {
				const { appDB } = await import("/src/db/appDatabase.ts");
				const { privateFollowUps } = await import("/src/services/privateFollowUp.ts");
				return [
					appDB.name.startsWith("SmallIPhoneDB-world-"),
					(await privateFollowUps()).length,
					(await appDB.state.get("wallet")).value.balance,
				];
			}),
			[true, 0, "520.00"],
		);
		await go(`${url}?tab=saves`);
		const slot = page.locator("section").filter({ hasText: "初始世界" });
		await slot.getByRole("button", { name: "切换" }).click();
		await button("存档").waitFor();
		await until(async () => localStorage.getItem("smallIPhone.currentWorld") === "home");
		await go(`${root}/wechat/conversation/1`);
		await waitText("只在原档的未来消息");
		assert.equal(
			await page.evaluate(
				async () =>
					(await (await import("/src/db/appDatabase.ts")).appDB.state.get("wallet")).value.balance,
			),
			"512.00",
		);
		await page.evaluate(async () => {
			const { appDB } = await import("/src/db/appDatabase.ts");
			await appDB.meta.put({
				key: "worldLastSeen",
				value: { at: Date.now() - 7200000, real: Date.now() - 7200000 },
			});
			localStorage.setItem(
				"agentAutomationSettings",
				JSON.stringify({
					paused: false,
					quiet: { enabled: false },
					dailyLimit: 6,
					characters: {
						2: {
							moment: {
								enabled: true,
								scheduleId: "missed",
								minutes: 1440,
								initialAt: Date.now() - 3600000,
							},
						},
					},
				}),
			);
		});
		content = "出发之前先喝杯咖啡。";
		await go();
		await until(async () =>
			(await (await import("/src/services/away.ts")).readAway())?.attempts.some(
				(a) => a.kind === "moment" && a.result === "published",
			),
		);
		await page.getByText(/补发尝试 1/).waitFor();
		assert(
			await page.evaluate(async () => {
				const b = await import("/src/db/backup.ts");
				const data = await b.exportApplicationData();
				await b.prepareRecovery(JSON.parse(JSON.stringify(data)));
				return (
					data.tables.state.some((row) => row.key === "virtualCalls") &&
					JSON.stringify(data).indexOf("apiKey") < 0
				);
			}),
		);
		await button("存档").click();
		await page.getByLabel("存档名称").fill("全新旅程");
		await button("全新世界").click();
		await page.getByText(/全新旅程.*使用中/).waitFor();
		assert.equal(
			await page.evaluate(
				async () =>
					(await (await import("/src/services/virtualCalls.ts")).readCalls()).records.length,
			),
			0,
		);
		const fork = page.locator("section").filter({ hasText: "另一条路线" });
		await fork.getByRole("button", { name: "删除", exact: true }).click();
		await button("永久删除").click();
		await fork.waitFor({ state: "hidden" });
		assert.deepEqual(errors, []);
		console.log(
			"World clock, local saves, isolated branches, social graph, offline catch-up, scheduled calls, live turns, history and backup passed",
		);
	} finally {
		await browser.close();
	}
})().catch((e) => {
	console.error(e);
	process.exitCode = 1;
});
