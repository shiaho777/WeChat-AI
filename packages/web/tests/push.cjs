const assert = require("node:assert/strict");
const withPush = require("./push-fixture.cjs");
withPush(
	async ({
		page,
		root,
		model,
		requests,
		host,
		ctx,
		messages,
		errors,
		getSwitch,
		settings,
		worker,
		click,
		receive,
		waitForArm,
		track,
		api,
	}) => {
		const eligible = (slots) => slots.filter((t) => t.notify).length === 3;
		await waitForArm(eligible);
		await page.evaluate(async () => {
			await (await import("/src/pages/wechat/index/chatPreferences.ts")).setDirectPreference(
				"2",
				"isMuted",
				true,
			);
		});
		await waitForArm(
			(slots) =>
				slots.filter((t) => t.notify).length === 1 && slots.find((t) => t.notify).kind === "moment",
		);
		await page.evaluate(async () => {
			await (await import("/src/pages/wechat/index/chatPreferences.ts")).setDirectPreference(
				"2",
				"isMuted",
				false,
			);
		});
		await waitForArm(eligible);
		await page.waitForTimeout(350);
		await page.close();
		assert.equal(ctx.pages().length, 0);
		let data;
		const tasks = api.findLast((r) => r.op === "arm").tasks;
		let elapsed = 0;
		for (const task of tasks) {
			data = await host.tick((task.delay - elapsed) / 60000);
			elapsed = task.delay;
		}
		messages.push(...data.notifications);
		assert.deepEqual(messages.map((n) => n.kind).sort(), [
			"comment",
			"initiative",
			"moment",
			"test",
		]);
		const dm = messages.find((n) => n.kind === "initiative");
		assert.doesNotMatch(JSON.stringify(dm), /雷姆|画纸|token|apiKey/);
		await worker.evaluate(async () => {
			const cache = await caches.open("small-iphone-notices-v1");
			const key = "/.small-iphone-notices";
			const settings = await (await cache.match(key)).json();
			const end = new Date(Date.now() - 60000).toTimeString().slice(0, 5);
			const start = new Date(Date.now() - 600000).toTimeString().slice(0, 5);
			await cache.put(
				key,
				new Response(JSON.stringify({ ...settings, quiet: { enabled: true, start, end } })),
			);
		});
		assert.equal((await receive({ ...dm, at: Date.now() - 300000 })).length, 0);
		let shown = await receive(dm);
		assert.equal(shown[0].title, "Small iPhone");
		assert.equal(shown[0].body, "你收到了一条新消息");
		assert.equal((await receive(dm)).length, 1);
		assert.equal(
			(await receive({ ...dm, id: "stale-notice-id", scope: "another-device" })).length,
			1,
		);
		const target = await click(shown[0].data);
		assert.equal(target, `${root}/wechat#notice=${dm.scope}.${dm.id}`);
		const chat = await ctx.newPage();
		track(chat);
		chat.on("pageerror", (e) => errors.push(e.stack?.split("\n").slice(1, 6) ?? e.message));
		chat.setDefaultTimeout(20000);
		await chat.clock.setFixedTime(new Date("2030-06-12T11:00:00"));
		await chat.goto(target);
		await chat.waitForURL("**/wechat/conversation/2");
		await chat
			.getByText(/画纸铺了/)
			.first()
			.waitFor();
		const input = chat.getByRole("textbox", { name: "发消息", exact: true });
		await input.waitFor();
		const messageTime = new Date(
			new Date("2030-06-12T10:00:00").getTime() + tasks.find((t) => t.id === dm.id).delay,
		);
		await chat.getByText(messageTime.toTimeString().slice(0, 5), { exact: true }).first().waitFor();
		await chat.waitForFunction(
			async () =>
				!(await import("/src/stateV2/dialogueList.ts"))
					.getDialogueListValueSnapshot()
					.find((c) => c.friendId === "2")?.unreadMarkNumber,
		);
		if (process.env.CIRCLE_SCREENSHOTS)
			await chat.screenshot({
				path: `${process.env.CIRCLE_SCREENSHOTS}/push-chat.png`,
				animations: "disabled",
			});
		const beforeReply = requests.length;
		const delivered = await chat.evaluate(async () =>
			(await (await import("/src/services/away.ts")).readAway()).attempts.filter(
				(a) => a.result === "published",
			),
		);
		assert.equal(delivered.filter((a) => a.source === "hosted").length, tasks.length);
		assert.ok(delivered.every((a) => a.source === "hosted"));
		model.content = "这张图给它留了个位置。";
		await input.fill("小猫也想画画吗");
		await chat.getByRole("button", { name: "发送", exact: true }).click();
		await chat
			.getByText(/这张图给它/)
			.first()
			.waitFor();
		assert.equal(requests.length, beforeReply + 1);
		await input.fill("这条还没写完");
		shown = await receive(messages.find((n) => n.kind === "comment"));
		assert.equal(shown.length, 2);
		await worker.evaluate(() => {
			WindowClient.prototype.focus = async function () {
				return this;
			};
		});
		await click(shown[1].data);
		await chat.waitForURL("**/wechat/moments/*");
		await chat
			.getByText(/那我排第二张/)
			.first()
			.waitFor();
		await click(shown[0].data);
		await chat.waitForURL("**/wechat/conversation/2");
		await chat.locator("[data-conversation-id]").filter({ hasText: "画纸铺了" }).first().waitFor();
		await input.waitFor();
		assert.equal(
			await chat.locator("[data-conversation-id]").filter({ hasText: "画纸铺了" }).count(),
			1,
		);
		await input.getByText("这条还没写完").waitFor();
		if (process.env.CIRCLE_SCREENSHOTS)
			await chat.screenshot({
				path: `${process.env.CIRCLE_SCREENSHOTS}/push-return.png`,
				animations: "disabled",
			});
		await chat.goto(settings);
		await chat.getByText(/已连接，可以关闭/).waitFor();
		await getSwitch(chat, "接收系统通知").click();
		await chat.getByText(/开启后，请在系统/).waitFor();
		assert(api.some((m) => m.op === "unsubscribe"));
		assert.equal((await receive(messages.find((n) => n.kind === "moment"))).length, 2);
		await chat.evaluate(async () => {
			const { appendCharacterMessage } = await import("/src/pages/wechat/conversation/roleplay.ts");
			await appendCharacterMessage("1", "test-banner-a", "给你留了一张海獭贴纸。");
		});
		const banner = chat.getByRole("button", { name: /给你留了/ });
		await banner.waitFor();
		if (process.env.CIRCLE_SCREENSHOTS)
			await chat.screenshot({
				path: `${process.env.CIRCLE_SCREENSHOTS}/push-banner.png`,
				animations: "disabled",
			});
		await banner.click();
		await chat.waitForURL("**/wechat/conversation/1");
		await input.waitFor();
		await chat.evaluate(async () => {
			await (await import("/src/pages/wechat/index/chatPreferences.ts")).setDirectPreference(
				"2",
				"isMuted",
				true,
			);
			const { appendCharacterMessage } = await import("/src/pages/wechat/conversation/roleplay.ts");
			await appendCharacterMessage("2", "test-banner-b", "静音之后的消息");
		});
		assert.equal(await chat.getByRole("button", { name: /静音之后/ }).count(), 0);
		assert.deepEqual(errors, []);
		console.log(
			"Opt-in, mute sync, private push, cold and warm opens, read state, replying, Moments and disconnect passed",
		);
	},
).catch((e) => {
	console.error(e);
	process.exitCode = 1;
});
