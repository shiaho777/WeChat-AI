const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";
const plan = JSON.stringify({
	scenes: [
		{ time: "08:00", event: "没睡好，把模型屋顶粘反了。", mood: "有点懊恼", share: false },
		{ time: "12:00", event: "给修好的小屋装上了第一盏灯。", mood: "松了口气", share: true },
		{ time: "18:00", event: "从纸箱里翻出一包木屑。", mood: "好奇", share: false },
	],
	tomorrow: "试着用木屑铺条小路",
});
async function test() {
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "zh-CN" });
	const page = await ctx.newPage();
	const errors = [];
	const calls = [];
	page.on("pageerror", (err) => errors.push(err.message));
	page.setDefaultTimeout(18000);
	const time = async (value) => page.clock.setFixedTime(new Date(`2030-06-${value}:00`));
	const shot = async (name) => {
		if (process.env.TOGETHER_SCREENSHOTS)
			await page.screenshot({
				animations: "disabled",
				path: `${process.env.TOGETHER_SCREENSHOTS}/${name}.png`,
			});
	};
	await ctx.route(
		(url) => url.origin !== new URL(root).origin,
		(r) => r.abort(),
	);
	let content = plan;
	await ctx.route("**/story-test/chat/completions", async (route) => {
		const messages = route.request().postDataJSON().messages;
		calls.push(JSON.stringify(messages));
		const answer =
			messages.at(-1).content.includes("可选行动") && content === plan
				? JSON.stringify({ action: "wait" })
				: content === "小屋亮灯了。" && messages.at(-1).content.includes("可选行动")
					? JSON.stringify({ action: "moment" })
					: content;
		await route.fulfill({ json: { choices: [{ message: { content: answer } }] } });
	});
	const button = (name) => page.getByRole("button", { name, exact: true });
	const toggle = async (name) => {
		const control = page.getByRole("switch", { name, exact: true });
		await control.click();
		await page.getByRole("switch", { name, exact: true, checked: true }).waitFor();
	};
	const wake = async () => page.evaluate(() => window.dispatchEvent(new Event("world-change")));
	try {
		await time("12T10:00");
		await page.goto(`${root}/src/i18n/locales/zh-CN.json`);
		await page.evaluate(
			(root) =>
				localStorage.setItem(
					"roleplayApiSettings",
					JSON.stringify({
						defaultId: "study",
						characterBindings: {},
						configs: [
							{
								id: "study",
								name: "study",
								apiKey: "",
								model: "test",
								protocol: "openai",
								provider: "custom",
								baseUrl: `${root}/story-test`,
							},
						],
					}),
				),
			root,
		);
		await page.goto(`${root}/wechat`);
		await button("添加第一位好友").click();
		await page.getByRole("button", { name: /利威尔.*进击的巨人/ }).click();
		await button("添加并聊天").click();
		await page.waitForURL("**/wechat/conversation/*");
		const actor = page.url().split("/").pop();
		await button("角色回复设置").click();
		const link = page.getByRole("link", { name: "相处日常" });
		await link.evaluate((el) =>
			el
				.closest(".ant-drawer-content-wrapper")
				?.getAnimations()
				.forEach((a) => a.finish()),
		);
		await link.click();
		await toggle("让 TA 安排自己的生活");
		await wake();
		await page.getByText("没睡好，把模型屋顶粘反了。").waitFor();
		assert.equal(calls.length, 1);
		assert.doesNotMatch(calls[0], /由你负责看管的艾伦|蓝伞/);
		assert.doesNotMatch(await page.locator("body").innerText(), /第一盏灯|木屑/);
		const result = await page.evaluate(async (id) => {
			const { sendDirectMessages } = await import("/src/services/chat.ts");
			const { plainChatContent } = await import("/src/services/chatStickers.ts");
			const { publishMoment, changeMomentAudience, postMomentComment } = await import(
				"/src/services/moments.ts"
			);
			const { recallContactMemory, contactRecallIsCurrent, setContactMemoryIgnored } = await import(
				"/src/stateV2/contactMemory.ts"
			);
			const { eventFor } = await import("/src/pages/wechat/characters/eventTriggers.ts");
			const send = (key, text) =>
				sendDirectMessages(id, [{ id: key, content: plainChatContent(text), emojiPreview: "" }]);
			const recall = (q, source = "direct") =>
				recallContactMemory(id, { kind: "private" }, q, { source });
			await send("first", "我们第一次见面是在旧书店。");
			await send("old", "我喜欢吃香菜。");
			await send("old-name", "以后叫我阿梨吧");
			const old = await recall("吃香菜");
			await send("new", "我现在不喜欢吃香菜了。");
			await send("new-name", "以后叫我阿澄吧");
			const recent = JSON.stringify(
				(await recall("兵长我们第一次见面吗？今天点外卖吃什么？")).memories,
			);
			const valid = await contactRecallIsCurrent(old.recall);
			await send("career", "我明天要去面试了。");
			const later = Date.now() + 33 * 3600000;
			const milestone = await eventFor(id, "initiative", 0, later);
			await send("cancel", "面试取消了");
			const cancelled = await eventFor(id, "initiative", 0, later);
			const post = {
				id: "rain",
				userId: "0",
				sendTimestamp: Date.now(),
				audience: { type: "include", ids: [id] },
				content: { type: "text", text: plainChatContent("躲雨的屋檐还在。") },
			};
			await publishMoment(post);
			await postMomentComment("rain", {
				id: "line",
				fromUserId: id,
				text: plainChatContent("转角那家店？"),
				sendTimestamp: Date.now(),
			});
			await postMomentComment("rain", {
				id: "answer",
				fromUserId: "0",
				replyCommentId: "line",
				replyUserId: id,
				text: plainChatContent("嗯，招牌都褪色了。"),
				sendTimestamp: Date.now(),
			});
			const thread = await recall("朋友圈那条招牌褪色的评论", "moments");
			const shared = await recallContactMemory(id, { kind: "moments" }, "招牌褪色，旧书店");
			await setContactMemoryIgnored(id, "comment:rain:line", true);
			const hidden = await recall("招牌褪色", "moments");
			const changed = await contactRecallIsCurrent(thread.recall);
			await changeMomentAudience("rain", { type: "private" });
			const revoked = await contactRecallIsCurrent(hidden.recall);
			await publishMoment({
				...post,
				id: "new-post",
				sendTimestamp: Date.now() + 60000,
				content: { type: "text", text: plainChatContent("终于拿到北岸工作室的 offer 了！") },
			});
			return {
				valid,
				recent,
				milestone: milestone?.kind,
				cancelled: cancelled?.kind,
				thread: JSON.stringify(thread.memories),
				shared: JSON.stringify(shared.memories),
				hidden: JSON.stringify(hidden.memories),
				changed,
				revoked,
			};
		}, actor);
		assert(!result.valid);
		assert.match(result.recent, /我现在不喜欢吃香菜了/);
		assert.match(result.recent, /阿澄/);
		assert.match(result.recent, /旧书店/);
		assert.doesNotMatch(result.recent, /阿梨|我喜欢吃香菜/);
		assert.equal(result.milestone, "milestone");
		assert.equal(result.cancelled, undefined);
		assert.match(result.thread, /招牌.*屋檐.*转角/);
		assert.doesNotMatch(result.shared, /招牌|屋檐|转角|旧书店/);
		assert.doesNotMatch(result.hidden, /转角/);
		assert(!result.changed && !result.revoked);
		await page.getByRole("switch", { name: "主动找我聊天", exact: true, checked: true }).waitFor();
		await toggle("留意彼此的近况");
		content = JSON.stringify({ action: "send", text: "北岸那家？我就知道！" });
		await time("12T10:30");
		await wake();
		const until = async (fn, arg) => {
			for (let i = 0; i < 145; i++) {
				if (await page.evaluate(fn, arg)) return;
				await new Promise((resolve) => setTimeout(resolve, 100));
			}
			throw new Error(
				JSON.stringify(
					await page.evaluate(
						async () =>
							(
								await (
									await import("/src/db/appDatabase.ts")
								).appDB.state.get("agentAutomationRuntime")
							)?.value,
					),
				),
			);
		};
		const published = async (trigger) =>
			until(async (trigger) => {
				const { appDB } = await import("/src/db/appDatabase.ts");
				const latest = (await appDB.state.get("agentAutomationRuntime"))?.value.activity[0];
				return latest?.trigger === trigger && latest.result === "published";
			}, trigger);
		await published("newPost");
		assert.match(calls.at(-1), /北岸工作室/);
		assert.match(calls.at(-1), /粘反/);
		assert.doesNotMatch(calls.at(-1), /旧书店.*招牌|木屑|第一盏灯|阿梨|我喜欢吃香菜/);
		await toggle("发朋友圈");
		content = "小屋亮灯了。";
		await time("12T12:05");
		await wake();
		await published("dailyScene");
		assert.match(calls.at(-1), /第一盏灯/);
		assert.doesNotMatch(calls.at(-1), /北岸|阿澄|木屑|粘反|旧书店|由你负责看管的艾伦/);
		await page.getByText("给修好的小屋装上了第一盏灯。").waitFor();
		await shot("together");
		await page.getByText("查看和整理全部记忆").scrollIntoViewIfNeeded();
		await shot("past");
		assert.equal(calls.length, 4);
		content = plan;
		await time("13T10:00");
		await wake();
		await until(
			async (id) =>
				(await (await import("/src/services/characterLife.ts")).readLife(id))?.days?.length === 2,
			actor,
		);
		const daily = calls.slice(4).filter((c) => c.includes("铺条小路") && !c.includes("可选行动"));
		assert.equal(daily.length, 1);
		assert.doesNotMatch(daily[0], /北岸|阿澄|粘反/);
		const later = await page.evaluate(async (id) => {
			const { readLife, lifeScenario } = await import("/src/services/characterLife.ts");
			const { publishMoment, changeMomentAudience } = await import("/src/services/moments.ts");
			const { plainChatContent } = await import("/src/services/chatStickers.ts");
			const { askedForSpace } = await import("/src/pages/wechat/characters/eventTriggers.ts");
			const { exportApplicationData, prepareRecovery } = await import("/src/db/backup.ts");
			const log = await readLife(id);
			const req = {
				name: "利威尔",
				persona: "做模型",
				messages: [{ role: "user", content: "昨天修好的小屋怎么样了？" }],
			};
			await publishMoment({
				id: "quiet",
				userId: "0",
				sendTimestamp: Date.now(),
				content: { type: "text", text: plainChatContent("我想一个人待一会，别打扰我。") },
			});
			const quiet = await askedForSpace(id, Date.now());
			await changeMomentAudience("quiet", { type: "private" });
			const revoked = await askedForSpace(id, Date.now());
			const data = await exportApplicationData();
			await prepareRecovery(JSON.parse(JSON.stringify(data)));
			return {
				quiet,
				revoked,
				private: lifeScenario(req, log, false, true).scenario,
				public: lifeScenario(req, log, true, true).scenario,
				disabled: lifeScenario(req, log, false, false).scenario,
			};
		}, actor);
		assert(later.quiet && !later.revoked);
		assert.match(later.private, /2030-06-12.*第一盏灯/);
		assert.equal(later.public, undefined);
		assert.equal(later.disabled, undefined);
		content = "[[LIKE]]";
		const reaction = await page.evaluate(async (id) => {
			const { publishMoment, changeMomentAudience } = await import("/src/services/moments.ts");
			const { readFeedList } = await import("/src/stateV2/moments/core.ts");
			const { plainChatContent } = await import("/src/services/chatStickers.ts");
			const { findAgentCommentTarget, createAgentComment, publishAgentComment } = await import(
				"/src/pages/wechat/characters/agentWorkspace.ts"
			);
			const { recallContactMemory, contactRecallIsCurrent } = await import(
				"/src/stateV2/contactMemory.ts"
			);
			await publishMoment({
				id: "bloom",
				userId: "0",
				sendTimestamp: Date.now(),
				content: { type: "text", text: plainChatContent("借来的枝条开了花。") },
			});
			const target = await findAgentCommentTarget(id, Date.now(), new Set());
			const draft = await createAgentComment(id, target, new AbortController().signal);
			const liked = await publishAgentComment(draft, target);
			const duplicate = await publishAgentComment(draft, target);
			const post = (await readFeedList()).find((p) => p.id === "bloom");
			const recalled = await recallContactMemory(id, { kind: "private" }, "枝条开了花", {
				source: "moments",
			});
			await changeMomentAudience("bloom", { type: "private" });
			return [
				liked,
				duplicate,
				post.likeUserIds?.includes(id),
				post.comments?.length ?? 0,
				recalled.memories[0].likedBy,
				await contactRecallIsCurrent(recalled.recall),
			];
		}, actor);
		assert.deepEqual(reaction, [true, false, true, 0, "character", false]);
		assert.deepEqual(errors, []);
		console.log(
			"Private memories, changes, Moments threads, initiative, daily timeline, visibility and rollover passed",
		);
	} catch (error) {
		console.error(
			errors,
			calls.length,
			await page
				.locator("body")
				.innerText()
				.catch(() => ""),
		);
		throw error;
	} finally {
		await browser.close();
	}
}
test().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
