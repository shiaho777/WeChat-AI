const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const withLifeServer = require("./life-server.cjs");
const live = process.env.CONTINUOUS === "1";
const silent = process.env.QUIET_TEST === "1";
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
		const group = await page.evaluate(async (quiet) => {
			const { saveContact } = await import("/src/services/contacts.ts");
			const { beginForegroundAgentJob } = await import("/src/services/agentJobs.ts");
			await beginForegroundAgentJob("leave");
			const { agentAutomationSettingsAtom, changeAgentChannel } = await import(
				"/src/pages/wechat/characters/agentAutomation.ts"
			);
			const { mainStore } = await import("/src/stateV2/store.ts");

			const { createGroupRoom } = await import("/src/pages/wechat/group/groupState.ts");
			let settings = {
				...mainStore.get(agentAutomationSettingsAtom),
				quiet: { enabled: quiet, start: "22:00", end: "10:00" },
				awayLimit: 9,
			};
			for (const [id, nickname] of [
				["a", "晴子"],
				["b", "未央"],
			]) {
				await saveContact(
					{
						id,
						nickname,
						startChat: true,
						roleplay: {
							enabled: true,
							persona: "在书店打工",
							replyMode: "pause",
							sceneIdentity: {
								world: "oc:旧书街",
								mode: "self",
								owner: "0",
								track: 1,
								discoverSince: Date.now() - 5000,
							},
						},
					},
					true,
				);
				for (const action of ["initiative", "comment"])
					settings = changeAgentChannel(settings, id, action, { enabled: true });
			}
			mainStore.set(agentAutomationSettingsAtom, settings);
			return (await createGroupRoom("聊聊旧杂志", ["a", "b"], true)).id;
		}, silent);
		await page.clock.setFixedTime(new Date("2030-06-12T09:00:10"));
		const slot = await page.evaluate(async (live) => {
			const { publishMoment, postMomentComment } = await import("/src/services/moments.ts");
			const { plainChatContent } = await import("/src/services/chatStickers.ts");
			const { pairDevice, readDevice, setHostedMoments, setHostedOption, sendHosted, savePush } =
				await import("/src/services/hostedLife.ts");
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
			if (
				(await planLife(now, now + 86400000, true, true)).some((s) => s.kind === "group" || s.grant)
			)
				throw Error("unapproved grants");
			await setHostedOption("hostedSocial", true);
			await setHostedOption("hostedMoney", true);
			if (live) await setHostedOption("continuous", true);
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
			return (await readDevice()).slots?.map((s) => [s.kind, s.actor, s.at - now]);
		}, live);

		if (live) assert.ok(slot?.length, JSON.stringify(requests.at(-1))?.slice(0, 320));
		else assert.equal(slot?.length, 8, JSON.stringify(slot));
		assert.doesNotMatch(JSON.stringify(requests), /隐藏文字|不要上传评论|account\/a\/wallet/);
		if (live) await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
		if (live) await page.waitForTimeout(200);
		await page.close();
		let elapsed = 0;
		let batch;
		if (live) {
			for (let i = 0; i < 15; i++) batch = await host.tick(i === 9 ? 4320 : 2);
		} else
			for (const [, , ms] of slot) {
				batch = await host.tick((ms - elapsed) / 60000);
				elapsed = ms;
			}
		assert.equal(ctx.pages().length, 0);
		assert.equal(
			batch.history.length,
			live ? 15 : 8,
			JSON.stringify(batch.history.map((s) => JSON.parse(s).purpose)),
		);
		if (live) assert.doesNotMatch(batch.history[4], /私密印象乙/);
		else assert.match(batch.history.at(-3), /想问问那本月刊/);
		if (!live) assert.doesNotMatch(batch.history.at(-3), /私密印象乙/);
		assert.doesNotMatch(JSON.stringify(batch.notifications), /微信:|私密印象/);
		assert.equal(
			batch.notifications.length,
			silent ? 0 : live ? 10 : 4,
			JSON.stringify(batch.notifications),
		);
		const notice = batch.notifications.find((n) => n.kind === "group");
		if (!silent) assert.ok(notice);
		const next = await ctx.newPage();
		next.on("pageerror", (e) => console.error(e.message));
		await next.clock.setFixedTime(new Date(live ? "2030-06-15T09:40:00" : "2030-06-12T09:40:00"));
		await next.goto(
			silent ? `${root}/wechat` : `${root}/wechat#notice=${notice.scope}.${notice.id}`,
		);
		const inspect = () =>
			next.evaluate(async (group) => {
				const { appDB } = await import("/src/db/appDatabase.ts");
				const { readAway } = await import("/src/services/away.ts");
				const { readBonds } = await import("/src/pages/wechat/characters/independentSocial.ts");
				const { readGroupEvents } = await import("/src/pages/wechat/group/groupState.ts");
				const { readDirectTail } = await import("/src/stateV2/conversation/index.ts");
				const away = await readAway();
				const runtime = (await appDB.state.get("agentAutomationRuntime"))?.value;
				const rows = await readGroupEvents(group).toArray();
				const books = await appDB.state.bulkGet(["account/a/wallet", "account/b/wallet"]);
				const { peerHistory } = await import("/src/services/peerConversation.ts");
				const peer = await peerHistory("b", "a");
				const messages = await Promise.all(["a", "b"].map((id) => readDirectTail(id, 4)));
				return {
					away,
					attempts: runtime?.attempts,
					byActor: runtime?.actorAttempts,
					peer: peer.map((m) => [m.role, m.amount, m.transferStatus]),
					met: (await readBonds())[0]?.met,
					lines: rows.map((r) => [r.actorId, r.text, r.card?.claims?.length, r.replyTo]),
					books: books.map((r) => r?.value.balance),
					dm: messages.map((m) => m.map((row) => row.amount || row.id)),
				};
			}, group);
		for (let i = 0; i < 48; i++) {
			const seen = await inspect();
			if (seen.away && !seen.away.replay && seen.away.attempts.length) break;
			await next.waitForTimeout(200);
		}
		const seen = await inspect();
		assert.equal(
			seen.away?.attempts.filter((a) => a.result === "published").length,
			live ? 14 : 8,
			JSON.stringify(seen),
		);
		assert.deepEqual(seen.books, [live ? "507.87" : "504.87", "517.57"]);
		if (live) {
			assert.equal(seen.attempts, 6);
			assert.deepEqual(seen.byActor, { a: 3, b: 3 });
			assert.equal(seen.away.attempts.length, 15);
			assert.ok(seen.away.attempts[0].at - seen.away.from < 900000);
			assert.ok(seen.away.attempts.at(-1).at - seen.away.from > 3 * 86400000);
		}
		assert.equal(seen.lines[1][2], 1);
		assert.equal(seen.lines[2][3], 1);
		assert.deepEqual(seen.peer.slice(3, 5), [
			["mine", "3.21", "accepted"],
			["friend", "3.21", "accepted"],
		]);
		assert.equal(seen.met.kind, "group");
		assert.deepEqual(seen.met.sequences, [1, 3]);
		assert.equal(seen.dm[0][1], "12.34");
		assert.equal(seen.dm[1][1], "2.22");
		if (!silent)
			await next.waitForURL((u) => u.pathname.endsWith(`/groups/${group}`), { timeout: 6000 });
		await next.reload();
		await next.waitForLoadState("domcontentloaded");
		const again = await inspect();
		assert.deepEqual(again.books, seen.books);
		if (live) assert.deepEqual(again.byActor, seen.byActor);
		assert.deepEqual(again.dm, seen.dm);
		console.log(
			"Closed app: hosted group replies, mutual discovery, gift claim, direct payments, notifications and replay passed",
		);
	} finally {
		await browser.close();
	}
}).catch((e) => {
	console.error(e);
	process.exitCode = 1;
});
