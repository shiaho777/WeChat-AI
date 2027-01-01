const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";
const postText = "窗边长出了两片新叶。";
const userReply = "第二张那一片，周日还要量一次。";
const generated = "周日我把尺子带来。";
const button = (page, name) => page.getByRole("button", { name, exact: true });

async function enterAs(context, id) {
	const page = await context.newPage();
	await page.goto(`${root}/src/i18n/locales/zh-CN.json`);
	await page.evaluate((id) => sessionStorage.setItem("smallIPhone.activeAccount", id), id);
	await page.goto(`${root}/wechat/moments?lng=zh-CN`);
	await page.getByRole("link", { name: /朋友圈消息/ }).waitFor();
	return page;
}

async function main() {
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	try {
		const context = await browser.newContext({
			...devices["iPhone 13"],
			viewport: { width: 390, height: 844 },
		});
		await require("./legacy-contacts.cjs")(context);
		context.setDefaultTimeout(12000);
		const errors = [];
		context.on("page", (page) => page.on("pageerror", (error) => errors.push(error.message)));
		const requests = [];
		await context.route(
			(url) => url.origin !== new URL(root).origin,
			(route) => route.abort(),
		);
		await context.route("**/circle-model/chat/completions", (route) => {
			requests.push(route.request().postDataJSON().messages);
			const content = Array.isArray(requests.at(-1).at(-1).content) ? "照片中的绿叶" : generated;
			return route.fulfill({ json: { choices: [{ message: { content } }] } });
		});
		const me = await enterAs(context, "0");
		await me
			.locator('img[src$="/eren-avatar.webp"]')
			.first()
			.evaluate((img) => img.decode());
		await me.evaluate(
			(root) =>
				localStorage.setItem(
					"roleplayApiSettings",
					JSON.stringify({
						defaultId: "test",
						characterBindings: {},
						configs: [
							{
								id: "test",
								name: "test",
								model: "test",
								protocol: "openai",
								provider: "custom",
								apiKey: "fixture",
								baseUrl: `${root}/circle-model`,
							},
						],
					}),
				),
			root,
		);
		await me.reload();
		await button(me, "发布朋友圈").click();
		const form = me.getByRole("dialog");
		await form.getByRole("textbox", { name: "写点什么" }).fill(postText);
		const files = ["eren-avatar.webp", "mikasa-avatar.webp"].map((name) =>
			path.join(__dirname, "../public/portraits/anime", name),
		);
		const picker = form.getByLabel("选择照片或视频");
		await picker.setInputFiles(Array.from({ length: 10 }, (_, i) => files[i % 2]));
		await form.getByText("每条朋友圈最多可选 9 张图片").waitFor();
		await picker.setInputFiles(Array.from({ length: 9 }, (_, i) => files[i % 2]));
		await form.locator(".wx-photo-tile").nth(8).waitFor();
		assert.equal(await picker.count(), 0);
		await button(form, "取消").click();
		await button(me, "不保留").click();
		await form.waitFor({ state: "hidden" });
		await button(me, "发布朋友圈").click();
		await form.getByRole("textbox", { name: "写点什么" }).fill(postText);
		await picker.setInputFiles(files);
		await button(form, "前移 2").click();
		await form.getByText("谁可以看", { exact: true }).click();
		await button(form, "部分可见").click();
		assert(await button(form, "发布").isDisabled());
		await form.getByRole("checkbox", { name: "老婆" }).check();
		await button(form, "取消").click();
		await button(me, "保留草稿").click();
		await form.waitFor({ state: "hidden" });
		await me.reload();
		await button(me, "发布朋友圈").click();
		await form.locator(".wx-photo-tile img").first().waitFor();
		assert.equal(await form.getByRole("textbox", { name: "写点什么" }).inputValue(), postText);
		assert.equal(await form.locator(".wx-photo-tile img").first().getAttribute("alt"), path.basename(files[1]));
		await form.getByText("谁可以看", { exact: true }).click();
		assert(await form.getByRole("checkbox", { name: "老婆" }).isChecked());
		await button(form, "前移 2").click();
		await button(form, "发布").click();
		await form.waitFor({ state: "hidden" });
		await me.getByText(postText, { exact: true }).waitFor();
		assert.equal(await me.evaluate(async () => (await import("/src/services/momentDraft.ts")).hasMomentDraft()), false);
		const id = await me.evaluate(
			async () => (await (await import("/src/stateV2/moments/core.ts")).readFeedList())[0].id,
		);
		const url = `${root}/wechat/moments/${id}`;
		await me.goto(url);
		await button(me, "查看大图").first().click();
		const preview = me.locator(".ant-image-preview-img:visible");
		const first = await preview.getAttribute("src");
		await button(me, "放大").click();
		await button(me, "下一张").click();
		await me.waitForFunction((first) => {
			const image = document.querySelector(".ant-image-preview-img");
			return (
				image?.src.startsWith("blob:") &&
				image.src !== first &&
				image.complete &&
				image.naturalWidth > 0
			);
		}, first);
		assert(await button(me, "下一张").isDisabled());
		await button(me, "上一张").click();
		const bounds = await preview.boundingBox();
		const y = Math.round(bounds.y + bounds.height / 2);
		const x = Math.round(bounds.x + bounds.width / 2);
		const touch = await context.newCDPSession(me);
		for (const [type, offset] of [
			["touchStart", 35],
			["touchMove", 0],
			["touchMove", -36],
			["touchEnd", 0],
		])
			await touch.send("Input.dispatchTouchEvent", {
				type,
				touchPoints: type === "touchEnd" ? [] : [{ x: x + offset, y }],
			});
		await me.getByText("2 / 2", { exact: true }).waitFor();
		await button(me, "关闭大图").click();
		await preview.waitFor({ state: "hidden" });
		assert.equal(me.url(), url);
		await button(me, "记为事件").click();
		assert(await me.getByRole("switch", { name: "允许在朋友圈提到这件事" }).isDisabled());
		assert.deepEqual(await me.getByRole("checkbox").count(), 1);
		await me.getByRole("checkbox", { name: "老婆" }).waitFor();
		await me.goto(url);

		const guest = await enterAs(context, "1");
		const outsider = await enterAs(context, "2");
		await guest.goto(url);
		await guest.getByText(postText, { exact: true }).waitFor();
		await outsider.goto(url);
		await outsider.waitForURL(`${root}/wechat/moments`);
		assert.equal(await outsider.getByText(postText, { exact: true }).count(), 0);
		await button(guest, "动态操作").click();
		await button(guest, "赞").click();
		await guest.getByRole("textbox", { name: "写评论" }).fill("今天拍的吗？");
		await button(guest, "发送").click();
		await button(me, "回复 老婆").waitFor();
		await me.goto(`${root}/wechat/discover/home`);
		await me.getByRole("link", { name: /朋友圈.*2/ }).click();
		await me.getByRole("link", { name: /朋友圈消息.*2/ }).click();
		await me.getByRole("button", { name: /评论了你的朋友圈.*今天拍的吗/ }).click();
		await me.waitForURL(`${url}?comment=*`);
		const firstComment = new URL(me.url()).searchParams.get("comment");
		await me
			.locator(`[id="moment-comment-${firstComment}"]`)
			.getByRole("button", { name: "回复 老婆" })
			.click();
		await me.getByRole("textbox", { name: "回复 老婆" }).fill(userReply);
		await button(me, "发送").click();
		await me.getByText(userReply, { exact: true }).waitFor();
		const thread = await me.evaluate(
			async ({ id, firstComment }) => {
				const { findAgentCommentTarget, createAgentComment, publishAgentComment } = await import(
					"/src/pages/wechat/characters/agentWorkspace.ts"
				);
				const { readFeedList, updateFeedList } = await import("/src/stateV2/moments/core.ts");
				const { changeMomentAudience, postMomentComment } = await import(
					"/src/services/moments.ts"
				);
				const { readContactMemory, recallContactMemory } = await import(
					"/src/stateV2/contactMemory.ts"
				);
				const { mainStore } = await import("/src/stateV2/store.ts");
				const { agentMemoriesAtom } = await import("/src/stateV2/agentMemories.ts");
				mainStore.set(agentMemoriesAtom, [
					{
						id: "linked",
						characterIds: ["1", "2"],
						text: "笔记里的两片叶子",
						sourceFeedId: id,
						sharedInMoments: true,
					},
				]);
				await updateFeedList((posts) =>
					posts.map((p) => (p.id === id ? { ...p, sendTimestamp: Date.now() - 5 * 86400000 } : p)),
				);
				const target = await findAgentCommentTarget("1", Date.now(), new Set());
				const draft = await createAgentComment("1", target, new AbortController().signal);
				await changeMomentAudience(id, { type: "private" });
				const rejected = await publishAgentComment(draft, target);
				const lost = (await readContactMemory("1")).some((r) => r.id === "manual:linked");
				await changeMomentAudience(id, { type: "include", ids: ["1"] });
				const next = await findAgentCommentTarget("1", Date.now(), new Set());
				const fresh = await createAgentComment("1", next, new AbortController().signal);
				const published = await publishAgentComment(fresh, next);
				const duplicate = await publishAgentComment({ ...fresh, id: "duplicate" }, next);
				const after = (await readFeedList()).find((p) => p.id === id);
				const parent = after.comments.find((c) => c.id === next.reply.id);
				const disallowed = await postMomentComment(id, {
					id: "denied",
					fromUserId: "2",
					text: [],
					sendTimestamp: Date.now(),
				});
				return {
					target: target.id,
					lost,
					rejected,
					published,
					duplicate,
					disallowed,
					first: parent.replyCommentId === firstComment,
					next: after.comments.at(-1).replyCommentId === parent.id,
					addressed: next.reply.original.text,
					recalledPrivately: (await readContactMemory("1")).some((r) => r.id === "manual:linked"),
					publicRefs: (await recallContactMemory("1", { kind: "moments" }, "叶子")).recall.refs.map(
						(e) => e.ref.id,
					),
					id: fresh.id,
					parent: parent.id,
				};
			},
			{ id, firstComment },
		);
		assert.deepEqual(
			[
				thread.target,
				thread.first,
				thread.next,
				thread.lost,
				thread.rejected,
				thread.published,
				thread.duplicate,
				thread.disallowed,
			],
			[id, true, true, false, false, true, false, false],
		);
		assert.equal(thread.addressed, userReply);
		assert(thread.recalledPrivately);
		assert(!thread.publicRefs.includes("manual:linked"));
		assert(!thread.publicRefs.includes(`comment:${id}:${firstComment}`));
		const replyPrompt = requests
			.find(
				(messages) =>
					typeof messages.at(-1).content === "string" &&
					messages.at(-1).content.includes(userReply),
			)
			?.at(-1).content;
		assert(replyPrompt.includes("今天拍的吗？"));
		assert(replyPrompt.includes('"index":2,"description":"照片中的绿叶"'));
		await me.goto(`${root}/wechat/moments/activity`);
		await me.getByRole("button", { name: new RegExp(`回复了你.*${generated}`) }).click();
		await me.waitForURL(`${url}?comment=${thread.id}`);
		await me.getByText("谁可以看", { exact: true }).click();
		await button(me, "不给谁看").click();
		await me.getByRole("checkbox", { name: "星之笨比" }).check();
		await button(me, "保存可见范围").click();
		await button(me, "保存可见范围").waitFor({ state: "hidden" });
		await guest.goto(`${root}/wechat/moments/activity`);
		await guest.getByRole("button", { name: /回复了你.*第二张/ }).click();
		await guest.waitForURL(`${url}?comment=${thread.parent}`);
		await me.goto(`${root}/wechat/moments/activity`);
		await button(me, "全部已读").click();
		await button(me, "全部已读").waitFor({ state: "hidden" });
		await me.evaluate(async () => {
			const { exportApplicationData, recoverApplicationData } = await import("/src/db/backup.ts");
			await recoverApplicationData(await exportApplicationData());
		});
		await me.reload();
		await me.getByRole("button", { name: new RegExp(`回复了你.*${generated}`) }).waitFor();
		assert.equal(await button(me, "全部已读").count(), 0);
		await me.goto(url);
		await button(me, "查看大图").nth(1).waitFor();
		assert.equal(await button(me, "查看大图").count(), 2);
		await me
			.locator(`[id="moment-comment-${thread.id}"]`)
			.getByRole("button", { name: "回复 老婆" })
			.click();
		await me.getByRole("textbox", { name: "回复 老婆" }).fill("顺便带上昨天的小本子。");
		await button(me, "发送").click();
		await me.getByText("顺便带上昨天的小本子。", { exact: true }).waitFor();
		await me.evaluate(() =>
			localStorage.setItem(
				"agentAutomationSettings",
				JSON.stringify({
					paused: false,
					quiet: { enabled: false },
					dailyLimit: 12,
					characters: {
						1: {
							comment: { enabled: true, minutes: 15, scheduleId: "due", initialAt: Date.now() - 1 },
						},
					},
				}),
			),
		);
		await me.reload();
		const auto = me.locator('[id^="moment-comment-agent-auto-"]');
		await auto.waitFor({ timeout: 30000 });
		const autoId = (await auto.getAttribute("id")).slice("moment-comment-".length);
		const correctThread = await me.evaluate(
			async ({ id, autoId }) => {
				const { readFeedList } = await import("/src/stateV2/moments/core.ts");
				const post = (await readFeedList()).find((p) => p.id === id);
				return (
					post.comments.at(-1).id === autoId &&
					post.comments.at(-1).replyCommentId === post.comments.at(-2).id
				);
			},
			{ id, autoId },
		);
		assert(correctThread);
		await me.goto(`${root}/wechat/my/settings/agents`);
		const record = me.locator(`a[href="/wechat/moments/${id}?comment=${autoId}"]`);
		await record.click();
		await auto.waitFor();
		assert.equal(await auto.count(), 1);
		const video = path.join(__dirname, "../public/demo/moments-sunset.mp4");
		await me.goto(`${root}/wechat/moments/4`);
		const playAndCheck = async () => {
			await button(me, "播放").click();
			await me.waitForFunction(() =>
				Array.from(document.querySelectorAll("video")).some(
					(el) =>
						el.currentTime > 0.12 &&
						el.videoWidth > 0 &&
						Number.isFinite(el.duration) &&
						el.duration > 1,
				),
			);
		};
		await playAndCheck();
		await me.goto(`${root}/wechat/moments`);
		await button(me, "发布朋友圈").click();
		await form.getByLabel("选择照片或视频").setInputFiles([files[0], video]);
		await form.getByText("一次可以发多张照片或一段视频。").waitFor();
		await form.getByLabel("选择照片或视频").setInputFiles(video);
		await form.getByRole("textbox", { name: "写点什么" }).fill("傍晚的窗边");
		await button(form, "发布").click();
		await form.waitFor({ state: "hidden" });
		await button(me, "朋友圈详情").first().click();
		await me.getByText("傍晚的窗边", { exact: true }).waitFor();
		await playAndCheck();
		await button(me, "收藏").click();
		await button(me, "取消收藏").waitFor();
		await me.goto(`${root}/wechat/my/library/favorites`);
		await me.getByText("傍晚的窗边", { exact: true }).click();
		await playAndCheck();
		assert.deepEqual(errors, []);
		console.log(
			"Mobile album, post audiences across three identities, original threaded AI replies, revoked access, account-specific activity and backup passed",
		);
	} finally {
		await browser.close();
	}
}
main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
