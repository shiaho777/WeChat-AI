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
		let content = "[[SKIP]]";
		page.setDefaultTimeout(12000);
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
			localStorage.setItem(
				"agentAutomationSettings",
				JSON.stringify({ paused: true, quiet: { enabled: false }, dailyLimit: 12, characters: {} }),
			);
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
		const url = `${root}/wechat/my/settings/agents/continuity`;
		const button = (name) => page.getByRole("button", { name, exact: true });
		await page.goto(url);
		await page.getByLabel("当前位置").fill("湖畔办公室");
		await page.getByLabel("今天发生的事").fill("项目延期");
		await button("保存").click();
		await page.getByText("生活时间线").waitFor();
		const results = await page.evaluate(async () => {
			const { sendDirectMessages } = await import("/src/services/chat.ts");
			const { plainChatContent } = await import("/src/services/chatStickers.ts");
			const mem = await import("/src/stateV2/contactMemory.ts");
			const { reviseMemory } = await import("/src/stateV2/memoryLayers.ts");
			const plan = await import("/src/services/privateFollowUp.ts");
			const { lifeToday, readLife } = await import("/src/services/characterLife.ts");
			const { eventFor } = await import("/src/pages/wechat/characters/eventTriggers.ts");
			const send = (id, text) =>
				sendDirectMessages("1", [{ id, content: plainChatContent(text), emojiPreview: "" }]);
			const recall = (q) =>
				mem.recallContactMemory("1", { kind: "private" }, q, { source: "direct" });
			const edit = (id, correction, mergedInto, expires) =>
				reviseMemory(
					"1",
					`direct:${id}`,
					{ correction, layer: "preference", importance: 1, mergedInto, expires },
					0,
				);
			await send("home", "我目前住在上海。");
			const past = await recall("住在哪里");
			await send("move", "我搬到杭州了。");
			const home = await recall("住在哪里");
			await send("food", "我不喜欢吃香菜。");
			const food = await recall("今天点外卖有什么需要注意的吗？");
			await edit("food", "不吃花生。");
			await send("salt", "少放点盐。");
			await edit("salt", "", "direct:food");
			await send("old", "喜欢吃薄荷");
			await edit("old", "不吃薄荷", undefined, Date.now() - 1000);
			const updated = await recall("点外卖");
			const shared = await mem.recallContactMemory("1", { kind: "moments" }, "花生");
			await send("remind", "提醒我买菜和买书");
			const time = plan.localTime(Date.now() + 60000);
			const decision = plan.followUpDecision(
				`好。[约聊:${time}|买菜|daily][约聊:${plan.localTime(Date.now() + 7200000)}|买书]和你一起。`,
				{ id: "remind", text: "提醒我买菜和买书" },
				"1",
				true,
			);
			await plan.changeFollowUp("1", decision.change);
			const items = await plan.privateFollowUps();
			const cancel = plan.finishPlan(items[1], "cancelled");
			const first = await plan.changeFollowUp("1", cancel);
			const second = await plan.changeFollowUp("1", cancel);
			const current = (await readLife("1")).current;
			const trigger = await eventFor("1", "initiative", 0, Date.now());
			await send("birth", "我的生日是6月13日");
			await send("exam", "我明天有考试。");
			const birthday = await eventFor("1", "initiative", Date.now(), Date.now() + 86400000);
			const exam = await eventFor(
				"1",
				"initiative",
				Date.now() + 86400000,
				Date.now() + 86400000 + 9 * 3600000,
			);
			const tomorrow = lifeToday({ ...current, tomorrow: "开会" }, Date.now() + 86400000);
			localStorage.setItem(
				"agentAutomationSettings",
				JSON.stringify({
					paused: false,
					quiet: { enabled: false },
					dailyLimit: 12,
					characters: {
						1: {
							responsive: false,
							initiative: {
								enabled: true,
								scheduleId: "plan",
								minutes: 1440,
								initialAt: Date.now() + 86400000,
							},
						},
					},
				}),
			);
			return {
				home: JSON.stringify(home.memories),
				stale: await mem.contactRecallIsCurrent(past.recall),
				food: food.recall.refs[0]?.ref.reason,
				changed: await mem.contactRecallIsCurrent(food.recall),
				merged: JSON.stringify(updated.memories),
				current: await mem.contactRecallIsCurrent(updated.recall),
				shared: JSON.stringify(shared.memories),
				plans: [items.length, first, second, decision.text],
				life: [current.location, tomorrow.goal, trigger?.kind, birthday?.kind, exam?.kind],
			};
		});
		assert.match(results.home, /杭州/);
		assert.doesNotMatch(results.home, /上海/);
		assert.equal(results.stale, false);
		assert.equal(results.food, "related");
		assert.equal(results.changed, false);
		assert.match(results.merged, /花生.*少放点盐/);
		assert.doesNotMatch(results.merged, /香菜|薄荷/);
		assert(results.current);
		assert.doesNotMatch(results.shared, /花生/);
		assert.deepEqual(results.plans, [2, true, false, "好。和你一起。"]);
		assert.deepEqual(results.life, ["湖畔办公室", "开会", "lifeChange", "birthday", "exam"]);
		const advance = async (time) => {
			await page.clock.setFixedTime(new Date(`2030-06-12T${time}:00`));
			await page.reload();
		};
		const until = async (fn, arg) => {
			for (let i = 0; i < 100; i++) {
				if (await page.evaluate(fn, arg)) return;
				await new Promise((resolve) => setTimeout(resolve, 100));
			}
			throw new Error(
				JSON.stringify([
					errors,
					requests.length,
					await page.evaluate(async () => {
						const { appDB } = await import("/src/db/appDatabase.ts");
						return [
							(await appDB.state.get("agentAutomationRuntime"))?.value,
							await appDB.runs.toArray(),
							localStorage.agentAutomationSettings,
							document.body.innerText.slice(0, 400),
						];
					}),
				]),
			);
		};
		const activity = async (result) =>
			until(async (result) => {
				const { appDB } = await import("/src/db/appDatabase.ts");
				return (
					(await appDB.state.get("agentAutomationRuntime"))?.value.activity?.[0]?.result === result
				);
			}, result);
		await advance("10:02");
		await activity("skipped");
		assert.match(JSON.stringify(requests.at(-1)), /湖畔办公室/);
		assert.doesNotMatch(JSON.stringify(requests.at(-1)), /上海|香菜|薄荷/);
		assert(
			await page.evaluate(
				async () =>
					!!(await (await import("/src/services/privateFollowUp.ts")).readPrivateFollowUp("1"))
						?.notBefore,
			),
		);
		content = "出门记得带菜篮子。";
		await advance("10:18");
		await activity("published");
		assert.deepEqual(
			await page.evaluate(async () => {
				const plans = await (await import("/src/services/privateFollowUp.ts")).allFollowUps();
				return [plans.length, plans[0].repeat, new Date(plans[0].at).getDate(), plans[1].state];
			}),
			[3, "daily", 13, "completed"],
		);
		await button("模型用量").click();
		await page.getByLabel("输入", { exact: true }).fill("10");
		await page.getByLabel("输出", { exact: true }).fill("20");
		await button("保存").click();
		await page.getByText(/¥0.003000/).waitFor();
		await page.getByText("custom / actual", { exact: true }).last().waitFor();
		await page.evaluate(async () => {
			const { createGroupRoom } = await import("/src/pages/wechat/group/groupState.ts");
			const { appDB } = await import("/src/db/appDatabase.ts");
			const room = await createGroupRoom("远足组", ["1", "3"], true);
			await appDB.rooms.update(room.id, { "plan.at": Date.now() + 86400000 });
		});
		await button("角色社交").click();
		await page.getByLabel("两人的关系与共同经历").fill("登山伙伴");
		await page.getByLabel("允许两人主动私聊").check();
		await page.getByLabel(/允许使用可管理/).check();
		await button("添加关系").click();
		await button("解除关系").waitFor();
		content = JSON.stringify({ action: "speak", text: "周末一起去爬山吗？", invite: 1 });
		await advance("10:21");
		await until(
			async () =>
				(await (await import("/src/pages/wechat/characters/independentSocial.ts")).readBonds())[0]
					?.turns === 1,
		);
		const peer = JSON.stringify(requests.at(-1));
		assert.match(peer, /登山伙伴/);
		assert.match(peer, /远足组/);
		await button("角色社交").click();
		await button("确认邀请").click();
		await button("确认邀请").waitFor({ state: "hidden" });
		assert(
			await page.evaluate(async () =>
				(await (await import("/src/pages/wechat/group/groupState.ts")).readGroupRooms())
					.find((r) => r.name === "远足组")
					.memberIds.includes("2"),
			),
		);
		assert.doesNotMatch(peer, /办公室|项目延期|杭州|买菜|花生/);
		await page.goto(`${root}/wechat/conversation/1`);
		await page
			.locator("[data-conversation-id]")
			.filter({ hasText: "我明天有考试" })
			.last()
			.click({ button: "right" });
		const modal = page.getByRole("dialog");
		await modal.getByRole("button", { name: "添加约定" }).click();
		await modal.getByLabel("重复").selectOption("weekly");
		await modal.getByRole("button", { name: "确定", exact: true }).click();
		await modal.waitFor({ state: "hidden" });
		await page.goto(`${root}/wechat/my/settings/agents`);
		await page.getByText(/每周 · 待跟进/).waitFor();
		await page.getByRole("link", { name: "我明天有考试。", exact: true }).waitFor();
		const memory = await page.evaluate(async () =>
			(await import("/src/router/paths.ts")).contactMemoryPath("1"),
		);
		await page.goto(root + memory);
		const article = page.locator("article").filter({ hasText: "我不喜欢吃香菜。" });
		await article.getByRole("button", { name: /纠正记忆/ }).click();
		await article.getByLabel("纠正记忆").fill("点餐不要花生和坚果。");
		await article.getByRole("button", { name: "保存", exact: true }).click();
		await article.getByText("点餐不要花生和坚果。", { exact: true }).waitFor();
		content = "limited";
		const failure = await page.evaluate(async () => {
			const { executeAgentRequest } = await import("/src/services/agentRequest.ts");
			const { readLedger } = await import("/src/services/agentUsage.ts");
			const model = JSON.parse(localStorage.roleplayApiSettings).configs[0];
			await executeAgentRequest(
				model,
				{ name: "小林", messages: [{ role: "user", content: "不应出现在日志中的文本" }] },
				new AbortController().signal,
				{ actorId: "1" },
			).catch(() => {});
			const ledger = await readLedger();
			return [
				ledger.recent[0].reason,
				ledger.entries[0].missing,
				JSON.stringify(ledger).includes("不应出现在日志中的文本"),
			];
		});
		assert.deepEqual(failure, ["rateLimited", 1, false]);
		await page.evaluate(async () => {
			const { exportApplicationData, prepareRecovery } = await import("/src/db/backup.ts");
			const backup = await exportApplicationData();
			await prepareRecovery(JSON.parse(JSON.stringify(backup)));
			const invalid = structuredClone(backup);
			invalid.tables.state.find((r) => r.key === "peerBonds").value[0].members = ["1", "1"];
			if (
				await prepareRecovery(invalid).then(
					() => true,
					() => false,
				)
			)
				throw new Error("Invalid bond accepted");
			sessionStorage.setItem("smallIPhone.activeAccount", "2");
		});
		await page.goto(`${root}/wechat/conversation/1`);
		await page.getByText("周末一起去爬山吗？", { exact: true }).waitFor();
		assert.deepEqual(
			await page.evaluate(async () => [
				(await (await import("/src/services/agentUsage.ts")).readLedger()).entries.length,
				(await (await import("/src/services/privateFollowUp.ts")).allFollowUps()).length,
				(await (await import("/src/pages/wechat/characters/independentSocial.ts")).readBonds())
					.length,
			]),
			[0, 0, 0],
		);
		assert.deepEqual(errors, []);
		console.log(
			"Layered recall, changes, merged originals, private plans, retries, life, usage, peer conversations and backup passed",
		);
	} finally {
		await browser.close();
	}
})().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
