const assert = require("node:assert/strict");
module.exports = async function actions({ page, requests, respond }) {
	await page.evaluate(async () => {
		const { saveContact } = await import("/src/services/contacts.ts");
		await saveContact(
			{
				id: "q",
				nickname: "沈檐",
				roleplay: {
					enabled: true,
					persona: "修相机的，慢热，怕丢脸，偶尔事后会偷偷补救。",
					replyMode: "manual",
					stickersEnabled: false,
				},
			},
			true,
		);
		const { publishMoment } = await import("/src/services/moments.ts");
		const { plainChatContent } = await import("/src/services/chatStickers.ts");
		for (const [id, userId, text] of [
			["own", "0", "我自己的"],
			["other", "m", "别人的"],
			["camera", "q", "阿澄拍的老相机"],
			["cat", "q", "猫睡醒了"],
			["rain", "q", "下雨了"],
		]) {
			if (
				!(await publishMoment({
					id,
					userId,
					content: { type: "text", text: plainChatContent(text) },
					sendTimestamp: Date.now() - 60000,
					comments: [
						{
							id: "c",
							fromUserId: "0",
							sendTimestamp: Date.now(),
							text: plainChatContent("拍得不错"),
						},
					],
					likeUserIds: ["0"],
				}))
			)
				throw Error(id);
		}
	});
	const turn = async (input, answer, momentId) => {
		respond(answer);
		return page.evaluate(
			async ([input, momentId]) => {
				const { sendChatMessage } = await import("/src/services/chat.ts");
				const { plainChatContent } = await import("/src/services/chatStickers.ts");
				const { requestRoleplayReply } = await import("/src/pages/wechat/conversation/roleplay.ts");
				const { readDirectTail } = await import("/src/stateV2/conversation/core.ts");
				const { getSlateText } = await import("/src/wechatComponents/SlateText/utils.tsx");
				if (
					!(await sendChatMessage(
						{ kind: "direct", id: "q" },
						{ role: "mine", emojiPreview: "", content: plainChatContent(input), momentId },
					))
				)
					return "blocked";
				if (!(await requestRoleplayReply("q"))) return "failed";
				const last = (await readDirectTail("q", 1)).at(-1);
				return getSlateText(last.textContent);
			},
			[input, momentId],
		);
	};
	const post = async (id) =>
		page.evaluate(async (id) => {
			const { appDB } = await import("/src/db/appDatabase.ts");
			const { getFeedValueSnapshot } = await import("/src/stateV2/moments/index.ts");
			const { getSlateText } = await import("/src/wechatComponents/SlateText/utils.tsx");
			const p = (await appDB.state.get("feedList")).value.find((p) => p.id === id);
			return (
				p && {
					caption: getSlateText(p.content.text),
					visible: !!getFeedValueSnapshot(id),
					audience: p.audience?.type,
					likes: p.likeUserIds,
					comments: p.comments?.length,
				}
			);
		}, id);
	assert.equal(await turn("删掉", "嗯。", "other"), "blocked");
	assert.equal(await turn("删掉", "嗯。", "own"), "blocked");
	assert.equal(
		await turn("你那条老相机的朋友圈能不提我的名字吗？", "行，名字拿掉了。\n[动态:1|anonymize]"),
		"行，名字拿掉了。",
	);
	assert.match(JSON.stringify(requests.at(-1)), /去名后/);
	assert.deepEqual(await post("camera"), {
		caption: "朋友拍的老相机",
		visible: true,
		audience: undefined,
		likes: ["0"],
		comments: 1,
	});
	assert.equal(
		await turn("这条能删吗？", "我还挺喜欢这张的。[动态:1|keep]", "cat"),
		"我还挺喜欢这张的。",
	);
	assert.equal((await post("cat")).visible, true);
	assert.equal(
		await turn("那就别让别人看了吧", "我自己留着。[动态:1|private]", "cat"),
		"我自己留着。",
	);
	assert.equal((await post("cat")).audience, "private");
	assert.equal((await post("cat")).visible, false);
	assert.equal(await turn("这条呢？", "删了。[动态:2|delete]", "rain"), "failed");
	assert.equal((await post("rain")).visible, true);
	assert.equal(await turn("还是删掉吧", "删了。[动态:1|delete]", "rain"), "删了。");
	assert.equal(await post("rain"), undefined);
	assert.ok((await post("own")).visible && (await post("other")).visible);
	await page.evaluate(async () => {
		const { publishAgentDraft } = await import("/src/pages/wechat/characters/agentWorkspace.ts");
		const { agentAutomationSettingsAtom, changeAgentChannel } = await import(
			"/src/pages/wechat/characters/agentAutomation.ts"
		);
		const { mainStore } = await import("/src/stateV2/store.ts");
		const { localSettings } = await import("/src/pages/wechat/characters/automationPreferences.ts");
		const { exportApplicationData, prepareRecovery } = await import("/src/db/backup.ts");
		if (
			!(await publishAgentDraft({
				id: "regret",
				characterId: "q",
				action: "moment",
				text: "刚修好的胶片机，又给摔了。",
			}))
		)
			throw Error("no draft");
		await prepareRecovery(await exportApplicationData());
		const settings = changeAgentChannel({ ...localSettings(), paused: false }, "q", "moment", {
			enabled: true,
			minutes: 60,
		});
		settings.characters.q.moment.initialAt = Date.now() + 86400000;
		mainStore.set(agentAutomationSettingsAtom, settings);
	});
	const count = requests.length;
	respond({ action: "pass", momentAction: "delete" });
	await page.clock.setFixedTime(new Date("2030-06-12T10:25:00"));
	await page.evaluate(() => window.dispatchEvent(new Event("world-change")));
	for (let i = 0; i < 30 && (await post("regret")); i++) {
		await page.evaluate(() => window.dispatchEvent(new Event("world-change")));
		await page.waitForTimeout(100);
	}

	assert.equal(await post("regret"), undefined);
	assert.equal(requests.length, count + 1);
	assert.match(JSON.stringify(requests.at(-1)), /偷偷补救.*处理自己发的动态.*胶片机/);
	assert.doesNotMatch(JSON.stringify(requests.at(-1)), /拿掉了|老相机/);
	await page.reload();
	await page.getByText("沈檐", { exact: true }).first().waitFor();
	assert.equal(await post("regret"), undefined);
	assert.equal((await post("camera")).caption, "朋友拍的老相机");
	assert.equal((await post("cat")).visible, false);
	assert.equal(await turn("刚才那条朋友圈怎么没了？", "我后来删了。"), "我后来删了。");
	assert.match(JSON.stringify(requests.at(-1)), /记得的朋友圈操作.*10:25.*delete/);
	assert.doesNotMatch(JSON.stringify(requests.at(-1)), /刚修好的胶片机/);
	await page.evaluate(async () => {
		const { saveBond } = await import("/src/pages/wechat/characters/independentSocial.ts");
		const { publishMoment } = await import("/src/services/moments.ts");
		const { plainChatContent } = await import("/src/services/chatStickers.ts");
		const { savePeerExchange } = await import("/src/services/peerConversation.ts");
		const { appDB } = await import("/src/db/appDatabase.ts");
		if (!(await saveBond(["m", "e"], "朋友", 60, true))) throw Error("bond");
		await publishMoment({
			id: "ordinary",
			userId: "m",
			sendTimestamp: Date.now(),
			content: { type: "text", text: plainChatContent("艾伦把围巾落我这儿了。") },
		});
		await appDB.transaction("rw", appDB.messages, appDB.state, async () => {
			if (
				!(await savePeerExchange(
					{
						sender: "e",
						recipient: "m",
						text: "围巾那条朋友圈先别让大家看到了，行吗？",
						tail: null,
					},
					"scarf",
					Date.now(),
				))
			)
				throw Error("chat");
		});
	});
	await page.clock.setFixedTime(new Date("2030-06-12T10:27:00"));
	respond({ action: "pass", momentAction: "private" });
	assert.ok(
		await page.evaluate(async () => {
			const { readBonds, runPeer } = await import(
				"/src/pages/wechat/characters/independentSocial.ts"
			);
			return runPeer((await readBonds())[0], new AbortController().signal, async () => true);
		}),
		JSON.stringify(requests.at(-1)).slice(-500),
	);
	assert.equal((await post("ordinary")).audience, "private");
	assert.ok((await post("other")).visible);
	await page.evaluate(async () => {
		const { sendDirectMessages } = await import("/src/services/chat.ts");
		const { plainChatContent } = await import("/src/services/chatStickers.ts");
		const { postMomentComment } = await import("/src/services/moments.ts");
		const { momentTarget } = await import("/src/services/momentActions.ts");
		const { getFeedValueSnapshot } = await import("/src/stateV2/moments/index.ts");
		const { readDirectTail } = await import("/src/stateV2/conversation/core.ts");
		const target = momentTarget(getFeedValueSnapshot("camera"));
		await sendDirectMessages("q", [
			{
				id: "question",
				role: "mine",
				emojiPreview: "",
				content: plainChatContent("删了吗？"),
				momentId: "camera",
			},
		]);
		await postMomentComment("camera", {
			id: "new",
			fromUserId: "0",
			text: plainChatContent("等等"),
			sendTimestamp: Date.now(),
		});
		let rejected = false;
		try {
			await sendDirectMessages("q", [
				{
					id: "stale",
					expectedLastId: "question",
					replyAnchor: "question",
					role: "friend",
					emojiPreview: "",
					content: plainChatContent("删了。"),
					momentChange: { target, op: "delete" },
				},
			]);
		} catch (e) {
			if (!String(e).includes("Stale moment")) throw e;
			rejected = true;
		}
		if (!rejected || (await readDirectTail("q", 1)).at(-1).id !== "question")
			throw Error("stale reply");
	});
	assert.equal((await post("camera")).comments, 2);
	console.log(
		"Custom character direct decisions, ownership, atomic actions, backup, autonomous review and reload passed",
	);
};
