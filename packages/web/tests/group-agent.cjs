const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

async function verifyGroupAgent(page) {
	const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";
	const context = page.context();
	const start = new Date(2026, 10, 24, 14, 0, 0);
	const old = "周六下午三点在东门集合，我已经约好包间。";
	const changed = `重新确认一下，改到周一下午四点在南门碰头。${"纪念".repeat(198)}`;
	const follow = "明天下午四点南门见，有人会早到吗？";
	const textOfQuote = "这条在改期以前发的吗？";
	const quoteReply = "对，那是原来的安排。后来我们已经改到南门了。";
	const cancel = "周一的活动取消了，不用去南门。";
	const check = (condition, message) => {
		if (!condition) throw new Error(message);
	};
	const requests = [];
	const failures = [];
	page.on("pageerror", (error) => failures.push(error.message));
	page.setDefaultTimeout(12000);
	await context.route(
		(url) => url.origin !== new URL(root).origin,
		(route) => route.abort(),
	);
	await context.route("**/agenda-model/chat/completions", async (route) => {
		const config = route.request().postDataJSON();
		const system = config.messages[0].content;
		const body = JSON.parse(config.messages[1].content);
		const kind = system.includes("群聊事件记录员") ? "memory" : "turn";
		requests.push({ kind, body });
		let result = { action: "pass" };
		if (kind === "memory") {
			const fresh = body.events.filter((event) => event.seq >= body.newFrom);
			const first = fresh.find((event) => event.text === old);
			const update = fresh.find((event) => event.text === changed);
			const ending = fresh.find((event) => event.text === cancel);
			const existing = body.memories.find((item) => item.topic === "周末见面");
			result = { events: [] };
			if (first)
				result.events = [
					{
						topic: "周末见面",
						detail: "2026-11-28 下午三点在东门集合。",
						status: "active",
						scheduledFor: "2026-11-28",
						evidence: [{ seq: first.seq, quote: "周六下午三点在东门集合" }],
					},
				];
			if (update && existing)
				result.events = [
					{
						topic: "周末见面",
						detail: "2026-11-30 下午四点在南门碰头。",
						status: "active",
						scheduledFor: "2026-11-30",
						updatesId: existing.id,
						evidence: [{ seq: update.seq, quote: "改到周一下午四点在南门碰头" }],
					},
				];
			if (ending && existing)
				result.events = [
					{
						topic: "周末见面",
						detail: "周一的活动已取消。",
						status: "cancelled",
						updatesId: existing.id,
						evidence: [{ seq: ending.seq, quote: "周一的活动取消了" }],
					},
				];
		} else if (body.history.length === 0) {
			result = { action: "speak", text: old };
		} else if (body.anchor === 1 && body.history.length === 1) {
			result = { action: "speak", text: "行，我会带伞。" };
		} else if (body.anchor === 2 && body.history.length === 2) {
			result = { action: "speak", text: "我地铁过去，到了叫你们。" };
		} else if (
			body.history.at(-1)?.text === textOfQuote &&
			body.quoted?.text === old &&
			body.speaker === "阿宁"
		) {
			result = { action: "speak", text: quoteReply };
		} else if (body.followUp?.scheduledFor === "2026-11-30" && body.followUp?.revision === 2) {
			result = { action: "speak", text: follow };
		}
		await route
			.fulfill({
				json: {
					choices: [{ message: { content: JSON.stringify(result) } }],
					usage: { prompt_tokens: 111, completion_tokens: 35 },
				},
			})
			.catch(() => {});
	});
	await page.setViewportSize({ width: 393, height: 852 });
	await page.clock.install({ time: start });
	await page.goto(`${root}/src/i18n/locales/zh-CN.json`);
	await page.evaluate(async (root) => {
		const { INIT_MY_PROFILE, INIT_FRIENDS } = await import("/src/faker/wechat/user/consts.ts");
		const names = ["阿宁", "程远", "小乔"];
		localStorage.setItem(
			"allProfiles",
			JSON.stringify([
				INIT_MY_PROFILE,
				...INIT_FRIENDS.map((profile, i) =>
					i > 2
						? profile
						: {
								...profile,
								nickname: names[i],
								remark: undefined,
								avatarInfo: "",
								roleplay: { enabled: true, persona: `${names[i]}说话自然，像朋友。` },
							},
				),
			]),
		);
		localStorage.setItem(
			"agentAutomationSettings",
			JSON.stringify({
				paused: false,
				quiet: { enabled: true, start: "13:00", end: "17:00" },
				dailyLimit: 12,
				characters: {},
			}),
		);
		localStorage.setItem(
			"roleplayApiSettings",
			JSON.stringify({
				defaultId: "mock",
				characterBindings: {},
				configs: [
					{
						id: "mock",
						name: "mock",
						apiKey: "fake-key",
						provider: "custom",
						protocol: "openai",
						model: "mock",
						baseUrl: `${root}/agenda-model`,
					},
				],
			}),
		);
	}, root);
	await page.goto(`${root}/wechat?lng=zh-CN`);
	await page.getByText("通讯录", { exact: true }).first().waitFor();
	const id = await page.evaluate(async () => {
		const { createGroupRoom } = await import("/src/pages/wechat/group/groupState.ts");
		const room = await createGroupRoom("园游小队", ["1", "2", "3"], true);
		return room.id;
	});
	const chat = `${root}/wechat/groups/${id}`;
	const agenda = `${chat}/agenda`;
	await page.goto(chat);
	const tabs = [page];
	const tick = async (period = 3000) => {
		await Promise.all(tabs.map((tab) => tab.clock.runFor(period)));
		await new Promise((resolve) => setTimeout(resolve, 100));
	};
	const advance = async (test, label, count = 30, period = 3000) => {
		for (let i = 0; i < count; i++) {
			const result = await test();
			if (result) return result;
			await tick(period);
		}
		throw new Error(
			`Clock timed out: ${label}; latest requests ${JSON.stringify(
				requests.slice(-8).map((x) => [x.kind, x.body.anchor, x.body.followUp?.scheduledFor]),
			)}`,
		);
	};
	const state = () =>
		page.evaluate(async (id) => {
			const s = await import("/src/pages/wechat/group/groupState.ts");
			const [room, events, memories, traces] = await Promise.all([
				s.readGroupRoom(id),
				s.readGroupEvents(id).toArray(),
				s.readGroupMemories(id),
				s.readRecentGroupTraces(100, 0, Number.MAX_SAFE_INTEGER, () => true),
			]);
			return { room, events, memories, traces: traces.filter((t) => t.roomId === id) };
		}, id);
	const first = await advance(async () => {
		const s = await state();
		return (
			s.events.length === 3 && s.memories.length === 1 && s.room.index.through === s.room.head && s
		);
	}, "three autonomous actors and initial plan");
	check(
		first.events.map((e) => e.actorName).join() === "阿宁,程远,小乔",
		"automatic actor rotation",
	);
	const send = async (text) => {
		const input = page.getByRole("textbox", { name: "发消息" });
		if (!(await input.isVisible()))
			await page.getByRole("button", { name: "可按住 转文字" }).click();
		await input.fill(text);
		await page.getByRole("button", { name: "发送", exact: true }).click();
		await page.getByText(text, { exact: true }).waitFor();
	};
	await send(changed);
	const updated = await advance(async () => {
		const s = await state();
		return s.memories[0]?.revision === 2 && s;
	}, "corrected date");
	check(updated.memories[0].scheduledFor === "2026-11-30", "stale canonical date");
	await page.getByRole("link", { name: /群约定/ }).click();
	await page.goto(`${root}/wechat/my/agenda`);
	await page.getByLabel("筛选日期").fill("2026-11-28");
	await page.getByText("2026-11-30", { exact: true }).waitFor({ state: "hidden" });
	await page.getByLabel("筛选日期").fill("2026-11-30");
	await page.getByText("2026-11-30", { exact: true }).waitFor();
	await page.goto(agenda);
	await page.getByText("2026-11-30", { exact: true }).waitFor();
	check(
		(await page.getByText("2026-11-28", { exact: true }).count()) === 0,
		"old plan still on agenda",
	);
	check(
		(await page.getByRole("switch", { name: "角色跟进约定" }).getAttribute("aria-checked")) ===
			"true",
		"default automation missing",
	);
	await page.getByRole("link", { name: "查看原消息", exact: true }).click();
	await page.waitForURL(`${chat}?message=4`);
	await page.getByText("正在查看历史消息", { exact: true }).waitFor();
	await page.locator("#group-message-4").getByText(changed, { exact: true }).waitFor();
	await page.getByRole("button", { name: "回到最新消息", exact: true }).click();
	await page.waitForURL(chat);
	await page.evaluate(async (id) => {
		const { sendGroupMessage } = await import("/src/pages/wechat/group/groupState.ts");
		for (let i = 0; i < 54; i++)
			await sendGroupMessage(id, "我", `无关的日常话题 ${i}`, `fixture-noise-${i}`);
	}, id);
	await advance(
		async () => {
			const s = await state();
			return s.room.index.through === s.room.head && s.room.plan.kind === "opening";
		},
		"index after older message moved out of history",
		25,
		12000,
	);
	check(
		(await page.locator("#group-message-1").count()) === 0,
		"initial message remains in visible window",
	);
	await page.getByRole("button", { name: "查看更早消息" }).click();
	await page
		.locator("#group-message-1")
		.getByRole("button", { name: "引用 阿宁 的消息" })
		.press("Enter");
	await page.getByRole("button", { name: "取消引用" }).waitFor();
	await send(textOfQuote);
	const quoted = await advance(async () => {
		const s = await state();
		return s.events.some((e) => e.text === quoteReply) && s;
	}, "old quote passed to original author");
	check(
		quoted.events.find((e) => e.text === textOfQuote).replyTo === 1,
		"quote reference was not stored",
	);
	const quoteRequest = requests.find((x) => x.body.quoted?.seq === 1);
	const cited = quoteRequest?.body.history.at(-1);
	check(
		cited.replyingTo.speaker === "阿宁" &&
			cited.replyingTo.member === quoteRequest.body.yourMember &&
			cited.member !== cited.replyingTo.member,
		"quote attribution lost",
	);
	check(
		quoteRequest?.body.speaker === "阿宁" && quoteRequest.body.history.every((e) => e.seq !== 1),
		"quote context did not target the right role",
	);
	await page.getByRole("link", { name: /阿宁 · 周六下午三点/ }).click();
	await page.waitForURL(`${chat}?message=1`);
	await page.locator("#group-message-1").getByText(old, { exact: true }).waitFor();
	await page.getByRole("button", { name: "回到最新消息", exact: true }).click();
	await advance(async () => {
		const s = await state();
		return s.room.index.through === s.room.head && s.room.plan.kind === "opening";
	}, "index after quote");
	const twin = await context.newPage();
	await twin.clock.install({ time: new Date(await page.evaluate(() => Date.now())) });
	tabs.push(twin);
	await twin.goto(`${root}/wechat/my`);
	const focus = new Date(2026, 10, 29, 14, 0, 0);
	await Promise.all([page.clock.setSystemTime(focus), twin.clock.setSystemTime(focus)]);
	const reminded = await advance(async () => {
		const s = await state();
		return s.events.some((e) => e.text === follow) && s;
	}, "next day agreement follow-up");
	check(
		requests.filter((x) => x.body.followUp?.id).length === 1,
		"duplicated a follow-up across pages",
	);
	const followUp = requests.find(({ body }) => body.followUp?.id).body.followUp;
	check(
		followUp.originals[0].text === changed && !("detail" in followUp),
		"follow-up original was rewritten",
	);
	check(
		reminded.traces.some(
			(t) =>
				t.followUp?.revision === 2 &&
				t.memoryRevisions.some((m) => m.revision === 2) &&
				t.result === "published",
		),
		"memory revision wasn't recorded for follow-up",
	);
	await page.goto(agenda);
	await page.getByRole("link", { name: "查看跟进消息" }).click();
	await page.getByText(follow, { exact: true }).waitFor();
	await page.reload();
	await Promise.all([
		page.clock.setSystemTime(new Date(2026, 10, 30, 14, 0, 0)),
		twin.clock.setSystemTime(new Date(2026, 10, 30, 14, 0, 0)),
	]);
	await tick(22000);
	check(
		requests.filter((x) => x.body.followUp?.id).length === 1,
		"same event date received another follow-up",
	);
	await page.getByRole("button", { name: "回到最新消息" }).click();
	await send(cancel);
	await advance(async () => (await state()).memories[0]?.status === "cancelled", "cancellation");
	await page.goto(agenda);
	await page.getByText("已取消", { exact: true }).waitFor();
	check(
		(await page.getByText("2026-11-30", { exact: true }).count()) === 1,
		"cancelled occurrence lost its date",
	);
	await page.getByRole("switch", { name: "角色跟进约定" }).click();
	await page.getByRole("switch", { name: "角色跟进约定", checked: false }).waitFor();
	await page.reload();
	await page.getByRole("switch", { name: "角色跟进约定", checked: false }).waitFor();
	await page.setViewportSize({ width: 320, height: 620 });
	check(
		await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
		"agenda overflow on mobile",
	);
	check(!failures.length, failures.join("\n"));
	await twin.close();
	return {
		actors: first.events.map((e) => e.actorName),
		newRevision: 2,
		quotedOutsideRecent: true,
		remindersAcrossTabs: 1,
		cancelledStillVisible: true,
		togglePersisted: true,
	};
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
		const result = await verifyGroupAgent(await context.newPage());
		console.log("Group Agent regression passed", result);
	} finally {
		await browser.close();
	}
})().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
