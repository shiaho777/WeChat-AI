const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const withLifeServer = require("./life-server.cjs");
const live = process.env.CONTINUOUS === "1";
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";
withLifeServer(async (host) => {
	const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL });
	try {
		const ctx = await browser.newContext({ locale: "zh-CN", permissions: ["notifications"] });
		const requests = [];
		await ctx.route("**/api/v1/life", async (route) => {
			const body = route.request().postDataJSON();
			requests.push(body);
			const response = await route.fetch({ url: `${host.url}/api/v1/life` });
			await route.fulfill({ response });
		});
		const page = await ctx.newPage();
		await page.clock.setFixedTime(new Date("2030-06-12T09:00:00"));
		await page.goto(`${root}/wechat`);
		await page.getByText("添加第一位好友", { exact: true }).first().waitFor({ timeout: 10000 });
		await page.evaluate(async () => {
			const { saveContact } = await import("/src/services/contacts.ts");
			const { beginForegroundAgentJob } = await import("/src/services/agentJobs.ts");
			await beginForegroundAgentJob("leave");
			const { agentAutomationSettingsAtom, changeAgentChannel } = await import(
				"/src/pages/wechat/characters/agentAutomation.ts"
			);
			const { mainStore } = await import("/src/stateV2/store.ts");
			await saveContact(
				{
					id: "friend",
					nickname: "小秋",
					startChat: true,
					roleplay: { enabled: true, persona: "喜欢骑车", replyMode: "pause" },
				},
				true,
			);
			let settings = {
				...mainStore.get(agentAutomationSettingsAtom),
				quiet: { enabled: false, start: "00:00", end: "00:00" },
				awayLimit: 3,
			};
			for (const action of ["initiative", "comment"])
				settings = changeAgentChannel(settings, "friend", action, { enabled: true });
			mainStore.set(agentAutomationSettingsAtom, settings);
		});
		await page.clock.setFixedTime(new Date("2030-06-12T09:00:10"));
		const slot = await page.evaluate(async (live) => {
			const { publishMoment, postMomentComment } = await import("/src/services/moments.ts");
			const { plainChatContent } = await import("/src/services/chatStickers.ts");
			const { pairDevice, readDevice, setHostedMoments, sendHosted, savePush } = await import(
				"/src/services/hostedLife.ts"
			);
			const { planLife } = await import("/src/pages/wechat/characters/offlinePlan.ts");
			const { visitWorld } = await import("/src/services/away.ts");
			const now = Date.now();
			await visitWorld();
			for (const [id, text, audience] of [
				["secret", "隐藏文字", { type: "private" }],
				["book", "书店要搬走了"],
			]) {
				await publishMoment({
					id,
					userId: "0",
					sendTimestamp: now - 1,
					content: { type: "text", text: plainChatContent(text) },
					audience,
				});
			}
			await postMomentComment("book", {
				id: "other",
				fromUserId: "0",
				sendTimestamp: now,
				text: plainChatContent("不要上传评论"),
			});
			if ((await planLife(now, now + 86400000, true)).some((s) => s.publicPost))
				throw Error("shared without consent");
			await navigator.serviceWorker.register("/wechat-push.js");
			await navigator.serviceWorker.ready;
			await pairDevice(location.origin, "life-fixture-2030");
			await setHostedMoments(true);
			if (live)
				await (await import("/src/services/hostedLife.ts")).setHostedOption("continuous", true);
			const device = await readDevice();
			const prefs = { scope: "hosted-scope-test", preview: true, moments: false };
			const publicKey = `B${"A".repeat(86)}`;
			await sendHosted(device, "subscribe", {
				settings: {
					...prefs,
					subscription: {
						endpoint: "https://fcm.googleapis.com/fcm/send/test",
						keys: { auth: "A".repeat(22), p256dh: publicKey },
					},
				},
			});
			await savePush(device, { ...prefs, publicKey });
			return (await readDevice()).slots?.find((s) => s.publicPost === "book");
		}, live);
		if (live) assert.deepEqual(slot?.lane?.actions, ["like", "comment"]);
		else assert.deepEqual(slot?.follow.actions, ["like", "comment", "send"]);
		assert.doesNotMatch(JSON.stringify(requests), /隐藏文字|不要上传评论/);
		const worker = ctx.serviceWorkers().find((w) => w.url().endsWith("wechat-push.js"));
		assert.ok(worker);
		await page.close();
		assert.equal(ctx.pages().length, 0);
		const liked = await host.tick(live ? 3 : 15);
		assert.equal(liked.history.length, 1);
		const commented = await host.tick(live ? 1 : 0);
		assert.equal(commented.history.length, 2);
		assert.match(commented.history[1], /已经点了赞/);
		assert.equal((await host.tick(29)).notifications.length, 0);
		const final = await host.tick(1);
		assert.equal(final.history.length, 3);
		assert.match(final.history[2], /这家我去过/);
		assert.deepEqual(
			final.notifications.map((n) => n.kind),
			["initiative"],
		);
		const notice = final.notifications[0];
		if (!live) assert.equal(notice.id, slot.follow.ids[1]);
		else assert.match(final.history[2], /书店要搬走了/);
		assert.equal(ctx.pages().length, 0);
		const target = await worker.evaluate(async (data) => {
			const alerts = [];
			let target;
			self.registration.showNotification = async (title, options) =>
				alerts.push({ title, ...options });
			self.clients.openWindow = async (url) => {
				target = url;
			};
			const dispatch = async (type, fields) => {
				const event = Object.assign(new Event(type), fields);
				let pending;
				event.waitUntil = (p) => {
					pending = p;
				};
				self.dispatchEvent(event);
				await pending;
			};
			for (let i = 0; i < 2; i++) await dispatch("push", { data: { json: () => data } });
			if (alerts.length !== 1 || alerts[0].body !== data.body)
				throw Error("Notification not displayed exactly once");
			await dispatch("notificationclick", { notification: { data: alerts[0].data, close() {} } });
			return target;
		}, notice);
		assert.equal(target, `${root}/wechat#notice=${notice.scope}.${notice.id}`);
		const next = await ctx.newPage();
		await next.clock.setFixedTime(new Date("2030-06-12T09:46:00"));
		await next.goto(target);
		await next.waitForURL("**/wechat/conversation/friend", { timeout: 12000 });
		await next.getByText(notice.body, { exact: true }).first().waitFor({ timeout: 8000 });
		const inspect = () =>
			next.evaluate(async (notice) => {
				const { openNotice } = await import("/src/services/notifications.ts");
				const { conversationPath } = await import("/src/router/paths.ts");
				const { storedMoment } = await import("/src/stateV2/moments/core.ts");
				const { readDirectTail } = await import("/src/stateV2/conversation/core.ts");
				const { readAway } = await import("/src/services/away.ts");
				const { pendingContacts } = await import("/src/services/contactWatch.ts");
				const path = await openNotice(
					`${notice.scope}.${notice.id}`,
					new AbortController().signal,
				).catch((e) => e.message);
				const post = await storedMoment("book", "friend");
				return {
					path,
					expected: conversationPath("friend"),
					away: await readAway(),
					likes: post.likeUserIds,
					comments: post.comments?.map((c) => c.fromUserId),
					messages: (await readDirectTail("friend", 10)).map((m) => m.id),
					thoughts: (await pendingContacts(Date.now()))[0]?.watch?.thoughts,
				};
			}, notice);
		const result = await inspect();
		assert.equal(result.path, result.expected, JSON.stringify(result));
		assert.deepEqual(result.likes, ["friend"]);
		assert.deepEqual(result.comments, ["0", "friend"]);
		assert.deepEqual(result.messages, [`agent-auto-${notice.id}`]);
		assert.equal(result.thoughts?.length ?? 0, 0);
		assert.deepEqual((await inspect()).messages, result.messages);
		console.log(
			"Closed-page like, comment, delayed DM, notification route and idempotent replay passed",
		);
	} finally {
		await browser.close();
	}
}).catch((e) => {
	console.error(e);
	process.exitCode = 1;
});
