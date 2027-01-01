const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";

async function check() {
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
		let signalThird;
		const third = new Promise((resolve) => {
			signalThird = resolve;
		});
		let release;
		const hold = new Promise((r) => {
			release = r;
		});
		await page.route("**/opening-test/chat/completions", async (route) => {
			const messages = route.request().postDataJSON().messages;
			calls.push(messages);
			const index = calls.length;
			if (index === 3) {
				signalThird();
				await hold;
			}
			const content = [
				JSON.stringify({ action: "send", text: "三笠。叫我这个就好。" }),
				JSON.stringify({ action: "wait" }),
				JSON.stringify({ action: "send", text: "过时的招呼" }),
				"不该显示的内部判断",
				JSON.stringify({ action: "wait" }),
				JSON.stringify({ action: "wait" }),
				JSON.stringify({ action: "send", text: "你拍的那只猫，耳朵上有个小缺口吗？" }),
				JSON.stringify({ action: "wait" }),
				JSON.stringify({ action: "send", text: "那张照片，是上次说的那家店？" }),
				JSON.stringify({ action: "send", text: "你上次说的那本旧书，找到了吗？" }),
				JSON.stringify({ action: "call", at: "2033-04-08T17:00" }),
			][index - 1];
			await route.fulfill({ json: { choices: [{ message: { content } }] } });
		});
		await clock("07:59:00");
		await page.goto(`${root}/wechat`);
		await page.getByRole("button", { name: "添加第一位好友", exact: true }).click();
		await page.getByRole("button", { name: /三笠.*进击的巨人/ }).click();
		await page.getByRole("button", { name: "添加并聊天" }).click();
		await page.waitForURL("**/wechat/conversation/*");
		const id = page.url().split("/").pop();
		await page.getByText("暂无聊天记录").waitFor();
		await page.evaluate(async (id) => {
			const { saveLife } = await import("/src/services/characterLife.ts");
			await saveLife(id, { event: "刚收好装备", mood: "有些困" });
		}, id);
		await clock("07:59:50");
		await wake();
		await page.waitForTimeout(3400);
		assert.equal(calls.length, 0);
		await clock("10:00:05");
		await wake();
		await page.getByText("三笠。叫我这个就好。").waitFor();
		await done(1);
		assert.equal(calls.length, 1);
		assert.match(calls[0][0].content, /红围巾/);
		assert.match(calls[0][0].content, /刚收好装备/);
		assert.match(calls[0][0].content, /有些困/);
		assert.match(calls[0][0].content, /对方以自己的身份/);
		assert.equal(calls[0].length, 2);
		assert.equal(JSON.parse(calls[0][1].content).事件, "已添加微信好友");
		if (process.env.FIRST_CHAT_SCREENSHOTS)
			await page.screenshot({
				path: `${process.env.FIRST_CHAT_SCREENSHOTS}/first-contact.png`,
				animations: "disabled",
			});
		await page.reload();
		await page.getByText("三笠。叫我这个就好。").waitFor();
		assert.equal((await history(id)).length, 1);
		const ids = await page.evaluate(async () => {
			const { addCast } = await import("/src/services/market.ts");
			const pack = {
				version: 1,
				title: "测试",
				author: "测试",
				world: "街区",
				setting: "街区有些年头",
				bonds: [],
				members: [
					{ name: "阿澄", persona: "习惯听别人先讲。" },
					{ name: "河野", persona: "喜欢认识新朋友。" },
				],
			};
			const { ids } = await addCast("test-pack", pack, [0, 1], false);
			await addCast("test-pack", pack, [0, 1], false);
			return ids;
		});
		await clock("10:00:15");
		await wake();
		await Promise.race([
			third,
			page.waitForTimeout(11000).then(() => {
				throw Error("Missing third decision");
			}),
		]);
		const entries = await page.evaluate(
			async () =>
				(await (await import("/src/pages/wechat/characters/agentAutomation.ts")).localRuntime())
					.activity,
		);
		assert.equal(calls.length, 3, JSON.stringify(entries));

		const waiting = entries[0].characterId;
		const interrupted = ids.find((id) => id !== waiting);
		assert.match(calls[1][0].content, waiting === ids[0] ? /习惯听别人先讲/ : /喜欢认识新朋友/);
		assert.match(calls[1][0].content, /街区有些年头/);
		assert.deepEqual(await history(waiting), []);

		const speak = (id) =>
			page.evaluate(async (id) => {
				const { sendChatMessage } = await import("/src/services/chat.ts");
				await sendChatMessage(
					{ kind: "direct", id },
					{ content: [{ type: "paragraph", children: [{ text: "我先开口" }] }], emojiPreview: "" },
				);
			}, id);
		await speak(interrupted);
		release();
		await done(3);
		assert.deepEqual(await history(interrupted), [["mine", "我先开口"]]);
		await page.evaluate(async () => {
			const { saveContact } = await import("/src/services/contacts.ts");
			for (const id of ["early", "manual", "disabled", "busy"]) {
				await saveContact(
					{
						id,
						nickname: id,
						startChat: true,
						roleplay: {
							enabled: id !== "disabled",
							persona: "我爱骑车",
							replyMode: id === "manual" ? "manual" : "pause",
						},
					},
					true,
				);
			}
			const { saveLife } = await import("/src/services/characterLife.ts");
			await saveLife("busy", { busyUntil: Date.now() + 3600000 });
		});
		await speak("early");
		await clock("10:01:00");
		await until(async () => {
			const { pendingContacts } = await import("/src/services/contactWatch.ts");
			const pending = (await pendingContacts(Date.now())).filter((c) => !c.watch);
			return pending.length === 1 && pending[0].id === "busy";
		});
		await clock("11:05:00");
		await wake();
		await done(4);
		assert.equal(calls.length, 4);
		assert.match(calls[3][0].content, /我爱骑车/);
		assert.deepEqual(await history("busy"), []);
		const events = await page.evaluate(async () => {
			const { localRuntime } = await import("/src/pages/wechat/characters/agentAutomation.ts");
			const { pendingContacts } = await import("/src/services/contactWatch.ts");
			return [
				(await localRuntime()).activity.map((a) => [a.trigger, a.result]),
				(await pendingContacts(Date.now())).filter((c) => !c.watch),
			];
		});
		assert.deepEqual(events, [
			[
				["firstContact", "failed"],
				["firstContact", "skipped"],
				["firstContact", "skipped"],
				["firstContact", "published"],
			],
			[],
		]);
		await page.evaluate(async (waiting) => {
			const { appDB } = await import("/src/db/appDatabase.ts");
			const { contactWatchKey } = await import("/src/services/contactWatch.ts");
			await appDB.state.delete(contactWatchKey(waiting));
			await appDB.state.put({ key: "starterNamesVersion", value: 5 });
		}, waiting);
		await page.reload();
		await page.getByText("三笠。叫我这个就好。").waitFor();
		const watchers = () =>
			page.evaluate(async () => {
				const { pendingContacts } = await import("/src/services/contactWatch.ts");
				return (await pendingContacts(Date.now())).map((c) => c.id).sort();
			});
		const tracked = [id, waiting, interrupted, "early", "busy", "manual"].sort();
		assert.deepEqual(await watchers(), tracked);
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
		await clock("11:30:00", 16);
		await post("diary", "这条是我自己的秘密", { type: "private" });
		await page.evaluate(async (waiting) => {
			const { saveLife } = await import("/src/services/characterLife.ts");
			await saveLife(waiting, { mood: "今天不太想说话", event: "在收拾旧相册" });
		}, waiting);
		await wake();
		await done(5);
		assert.match(calls[4][0].content, /在收拾旧相册/);
		assert.deepEqual(await history(waiting), []);
		await clock("10:10:00", 18);
		await page.evaluate(
			async ({ waiting }) => {
				const { createGroupRoom, sendGroupMessage } = await import(
					"/src/pages/wechat/group/groupState.ts"
				);
				const room = await createGroupRoom("周末闲聊", [waiting, "manual"], false);
				if (!(await sendGroupMessage(room.id, "阿晨", "小区的栀子开了。", "gardenia")))
					throw Error("group");
			},
			{ waiting },
		);
		await wake();
		await done(6);
		assert.match(calls[5][0].content, /小区的栀子开了/);
		assert.deepEqual(await history(waiting), []);
		await page.reload();
		await page.getByText("三笠。叫我这个就好。").waitFor();
		await clock("15:40:00", 22);
		await post("cat", "路过时拍到一只橘猫。", { type: "include", ids: [waiting] });
		await wake();
		await done(7);
		assert.equal(calls.length, 7);
		assert.match(calls[6][0].content, /路过时拍到一只橘猫/);
		assert.doesNotMatch(JSON.stringify(calls), /这条是我自己的秘密/);
		assert.equal(JSON.parse(calls[6][1].content).事件, "看到朋友圈动态或回复");
		assert.deepEqual(await history(waiting), [["friend", "你拍的那只猫，耳朵上有个小缺口吗？"]]);
		assert.deepEqual(await watchers(), tracked);
		const exchange = async (text, key) =>
			page.evaluate(
				async ({ id, text, key }) => {
					const { sendDirectMessages } = await import("/src/services/chat.ts");
					const { plainChatContent } = await import("/src/services/chatStickers.ts");
					for (const [role, line] of [
						["mine", text],
						["friend", "嗯，我记得。"],
					]) {
						if (
							!(await sendDirectMessages(id, [
								{ role, id: role + key, content: plainChatContent(line), emojiPreview: "" },
							]))
						)
							throw Error("chat");
					}
				},
				{ id, text, key },
			);
		await clock("16:00:00", 22);
		await exchange("我特别喜欢街角那家蓝色书店。", "blue");
		await clock("16:01:00", 22);
		await post("blue", "路过蓝色书店。", { type: "include", ids: [id] });
		await done(8);
		assert.match(JSON.stringify(calls[7]), /特别喜欢街角/);
		assert.match(JSON.stringify(calls[7]), /路过蓝色书店/);
		assert.doesNotMatch(JSON.stringify(calls[7]), /双方都还没/);
		assert.equal((await history(id)).length, 3);
		await page.evaluate(async (id) => {
			const { agentAutomationSettingsAtom, changeAgentChannel, nextAgentActivity, localRuntime } =
				await import("/src/pages/wechat/characters/agentAutomation.ts");
			const { mainStore } = await import("/src/stateV2/store.ts");
			const settings = changeAgentChannel(
				mainStore.get(agentAutomationSettingsAtom),
				id,
				"initiative",
				{ enabled: true, minutes: 15 },
			);
			settings.characters[id].initiative.initialAt = Date.now() - 1000;
			mainStore.set(agentAutomationSettingsAtom, settings);
			if (
				nextAgentActivity(settings, await localRuntime(), id, "initiative", Date.now()) !==
				undefined
			)
				throw Error("private schedule");
		}, id);
		await clock("12:30:00", 24);
		await wake();
		await page.waitForTimeout(450);
		assert.equal(calls.length, 8);
		await post("shop", "这张照片拍得还行吧。", { type: "include", ids: [id] });
		await done(9);
		assert.deepEqual((await history(id)).at(-1), ["friend", "那张照片，是上次说的那家店？"]);
		await clock("12:32:00", 24);
		await exchange("我还在找一本绝版的旧书。", "book");
		await page.evaluate(async (id) => {
			const { pinContactMemory } = await import("/src/stateV2/contactMemory.ts");
			await pinContactMemory(id, "direct:minebook", true);
		}, id);
		await page.clock.setFixedTime(new Date("2033-04-08T15:50:00"));
		await page.reload();
		await done(10);
		assert.equal(JSON.parse(calls[9].at(-1).content).事件, "想起了以前的事");
		assert.match(JSON.stringify(calls[9]), /绝版的旧书/);
		assert.deepEqual((await history(id)).at(-1), ["friend", "你上次说的那本旧书，找到了吗？"]);
		assert.doesNotMatch(JSON.stringify(calls), /这条是我自己的秘密/);
		await page.evaluate(async (id) => {
			const { toggleIncoming } = await import("/src/services/virtualCalls.ts");
			await toggleIncoming(id, true);
		}, id);
		await page.clock.setFixedTime(new Date("2033-04-08T16:00:00"));
		await post("call", "傍晚有空聊一会儿。", { type: "include", ids: [id] });
		await done(11);
		const state = await page.evaluate(async (id) => {
			const { readCalls, toggleIncoming } = await import("/src/services/virtualCalls.ts");
			const call = (await readCalls()).records[0];
			await toggleIncoming(id, false);
			return [
				call?.state,
				call?.peer,
				call?.at === new Date("2033-04-08T17:00").getTime(),
				(await readCalls()).records[0]?.state,
			];
		}, id);
		assert.deepEqual(state, ["scheduled", id, true, "cancelled"]);
		await page.evaluate(async () => {
			const { exportApplicationData, prepareRecovery } = await import("/src/db/backup.ts");
			await prepareRecovery(await exportApplicationData());
		});
		assert.deepEqual(errors, []);
		console.log(
			"Fresh chat decisions, life, reload, market batch, user interruption, quiet contact migration, life, group and private Moments and familiar contacts across three years passed",
		);
	} finally {
		await browser.close();
	}
}
check().catch((e) => {
	console.error(e);
	process.exitCode = 1;
});
