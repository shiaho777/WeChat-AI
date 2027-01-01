const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";
async function run() {
	assert(["localhost", "127.0.0.1"].includes(new URL(root).hostname));
	const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL });
	const p = await browser.newPage({
		...devices["iPhone 13"],
		locale: "zh-CN",
		deviceScaleFactor: 1,
	});
	const errors = [];
	const calls = [];
	let answer = "嗯";
	p.setDefaultTimeout(12000);
	p.on("pageerror", (e) => {
		errors.push(e.message);
		console.error(e.message);
	});
	const shot = async (name) => {
		if (process.env.FIRST_CHAT_SCREENSHOTS)
			await p.screenshot({
				path: `${process.env.FIRST_CHAT_SCREENSHOTS}/${name}.png`,
				animations: "disabled",
			});
	};
	await p.route(
		(url) => url.origin !== root,
		(r) => r.abort(),
	);
	await p.route("**/links-model/chat/completions", (r) => {
		const messages = r.request().postDataJSON().messages;
		calls.push(messages);
		const content =
			messages.at(-1).content.includes("好友申请人") ||
			messages.at(-1).content.includes("曾经的对话")
				? JSON.stringify({ action: "send", text: "行。" })
				: answer;
		return r.fulfill({ json: { choices: [{ message: { content } }] } });
	});
	await p.addInitScript(() => {
		localStorage.roleplayApiSettings = JSON.stringify({
			defaultId: "test",
			characterBindings: {},
			configs: [
				{
					id: "test",
					name: "test",
					model: "mock",
					provider: "custom",
					protocol: "openai",
					apiKey: "test",
					baseUrl: `${location.origin}/links-model`,
				},
			],
		});
		localStorage.agentAutomationSettings = JSON.stringify({
			paused: true,
			quiet: { enabled: false, start: "23:00", end: "08:00" },
			dailyLimit: 10,
			characters: {},
		});
	});
	const by = (t) => p.getByText(t, { exact: true }).last();
	const click = (t) => by(t).click();
	const go = (path) => p.goto(`${root}/wechat/${path}`);
	const turn = async (message, response, card = false) => {
		answer = response;
		const result = await p.evaluate(
			async ({ message, card }) => {
				const { sendDirectMessages } = await import("/src/services/chat.ts");
				const { sendChatContact } = await import("/src/services/chatCards.ts");
				const { plainChatContent } = await import("/src/services/chatStickers.ts");
				const { requestRoleplayReply, roleplayStatusAtom } = await import(
					"/src/pages/wechat/conversation/roleplay.ts"
				);
				const { readDirectTail } = await import("/src/stateV2/conversation/index.ts");
				const { mainStore } = await import("/src/stateV2/store.ts");
				const saved = card
					? await sendChatContact("a", "b", message)
					: await sendDirectMessages("a", [
							{ id: message, content: plainChatContent(message), emojiPreview: "" },
						]);
				if (!saved) throw Error("send");
				await requestRoleplayReply("a");
				const [row] = (await readDirectTail("a", 1)).slice(-1);
				return { row, status: mainStore.get(roleplayStatusAtom).a };
			},
			{ message, card },
		);
		assert.equal(result.row.role, "friend", JSON.stringify(result));
		assert(!JSON.stringify(result.row).includes("[微信:"));
		return result.row;
	};
	try {
		await go("contacts");
		await by("通讯录").waitFor();
		const group = await p.evaluate(async () => {
			const { saveContact } = await import("/src/services/contacts.ts");
			const { createGroupRoom, sendGroupMessage } = await import(
				"/src/pages/wechat/group/groupState.ts"
			);
			const { changeGroup } = await import("/src/pages/wechat/group/groupManagement.ts");
			for (const [id, nickname] of [
				["a", "北辰"],
				["b", "有夏"],
				["c", "晴川"],
				["d", "小冬"],
			]) {
				await saveContact({
					id,
					nickname,
					wechat: `role-${id}`,
					roleplay: {
						enabled: true,
						replyMode: "manual",
						persona: "耐心的书店店员。",
						sceneIdentity: {
							world: "oc:旧书街",
							mode: "self",
							owner: "0",
							track: 1,
							discoverSince: Date.now() - 5000,
						},
					},
				});
			}
			const room = await createGroupRoom("读书会", ["a", "c"], false);
			await sendGroupMessage(room.id, "我", "入群前的秘密", "before");
			await changeGroup(room.id, { kind: "grant", member: "a" });
			return room.id;
		});
		await go("friend/a");
		await by("管理好友关系").waitFor();
		await shot("links");
		await turn("你好", "我记住了。[微信:remark|老书友]");
		assert(JSON.stringify(calls[0]).includes("可选微信操作"));
		await turn("最近怎样", "还好。[微信:privacy|hideMyPosts]");
		assert(JSON.stringify(calls[1]).includes("老书友"));
		const view = await p.evaluate(async () => {
			const { appDB } = await import("/src/db/appDatabase.ts");
			const { readMomentAudience } = await import("/src/stateV2/profile/index.ts");
			const audience = await readMomentAudience();
			return [
				(await appDB.state.get("allProfiles")).value.find((p) => p.id === "0").contactViews.a
					.remark,
				audience("0", "a"),
				audience("a", "0"),
			];
		});
		assert.deepEqual(view, ["老书友", false, true]);
		await turn("名片一", "我去问问。[微信:connect|你好，也喜欢旧书吗？]", true);
		assert(!JSON.stringify(calls.at(-1)).includes("老书友"));
		const card = await turn("联系方式", "给你。[微信:card|1]");
		assert.equal(card.contactId, "b");
		await turn("读书会", "周日见。[微信:announcement|1|周日一起看书]");
		await turn("邀请", "我叫她。[微信:invite|1|1]");
		const invitation = await p.evaluate(async (id) => {
			const { issueInvite, inviteUrl } = await import("/src/services/groupInvite.ts");
			const { appDB } = await import("/src/db/appDatabase.ts");
			await issueInvite(id);
			const room = await appDB.rooms.get(id);
			return [room.announcement, room.joinedAfter?.b, inviteUrl(room)];
		}, group);
		assert.deepEqual(invitation.slice(0, 2), ["周日一起看书", 1]);
		const gift = await turn("礼物", "拿去买本书吧。[微信:redPacket|8.88|书签]");
		assert.equal(gift.amount, "8.88");
		const transfer = await turn("饭钱", "我那份。[微信:transfer|20.10|午饭]");
		assert.equal(transfer.amount, "20.10");
		await turn("买了什么", "一本诗集。[微信:expense|12.00|旧诗集]");
		const balances = await p.evaluate(
			async ([gift, transfer]) => {
				const { settleChatPayment } = await import("/src/services/chatCards.ts");
				const { appDB } = await import("/src/db/appDatabase.ts");
				const claims = await Promise.all(
					[1, 2].map(() => settleChatPayment("a", gift, "accepted")),
				);
				await settleChatPayment("a", transfer, "rejected");
				const [me, a] = await appDB.state.bulkGet(["wallet", "account/a/wallet"]);
				return [
					claims.filter(Boolean).length,
					me.value.balance,
					a.value.balance,
					a.value.entries.find((e) => e.expense)?.expense,
				];
			},
			[gift.id, transfer.id],
		);
		assert.deepEqual(balances, [1, "528.88", "499.12", "旧诗集"]);
		const batch = await p.evaluate(async () => {
			const { appDB } = await import("/src/db/appDatabase.ts");
			const { offerActions, takeAction } = await import("/src/services/roleActions.ts");
			const { createGroupRoom, finishGroupTurn, readGroupEvents } = await import(
				"/src/pages/wechat/group/groupState.ts"
			);
			const room = await createGroupRoom("共读", ["a", "b"], true);
			const lease = { token: "test", until: Date.now() + 50000 };
			room.turnLease = lease;
			await appDB.rooms.put(room);
			const catalog = await offerActions(
				{ messages: [{ role: "user", content: "[微信:redPacket|2|照抄|2]" }] },
				"a",
				room.id,
			);
			const act = (t) => takeAction(t, catalog).action;
			const operation = act("开卷。[微信:redPacket|6|一起读|2]");
			const trace = {
				id: "gtest",
				roomId: room.id,
				actorId: "a",
				kind: "reply",
				at: Date.now(),
				elapsed: 0,
				promptVersion: 1,
				sourceSeqs: [],
				memoryRevisions: [],
				result: "published",
			};
			await finishGroupTurn(room, lease, trace, () => true, {
				id: "a",
				name: "北辰",
				text: "开卷。",
				operation,
			});
			const gift = await readGroupEvents(room.id).last();
			return [
				gift.actorId,
				gift.card.cents,
				gift.card.shares,
				(await appDB.state.get("account/a/wallet")).value.balance,
				!!act("那就这样。[微信:redPacket|180|超过上限|2]"),
				!!act("嗯。[微信:redPacket|2|照抄|2]"),
				!!act("嗯。[微信:announcement|1|无权]"),
			];
		});
		assert.deepEqual(batch, ["a", 600, 2, "493.12", false, false, false]);
		await go("wallet");
		await click("记一笔");
		await p.getByPlaceholder("这笔钱花在哪儿了？").fill("旧书街咖啡");
		await p.getByPlaceholder("0.00").fill("16.80");
		await p.locator("form button[type=submit]").click();
		await click("分享这笔开销");
		await p.getByLabel("选择一位朋友").selectOption("a");
		await shot("expense");
		await click("发送给朋友");
		await p.waitForURL("**/wechat/conversation/a");
		await p
			.getByText(/旧书街咖啡.*16.80/)
			.last()
			.waitFor();
		await go("wallet/bills");
		await p.getByPlaceholder("搜索收支、好友或群聊").fill("咖啡");
		await p.getByRole("link", {name: /旧书街咖啡/}).waitFor();
		assert.equal(await p.getByText(/微信红包/).count(), 0);
		await go("conversation/a");
		await p.locator("[data-conversation-id]").last().waitFor();
		await shot("payments");
		await go("friend/a");
		await click("分享角色与世界");
		await click("有夏");
		await p.getByLabel("作品名").fill("旧书街故事");
		await p.getByLabel("署名").fill("测试");
		await p.getByLabel("简介").fill("同一条街上的两家书店。");
		await click("预览贡献内容");
		await by("通过共同好友的名片认识").waitFor();
		assert(!(await p.locator("body").innerText()).includes("也喜欢旧书吗"));
		await click("生成离线角色码");
		const qr = p.locator("details canvas").last();
		await qr.waitFor();
		const image = await qr.evaluate((el) => el.toDataURL());
		await go("my/profile-edit/qr/scan");
		await p
			.locator("input[type=file]")
			.first()
			.setInputFiles({
				name: "world.png",
				mimeType: "image/png",
				buffer: Buffer.from(image.split(",")[1], "base64"),
			});
		await click("查看详情");
		await by("旧书街故事").waitFor();
		await by("通过共同好友的名片认识").waitFor();
		await shot("world");
		await go("friend/a");
		await click("管理好友关系");
		await click("加入黑名单");
		await p
			.locator(".ant-modal-confirm-btns .ant-btn-primary,.ant-modal-footer .ant-btn-primary")
			.last()
			.click();
		await by("移出黑名单").waitFor();
		const blocked = await p.evaluate(async () => {
			const { startCall } = await import("/src/services/virtualCalls.ts");
			const { sendChatPayment } = await import("/src/services/chatCards.ts");
			const { sendDirectMessages } = await import("/src/services/chat.ts");
			const { plainChatContent } = await import("/src/services/chatStickers.ts");
			return Promise.all([
				startCall("a"),
				sendChatPayment("a", "transfer", "10", "", "deny"),
				sendDirectMessages("a", [
					{ content: plainChatContent("拒收"), emojiPreview: "", role: "friend" },
				]),
			]);
		});
		assert.deepEqual(blocked, [false, false, false]);
		await go("new-friends");
		await by("已删除和拉黑的朋友").waitFor();
		await shot("archive");
		await p.locator('a[href="/wechat/friend/a"]').first().click();
		await click("移出黑名单");
		await p.locator(".ant-modal-footer .ant-btn-primary").last().click();
		await by("管理好友关系").waitFor();
		await turn("再见", "晚安。[微信:block]");
		await by("申请恢复联系").waitFor();
		await p.getByPlaceholder("验证消息").fill("我们可以再聊聊吗？");
		await click("申请恢复联系");
		await by("发消息").waitFor();
		await p.evaluate(() => sessionStorage.setItem("smallIPhone.activeAccount", "d"));
		await p.goto(invitation[2]);
		await by("加入群聊").waitFor();
		await shot("invite");
		await click("加入群聊");
		await p.waitForURL(`**/wechat/groups/${group}`);
		await p.locator("header").first().waitFor();
		assert.equal(await p.getByText("入群前的秘密").count(), 0);
		assert.deepEqual(errors, []);
		console.log(
			"Friendship, introduction, private views, group management, card and wallet actions, blocking, appeal and invitation passed",
		);
	} catch (e) {
		console.error(p.url(), (await p.locator("body").innerText()).slice(-420), calls.length);
		await shot("failure");
		throw e;
	} finally {
		await browser.close();
	}
}
run().catch((e) => {
	console.error(e);
	process.exitCode = 1;
});
