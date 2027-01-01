const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";

async function check(continuation = false) {
	const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL });
	try {
		const page = await browser.newPage({
			...devices["iPhone 13"],
			locale: "zh-CN",
			deviceScaleFactor: 1,
		});
		page.setDefaultTimeout(11000);
		const errors = [];
		const calls = [];
		page.on("pageerror", (e) => errors.push(e.message));
		const clock = (time, day = 12) => page.clock.setFixedTime(new Date(`2030-06-${day}T${time}`));
		const wake = () => page.evaluate(() => window.dispatchEvent(new Event("world-present")));
		const until = async (fn, arg) => {
			const end = Date.now() + 11000;
			while (!(await page.evaluate(fn, arg))) {
				if (Date.now() > end)
					throw Error(
						JSON.stringify(
							await page.evaluate(
								async () =>
									await (
										await import("/src/pages/wechat/characters/agentAutomation.ts")
									).localRuntime(),
							),
						),
					);
				await new Promise((resolve) => setTimeout(resolve, 60));
			}
		};
		const done = async (count) => {
			await until(async (n) => {
				const { localRuntime } = await import("/src/pages/wechat/characters/agentAutomation.ts");
				const { appDB } = await import("/src/db/appDatabase.ts");
				return (
					!(await appDB.leases.get("agent-runner")) && (await localRuntime()).activity.length >= n
				);
			}, count);
		};
		const history = (id) =>
			page.evaluate(async (id) => {
				const { readDirectTail } = await import("/src/stateV2/conversation/core.ts");
				return (await readDirectTail(id, 10)).map((m) => [
					m.role,
					m.textContent?.[0]?.children[0].text,
				]);
			}, id);
		await page.addInitScript(() => {
			localStorage.roleplayApiSettings = JSON.stringify({
				defaultId: "test",
				characterBindings: {},
				configs: [
					{
						id: "test",
						name: "本地测试",
						provider: "custom",
						model: "stub",
						protocol: "openai",
						apiKey: "test-only",
						baseUrl: `${location.origin}/opening-test`,
					},
				],
			});
		});
		const decisions = [];
		const events = [];
		const sequence = [];
		let choose = "wait";
		await page.route("**/opening-test/chat/completions", async (route) => {
			const messages = route.request().postDataJSON().messages;
			calls.push(messages);
			let event;
			try {
				event = JSON.parse(messages.at(-1).content);
			} catch {}
			let content;
			if (event?.可选行动) {
				events.push(event);
				decisions.push(event.可选行动);
				const step = sequence.shift();
				if (step) choose = step.action;
				const target = event.可选行动.find((o) => o.action === choose)?.target;
				content = JSON.stringify({
					action: choose,
					reconsiderInMinutes: step?.minutes,
					target,
					text: choose === "send" ? "你还留着那本书吗？" : "不能公开的草稿",
				});
			} else if (choose === "peer" || choose === "group") {
				content = JSON.stringify(
					event?.speaker && event.speaker !== "初夏"
						? { action: "pass" }
						: {
								action: "speak",
								text: choose === "group" ? "这周有谁想出去骑车？" : "上次的车铃还在吗？",
							},
				);
			} else
				content =
					choose === "comment"
						? "我也想去看看。"
						: choose === "moment"
							? "刚把车修好了。"
							: "[[SKIP]]";
			await route.fulfill({ json: { choices: [{ message: { content } }] } });
		});
		await clock("09:00:00");
		await page.goto(`${root}/wechat`);
		await page.getByRole("button", { name: "添加第一位好友", exact: true }).waitFor();
		await page.evaluate(async () => {
			const { saveContact } = await import("/src/services/contacts.ts");
			const { agentAutomationSettingsAtom, changeAgentChannel } = await import(
				"/src/pages/wechat/characters/agentAutomation.ts"
			);
			const { mainStore } = await import("/src/stateV2/store.ts");
			await saveContact(
				{
					id: "friend",
					nickname: "初夏",
					startChat: true,
					roleplay: { enabled: true, persona: "喜欢摄影，偶尔骑行", replyMode: "pause" },
				},
				true,
			);
			let settings = { ...mainStore.get(agentAutomationSettingsAtom), dailyLimit: 40 };
			for (const action of ["initiative", "moment", "comment"]) {
				settings = changeAgentChannel(settings, "friend", action, { enabled: true, minutes: 15 });
			}
			mainStore.set(agentAutomationSettingsAtom, settings);
		});
		await clock("09:00:04");
		await wake();
		await done(1);
		const post = (id, message, audience) =>
			page.evaluate(
				async ({ id, message, audience }) => {
					const { publishMoment } = await import("/src/services/moments.ts");
					const { plainChatContent } = await import("/src/services/chatStickers.ts");
					if (
						!(await publishMoment({
							id,
							userId: "0",
							sendTimestamp: Date.now(),
							content: { type: "text", text: plainChatContent(message) },
							audience,
						}))
					)
						throw Error("post failed");
				},
				{ id, message, audience },
			);
		const feeds = () =>
			page.evaluate(
				async () => await (await import("/src/stateV2/moments/core.ts")).readFeedList(),
			);
		if (continuation) {
			const pending = () =>
				page.evaluate(async () => {
					const { pendingContacts } = await import("/src/services/contactWatch.ts");
					return (
						(await pendingContacts(Date.now())).find((c) => c.id === "friend").watch.thoughts ?? []
					);
				});
			await clock("09:01:00");
			sequence.push({ action: "like", minutes: 0 }, { action: "comment", minutes: 11 });
			await post("late", "书店好像要关门了");
			await wake();
			await done(2);
			await wake();
			await done(3);
			const old = (await feeds()).find((p) => p.id === "late");
			assert.deepEqual(old.likeUserIds, ["friend"]);
			assert.equal(old.comments.length, 1);
			assert.deepEqual(
				decisions.at(-1).map((o) => o.action),
				["send", "comment", "moment"],
			);
			assert.equal((await pending()).length, 1);
			const hosted = await page.evaluate(async () => {
				const { planLife, makeLifeTask } = await import(
					"/src/pages/wechat/characters/offlinePlan.ts"
				);
				const start = Date.now();
				const slots = await planLife(start, start + 86400000, true, true);
				const slot = slots.find((s) => s.publicPost === "late");
				if (!slot) throw Error("No plan for pending thought");
				return makeLifeTask(slot, start);
			});
			assert.deepEqual(hosted.follow.actions, ["send"]);
			assert.match(hosted.context, /我也想去看看/);
			assert.doesNotMatch(JSON.stringify(await pending()), /书店|我也想去看看|不能公开/);
			await clock("09:02:00");
			sequence.push({ action: "wait", minutes: 4 });
			await post("private", "待会儿隐藏这条");
			await wake();
			await done(4);
			assert.equal((await pending()).length, 2);
			await page.evaluate(async () => {
				const { changeMomentAudience } = await import("/src/services/moments.ts");
				await changeMomentAudience("private", { type: "private" });
			});
			await clock("09:06:01");
			await wake();
			await until(async () => {
				const { pendingContacts } = await import("/src/services/contactWatch.ts");
				return (
					(await pendingContacts(Date.now())).find((c) => c.id === "friend").watch.thoughts
						.length === 1
				);
			});
			assert.equal(events.length, 4);
			await page.reload();
			await page.getByText("通讯录", { exact: true }).first().waitFor();
			await clock("09:11:59");
			await wake();
			assert.equal((await pending()).length, 1);
			assert.equal((await history("friend")).length, 0);
			sequence.push({ action: "send" });
			await clock("09:12:00");
			await Promise.all([wake(), wake()]);
			await done(5);
			assert.deepEqual(
				events.at(-1).上次之后.已经做过.map((s) => s.行动),
				["like", "comment"],
			);
			assert.match(events.at(-1).上次之后.现况, /我也想去看看/);
			assert.deepEqual(
				decisions.at(-1).map((o) => o.action),
				["send", "moment"],
			);
			assert.equal((await history("friend")).length, 1);
			assert.equal((await pending()).length, 0);
			assert.equal(events.length, 5);
			await clock("09:13:00");
			sequence.push({ action: "comment", minutes: 3 });
			await post("change", "小店好像要搬走");
			await wake();
			await done(6);
			assert.equal((await pending()).length, 1);
			await clock("09:14:00");
			await page.evaluate(async () => {
				const { sendChatMessage } = await import("/src/services/chat.ts");
				const { plainChatContent } = await import("/src/services/chatStickers.ts");
				await sendChatMessage(
					{ kind: "direct", id: "friend" },
					{ content: plainChatContent("我问过了，只是换招牌。"), emojiPreview: "" },
				);
			});
			assert.equal((await pending()).length, 1);
			await clock("09:16:00");
			sequence.push({ action: "wait" });
			await wake();
			await done(7);
			assert.match(JSON.stringify(calls.at(-1)), /只是换招牌/);
			assert.deepEqual(
				events.at(-1).上次之后.已经做过.map((s) => s.行动),
				["comment"],
			);
			assert.equal((await history("friend")).length, 2);
			assert.deepEqual(await pending(), []);
			assert.deepEqual(errors, []);
			console.log(
				"Immediate continuation, two pending thoughts, audience revocation, reload, delayed private follow-up and duplicate wake passed",
			);
			return;
		}
		for (const [i, action] of ["like", "comment", "wait", "moment", "send"].entries()) {
			choose = action;
			await clock(`09:0${i + 1}:00`);
			await post(action, `第${i + 1}次去旧书店`);
			await wake();
			await done(i + 2);
			const feed = (await feeds()).find((p) => p.id === action);
			assert.deepEqual(
				decisions.at(-1)?.map((o) => o.action),
				["send", "like", "comment", "moment"],
			);
			assert.equal(feed.likeUserIds?.includes("friend") ?? false, action === "like");
			assert.equal(feed.comments?.length ?? 0, action === "comment" ? 1 : 0);
			assert.equal((await history("friend")).length, action === "send" ? 1 : 0);
			assert.equal((await feeds()).filter((p) => p.userId === "friend").length, i >= 3 ? 1 : 0);
			assert.doesNotMatch(JSON.stringify(await feeds()), /不能公开的草稿/);
		}
		assert.equal(decisions.length, 6);
		assert.equal(calls.length, 8);
		await clock("19:00:00");
		await wake();
		await page.waitForTimeout(550);
		assert.equal(calls.length, 8);
		choose = "like";
		await page.evaluate(async () => {
			const { agentAutomationSettingsAtom, changeAgentChannel } = await import(
				"/src/pages/wechat/characters/agentAutomation.ts"
			);
			const { mainStore } = await import("/src/stateV2/store.ts");
			mainStore.set(agentAutomationSettingsAtom, (s) =>
				changeAgentChannel(s, "friend", "initiative", { enabled: false }),
			);
		});
		await post("later", "外面下雨了");
		await wake();
		await done(7);
		assert.deepEqual(
			decisions.at(-1).map((o) => o.action),
			["like", "comment", "moment"],
		);
		assert.ok((await feeds()).find((p) => p.id === "later").likeUserIds?.includes("friend"));
		await page.evaluate(async () => {
			const { appDB } = await import("/src/db/appDatabase.ts");
			const { saveContact } = await import("/src/services/contacts.ts");
			const { createGroupRoom } = await import("/src/pages/wechat/group/groupState.ts");
			const { saveBond, readBonds, schedulePeer } = await import(
				"/src/pages/wechat/characters/independentSocial.ts"
			);
			const { socialIdle } = await import("/src/services/socialStory.ts");
			const { mainStore } = await import("/src/stateV2/store.ts");
			const { agentAutomationSettingsAtom } = await import(
				"/src/pages/wechat/characters/agentAutomation.ts"
			);
			await saveContact(
				{
					id: "peer",
					nickname: "阿元",
					startChat: true,
					roleplay: { enabled: true, persona: "我开了家车店", replyMode: "manual" },
				},
				true,
			);
			mainStore.set(agentAutomationSettingsAtom, (s) => ({
				...s,
				characters: { ...s.characters, peer: { responsive: false } },
			}));
			const room = await createGroupRoom("骑友群", ["friend", "peer"], false);
			await appDB.rooms.put({ ...room, enabled: true, plan: { ...room.plan, at: socialIdle } });
			if (!(await saveBond(["friend", "peer"], "车友", 360, true))) throw Error("bond");
			await schedulePeer((await readBonds())[0], socialIdle);
		});
		choose = "peer";
		await clock("19:00:15");
		await post("bikes", "这家车店好多车铃");
		await wake();
		await done(8);
		assert.equal(decisions.at(-1).find((o) => o.action === "peer")?.name, "阿元");
		assert.equal(
			await page.evaluate(async () => {
				const { readBonds } = await import("/src/pages/wechat/characters/independentSocial.ts");
				const b = (await readBonds())[0];
				return b.marks?.at(-1)?.actor;
			}),
			"friend",
		);
		choose = "group";
		await clock("19:00:30");
		await post("ride", "周末想去骑车");
		await wake();
		await done(9);
		assert.equal(decisions.at(-1).find((o) => o.action === "group")?.name, "骑友群");
		await until(async () => {
			const { readGroupRooms } = await import("/src/pages/wechat/group/groupState.ts");
			return (await readGroupRooms())[0].head === 1;
		});
		assert.equal((await history("friend")).length, 1);
		const group = calls.find((messages) => messages.at(-1).content.includes('"group":"骑友群"'));
		assert.ok(group);
		assert.match(JSON.stringify(group), /周末想去骑车/);
		assert.doesNotMatch(JSON.stringify(group), /你还留着那本书吗|不能公开的草稿/);

		assert.deepEqual(errors, []);
		console.log(
			"Shared choices, public drafts, silence, no interval replay and independent permissions passed",
		);
	} finally {
		await browser.close();
	}
}
check(true)
	.then(() => check())
	.catch((e) => {
		console.error(e);
		process.exitCode = 1;
	});
