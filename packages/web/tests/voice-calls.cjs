const assert = require("node:assert/strict");
const withPush = require("./push-fixture.cjs");
withPush(
	async ({
		page,
		host,
		ctx,
		messages,
		errors,
		model,
		requests,
		getSwitch,
		click,
		receive,
		waitForArm,
		track,
		root,
		api,
		shot,
	}) => {
		await page.getByText("谁会主动找我", { exact: true }).click();
		const allow = getSwitch(page, "允许雷姆主动来电");
		assert.equal(await allow.getAttribute("aria-checked"), "false");
		await allow.click();
		await waitForArm((tasks) =>
			tasks.some((t) => t.actor === "2" && t.kind === "initiative" && t.call && t.notify),
		);
		await shot("call-preferences");
		await page.waitForFunction(async () =>
			(await (await import("/src/services/hostedLife.ts")).readDevice()).slots.some((s) => s.call),
		);
		await page.close();
		assert.equal(ctx.pages().length, 0);
		await host.tick(15);
		const result = await host.tick(5);
		messages.push(...result.notifications);
		assert.deepEqual(
			messages.map((p) => p.kind),
			["test", "call"],
		);
		const invite = messages.at(-1);
		assert.doesNotMatch(JSON.stringify(invite), /雷姆|画纸|token|apiKey/);
		assert.match(result.history.at(-1), /适合打电话/);
		assert.equal((await receive({ ...invite, at: Date.now() - 76000 })).length, 0);
		assert.equal((await receive({ ...invite, actor: "1" })).length, 0);
		const shown = await receive(invite);
		assert.equal(shown[0].title, "Small iPhone");
		assert.match(shown[0].body, /语音通话/);
		assert.equal((await receive(invite)).length, 1);
		const target = await click(shown[0].data);
		assert.equal(target, `${root}/wechat#notice=${invite.scope}.${invite.id}`);
		await ctx.addInitScript(() => {
			window.plays = [];
			window.mics = [];
			window.micTracks = [];
			navigator.mediaDevices.getUserMedia = async ({ audio, video }) => {
				if (!audio || video) throw Error("unexpected media");
				window.audioContext ??= new AudioContext();
				const { stream } = window.audioContext.createMediaStreamDestination();
				window.micTracks.push(stream.getAudioTracks()[0]);
				return stream;
			};
			window.SpeechRecognition = class {
				start(track) {
					if (!track?.enabled || track.readyState !== "live") throw Error("missing input");
					if (window.playing || window.mics.some((m) => m.open)) throw Error("overlap");
					window.mics.push(this);
					this.open = true;
				}
				abort() {
					this.open = false;
				}
				result(text, final = true) {
					this.onresult?.({ results: [Object.assign([{ transcript: text }], { isFinal: final })] });
				}
			};
			window.speechSynthesis.speak = (phrase) => {
				window.plays.push(phrase.text);
				window.playing = phrase;
			};
			window.speechSynthesis.cancel = () => {
				window.playing = null;
			};
		});
		const open = async (url, time) => {
			const p = await ctx.newPage();
			track(p);
			p.on("pageerror", (e) => errors.push(e.message));
			p.setDefaultTimeout(12000);
			await p.clock.setFixedTime(new Date(`2030-06-12T${time}`));
			await p.goto(url);
			return p;
		};
		const snap = async (p, name) => {
			if (process.env.CIRCLE_SCREENSHOTS)
				await p.screenshot({
					path: `${process.env.CIRCLE_SCREENSHOTS}/${name}.png`,
					animations: "disabled",
				});
		};
		const phone = await open(target, "10:20:05");
		const turns = () =>
			requests.filter((messages) => JSON.stringify(messages).includes("正在语音通话。"));
		const dialog = phone.getByRole("dialog");
		const button = (name) => dialog.getByRole("button", { name, exact: true });
		await button("接听").waitFor();
		await dialog.getByText("雷姆", { exact: true }).waitFor();
		await snap(phone, "call-incoming");
		assert.equal(await phone.evaluate(() => window.mics.length), 0);
		await button("接听").click();
		await phone.waitForFunction(() => window.playing);
		assert.equal(turns().length, 0);
		assert.match(await phone.evaluate(() => window.plays[0]), /画纸/);
		const listen = async () => {
			assert.equal(await phone.evaluate(() => window.mics.some((m) => m.open)), false);
			await phone.evaluate(() => window.playing.onend());
			await phone.waitForFunction(() => window.mics.at(-1)?.open);
		};
		const background = dialog.getByRole("switch", { name: "后台通话" });
		assert.equal(await background.getAttribute("aria-checked"), "true");
		const hide = (hidden) =>
			phone.evaluate((value) => {
				if (value) Object.defineProperty(document, "hidden", { configurable: true, value });
				else Reflect.deleteProperty(document, "hidden");
				document.dispatchEvent(new Event("visibilitychange"));
			}, hidden);
		await hide(true);
		await listen();
		await hide(false);
		model.content = "它抱着纸角睡着了。";
		await phone.evaluate(() => window.mics.at(-1).result("猫咪", false));
		await dialog.getByText("猫咪", { exact: true }).waitFor();
		assert.equal(turns().length, 0);
		await phone.evaluate(() => window.mics.at(-1).result("猫咪还在吗"));
		await phone.waitForFunction(() => window.plays.length === 2);
		assert.match(JSON.stringify(turns()[0]), /画纸.*猫咪还在吗/);
		await listen();
		await snap(phone, "call-talking");
		model.content = "好，[下一条]我悄悄拍一张。";
		const micCount = await phone.evaluate(() => window.mics.length);
		await button("缩小通话").click();
		const mini = phone.getByRole("group", { name: "语音通话", exact: true });
		await mini.getByRole("button", { name: "关闭麦克风" }).waitFor();
		assert.equal(await phone.evaluate(() => window.mics.length), micCount);
		await snap(phone, "call-mini");
		await hide(true);
		assert(await phone.evaluate(() => window.mics.at(-1).open && window.micTracks.length === 1));
		assert(
			await phone.evaluate(async () => {
				const { checkIncoming, readCalls } = await import("/src/services/virtualCalls.ts");
				const now = Date.now;
				try {
					Date.now = () => now() + 65000;
					await checkIncoming();
					return (await readCalls()).records.some((call) => call.state === "active");
				} finally {
					Date.now = now;
				}
			}),
		);
		await phone.evaluate(() => window.mics.at(-1).result("给我看看它"));
		await phone.waitForFunction(() => window.plays.length === 3);
		assert.equal(await phone.evaluate(() => window.plays.at(-1)), "好， 我悄悄拍一张。");
		assert.match(JSON.stringify(turns()[1]), /猫咪还在吗.*抱着纸角.*给我看看它/);
		assert(await phone.evaluate(() => !window.micTracks[0].enabled && !!window.playing));
		await hide(false);
		await mini.getByRole("button", { name: "返回通话" }).click();
		await button("我来说").click();
		await phone.waitForFunction(() => window.mics.at(-1)?.open && !window.playing);
		await phone.evaluate(() => window.mics.at(-1).onerror({ error: "not-allowed" }));
		await dialog.getByText(/麦克风未获授权/).waitFor();
		await button("说话").click();
		await phone.waitForFunction(() => window.mics.at(-1)?.open);
		await hide(true);
		await phone.evaluate(() => window.mics.at(-1).onerror({ error: "aborted" }));
		await hide(false);
		await phone.waitForFunction(() => window.mics.at(-1)?.open);
		await background.click();
		await hide(true);
		assert(await phone.evaluate(() => window.micTracks.every((t) => t.readyState === "ended")));
		await hide(false);
		await button("说话").waitFor();
		await button("挂断").click();
		await dialog.waitFor({ state: "hidden" });
		assert.equal(await phone.evaluate(() => window.mics.some((m) => m.open)), false);
		assert.equal(turns().length, 2);
		await phone.waitForFunction(async () => {
			const { readCalls } = await import("/src/services/virtualCalls.ts");
			const { readDirectTail } = await import("/src/stateV2/conversation/index.ts");
			return (
				(await readCalls()).records[0].lines.length === 5 && !(await readDirectTail("2", 1)).length
			);
		});
		await phone.evaluate(async () => {
			const { startCall } = await import("/src/services/virtualCalls.ts");
			return startCall("1", new Date("2030-06-12T10:23:00").getTime());
		});
		await phone.waitForFunction(
			async () =>
				(await (await import("/src/services/hostedLife.ts")).readDevice()).from === Date.now(),
		);
		for (let n = 0; n < 50 && !api.findLast((r) => r.op === "arm")?.alarms.length; n++)
			await phone.waitForTimeout(100);
		assert(api.findLast((r) => r.op === "arm").alarms.length === 1);
		await phone.close();
		const alarm = (await host.tick(3)).notifications.at(-1);
		assert.equal(alarm.scheduled, true);
		const notice = (await receive(alarm)).at(-1);
		assert.equal(notice.data.id, alarm.id);
		const late = await open(await click(notice.data), "10:26:00");
		await late
			.getByText(/未接语音通话/)
			.first()
			.waitFor();
		await snap(late, "call-missed");
		assert.equal(await late.getByRole("dialog").count(), 0);
		model.content = "刚刚想问你，周六有空吗？";
		await late.getByRole("button", { name: "回拨", exact: true }).click();
		await late.getByText(model.content).waitFor();
		assert.match(JSON.stringify(requests.at(-1)), /回拨/);
		assert.doesNotMatch(JSON.stringify(requests.at(-1)), /抱着纸角/);
		await late.getByRole("button", { name: "挂断", exact: true }).click();
		await late
			.getByText(/未接语音通话/)
			.first()
			.waitFor({ state: "hidden" });
		model.content = "那张猫咪照我给你留着。";
		await late.evaluate(async () => {
			const { sendDirectMessages } = await import("/src/services/chat.ts");
			const { plainChatContent } = await import("/src/services/chatStickers.ts");
			const { requestRoleplayReply } = await import("/src/pages/wechat/conversation/roleplay.ts");
			await sendDirectMessages("2", [
				{
					id: "after-phone",
					content: plainChatContent("刚才电话里"),
					emojiPreview: "",
				},
				{
					id: "after-phone-photo",
					content: plainChatContent("说到的照片呢？"),
					emojiPreview: "",
				},
			]);
			await requestRoleplayReply("2");
		});
		assert.match(JSON.stringify(requests.at(-1)), /最近一次通话记录.*抱着纸角/);
		assert.doesNotMatch(JSON.stringify(requests.at(-1)), /周六有空/);
		await late.evaluate(async () => {
			const { startCall } = await import("/src/services/virtualCalls.ts");
			await startCall("1", Date.now() + 60000);
		});
		await late.clock.setFixedTime(new Date("2030-06-12T10:27:05"));
		await late.evaluate(() => window.dispatchEvent(new Event("world-change")));
		await late.getByRole("button", { name: "文字接听", exact: true }).click();
		await late.getByRole("dialog").getByText(model.content).waitFor();
		assert.equal(await late.evaluate(() => window.micTracks.length), 0);
		await late.getByRole("button", { name: "挂断", exact: true }).click();
		console.log(
			"Closed-page automatic and scheduled calls, private payloads, expiry, background hands-free turns, opt-out, recovery, interruption, permission failures, hangup and callback passed",
		);
	},
).catch((e) => {
	console.error(e);
	process.exitCode = 1;
});
