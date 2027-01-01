const assert = require("node:assert/strict");
const circleFixture = require("./circle-fixture.cjs");
async function privateStory({ page, button, tick, shot, root }) {
	await button("私下聊").click();
	await button("建群并开启互动").click();
	await button("管理").waitFor();
	await tick("12T10:02", {
		action: "speak",
		text: "要不咱们做套植物拓印？明天我带叶子。",
		move: "propose",
		detail: "植物拓印",
		shift: "trust",
		lasting: true,
		share: "both",
		to: 2,
	});
	await tick("12T10:04", {
		action: "speak",
		text: "好，我备好宣纸。",
		move: "accept",
		thread: 1,
		detail: "宣纸",
		share: "both",
		to: 3,
	});
	await tick("12T10:06", {
		action: "speak",
		text: "我把墨水带过去。",
		move: "advance",
		thread: 1,
		to: 1,
	});
	await page.getByText(/设置谁会主动分享/).click();
	await button("利威尔 · 主动私聊").click();
	await button("利威尔 · 有事早聊").click();
	const text = "今天想试试植物拓印，刚才在路边捡到一片像扇子的叶子。";
	const prompt = await tick("12T10:29", `我走路都开始低头了[下一条]${text}`);
	assert.match(prompt, /植物拓印/);
	assert.doesNotMatch(prompt, /宣纸|明天我带叶子|墨水/);
	await page.evaluate(async () => {
		const { appDB } = await import("/src/db/appDatabase.ts");
		const { storyForConversation, storyOpportunity, storyCue } = await import(
			"/src/services/circleStories.ts"
		);
		const room = (await appDB.rooms.toArray()).find((r) => r.circle);
		const event = (await appDB.state.get("agentAutomationRuntime")).value.activity[0];
		const info = room.circle.marks[0].detail;
		if (
			event.trigger !== "circleStory" ||
			event.action !== "initiative" ||
			info?.scope !== "chat" ||
			!info.told?.id.endsWith(":part:2")
		)
			throw Error(JSON.stringify([event, info]));
		if (
			(await storyOpportunity("1", "moment", 0, Date.now())) ||
			(await storyForConversation("2", "植物拓印", ""))
		)
			throw Error("Chat-only material reached someone else");
		const ref = await storyForConversation("1", "后来呢", "植物拓印");
		if (!ref || !(await storyCue(ref))) throw Error("Lost the private story");
	});
	await page.clock.setFixedTime(new Date("2034-06-12T10:29:00"));
	await page.evaluate(async () => {
		const { appDB } = await import("/src/db/appDatabase.ts");
		const { storyOpportunity, storyForConversation, storyCue } = await import(
			"/src/services/circleStories.ts"
		);
		const { setContactMemoryIgnored } = await import("/src/stateV2/contactMemory.ts");
		const room = (await appDB.rooms.toArray()).find((r) => r.circle);
		const info = room.circle.marks[0].detail;
		const ref = await storyForConversation("1", "那次的植物拓印还留着吗？", "");
		if (
			!ref ||
			!(await storyCue(ref))?.includes("植物拓印") ||
			(await storyOpportunity("1", "initiative", 0, Date.now())) ||
			(await storyForConversation("1", "你最近怎么样？", "")) ||
			(await storyForConversation("2", "植物拓印", ""))
		)
			throw Error("Wrong audience or time for past shared story");
		await setContactMemoryIgnored("1", `direct:${info.told.id}`, true);
		if (await storyCue(ref)) throw Error("Forgotten story still available");
	});
	await page.goto(`${root}/wechat/conversation/1`);
	await page.getByText(text, { exact: true }).last().waitFor();
	await shot("story-initiative");
}
async function publicStory({ page, button, tick, model, shot, root, requests }) {
	await button("私聊和朋友圈").waitFor();
	await page.getByLabel("允许群友聊起我在相关公开动态下的留言").check();
	await button("建群并开启互动").click();
	await button("管理").waitFor();
	const settingsURL = page.url();
	const first = await tick("12T10:02", {
		action: "speak",
		text: "我想试试蓝鲸封面，下午两点拿样张，群里投个票？",
		detail: "蓝鲸封面",
		share: "both",
		move: "propose",
		when: "2030-06-12T14:00",
		to: 2,
	});
	assert.match(first, /可分享的生活细节/);
	await tick("12T10:04", {
		action: "speak",
		text: "行，我来写手绘标题，给尾巴留点空。",
		detail: "手绘标题",
		share: "both",
		move: "accept",
		thread: 1,
		to: 3,
	});
	await tick("12T10:06", {
		action: "speak",
		text: "我重新做了橘色衬纸，试试。",
		detail: "橘色衬纸",
		share: "chat",
		move: "advance",
		thread: 1,
		to: 1,
	});
	await page.getByText(/设置谁会主动分享/).click();
	await button("利威尔 · 发动态").click();
	await button("利威尔 · 有事早聊").click();
	await shot("story-settings");
	const storyText = "今天在等蓝鲸封面的第一版样张。雷姆写的标题，笔画末尾还有点像浪花。";
	const outgoing = await tick("12T10:29", storyText);
	assert.match(outgoing, /蓝鲸封面/);
	assert.match(outgoing, /雷姆/);
	assert.match(outgoing, /手绘标题/);
	assert.doesNotMatch(outgoing, /橘色衬纸|群里投个票|群名|印厂周五|给尾巴留点空/);
	const post = await page.evaluate(async () => {
		const { appDB } = await import("/src/db/appDatabase.ts");
		const room = (await appDB.rooms.toArray()).find((r) => r.circle);
		const event = (await appDB.state.get("agentAutomationRuntime")).value.activity[0];
		if (
			!room.circle.marks[0].detail?.told ||
			event.trigger !== "circleStory" ||
			event.action !== "moment"
		)
			throw Error(JSON.stringify([event, room.circle]));
		const { storyOpportunity, storyForConversation, storyCue } = await import(
			"/src/services/circleStories.ts"
		);
		if (
			(await storyOpportunity("1", "initiative", 0, Date.now())) ||
			(await storyOpportunity("2", "initiative", 0, Date.now()))
		)
			throw Error("Duplicate update");
		const id = room.circle.marks[0].detail.told.id;
		const { findAgentCommentTarget } = await import(
			"/src/pages/wechat/characters/agentWorkspace.ts"
		);
		const target = await findAgentCommentTarget("2", Date.now(), new Set());
		if (target?.id !== id) throw Error("Story missing from Moments");
		const ref = await storyForConversation("3", "最近在忙什么", "", id, true);
		if (ref) throw Error("Chat-only material used in a public comment");
		const reply = await storyCue(await storyForConversation("2", "", "", id, true));
		if (!reply.includes("手绘标题") || reply.includes("橘色衬纸")) throw Error(reply);
		const { exportApplicationData, prepareRecovery } = await import("/src/db/backup.ts");
		const data = JSON.parse(JSON.stringify(await exportApplicationData()));
		await prepareRecovery(data);
		data.tables.rooms.find((r) => r.circle).circle.marks[0].detail.length = 90;
		if (
			await prepareRecovery(data).then(
				() => true,
				() => false,
			)
		)
			throw Error("Invalid range");
		return id;
	});
	model.content = "尾巴我留了三毫米，够它游出去。";
	await page.evaluate(async (post) => {
		const { findAgentCommentTarget, createAgentComment, publishAgentComment } = await import(
			"/src/pages/wechat/characters/agentWorkspace.ts"
		);
		const target = await findAgentCommentTarget("2", Date.now(), new Set());
		if (target.id !== post) throw Error("Wrong post");
		const draft = await createAgentComment("2", target, new AbortController().signal);
		if (!(await publishAgentComment(draft, target))) throw Error("Comment failed");
	}, post);
	assert.match(JSON.stringify(requests.at(-1)), /手绘标题/);
	await page.evaluate(async (post) => {
		const { appDB } = await import("/src/db/appDatabase.ts");
		const { sharedPosts } = await import("/src/services/circleStore.ts");
		const { postMomentComment } = await import("/src/services/moments.ts");
		const { plainChatContent } = await import("/src/services/chatStickers.ts");
		const room = (await appDB.rooms.toArray()).find((r) => r.circle);
		if (
			!(await postMomentComment(post, {
				id: "my-note",
				fromUserId: "0",
				text: plainChatContent("以后能做成书签吗？"),
				sendTimestamp: Date.now(),
			}))
		)
			throw Error("Could not leave comment");
		const noFeedback = await sharedPosts(["1", "2", "3"], {
			...room,
			circle: { ...room.circle, feedback: false },
		});
		if (JSON.stringify(noFeedback).includes("书签"))
			throw Error("Shared a comment without permission");
		const { setContactMemoryIgnored } = await import("/src/stateV2/contactMemory.ts");
		const key = `comment:${post}:my-note`;
		await setContactMemoryIgnored("2", key, true);
		if (JSON.stringify(await sharedPosts(["1", "2", "3"], room)).includes("书签"))
			throw Error("Ignored reply reached the group");
		await setContactMemoryIgnored("2", key, false);
	}, post);
	const next = await tick("12T14:00", {
		action: "speak",
		text: "样张到了，咱们定银色书脊这版吧，已经送印了。",
		detail: "银色书脊",
		share: "chat",
		move: "finish",
		thread: 1,
	});
	assert.match(next, /蓝鲸封面/);
	assert.match(next, /书签/);
	assert.match(next, /三毫米/);
	await page.goto(`${root}/wechat/moments/${post}`);
	await page.getByText(storyText, { exact: true }).waitFor();
	await button("动态操作").click();
	await button("私聊").waitFor();
	await shot("story-moment");
	await button("私聊").click();
	await page.waitForURL("**/wechat/conversation/1?moment=*");
	const quote = page.getByRole("link", { name: /朋友圈.*蓝鲸/ });
	await quote.waitFor();
	await page.getByRole("textbox", { name: "发消息", exact: true }).waitFor();
	await shot("story-quote");
	const input = page.getByRole("textbox", { name: "发消息", exact: true });
	await input.waitFor();
	model.content = "印了！最后还是用了银色书脊。放在窗边一转，像鲸鱼翻了个身。";
	await input.fill("后来呢，定下来了没？");
	await button("发送").click();
	await page.getByText(model.content, { exact: true }).last().waitFor();
	await quote.waitFor();
	assert(!new URL(page.url()).searchParams.has("moment"));
	const chat = JSON.stringify(requests.at(-1));
	assert.match(chat, /银色书脊/);
	assert.match(chat, /第一版样张/);
	assert.match(chat, /办完/);
	assert.doesNotMatch(chat, /橘色衬纸|已经送印了|印厂周五|群里投个票/);
	const sequel = await tick("12T14:02", {
		action: "speak",
		text: "下周要不要一起试试鲸鱼书签？",
		detail: "鲸鱼书签",
		share: "both",
		move: "propose",
		after: 1,
		to: 3,
	});
	assert.match(sequel, /送印了/);
	assert.doesNotMatch(sequel, /定下来了没|窗边一转/);
	model.content = "雷姆刚提了个主意，想把那只鲸做成书签。还没定，我已经开始翻纸样了。";
	if (!(await input.isVisible())) await button("可按住 转文字").click();
	await input.fill("那雷姆呢？你们还有别的打算吗？");
	await button("发送").click();
	await page.getByText(model.content, { exact: true }).last().waitFor();
	const continued = JSON.stringify(requests.at(-1));
	assert.match(continued, /鲸鱼书签/);
	assert.match(continued, /后续/);
	assert.doesNotMatch(continued, /橘色衬纸|下周要不要一起试试/);
	await shot("story-chat");
	await page.evaluate(async (post) => {
		const { appDB } = await import("/src/db/appDatabase.ts");
		const { storyForConversation, storyCue } = await import("/src/services/circleStories.ts");
		const { setCircleEnabled } = await import("/src/services/circleStore.ts");
		const { removeMoment } = await import("/src/services/moments.ts");
		const { proposedDetail } = await import("/src/services/socialStory.ts");
		const room = (await appDB.rooms.toArray()).find((r) => r.circle);
		const follow = room.circle.marks.at(-1);
		const angle = await storyForConversation(follow.actor, "蓝鲸封面还有后续吗", "");
		const cue = angle && (await storyCue(angle));
		const shared = await storyForConversation("1", "你跟雷姆合作得怎么样？", "");
		if (!shared || !(await storyCue(shared))?.includes("手绘标题") || follow.actor !== "2")
			throw Error("Didn't connect companion");
		if (await storyForConversation(follow.actor, "我最近好难过", ""))
			throw Error("Interrupted an unrelated conversation");
		if (!cue?.includes("鲸鱼书签") || !cue.includes("蓝鲸封面") || cue.includes("银色书脊"))
			throw Error(JSON.stringify([follow, cue]));
		if (room.circle.marks.find((m) => m.move === "finish").detail.told?.via !== "chat")
			throw Error("Reply wasn't stored");
		if (
			proposedDetail("这是我的秘密蓝鲸", "蓝鲸", "both", "both") ||
			proposedDetail("我在画画", "猜的", "both", "both") ||
			proposedDetail("我在画画", "画画", "both", "off")
		)
			throw Error("Untrusted detail accepted");
		const ref = await storyForConversation("1", "蓝鲸怎么样啦", "", "");
		if (!ref || !(await storyCue(ref))?.includes("银色书脊"))
			throw Error("Earlier detail did not resolve to later outcome");
		await setCircleEnabled(room.id, false);
		if (await storyCue(ref)) throw Error("Paused story still visible");
		await setCircleEnabled(room.id, true);
		await removeMoment(post);
		if (await storyForConversation("1", "后来呢", "", post))
			throw Error("Revoked post still supplied a story");
	}, post);
	await page.getByText("这条朋友圈已不可见").waitFor();
	await page.goto(settingsURL);
	await button("管理").click();
	await button("留在群里").click();
	await page.locator("form").first().getByRole("button", { name: "保存", exact: true }).click();
	await button("设置故事分享").waitFor();
	assert.equal(
		await page.evaluate(async () =>
			(await (await import("/src/db/appDatabase.ts")).appDB.rooms.toArray()).some((r) =>
				r.circle?.marks.some((m) => m.detail),
			),
		),
		false,
	);
	console.log(
		"Circle stories, personal perspectives, private post replies, late outcomes, privacy changes and backup passed",
	);
}
circleFixture(privateStory)
	.then(() => circleFixture(publicStory))
	.catch((error) => {
		console.error(error);
		process.exitCode = 1;
	});
