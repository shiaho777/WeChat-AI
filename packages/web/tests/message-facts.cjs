const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";
const note = "  夜宵，AA？  ";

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
		let when;
		page.on("pageerror", (error) => errors.push(error.message));
		await context.route("**/facts-model/chat/completions", async (route) => {
			const { messages } = route.request().postDataJSON();
			requests.push(messages);
			const last = messages.at(-1).content;
			const group = messages[0].content.includes("群聊原文和已知事件");
			const options = group && JSON.parse(last).privateContacts;
			const offer = group && JSON.parse(last).claimableGift;
			function response() {
				if (offer)
					return JSON.stringify({ action: "speak", text: "我的那份夜宵领到了。", claimGift: true });
				if (group)
					return JSON.stringify(
						options?.length
							? { action: "private", recipientId: options[0].id, text: "我去问店家留靠窗的位置。" }
							: { action: "pass" },
					);
				if (Array.isArray(last)) return "红色的方块";
				if (messages[0].content.includes("群聊事件记录员")) return '{"events":[]}';
				if (last.includes("首图可见内容")) return "这个红方块好亮。";
				if (last.includes("visualObservation")) return "我看见那个红色方块了。";
				if (last.includes("这是按约定时间")) return "出门前，餐盒放进包里了吗？";
				if (last === "明天中午提醒我带餐盒。") return "好，给你记着。[约聊:" + when + "|带餐盒]";
				if (last === "改成后天下午提醒我带餐盒。")
					return "好，挪到后天下午。[约聊:" + when + "|后天下午提醒我带餐盒]";
				if (last === "我去问店家留靠窗的位置。") return "好，我负责订蛋糕，先保密。";
				return last.includes("redPacket") ? "[领取红包]" : "这顿我来请。[退回转账]";
			}
			const content = response();
			await route.fulfill({ json: { choices: [{ message: { content } }] } });
		});
		await page.goto(root + "/src/i18n/locales/zh-CN.json");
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
							baseUrl: base + "/facts-model",
						},
					],
				}),
			);
		}, root);
		const chat = (peer) => root + "/wechat/conversation/" + peer;
		await page.goto(chat("1"));
		const button = (name) => page.getByRole("button", { name, exact: true });
		await button("添加附件").click();
		await button("转账").click();
		await page.getByLabel("金额（元）").fill("26.00");
		await page.locator("main input").last().fill(note);
		await button("发送").click();
		await page.getByText("这顿我来请。", { exact: true }).waitFor();
		assert(
			requests.find(
				(messages) =>
					messages[0].content.includes("[退回转账]") &&
					JSON.parse(messages.at(-1).content).text === note,
			),
		);
		async function facts(peer, mine) {
			const evidence = await page.evaluate(
				async ({ peer, note }) => {
					const { readConversationList } = await import("/src/stateV2/conversation/core.ts");
					const { characterMessages } = await import("/src/pages/wechat/conversation/roleplay.ts");
					const { readContactMemory, recallContactMemory } = await import(
						"/src/stateV2/contactMemory.ts"
					);
					const { journalSources, journalToday } = await import("/src/services/journal.ts");
					const { appDB } = await import("/src/db/appDatabase.ts");
					const rows = await readConversationList(peer);
					const tx = rows.find((item) => item.note === note);
					const history = characterMessages(rows);
					const memories = await readContactMemory(peer, { kind: "private" }, "direct");
					const daily = await journalSources(journalToday());
					const recalled = await recallContactMemory(peer, { kind: "private" }, "夜宵");
					const receipt = "rejected:" + tx.id;
					return {
						tx: JSON.parse(history.find((row) => row.id === tx.id).content),
						receipt: JSON.parse(history.find((row) => row.id === receipt).content),
						role: history.find((row) => row.id === tx.id).role,
						memory: memories.find((item) => item.id === "direct:" + tx.id).originals[0],
						refunded: memories.find((item) => item.id === "direct:" + receipt).originals[0],
						daily: daily.filter((item) => item.fact?.amount === "26.00"),
						recalled: recalled.memories.some((row) =>
							row.originals.some((line) => line.text === note),
						),
						balance: (await appDB.state.get("wallet")).value.balance,
						id: tx.id,
					};
				},
				{ peer, note },
			);
			assert.equal(evidence.tx.text, note);
			assert.equal(evidence.tx.fact.state, "rejected");
			assert.equal(evidence.role, mine ? "user" : "assistant");
			assert.equal(evidence.memory.fact.amount, "26.00");
			assert.equal(evidence.memory.text, note);
			assert.equal(evidence.receipt.fact.receiptFor, evidence.id);
			assert.equal(evidence.refunded.fact.receiptFor, evidence.id);
			assert.equal(evidence.daily.length, 2);
			assert.equal(evidence.daily.find((item) => item.text === note).authorId, "0");
			assert.equal(evidence.daily.find((item) => item.fact.receiptFor).authorId, "1");
			assert.equal(evidence.balance, "520.00");
			assert(evidence.recalled);
		}
		await facts("1", true);
		const switchAccount = async (account, peer) => {
			await page.goto(root + "/wechat/my/settings/accounts");
			const name = await page.evaluate(
				async (id) =>
					(await (await import("/src/stateV2/profile/core.ts")).readProfiles()).find(
						(profile) => profile.id === id,
					).nickname,
				account,
			);
			await page.getByRole("button", { name }).click();
			await page.waitForURL(root + "/wechat");
			await page.goto(chat(peer));
			await page.locator("#conversation-list").waitFor();
		};
		await switchAccount("1", "0");
		await facts("0", false);
		await switchAccount("0", "1");
		await page.evaluate(async () => {
			const { sendChatMessage } = await import("/src/services/chat.ts");
			const { requestRoleplayReply } = await import("/src/pages/wechat/conversation/roleplay.ts");
			const canvas = document.createElement("canvas");
			canvas.width = canvas.height = 24;
			const ctx = canvas.getContext("2d");
			ctx.fillStyle = "red";
			ctx.fillRect(0, 0, 24, 24);
			const png = await new Promise((resolve) => canvas.toBlob(resolve));
			await sendChatMessage(
				{ kind: "direct", id: "1" },
				{
					content: [],
					file: new File([png], "现场.png", { type: "image/png" }),
					emojiPreview: "",
					id: "photo",
				},
			);
			await requestRoleplayReply("1");
		});
		assert(
			requests.some(
				(messages) =>
					Array.isArray(messages.at(-1).content) &&
					messages
						.at(-1)
						.content.some((part) => part.image_url?.url.startsWith("data:image/jpeg;base64,")),
			),
		);
		await page.getByText("我看见那个红色方块了。", { exact: true }).waitFor();
		const check = await page.evaluate(async () => {
			const { settleCharacterPayment, sendChatPayment, paymentDecision } = await import(
				"/src/services/chatCards.ts"
			);
			const { appDB } = await import("/src/db/appDatabase.ts");
			const { readContactMemory } = await import("/src/stateV2/contactMemory.ts");
			const photo = (await readContactMemory("1", { kind: "private" }, "direct")).find(
				(row) => row.id === "direct:photo",
			);
			await sendChatPayment("1", "redPacket", "1.25", "辛苦啦", "gift");
			const results = await Promise.all([
				settleCharacterPayment("1", "gift", "accepted"),
				settleCharacterPayment("1", "gift", "accepted"),
			]);
			return {
				results,
				wallets: (await appDB.state.bulkGet(["wallet", "account/1/wallet"])).map(
					(row) => row.value.balance,
				),
				photo: photo.originals[0],
				invalid: paymentDecision("[退回转账]", "redPacket").status,
				conflicting: paymentDecision("[收款][退回转账]", "transfer").status,
			};
		});
		assert.deepEqual(check.results.sort(), [false, true]);
		assert.deepEqual(check.wallets, ["518.75", "521.25"]);
		assert.equal(check.photo.text, "");
		assert.deepEqual(check.photo.fact, { kind: "image", name: "现场.png" });
		assert(!check.invalid && !check.conflicting);
		async function openRoom(name) {
			const id = await page.evaluate(async (name) => {
				const { createGroupRoom } = await import("/src/pages/wechat/group/groupState.ts");
				return (await createGroupRoom(name, ["1", "2", "3"], true)).id;
			}, name);
			await page.goto(root + "/wechat/groups/" + id);
			await button("添加附件").waitFor();
			return id;
		}
		const room = await openRoom("周末小聚");
		await page.evaluate(async (id) => {
			const { sendGroupMessage } = await import("/src/pages/wechat/group/groupState.ts");
			await sendGroupMessage(id, "林克", "餐厅和生日蛋糕的事你俩私下对一下吧。", "coordination");
		}, room);
		const deadline = Date.now() + 18000;
		while (true) {
			const exchanged = await page.evaluate(async () => {
				const { peerHistory } = await import("/src/services/peerConversation.ts");
				return (await peerHistory("1", "2")).some(
					(item) => item.id.startsWith("peer:") && item.id.endsWith(":reply"),
				);
			});
			if (exchanged) break;
			assert(Date.now() < deadline, "Group did not start its private exchange");
			await new Promise((resolve) => setTimeout(resolve, 150));
		}
		const shared = await page.evaluate(async (room) => {
			const { readGroupEvents, updateGroupRoom } = await import(
				"/src/pages/wechat/group/groupState.ts"
			);
			await updateGroupRoom(room, { enabled: false });
			const { journalSources, journalToday } = await import("/src/services/journal.ts");
			const { readContactMemory } = await import("/src/stateV2/contactMemory.ts");
			return JSON.stringify([
				await readGroupEvents(room).toArray(),
				await journalSources(journalToday()),
				await readContactMemory("1", { kind: "group", roomId: room }),
			]);
		}, room);
		assert(!shared.includes("先保密") && !shared.includes("我去问店家"));
		await switchAccount("1", "2");
		await page.getByText("好，我负责订蛋糕，先保密。", { exact: true }).waitFor();
		await switchAccount("2", "1");
		await page.getByText("我去问店家留靠窗的位置。", { exact: true }).waitFor();
		await switchAccount("0", "1");
		const post = await page.evaluate(async () => {
			const { publishMoment } = await import("/src/services/moments.ts");
			const { findAgentCommentTarget, createAgentComment, publishAgentComment } = await import(
				"/src/pages/wechat/characters/agentWorkspace.ts"
			);
			const { readDirectMessage } = await import("/src/stateV2/conversation/core.ts");
			const { journalSources, journalToday } = await import("/src/services/journal.ts");
			const photo = await readDirectMessage("1", "photo");
			await publishMoment({
				id: "photo-post",
				userId: "0",
				sendTimestamp: Date.now(),
				content: { type: "textWithImages", imagesInfo: [photo.favoriteAttachment.source] },
			});
			const target = await findAgentCommentTarget("1", Date.now(), new Set());
			const draft = await createAgentComment("1", target, new AbortController().signal);
			return {
				target: target.id,
				text: draft.text,
				saved: await publishAgentComment(draft, target),
				photo: (await journalSources(journalToday())).find(
					(item) => item.href.includes("photo-post") && item.authorId === "0",
				),
			};
		});
		assert.equal(post.target, "photo-post");
		assert.equal(post.text, "这个红方块好亮。");
		assert(post.saved);
		assert.deepEqual(post.photo.fact, { kind: "image", count: 1 });
		const giftRoom = await openRoom("领夜宵钱");
		assert(
			await page.evaluate(async (id) => {
				const { sendGroupCard } = await import("/src/services/groupCards.ts");
				return sendGroupCard(
					id,
					"ai-claim-test",
					{ kind: "redPacket", cents: 83, shares: 1 },
					"夜宵",
				);
			}, giftRoom),
		);
		await page.getByText("我的那份夜宵领到了。", { exact: true }).waitFor();
		const claim = await page.evaluate(async (id) => {
			const { readGroupEvents, updateGroupRoom } = await import(
				"/src/pages/wechat/group/groupState.ts"
			);
			const { readGroupCard } = await import("/src/services/groupCards.ts");
			const events = await readGroupEvents(id).toArray();
			const row = await readGroupCard(id, 1);
			await updateGroupRoom(id, { enabled: false });
			return [
				row.card.claims.map(({ user, cents }) => [user, cents]),
				events.find((e) => e.text === "我的那份夜宵领到了。").actorId,
			];
		}, giftRoom);
		assert.deepEqual(claim[0], [[claim[1], 83]]);
		await page.clock.setFixedTime(new Date("2030-06-11T09:00:00"));
		await page.evaluate(async (room) => {
			const { appDB } = await import("/src/db/appDatabase.ts");
			await appDB.rooms.update(room, { enabled: false });
			localStorage.setItem(
				"agentAutomationSettings",
				JSON.stringify({
					paused: false,
					quiet: { enabled: false },
					dailyLimit: 12,
					characters: {
						1: {
							initiative: {
								enabled: true,
								scheduleId: "test",
								minutes: 1440,
								initialAt: new Date("2030-07-01T09:00:00").getTime(),
							},
						},
					},
				}),
			);
		}, room);
		await page.reload();
		const schedule = async (id, text) =>
			page.evaluate(
				async ({ id, text }) => {
					const { sendChatMessage } = await import("/src/services/chat.ts");
					const { requestRoleplayReply } = await import(
						"/src/pages/wechat/conversation/roleplay.ts"
					);
					const { readPrivateFollowUp } = await import("/src/services/privateFollowUp.ts");
					await sendChatMessage(
						{ kind: "direct", id: "1" },
						{ id, content: [{ type: "paragraph", children: [{ text }] }], emojiPreview: "" },
					);
					await requestRoleplayReply("1");
					return readPrivateFollowUp("1");
				},
				{ id, text },
			);
		when = "2030-06-12T12:00";
		const first = await schedule("schedule-1", "明天中午提醒我带餐盒。");
		assert.equal(first.quote, "带餐盒");
		when = "2030-06-13T15:00";
		const changed = await schedule("schedule-2", "改成后天下午提醒我带餐盒。");
		assert.notEqual(changed.id, first.id);
		await page.goto(root + "/wechat/my/settings/agents");
		await page.getByRole("link", { name: changed.quote }).waitFor();
		await button("取消跟进").click();
		await button("取消跟进").waitFor({ state: "hidden" });
		await page.goto(chat("1"));
		when = "2030-06-12T12:00";
		await schedule("schedule-3", "明天中午提醒我带餐盒。");
		await page.clock.setFixedTime(new Date("2030-06-12T12:01:00"));
		await page.reload();
		await page.getByText("出门前，餐盒放进包里了吗？", { exact: true }).waitFor();
		await page.reload();
		await page.locator("#conversation-list").waitFor();
		await page.getByText("出门前，餐盒放进包里了吗？", { exact: true }).waitFor();
		assert.equal(await page.getByText("出门前，餐盒放进包里了吗？", { exact: true }).count(), 1);
		assert.equal(
			await page.evaluate(
				async () =>
					!!(await (await import("/src/services/privateFollowUp.ts")).readPrivateFollowUp("1")),
			),
			false,
		);
		assert.deepEqual(errors, []);
		console.log(
			"Two-account original evidence, payment settlement, multimodal chat, private exchanges, photo comments and scheduled follow-ups passed.",
		);
	} finally {
		await browser.close();
	}
})().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
