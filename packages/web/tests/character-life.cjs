const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";

async function send(page, value) {
	const field = page.getByRole("textbox", { name: "发消息" });
	if (!(await field.isVisible()))
		await page.getByRole("button", { name: "可按住 转文字", exact: true }).click();
	await field.fill(value);
	await page.getByRole("button", { name: "发送", exact: true }).click();
}

async function verify() {
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	let page;
	try {
		const context = await browser.newContext({
			viewport: { width: 393, height: 852 },
			isMobile: true,
			hasTouch: true,
		});
		await require("./legacy-contacts.cjs")(context);
		page = await context.newPage();
		const errors = [];
		const requests = [];
		page.on("pageerror", (error) => errors.push(error.message));
		page.setDefaultTimeout(10000);
		await context.route(
			(url) => url.origin !== new URL(root).origin,
			(route) => route.abort(),
		);
		await context.route("**/life-model/chat/completions", (route) => {
			const messages = route.request().postDataJSON().messages;
			requests.push(messages);
			const diary = messages[0].content.includes("私人日记");
			const story = messages[0].content.includes("共同创作虚构故事");
			const comment = /公开留言|公开评论区/.test(messages[0].content);
			if (comment || messages[0].content.includes("公开发布的一条朋友圈")) {
				const content = comment ? "雨刚停，留一扇窗。" : "窗台上的杯子接到了第一滴雨。";
				return route.fulfill({ json: { choices: [{ message: { content } }] } });
			}
			const content = story
				? "墨水在信封上开了花。"
				: diary
					? JSON.stringify({ text: "今天记住了雨声。", sources: [1] })
					: "闹钟提交了请假条。[下一条]我批的。[状态:等雨停]";
			return route.fulfill({ json: { choices: [{ message: { content } }] } });
		});
		await page.goto(root + "/src/i18n/locales/zh-CN.json");
		await page.evaluate((base) => {
			localStorage.setItem(
				"roleplayApiSettings",
				JSON.stringify({
					defaultId: "life",
					characterBindings: {},
					configs: [
						{
							id: "life",
							name: "Life test",
							apiKey: "test-only",
							provider: "custom",
							protocol: "openai",
							model: "stub",
							baseUrl: base + "/life-model",
						},
					],
				}),
			);
		}, root);
		await page.goto(root + "/wechat/friend/2");
		await page.getByRole("button", { name: "编辑角色" }).click();
		await page.getByLabel("角色设定", { exact: true }).fill("合租的编剧");
		await page.getByRole("combobox", { name: "说话风格" }).press("ArrowDown");
		await page.getByText("一本正经地接梗", { exact: true }).last().click();
		await page.getByLabel("自定义说话习惯").fill("每次接住室友说的那个具体细节");
		await page.getByText("关系与作息", { exact: true }).click();
		await page.getByLabel("这个角色和当前账号的关系").fill("仅这两位知道的合租暗号");
		await page.getByText("试聊一句", { exact: true }).click();
		await page.getByLabel("写一句平时会对这个人说的话").fill("窗外的闹钟在开会吗？");
		await page.getByRole("button", { name: "看角色怎么回" }).click();
		await page.getByText("我批的。", { exact: true }).waitFor();
		assert(requests.at(-1)[0].content.includes("每次接住室友说的那个具体细节"));
		const previewEffects = await page.evaluate(async () => {
			const { readConversationList } = await import("/src/stateV2/conversation/core.ts");
			const { readRunsForContact } = await import("/src/stateV2/contactMemory.ts");
			return [
				(await readConversationList("2")).some((item) => JSON.stringify(item).includes("我批的。")),
				(await readRunsForContact("2")).length,
			];
		});
		assert.deepEqual(previewEffects, [false, 0]);
		requests.length = 0;
		const downloadPromise = page.waitForEvent("download");
		await page.getByRole("button", { name: "导出角色卡" }).click();
		const download = await downloadPromise;
		const exported = require("node:fs").readFileSync(await download.path(), "utf8");
		assert(!exported.includes("仅这两位知道的合租暗号"));
		const imported = await page.evaluate(async (text) => {
			const { parseCharacterCard } = await import("/src/pages/wechat/characters/card.ts");
			return parseCharacterCard(text);
		}, exported);
		assert.equal(imported.voice, "deadpan");
		assert.equal(imported.voiceCustom, "每次接住室友说的那个具体细节");
		assert.equal(imported.enabled, false);
		const automatic = page.getByRole("switch", { name: "启用角色回复", exact: true });
		if ((await automatic.getAttribute("aria-checked")) === "false") await automatic.click();
		await page.getByRole("button", { name: "保存", exact: true }).click();
		await page.getByRole("button", { name: "发消息" }).click();
		await send(page, "闹钟都在听雨，你呢？");
		await page.getByText("我批的。", { exact: true }).waitFor();
		assert(requests[0][0].content.includes("每次接住室友说的那个具体细节"));
		if (process.env.LIFE_PREVIEW_DIR)
			await page.screenshot({
				path: require("node:path").join(
					process.env.LIFE_PREVIEW_DIR,
					"smalliphone-conversation.png",
				),
			});
		assert(requests[0][0].content.includes("冷面接梗"));
		assert(requests[0][0].content.includes("仅这两位知道的合租暗号"));
		const result = await page.evaluate(async () => {
			const { readConversationList } = await import("/src/stateV2/conversation/core.ts");
			const { readRunsForContact } = await import("/src/stateV2/contactMemory.ts");
			const { readProfiles } = await import("/src/stateV2/profile/core.ts");
			const { createGroupRoom } = await import("/src/pages/wechat/group/groupState.ts");
			const { sendChatMessage } = await import("/src/services/chat.ts");
			const { plainChatContent } = await import("/src/services/chatStickers.ts");
			const { saveNotebookItem } = await import("/src/pages/wechat/index/notebookStore.ts");
			await saveNotebookItem("主账号的助手私藏");
			await sendChatMessage(
				{ kind: "direct", id: "4" },
				{ content: plainChatContent("另一段私聊不能串线"), emojiPreview: "" },
			);
			const { updateContact } = await import("/src/services/contacts.ts");
			await updateContact("4", (current) => ({
				roleplay: { ...current.roleplay, enabled: false },
			}));
			const room = await createGroupRoom("合租群", ["2", "4"], false);
			await createGroupRoom("隔壁的群", ["1", "3"], false);
			const { publishMoment } = await import("/src/services/moments.ts");
			await publishMoment({
				id: "limited-post",
				userId: "0",
				sendTimestamp: Date.now(),
				content: { type: "text", text: plainChatContent("原账号的私密动态") },
			});
			await updateContact("2", { remark: "主账号专用备注", privacy: "hideMyPosts" });
			const items = await readConversationList("2");
			return {
				room: room.id,
				roles: items.slice(-3).map((item) => [item.type, item.role]),
				output: (await readRunsForContact("2"))[0].outputHref,
				status: (await readProfiles()).find((item) => item.id === "2").status,
			};
		});
		assert.deepEqual(result.roles, [
			["centerText", "friend"],
			["text", "friend"],
			["text", "friend"],
		]);
		assert.equal(result.status, "等雨停");
		assert(result.output.includes("/conversation/2?message="));
		await page.goto(root + "/wechat/friend/2/memory");
		const record = page.locator("article").filter({ hasText: "我批的。" });
		await record.getByRole("button", { name: "优先回忆", exact: true }).click();
		await record.getByRole("button", { name: "取消优先" }).waitFor();
		const recalled = await page.evaluate(async () => {
			const { recallContactMemory } = await import("/src/stateV2/contactMemory.ts");
			return (await recallContactMemory("2", { kind: "private" }, "不相关的提问")).memories.map(
				(item) => item.originals[0].text,
			);
		});
		assert(recalled.includes("我批的。"));
		await page.goto(root + "/wechat/friend/2");
		await page.getByRole("link", { name: "一起写故事" }).click();
		await page.getByRole("button", { name: "新故事", exact: true }).click();
		await page.getByRole("textbox", { name: "故事名" }).fill("抽屉里的信");
		await page
			.getByRole("textbox", { name: "写下开场，给对方留一个线索" })
			.fill("一封未寄出的信被推进门缝。");
		await page.getByRole("button", { name: "保存开场" }).click();
		await page.getByRole("button", { name: /让.*续写/ }).click();
		await page.getByText("墨水在信封上开了花。", { exact: true }).waitFor();
		await page.getByRole("button", { name: "从这里分支" }).first().click();
		await page.getByRole("textbox", { name: "故事名" }).fill("第二扇门");
		await page.getByRole("button", { name: "创建分支" }).click();
		await page.getByRole("link", { name: "查看原分支" }).waitFor();
		assert.equal(await page.getByText("墨水在信封上开了花。", { exact: true }).count(), 0);
		await page.getByRole("link", { name: "查看原分支" }).click();
		await page.getByText("墨水在信封上开了花。", { exact: true }).waitFor();
		const storyRequest = requests.find((items) => items[0].content.includes("共同创作虚构故事"));
		assert(storyRequest[0].content.includes("冷面接梗"));
		assert(!JSON.stringify(storyRequest).includes("合租暗号"));
		await page.goto(root + "/wechat/friend/2/memory");
		await page.getByText("我批的。", { exact: true }).waitFor();
		assert.equal(await page.getByText("墨水在信封上开了花。", { exact: true }).count(), 0);
		await page.goto(root + "/wechat/friend/2");
		await page.getByRole("button", { name: "进入这个微信" }).click();
		await page.waitForURL(root + "/wechat");
		await page.goto(root + "/wechat/friend/0/stories");
		await page.getByRole("button", { name: /抽屉里的信/ }).click();
		await page.getByText("墨水在信封上开了花。", { exact: true }).waitFor();
		await page.goto(root + "/wechat/conversation/0");
		await page.getByText("我批的。", { exact: true }).waitFor();
		await send(page, "刚才那句我记得。");
		await page
			.locator("#conversation-list")
			.getByText("刚才那句我记得。", { exact: true })
			.waitFor();
		const lens = await page.evaluate(async (roomId) => {
			const { readConversationList } = await import("/src/stateV2/conversation/core.ts");
			const { readGroupRooms, sendGroupMessage } = await import(
				"/src/pages/wechat/group/groupState.ts"
			);
			const { getMyProfileValueSnapshot } = await import("/src/stateV2/profile/core.ts");
			const { readNotebookItems } = await import("/src/pages/wechat/index/notebookStore.ts");
			const { readFeedList } = await import("/src/stateV2/moments/core.ts");
			const { updateContact } = await import("/src/services/contacts.ts");
			const { readProfiles } = await import("/src/stateV2/profile/core.ts");
			await updateContact("4", { remark: "卡比的窗边邻居" });
			const alias = (await readProfiles()).find((profile) => profile.id === "4").remark;
			const personal = (await readFeedList()).some((post) => post.id === "limited-post");
			const rooms = await readGroupRooms();
			await sendGroupMessage(
				roomId,
				getMyProfileValueSnapshot().nickname,
				"我也听见下雨了。\n雨落在铁皮上。",
				"as-role",
			);
			return {
				alias,
				personal,
				id: getMyProfileValueSnapshot().id,
				roles: (await readConversationList("0")).slice(-3).map((item) => item.role),
				other: (await readConversationList("4")).length,
				rooms: rooms.map((room) => room.name),
				peers: rooms[0].memberIds,
				notebook: (await readNotebookItems(10, 0, Date.now(), () => true)).length,
			};
		}, result.room);
		assert.deepEqual(lens, {
			alias: "卡比的窗边邻居",
			personal: false,
			id: "2",
			roles: ["mine", "mine", "mine"],
			other: 0,
			rooms: ["合租群"],
			peers: ["0", "4"],
			notebook: 0,
		});
		await page.goto(root + "/wechat/conversation/4");
		await send(page, "窗边有只鸟。");
		await page.locator("#conversation-list").getByText("窗边有只鸟。", { exact: true }).waitFor();
		await page.goto(root + "/wechat/my/journal");
		await page.getByText(/当天的原文/).click();
		const line = page.getByText("窗边有只鸟。", { exact: true }).locator("../..");
		await line.getByRole("button", { name: "设为说话范例" }).click();
		await line.getByRole("button", { name: "已设为范例" }).waitFor();
		await page.getByRole("button", { name: "写日记", exact: true }).click();
		await page.getByRole("button", { name: "用当天的原文起草" }).click();
		await page.waitForFunction(
			() => document.querySelector("textarea")?.value === "今天记住了雨声。",
		);
		const journalRequest = requests.find((items) => items[0].content.includes("私人日记"));
		assert(journalRequest[0].content.includes("窗边有只鸟。"));
		assert(!JSON.stringify(journalRequest).includes("另一段私聊不能串线"));
		await page.getByRole("button", { name: "保存", exact: true }).click();
		await page.getByRole("button").filter({ hasText: "今天记住了雨声。" }).waitFor();
		await page.reload();
		await page.getByText("今天记住了雨声。", { exact: true }).waitFor();
		await page.goto(root + "/wechat/my/settings/accounts");
		if (process.env.LIFE_PREVIEW_DIR)
			await page.screenshot({
				path: require("node:path").join(process.env.LIFE_PREVIEW_DIR, "smalliphone-accounts.png"),
			});
		await page.getByRole("button", { name: /林克.*我的原账号/ }).click();
		await page.waitForURL(root + "/wechat");
		await page.goto(root + "/wechat/conversation/2");
		await page.getByText("刚才那句我记得。", { exact: true }).waitFor();
		const original = await page.evaluate(async () => {
			const { readJournal } = await import("/src/services/journal.ts");
			const { readConversationList } = await import("/src/stateV2/conversation/core.ts");
			const { appDB } = await import("/src/db/appDatabase.ts");
			const { exportApplicationData, recoverApplicationData } = await import("/src/db/backup.ts");
			const { readProfiles } = await import("/src/stateV2/profile/core.ts");
			const { readFeedList } = await import("/src/stateV2/moments/core.ts");
			const alias = (await readProfiles()).find((profile) => profile.id === "4").remark;
			const personal = (await readFeedList()).some((post) => post.id === "limited-post");
			const backup = await exportApplicationData();
			await recoverApplicationData(backup);
			return {
				alias,
				personal,
				diary: await readJournal(),
				role: (await readConversationList("2")).at(-1).role,
				actor: (await appDB.messages.where("[kind+id]").equals(["group", "as-role"]).first())
					.actorId,
			};
		});
		assert.deepEqual(original, {
			alias: "小绿帽",
			personal: true,
			diary: [],
			role: "friend",
			actor: "2",
		});
		const groupQuote = await page.evaluate(async (roomId) => {
			const { recallContactMemory, readContactMemory } = await import(
				"/src/stateV2/contactMemory.ts"
			);
			const { appDB } = await import("/src/db/appDatabase.ts");
			const query = "铁皮";
			const original = (await readContactMemory("2")).find(
				(row) => row.room === "合租群" && row.originals[0].text.includes(query),
			);
			const recalledIn = async (scope) =>
				(await recallContactMemory("2", scope, query)).recall.refs.some(
					(entry) => entry.ref.id === original.id,
				);
			const visible = await Promise.all([
				recalledIn({ kind: "private" }),
				recalledIn({ kind: "group", roomId }),
				recalledIn({ kind: "moments" }),
				recalledIn({ kind: "group", roomId: "different" }),
			]);
			await appDB.revisions.add({
				roomId,
				id: "old-agreement",
				revision: 1,
				sourceSeqs: [original.originals[0].seq],
				updatedAt: Date.now(),
				topic: query,
				detail: "",
				status: "active",
			});
			return {
				text: original.originals[0].text,
				visible,
				obsolete: await recalledIn({ kind: "private" }),
			};
		}, result.room);
		assert.deepEqual(groupQuote, {
			text: "我也听见下雨了。\n雨落在铁皮上。",
			visible: [true, true, false, false],
			obsolete: false,
		});
		const social = await page.evaluate(async () => {
			const {
				createAgentDraft,
				publishAgentDraft,
				createAgentComment,
				publishAgentComment,
				findAgentCommentTarget,
			} = await import("/src/pages/wechat/characters/agentWorkspace.ts");
			const { readRunsForContact, readContactMemory } = await import(
				"/src/stateV2/contactMemory.ts"
			);
			const signal = new AbortController().signal;
			const draft = await createAgentDraft("2", "窗台", "moment", signal);
			if (!(await publishAgentDraft(draft))) throw Error("post missing");
			const target = await findAgentCommentTarget("1", Date.now(), new Set());
			if (target?.id !== draft.id) throw Error("post inaccessible");
			const comment = await createAgentComment("1", target, signal);
			if (!(await publishAgentComment(comment, target))) throw Error("comment missing");
			const posted = (await readRunsForContact("2")).find((run) => run.id === draft.id);
			const remarked = (await readRunsForContact("1")).find((run) => run.id === comment.id);
			const source = (await readContactMemory("1")).find((row) =>
				row.originals.some((original) => original.text === "雨刚停，留一扇窗。"),
			);
			return {
				post: draft.id,
				comment: comment.id,
				posted: posted?.outputHref,
				remarked: remarked?.outputHref,
				source: source?.href,
			};
		});
		assert.equal(social.posted, "/wechat/moments/" + social.post);
		assert.equal(social.remarked, social.posted + "?comment=" + social.comment);
		assert.equal(social.source, social.remarked);
		await page.goto(root + social.remarked);
		await page
			.locator("#moment-comment-" + social.comment)
			.getByText("雨刚停，留一扇窗。", { exact: true })
			.waitFor();
		assert.deepEqual(errors, []);
		console.log(
			"Mobile character voice, status, bubbles, original recall, identities, journal, story branches, Moments receipts and backup passed",
		);
	} catch (error) {
		console.error(page?.url(), (await page?.locator("body").innerText())?.slice(-1600));
		throw error;
	} finally {
		await browser.close();
	}
}
verify().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
