const assert = require("node:assert/strict");
module.exports = async function discovery({ page, requests, respond, at }) {
	const enable = (enabled, paused = true) =>
		page.evaluate(
			async ([enabled, paused]) => {
				const { agentAutomationSettingsAtom, changeAgentChannel } = await import(
					"/src/pages/wechat/characters/agentAutomation.ts"
				);
				const { localSettings } = await import(
					"/src/pages/wechat/characters/automationPreferences.ts"
				);
				const { mainStore } = await import("/src/stateV2/store.ts");
				mainStore.set(
					agentAutomationSettingsAtom,
					changeAgentChannel({ ...localSettings(), paused }, "a", "moment", { enabled }),
				);
			},
			[enabled, paused],
		);
	await enable(true);
	const say = async (minute, move, text, detail) => {
		await at(minute);
		respond({
			action: "speak",
			text,
			move,
			thread: move === "propose" ? undefined : 1,
			share: move === "finish" ? "both" : undefined,
			detail,
		});
		await page.evaluate(async () => {
			const { readBonds, runPeer } = await import(
				"/src/pages/wechat/characters/independentSocial.ts"
			);
			const b = (await readBonds())[0];
			if (!(await runPeer(b, new AbortController().signal, async () => true)))
				throw Error(JSON.stringify(b));
		});
		return JSON.stringify(requests.at(-1));
	};
	const next = () =>
		page.evaluate(async () => {
			const { eventFor } = await import("/src/pages/wechat/characters/eventTriggers.ts");
			return (await eventFor("a", "moment", 0, Date.now()))?.story;
		});
	const start = await say(366, "propose", "下午一起去旧货市场看看？我带把绿伞。", "绿伞");
	assert.match(start, /共同朋友发的朋友圈评论区/);
	assert.match(start, /2030-06-12T10:01/);
	assert.doesNotMatch(start, /这人还挺细心/);
	const acceptance = await say(370, "accept", "走呀，等我关店。", "关店");
	assert.match(acceptance, /我带把绿伞/);
	await at(400);
	assert.equal(await next(), undefined);
	await say(731, "advance", "我看见那台蓝色的了，你在哪个摊？");
	const end = await say(735, "finish", "今天这一趟太值了，居然真找到了蓝色打字机。", "蓝色打字机");
	assert.match(end, /进展/);
	await at(748);
	assert.equal((await next())?.actor, "a");
	await page.evaluate(async () => {
		const { appDB } = await import("/src/db/appDatabase.ts");
		const { accountKey } = await import("/src/stateV2/identity.ts");
		const { readBonds } = await import("/src/pages/wechat/characters/independentSocial.ts");
		const { storyOpportunity, storyCue } = await import("/src/services/circleStories.ts");
		const get = () => storyOpportunity("a", "moment", 0, Date.now());
		const ticket = (await get()).story;
		const bonds = await readBonds();
		const advance = bonds[0].marks.find((m) => m.move === "advance");
		if (advance.shareTogether || !(await storyCue(ticket))) throw Error("unilateral sharing");
		const recordId = `direct:${advance.id}`;
		const contactId = accountKey("b", "a");
		await appDB.ignored.put({ contactId, recordId });
		if ((await get()) || (await storyCue(ticket))) throw Error("ignored private original");
		await appDB.ignored.delete([contactId, recordId]);
	});
	await enable(false);
	assert.equal(await next(), undefined);
	await enable(true);
	const caption = "阳生在旧货市场翻了半天，还真让他找着那台蓝色打字机了。";
	respond(caption);
	const id = await page.evaluate(async () => {
		const { createAgentDraft, publishAgentDraft } = await import(
			"/src/pages/wechat/characters/agentWorkspace.ts"
		);
		const draft = await createAgentDraft("a", "", "moment", new AbortController().signal, true);
		if (!draft.story?.pair || !(await publishAgentDraft(draft))) throw Error("publication failed");
		if (await publishAgentDraft({ ...draft, id: "duplicate" })) throw Error("published twice");
		return draft.id;
	});
	const prompt = JSON.stringify(requests.at(-1));
	assert.match(prompt, /阳生.*蓝色打字机/);
	assert.doesNotMatch(prompt, /彼此都愿意|绿伞|哪个摊|上心|这人还挺细心/);
	assert.equal(await next(), undefined);
	await page.reload();
	await page.getByRole("button", { name: "管理角色" }).waitFor();
	await at(749);
	const question = "你俩什么时候认识的呀？";
	const turn = async (person, input, momentId) => {
		respond("就在你那条下面呀。");
		await page.evaluate(
			async ([id, input, momentId]) => {
				const { sendChatMessage } = await import("/src/services/chat.ts");
				const { plainChatContent } = await import("/src/services/chatStickers.ts");
				const { requestRoleplayReply } = await import("/src/pages/wechat/conversation/roleplay.ts");
				if (
					!(await sendChatMessage(
						{ kind: "direct", id },
						{ role: "mine", emojiPreview: "", content: plainChatContent(input), momentId },
					)) ||
					!(await requestRoleplayReply(id))
				)
					throw Error("no reply");
			},
			[person, input, momentId],
		);
		return requests.at(-1)[0].content;
	};
	const direct = await turn("a", question);
	assert.match(direct, /当前聊天对象发的那条朋友圈评论区认识/);
	assert.match(direct, /2030-06-12T10:01.*2030-06-12T10:05/);
	assert.match(direct, /先留言.*初音.*接话.*阳生/);
	assert.doesNotMatch(direct, /绿伞|哪个摊|她对老物件很上心/);
	await at(750);
	respond("在评论区认识的。");
	await page.evaluate(
		async ([id, input]) => {
			const { postMomentComment } = await import("/src/services/moments.ts");
			const { plainChatContent } = await import("/src/services/chatStickers.ts");
			const { findAgentCommentTarget, createAgentComment, publishAgentComment } = await import(
				"/src/pages/wechat/characters/agentWorkspace.ts"
			);
			if (
				!(await postMomentComment(id, {
					id: "curious",
					fromUserId: "0",
					sendTimestamp: Date.now(),
					text: plainChatContent(input),
				}))
			)
				throw Error("comment");
			const target = await findAgentCommentTarget("a", Date.now(), new Set());
			if (target?.id !== id) throw Error(JSON.stringify(target));
			const draft = await createAgentComment("a", target, new AbortController().signal);
			if (!(await publishAgentComment(draft, target))) throw Error("no answer");
		},
		[id, question],
	);
	const publicReply = JSON.stringify(requests.at(-1));
	assert.match(publicReply, /留言提问的人发的朋友圈评论区认识/);
	assert.doesNotMatch(publicReply, /原帖线索|绿伞|哪个摊/);
	await at(762);
	await page.evaluate(async (id) => {
		const { readBonds } = await import("/src/pages/wechat/characters/independentSocial.ts");
		const { nextPeerTurn } = await import("/src/services/peerReactions.ts");
		const { setContactMemoryIgnored } = await import("/src/stateV2/contactMemory.ts");
		const b = (await readBonds())[0];
		if ((await nextPeerTurn(b, Date.now())).review !== id) throw Error("no observer turn");
		await setContactMemoryIgnored("b", `moment:${id}`, true);
		if ((await nextPeerTurn(b, Date.now())).review) throw Error("observer should not know");
		await setContactMemoryIgnored("b", `moment:${id}`, false);
	}, id);
	const complaint = "那条能删了吗？下回发之前能先问我一声吗？";
	const privateView = "被推到了人前，我有点难堪";
	respond({
		action: "speak",
		text: complaint,
		feeling: "annoyed",
		shift: "disagree",
		lasting: true,
		preference: "ask",
		view: privateView,
	});
	const bond = () =>
		page.evaluate(async () => {
			const { readBonds } = await import("/src/pages/wechat/characters/independentSocial.ts");
			return (await readBonds())[0];
		});
	await enable(false, false);
	for (let i = 0; i < 65 && !(await bond()).sharedMoments[0].response; i++) {
		await page.evaluate(() => window.dispatchEvent(new Event("world-change")));
		await page.waitForTimeout(70);
	}
	const reacted = await bond();
	assert.equal(reacted.sharedMoments[0].response?.view, privateView, JSON.stringify(reacted));
	assert.equal(reacted.marks.at(-1).actor, "b");
	assert.equal(reacted.marks.at(-1).shift, "disagree");
	assert.equal(reacted.nextSpeaker, "a");
	assert.match(JSON.stringify(requests.at(-1)), /刚看到对方发的朋友圈.*阳生在旧货市场/);
	await enable(true);
	const peer = async (minute, body, expected = true) => {
		await at(minute);
		respond(body);
		assert.equal(
			await page.evaluate(async () => {
				const { readBonds, runPeer } = await import(
					"/src/pages/wechat/characters/independentSocial.ts"
				);
				return runPeer((await readBonds())[0], new AbortController().signal, async () => true);
			}),
			expected,
		);
		return JSON.stringify(requests.at(-1));
	};
	await at(778);
	await require("./scene-moment-actions.cjs")({ page, respond, requests, id, at });
	const answer = await peer(778, {
		momentAction: "keep",
		action: "speak",
		text: "啊，我没想那么多。下次我会先问你。",
		shift: "repair",
	});
	assert.ok(answer.includes(complaint));
	assert.doesNotMatch(answer, /推到了人前|你那时自己的看法|刚看到对方发的朋友圈/);
	assert.equal((await bond()).sharedMoments[0].response.reply, (await bond()).marks.at(-1).id);
	await page.evaluate(async (id) => {
		const { storyForConversation, storyCue } = await import("/src/services/circleStories.ts");
		const cue = async (actor, comment) =>
			storyCue(await storyForConversation(actor, "", "", id, comment));
		const a = await cue("a", false);
		const b = await cue("b", false);
		if (
			!a.includes("尝试和好") ||
			a.includes("推到了人前") ||
			!b.includes("分歧") ||
			b.includes("下次我会先问你")
		)
			throw Error("mixed perspectives");
		if ((await cue("a", true)).includes("私下相处")) throw Error("private context leaked");
	}, id);
	const laterPeer = await say(1441, "propose", "要一起去看露天电影吗？");
	assert.match(laterPeer, /被推到了人前/);
	assert.match(laterPeer, /下次我会先问你/);
	await say(1445, "accept", "好，等我下班。");
	await say(1806, "advance", "刚进场，我在后排。");
	await say(1810, "finish", "这场露天电影，片尾曲真好听。", "露天电影");
	await at(1822);
	respond("露天电影散场了，歌还在脑子里转。");
	const post = await page.evaluate(async () => {
		const { createAgentDraft, publishAgentDraft } = await import(
			"/src/pages/wechat/characters/agentWorkspace.ts"
		);
		const draft = await createAgentDraft("a", "", "moment", new AbortController().signal, true);
		if (!draft.story?.pair || !(await publishAgentDraft(draft))) throw Error("anonymous post");
		return draft.id;
	});
	assert.match(JSON.stringify(requests.at(-1)), /希望发之前先问一声/);
	assert.doesNotMatch(JSON.stringify(requests.at(-1)), /推到了人前|下回发之前能/);
	const before = (await bond()).turns;
	const quiet = await peer(1835, { action: "pass", view: "这回她记得了" }, false);
	assert.match(quiet, /配文没点你的名/);
	const silent = await bond();
	assert.equal(silent.turns, before);
	assert.equal(silent.sharedMoments[1].response.view, "这回她记得了");
	assert.equal(silent.sharedMoments[1].response.message, undefined);
	await page.evaluate(async (post) => {
		const { previousReactions, nextPeerTurn } = await import("/src/services/peerReactions.ts");
		const { readBonds } = await import("/src/pages/wechat/characters/independentSocial.ts");
		const { storyForConversation } = await import("/src/services/circleStories.ts");
		const b = (await readBonds())[0];
		if ((await nextPeerTurn(b, Date.now())).review) throw Error("duplicate notice");
		if (await storyForConversation("a", "", "", post, true)) throw Error("revealed companion");
		if (JSON.stringify(await previousReactions(b, "a", Date.now())).includes("这回她记得了"))
			throw Error("read private thoughts");
	}, post);
	await page.evaluate(async () => {
		const { exportApplicationData, prepareRecovery } = await import("/src/db/backup.ts");
		await prepareRecovery(await exportApplicationData());
	});
	await page.clock.setFixedTime(new Date(2034, 4, 1, 14, 0));
	const later = await turn("b", "你跟初音那会儿是怎么认识的？");
	assert.match(later, /2030-06-12T10:01.*当前聊天对象发的那条朋友圈评论区认识/);
	assert.doesNotMatch(later, /这人还挺细心/);
	const recalled = await turn("a", "还记得旧货市场那次吗？");
	assert.match(recalled, /后来一起经历的事.*阳生在旧货市场/);
	const quoted = await turn("a", "我还记得这条，你们那时刚认识吗？", id);
	assert.match(quoted, /2030-06-12T10:01/);
	await page.evaluate(async (id) => {
		const { storyForConversation, storyCue } = await import("/src/services/circleStories.ts");
		const { updateFeedList } = await import("/src/stateV2/moments/index.ts");
		const lookup = () => storyForConversation("a", "", "", id);
		if (await storyForConversation("f", "", "", id)) throw Error("wrong timeline");
		const ticket = await lookup();
		if (!ticket) throw Error("missing ticket");
		await updateFeedList((posts) => posts.filter((p) => p.id !== "vintage"));
		if (await storyCue(ticket)) throw Error("stale meeting");
		const limited = await storyCue(await lookup());
		if (!limited || limited.includes("评论区认识")) throw Error("private source");
		await updateFeedList((posts) => posts.filter((p) => p.id !== id));
		if (await lookup()) throw Error("deleted post");
	}, id);
	console.log(
		"Independent outing, unilateral sharing, private disagreement, response, discretion and silence, first meeting recall, public follow-up, private question, years later, source removal passed",
	);
};
