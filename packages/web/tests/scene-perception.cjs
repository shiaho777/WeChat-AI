const assert = require("node:assert/strict");
module.exports = async function perception({ page, requests, respond }) {
	const at = (minute) =>
		page.clock.setFixedTime(new Date(new Date("2030-06-12T10:00:00").getTime() + minute * 60000));
	await page.evaluate(async () => {
		const { mainStore } = await import("/src/stateV2/store.ts");
		const { agentAutomationSettingsAtom, localSettings } = await import(
			"/src/pages/wechat/characters/automationPreferences.ts"
		);
		mainStore.set(agentAutomationSettingsAtom, { ...localSettings(), paused: true });
		const { saveBond } = await import("/src/pages/wechat/characters/independentSocial.ts");
		for (const peer of ["e", "other"])
			if (!(await saveBond(["m", peer], "从小认识", 60, true))) throw Error("bond");
	});
	const post = (id, via) =>
		page.evaluate(
			async ([id, via]) => {
				const { publishMoment, postMomentComment, setMomentLike } = await import(
					"/src/services/moments.ts"
				);
				const { plainChatContent } = await import("/src/services/chatStickers.ts");
				if (
					!(await publishMoment({
						id,
						userId: "m",
						sendTimestamp: Date.now(),
						content: { type: "text", text: plainChatContent("阿澄寄来的蓝色风铃") },
					}))
				)
					throw Error("post");
				if (
					via === "comment" &&
					!(await postMomentComment(id, {
						id: "look",
						fromUserId: "e",
						sendTimestamp: Date.now(),
						generated: true,
						text: plainChatContent("挺好看的"),
					}))
				)
					throw Error("comment");
				if (via === "like" && !(await setMomentLike(id, "e", true))) throw Error("like");
			},
			[id, via],
		);
	const change = async (id, op) => {
		respond(`嗯。[动态:1|${op}]`);
		await page.evaluate(async (id) => {
			const { sendChatMessage } = await import("/src/services/chat.ts");
			const { plainChatContent } = await import("/src/services/chatStickers.ts");
			const { requestRoleplayReply } = await import("/src/pages/wechat/conversation/roleplay.ts");
			if (
				!(await sendChatMessage(
					{ kind: "direct", id: "m" },
					{
						role: "mine",
						content: plainChatContent("这条先收起来吧，别告诉他是我问的。"),
						momentId: id,
						emojiPreview: "",
					},
				)) ||
				!(await requestRoleplayReply("m"))
			)
				throw Error("no action");
		}, id);
	};
	const status = () =>
		page.evaluate(async () => {
			const { readBonds } = await import("/src/pages/wechat/characters/independentSocial.ts");
			const { nextPeerTurn } = await import("/src/services/peerReactions.ts");
			const { peerSnapshot } = await import("/src/services/peerConversation.ts");
			const [b, other] = await readBonds();
			return {
				rows: b.sightings,
				turn: (await nextPeerTurn(b, Date.now())).perception,
				unseen: (await nextPeerTurn(other, Date.now())).perception,
				lines: (await peerSnapshot("e", "m", [])).lines,
			};
		});
	const run = async (body, expected = true) => {
		respond(body);
		const sent = await page.evaluate(async () => {
			const { readBonds, runPeer } = await import(
				"/src/pages/wechat/characters/independentSocial.ts"
			);
			return runPeer((await readBonds())[0], new AbortController().signal, async () => true);
		});
		assert.equal(sent, expected, JSON.stringify((await status()).rows));
		return JSON.stringify(requests.at(-1));
	};
	await post("keepsake", "comment");
	assert.equal((await status()).rows[0].via, "comment");
	assert.equal((await status()).turn, undefined);
	await at(2);
	await change("keepsake", "private");
	const first = await status();
	assert.equal(first.turn?.state, "missing", JSON.stringify(first));
	assert.equal(first.turn.viewer, "e");
	assert.equal(first.unseen, undefined);
	assert.doesNotMatch(JSON.stringify(first.rows), /蓝色风铃|挺好看的|private/);
	await page.evaluate(async () => {
		const { appDB } = await import("/src/db/appDatabase.ts");
		const key = ["e", "comment:keepsake:look"];
		await appDB.ignored.put({ contactId: key[0], recordId: key[1] });
	});
	assert.equal((await status()).turn, undefined);
	await page.evaluate(async () => {
		const { appDB } = await import("/src/db/appDatabase.ts");
		await appDB.ignored.delete(["e", "comment:keepsake:look"]);
	});
	const doubt = "是不是我那句让她不舒服了";
	const ask = await run({
		action: "speak",
		text: "我刚才评论的那条，怎么找不到了？",
		feeling: "worried",
		view: doubt,
		lasting: true,
	});
	assert.match(ask, /你在对方这条朋友圈下留过言.*回头找/);
	assert.doesNotMatch(ask, /蓝色风铃|仅自己可见|你自己做过的操作|别告诉他/);
	await at(7);
	const answer = await run({
		action: "speak",
		text: "跟你没关系。我想自己留着。",
		feeling: "calm",
	});
	assert.match(answer, /你自己做过的操作.*仅自己可见/);
	assert.doesNotMatch(answer, new RegExp(`${doubt}|蓝色风铃|别告诉他`));
	await at(70);
	const thought = await run({ action: "pass", view: "她说和我无关，这次先信她" }, false);
	assert.match(thought, new RegExp(`${doubt}.*跟你没关系.*重新判断`));
	assert.doesNotMatch(thought, /仅自己可见|你自己做过的操作|蓝色风铃/);
	const after = await status();
	respond("我问过她了。");
	await page.evaluate(async () => {
		const { sendChatMessage } = await import("/src/services/chat.ts");
		const { plainChatContent } = await import("/src/services/chatStickers.ts");
		const { requestRoleplayReply } = await import("/src/pages/wechat/conversation/roleplay.ts");
		if (
			!(await sendChatMessage(
				{ kind: "direct", id: "e" },
				{ role: "mine", content: plainChatContent("三笠那条朋友圈你看见了吗？"), emojiPreview: "" },
			)) ||
			!(await requestRoleplayReply("e"))
		)
			throw Error("no reply");
	});
	const personal = JSON.stringify(requests.at(-1));
	assert.match(personal, /你在对方这条朋友圈下留过言.*这次先信她/);
	assert.doesNotMatch(personal, /跟你没关系|改为仅自己可见|蓝色风铃|别告诉他/);
	assert.equal(after.lines.length, 2);
	assert.match(after.rows[0].notice.view, /这次先信她/);
	assert.ok(after.rows[0].notice.considered);
	await at(131);
	assert.equal((await status()).turn, undefined);
	await post("quiet", "like");
	await change("quiet", "delete");
	const quiet = await run({ action: "pass", view: "她可能改主意了" }, false);
	assert.match(quiet, /点过赞/);
	assert.doesNotMatch(quiet, /你自己做过的操作|蓝色风铃/);
	assert.equal((await status()).lines.length, 2);
	await at(192);
	assert.equal((await status()).turn, undefined);
	await page.evaluate(async () => {
		const { exportApplicationData, prepareRecovery } = await import("/src/db/backup.ts");
		await prepareRecovery(await exportApplicationData());
	});
	await page.reload();
	await page.getByText("三笠", { exact: true }).first().waitFor();
	assert.equal((await status()).turn, undefined);
	const later = await run({ action: "speak", text: "还去训练吗？" });
	assert.doesNotMatch(later, /她可能改主意了|这次先信她|蓝色风铃/);
	await at(196);
	await post("edit", "read");
	await run({ action: "pass" }, false);
	assert.equal((await status()).rows.find((r) => r.id === "edit")?.via, "read");
	await at(197);
	await change("edit", "anonymize");
	await at(257);
	assert.equal((await status()).turn?.state, "edited");
	const edited = await run({ action: "pass", view: "她把名字改了" }, false);
	assert.match(edited, /配文和上次看到的不一样了/);
	assert.doesNotMatch(edited, /阿澄寄来的蓝色风铃|别告诉他/);
	const hide = (hidden) =>
		page.evaluate(async (hidden) => {
			const { updateFeedList } = await import("/src/stateV2/moments/index.ts");
			await updateFeedList((items) =>
				items.map((p) =>
					p.id === "edit"
						? { ...p, audience: hidden ? { type: "exclude", ids: ["e"] } : undefined }
						: p,
				),
			);
		}, hidden);
	await at(318);
	assert.equal((await status()).turn, undefined);
	await hide(true);
	assert.equal((await status()).turn?.state, "missing");
	await hide(false);
	assert.equal((await status()).turn, undefined);
	await hide(true);
	await run({ action: "pass", view: "我是不是说错话了" }, false);
	await hide(false);
	await at(379);
	assert.equal((await status()).turn?.state, "returned");
	const restored = await run({ action: "pass", view: "刚才想多了" }, false);
	assert.match(restored, /又能看到了.*我是不是说错话了/);
	await at(440);
	assert.equal((await status()).turn, undefined);
	await hide(true);
	const count = (await status()).lines.length;
	await page.route(
		"**/world-model/chat/completions",
		async (route) => {
			await hide(false);
			await route.fallback();
		},
		{ times: 1 },
	);
	respond({ action: "speak", text: "你又把我屏蔽了？" });
	const stale = await page.evaluate(async () => {
		const { readBonds, runPeer } = await import(
			"/src/pages/wechat/characters/independentSocial.ts"
		);
		try {
			return !(await runPeer(
				(
					await readBonds()
				)[0],
				new AbortController().signal,
				async () => true,
			));
		} catch (e) {
			if (e instanceof Error && e.constructor.name === "StaleAgentContext") return true;
			throw e;
		}
	});
	assert.ok(stale);
	const unchanged = await status();
	assert.equal(unchanged.lines.length, count);
	assert.equal(unchanged.turn, undefined);
	assert.equal(unchanged.rows.find((m) => m.id === "edit").notice.state, "returned");
	console.log(
		"Missing post, private inference, author perspective, reconsideration, silence, edited and restored posts, stale reply rollback, backup and no repeated notices passed",
	);
};
