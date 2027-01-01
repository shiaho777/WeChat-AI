const assert = require("node:assert/strict");
const withLifeServer = require("./life-server.cjs");
const circleFixture = require("./circle-fixture.cjs");

async function exercise(hosted, { page, button, model, requests, root, shot }) {
	const ctx = page.context();
	await page.evaluate(async () => {
		await (await import("/src/services/agentJobs.ts")).beginForegroundAgentJob(
			"leave-before-first-turn",
		);
	});
	await button("建群并开启互动").click();
	await button("管理").waitFor();
	await page.getByText(/设置谁会主动分享/).click();
	await button("利威尔 · 发动态").click();
	await button("雷姆 · 主动私聊").click();
	await button("雷姆 · 评论").click();
	const url = `${root}/wechat/my/settings/agents`;
	await page.goto(url);
	const balanced = await page.evaluate(async (hosting) => {
		const { planLife } = await import("/src/pages/wechat/characters/offlinePlan.ts");
		const settings = localStorage.agentAutomationSettings;
		const enhanced = JSON.parse(settings);
		for (const id of ["1", "2", "3"])
			enhanced.characters[id] = { ...enhanced.characters[id], daily: true };
		const { beginForegroundAgentJob } = await import("/src/services/agentJobs.ts");
		const release = await beginForegroundAgentJob("preview-plan");
		if (!release) throw Error("Could not isolate plan preview");
		localStorage.agentAutomationSettings = JSON.stringify(enhanced);
		try {
			const plans = await planLife(Date.now(), Date.now() + 3600000, hosting);
			return plans.map((p) => p.kind).sort();
		} finally {
			localStorage.agentAutomationSettings = settings;
			await release();
		}
	}, !!hosted);
	assert.deepEqual(balanced, ["circle", "initiative", "moment"]);
	await button("6 次").last().click();
	const calls = [];
	const errors = [];
	let timings;
	await ctx.route("**/api/v1/life", async (route) => {
		const body = route.request().postDataJSON();
		calls.push(body);
		if (!hosted) throw Error("Unexpected server request");
		const response = await route.fetch({ url: `${hosted.url}/api/v1/life` });
		await route.fulfill({ response });
	});
	if (hosted) {
		await page.getByText("关闭网页后也继续", { exact: true }).click();
		await page.getByLabel("托管服务地址").fill(root);
		await page.getByLabel("服务端配对码").fill("life-fixture-2030");
		await button("同意并连接").click();
		await page.getByText(/已安排 5 次互动/).waitFor();
		const armed = calls.find((c) => c.op === "arm");
		assert.doesNotMatch(
			JSON.stringify(armed),
			/apiKey|facts-model|conversationList|agentAutomationSettings/,
		);
		await shot("life-hosted");
	}
	let preview;
	if (!hosted) {
		preview = await page.evaluate(async () => {
			const { planLife } = await import("/src/pages/wechat/characters/offlinePlan.ts");
			const settings = JSON.parse(localStorage.agentAutomationSettings);
			localStorage.agentAutomationSettings = JSON.stringify({
				...settings,
				dailyMode: "shared",
				dailyLimit: 5,
			});
			const from = Date.now();
			return (await planLife(from, from + 3600000)).map((s) => [s.kind, s.at - from, !!s.parent]);
		});
		timings = preview.map((s) => s[1]);
		assert.equal(timings[0], 900000);
		assert.ok(timings.every((at, i) => at < 3600000 && (!i || at > timings[i - 1])));
	}
	await page.close();
	assert.equal(ctx.pages().length, 0);
	if (hosted) {
		assert.equal((await hosted.tick(14)).history.length, 0);
		timings = calls.findLast((c) => c.op === "arm").tasks.map((t) => t.delay);
		assert.equal(timings.length, 5);
		for (const [index, delay] of timings.entries()) {
			const data = await hosted.tick((delay - (timings[index - 1] ?? 14 * 60000)) / 60000);
			assert.equal(data.history.length, index + 1);
		}
	} else {
		const samples = [
			JSON.stringify({
				action: "speak",
				move: "propose",
				text: "打样剩下的纸做一套海獭贴纸怎么样？",
				detail: "海獭贴纸",
				share: "both",
				to: 2,
			}),
			JSON.stringify({ action: "send", text: "喂，刚把画纸铺了一地，猫就趴上来了。" }),
			JSON.stringify({
				action: "speak",
				text: "行，给小海獭画条红围巾吧。",
				move: "accept",
				thread: 0,
			}),
			"海獭贴纸的第一张，留给今天陪我裁纸的小猫。",
			"那我排第二张，先给它盖个爪印。",
		];
		const replies = preview.map(
			([kind, , parent]) =>
				samples[
					kind === "circle"
						? parent
							? 2
							: 0
						: kind === "initiative"
							? 1
							: kind === "moment"
								? 3
								: 4
				],
		);
		model.intercept = () => {
			model.content = replies[requests.length - 1] ?? "[[SKIP]]";
		};
	}
	const next = await ctx.newPage();
	next.setDefaultTimeout(26000);
	next.on("pageerror", (error) => errors.push(error.message));
	await next.clock.setFixedTime(new Date("2030-06-12T11:00:00"));
	await next.goto(`${root}/wechat`);
	const state = () =>
		next.evaluate(async () => {
			const { appDB } = await import("/src/db/appDatabase.ts");
			const away = (await appDB.state.get("worldAway"))?.value;
			const room = (await appDB.rooms.toArray()).find((r) => r.circle);
			const posts = (await appDB.state.get("feedList"))?.value;
			const chats = (await appDB.state.get("dialogueList"))?.value;
			const runtime = (await appDB.state.get("agentAutomationRuntime"))?.value;
			return {
				away,
				circle: room?.circle,
				posts,
				chats,
				runtime,
				leases: await appDB.leases.toArray(),
			};
		});
	try {
		const notice = next.getByRole("button", { name: /你离开时有 3 条新鲜事/ });
		await notice.waitFor();
		const data = await state();
		const attempts = hosted
			? data.away.attempts.filter((a) => a.source === "hosted")
			: data.away.attempts;
		assert.equal(attempts.length, 5);
		assert.equal(
			attempts.every((a) => a.source === (hosted ? "hosted" : "local") && a.result === "published"),
			true,
		);
		assert.equal(data.chats.find((d) => d.friendId === "2").unreadMarkNumber, 1);
		assert.equal(data.circle.marks[1].root, data.circle.marks[0].id);
		assert.equal(data.circle.marks[1].move, "accept");
		assert.equal(data.posts[0].comments.length, 1);
		assert.equal(data.circle.marks[0].detail.told.id, data.posts[0].id);
		assert.deepEqual(
			attempts.map((a) => a.at - data.away.from),
			timings,
		);
		if (!hosted) assert.equal(requests.length, 5);
		else
			assert.ok(data.away.attempts.every((a) => a.source === "hosted" || a.result !== "published"));
		if (!hosted) assert.equal(calls.length, 0);
		await notice.click();
		await next
			.getByText(/那我排第二张/)
			.first()
			.waitFor();
		if (process.env.CIRCLE_SCREENSHOTS)
			await next.screenshot({
				path: `${process.env.CIRCLE_SCREENSHOTS}/life-inbox.png`,
				animations: "disabled",
			});
		await next
			.getByRole("link", { name: /海獭贴纸的第一张/ })
			.first()
			.click();
		await next.waitForURL("**/wechat/moments/*");
		await next.goto(`${root}/wechat`);
		await notice.waitFor();
		await next.getByRole("button", { name: "收起离线动态" }).click();
		await notice.waitFor({ state: "hidden" });
		await next.reload();
		await next
			.getByText(/画纸铺了/)
			.first()
			.waitFor();
		const after = await state();
		assert.equal(after.posts.length, 1);
		assert.equal(after.away.acknowledged, true);
		if (!hosted) assert.equal(after.runtime.attempts, 5);
		else assert.equal(after.away.attempts.filter((a) => a.source === "hosted").length, 5);
		assert.equal(after.chats.find((d) => d.friendId === "2").unreadMarkNumber, 1);
		const backup = await next.evaluate(async () => {
			const { prepareRecovery, exportApplicationData } = await import("/src/db/backup.ts");
			const data = JSON.parse(JSON.stringify(await exportApplicationData()));
			await prepareRecovery(data);
			return JSON.stringify(data);
		});
		assert.doesNotMatch(backup, /life-fixture-2030|hostedLife|facts-model/);
		if (hosted) {
			await next.goto(url);
			await next.getByText("服务端托管", { exact: true }).click();
			await next.getByRole("button", { name: "断开并清除托管任务" }).click();
			await next.getByText("关闭网页后也继续", { exact: true }).waitFor();
		}
		if (!hosted) {
			const checks = await next.evaluate(async () => {
				const { appDB } = await import("/src/db/appDatabase.ts");
				const { planLife } = await import("/src/pages/wechat/characters/offlinePlan.ts");
				const from = new Date("2030-06-12T22:50:00").getTime();
				const to = new Date("2030-06-13T10:00:00").getTime();
				const settings = JSON.parse(localStorage.agentAutomationSettings);
				const put = (patch) =>
					localStorage.setItem(
						"agentAutomationSettings",
						JSON.stringify({ ...settings, ...patch }),
					);
				put({ paused: true });
				if ((await planLife(from, to)).length) throw Error("Bypassed pause");
				put({ awayLimit: 0 });
				if ((await planLife(from, to)).length) throw Error("Bypassed limit");
				await appDB.rooms.clear();
				await appDB.meta.put({ key: "worldLastSeen", value: { real: from, at: from } });
				put({ characters: { 1: { daily: true } } });
				const night = await planLife(from, to);
				if (!night.length || new Date(night[0].at).getHours() !== 23)
					throw Error(`Quiet hours blocked overnight plans: ${JSON.stringify(night)}`);
				const { setAllProfilesValue } = await import("/src/stateV2/profile/index.ts");
				await setAllProfilesValue((people) =>
					people.map((p) =>
						p.id === "1"
							? { ...p, roleplay: { ...p.roleplay, activeHours: { start: "08:00", end: "22:00" } } }
							: p,
					),
				);
				const slots = await planLife(from, to);
				return slots.map((s) => [s.kind, s.schedule, new Date(s.at).getHours()]);
			});
			assert.deepEqual(checks, [["routine", "2030-06-13", 8]]);
			model.intercept = () => {
				if (requests.length === 7) model.content = JSON.stringify({ action: "wait" });
			};
			model.content = JSON.stringify({
				scenes: [
					{ time: "08:00", event: "在旧书店门口捡到一枚银杏叶", mood: "开心", share: true },
					{ time: "14:00", event: "去取样纸", mood: "期待", share: false },
				],
			});
			await next.close();
			const tomorrow = await ctx.newPage();
			await tomorrow.clock.setFixedTime(new Date("2030-06-13T10:00:00"));
			await tomorrow.goto(`${root}/wechat`);
			let detail;
			for (let i = 0; i < 150; i++) {
				detail = await tomorrow.evaluate(async () => {
					const life = await (await import("/src/services/characterLife.ts")).readLife("1");
					const away = await (await import("/src/services/away.ts")).readAway();
					return { day: life?.days?.[0], away };
				});
				if (detail.day && !detail.away?.replay && requests.length >= 7) break;
				await tomorrow.waitForTimeout(100);
			}
			assert.equal(detail.day?.day, "2030-06-13", JSON.stringify(detail));
			assert.equal(detail.away.attempts[0].kind, "routine");
			assert.equal(requests.length, 7);
			assert.match(JSON.stringify(requests[5]), /2030-06-13/);
			assert.match(JSON.stringify(requests[6]), /银杏叶/);
			assert.doesNotMatch(JSON.stringify(requests[6]), /去取样纸/);
		}
		assert.deepEqual(errors, []);
	} catch (e) {
		if (!next.isClosed())
			console.error(
				JSON.stringify([
					errors,
					requests.length,
					calls.map((c) => c.op),
					await state(),
					(await next.locator("body").innerText()).slice(0, 330),
				]).slice(-3700),
			);
		throw e;
	}
}
async function run() {
	if (!process.env.ONLY_HOSTED) await circleFixture((args) => exercise(null, args));
	console.log("Local catch-up passed");
	if (process.env.ONLY_LOCAL) return;
	await withLifeServer((host) => circleFixture((args) => exercise(host, args)));
	console.log(
		"Hosted life while all pages are closed, delivery, acknowledgement and disconnect passed",
	);
}
run().catch((e) => {
	console.error(e);
	process.exitCode = 1;
});
