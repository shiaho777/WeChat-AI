const assert = require("node:assert/strict");
const withPush = require("./push-fixture.cjs");
function devices() {
	window.inputs = [];
	window.cameraStreams = [];
	window.voices = [];
	window.SpeechRecognition = class {
		start() {
			window.inputs.push(this);
			this.open = true;
		}
		abort() {
			this.open = false;
		}
	};
	window.speechSynthesis.speak = (phrase) => {
		window.voices.push(phrase.text);
		phrase.onstart?.();
		setTimeout(() => phrase.onend?.(), 400);
	};
	window.speechSynthesis.cancel = () => {};
	navigator.mediaDevices.getUserMedia = async (constraints) => {
		if (window.deny) throw new DOMException("blocked", "NotAllowedError");
		if (constraints.audio !== false) throw Error("video requested sound");
		const canvas = document.createElement("canvas");
		canvas.width = 960;
		canvas.height = 720;
		const c = canvas.getContext("2d");
		let paint = "#b5533f";
		const redraw = (color = paint) => {
			paint = color;
			c.fillStyle = window.room || "#d3aa84";
			c.fillRect(0, 0, 960, 720);
			c.fillStyle = "#87554a";
			c.fillRect(0, 450, 960, 270);
			c.strokeStyle = color;
			c.lineWidth = 38;
			c.beginPath();
			c.arc(556, 366, 78, 0, 2 * Math.PI);
			c.stroke();
			c.fillStyle = color;
			c.beginPath();
			c.roundRect(320, 220, 252, 292, 48);
			c.fill();
			c.fillStyle = "#f1d6ab";
			c.beginPath();
			c.ellipse(446, 233, 125, 35, 0, 0, Math.PI * 2);
			c.fill();
			c.fillStyle = "#4a2a25";
			c.beginPath();
			c.ellipse(446, 240, 113, 25, 0, 0, Math.PI * 2);
			c.fill();
		};
		window.redraw = redraw;
		redraw();
		const stream = canvas.captureStream(10);
		window.cameraStreams.push(stream);
		window.lastCamera = constraints;
		const repaint = setInterval(() => {
			if (stream.active) redraw();
			else clearInterval(repaint);
		}, 100);
		return stream;
	};
}
withPush(
	async ({
		page,
		ctx,
		host,
		api,
		errors,
		model,
		requests,
		getSwitch,
		click,
		receive,
		waitForArm,
		track,
		shot,
		root,
	}) => {
		await page.getByText("谁会主动找我", { exact: true }).click();
		await getSwitch(page, "允许雷姆主动来电").click();
		const prefer = getSwitch(page, "优先接收雷姆的视频来电");
		assert.equal(await prefer.getAttribute("aria-checked"), "false");
		await prefer.click();
		await waitForArm((tasks) => tasks.some((t) => t.video && t.call && t.notify));
		await shot("video-settings");
		await page.waitForFunction(async () =>
			(await (await import("/src/services/hostedLife.ts")).readDevice()).slots.some((s) => s.video),
		);
		await page.close();
		assert.equal(ctx.pages().length, 0);
		await host.tick(15);
		const result = await host.tick(5);
		const invite = result.notifications.at(-1);
		assert.equal(invite.kind, "call");
		assert.equal(invite.video, true);
		assert.doesNotMatch(JSON.stringify(invite), /雷姆|猫|画纸/);
		assert.match(result.history.at(-1), /视频电话/);
		assert.equal((await receive({ ...invite, video: false })).length, 0);
		const [notice] = await receive(invite);
		assert.match(notice.body, /视频通话/);
		const target = await click(notice.data);
		await ctx.addInitScript(devices);
		const call = await ctx.newPage();
		track(call);
		call.on("pageerror", (e) => errors.push(e.message));
		call.setDefaultTimeout(13000);
		await call.clock.setFixedTime(new Date("2030-06-12T10:20:05"));
		const save = async (name) => {
			if (process.env.CIRCLE_SCREENSHOTS)
				await call.screenshot({
					path: `${process.env.CIRCLE_SCREENSHOTS}/${name}.png`,
					animations: "disabled",
				});
		};
		await call.goto(target);
		const dialog = call.getByRole("dialog");
		const button = (name) => dialog.getByRole("button", { name, exact: true });
		await button("视频接听").waitFor();
		await dialog
			.locator('img[src$="/rem-avatar.webp"]')
			.first()
			.evaluate((img) => img.decode());
		await save("video-ringing");
		assert.equal(await call.evaluate(() => window.cameraStreams.length + window.inputs.length), 0);
		model.content = "你杯子里装的是咖啡吗？";
		await button("视频接听").click();
		await dialog.getByText("正在分享画面").waitFor();
		await call.waitForFunction(() => window.inputs.at(-1)?.open);
		await dialog.locator('img[src$="/rem.webp"]').evaluate((img) => img.decode());
		await save("video-live");
		assert.equal(requests.length, 0);
		await dialog.getByText(model.content).waitFor();
		const content = requests[0].at(-1).content;
		assert.match(content[0].text, /出现了新的画面/);
		const frame = content[1].image_url.url;
		assert.match(frame, /^data:image\/jpeg;base64,\/9j\//);
		assert.deepEqual(
			await call.evaluate(async (url) => {
				const img = new Image();
				img.src = url;
				await img.decode();
				return [img.width, img.height];
			}, frame),
			[640, 480],
		);
		await call.waitForFunction(() => window.inputs.at(-1)?.open);
		await save("video-scene");
		await button("主动观察中").click();
		await button("交换大小画面").click();
		await button("交换大小画面").click();
		await button("切换镜头").click();
		await call.waitForFunction(() => window.cameraStreams.length === 2);
		await dialog.getByText("正在分享画面").waitFor();
		assert.equal(
			await call.evaluate(() => window.cameraStreams[0].getTracks()[0].readyState),
			"ended",
		);
		assert.equal(
			await call.evaluate(() => window.lastCamera.video.facingMode.exact),
			"environment",
		);
		model.content = "换了只蓝杯子啊。";
		await call.evaluate(() => window.redraw("#325cb3"));
		await call.waitForFunction(() => {
			const el = [...document.querySelectorAll("video")].find(
				(v) => v.srcObject === window.cameraStreams.at(-1),
			);
			if (!el) return false;
			const canvas = document.createElement("canvas");
			const ctx = canvas.getContext("2d");
			ctx.drawImage(el, 0, 0, 96, 72);
			const [red, , blue] = ctx.getImageData(40, 40, 1, 1).data;
			return blue > red;
		});
		await button("看这里").click();
		await dialog.getByText(model.content).waitFor();
		assert(requests[1].at(-1).content[1].image_url.url !== frame);
		await call.waitForFunction(() => window.inputs.at(-1)?.open);
		model.content = "我记得，是你最喜欢的那只。";
		await call.evaluate(() =>
			window.inputs.at(-1).onresult({ results: [[{ transcript: "你看这个杯子" }]] }),
		);
		await dialog.getByText(model.content).waitFor();
		assert.match(requests[2].at(-1).content[0].text, /这个杯子/);
		assert.equal(requests[2].at(-1).content[1].type, "image_url");
		await button("关镜头").click();
		assert(
			await call.evaluate(() =>
				window.cameraStreams.every((s) => s.getTracks()[0].readyState === "ended"),
			),
		);
		model.content = "好，先慢慢喝。";
		await button("打字").click();
		await dialog.getByLabel("输入通话内容").fill("我先喝一口");
		await button("发送").click();
		await dialog.getByText(model.content).waitFor();
		assert.doesNotMatch(JSON.stringify(requests[3]), /image_url|base64/);
		await button("收起").click();
		await call.evaluate(() => {
			window.deny = true;
		});
		await button("开镜头").click();
		await dialog.getByText(/未获摄像头权限/).waitFor();
		await call.evaluate(() => {
			window.deny = false;
		});
		await button("开镜头").click();
		await dialog.getByText("正在分享画面").waitFor();
		let finish;
		const slow = new Promise((resolve) => {
			finish = resolve;
		});
		model.content = "这是关镜头前的迟到回复";
		model.intercept = () => slow;
		const waiting = call.waitForRequest("**/facts-model/chat/completions");
		await button("看这里").click();
		await waiting;
		await call.evaluate(() => {
			Object.defineProperty(document, "hidden", { configurable: true, value: true });
			document.dispatchEvent(new Event("visibilitychange"));
		});
		await dialog.getByText("镜头已关闭").waitFor();
		model.intercept = undefined;
		finish();
		await dialog.getByText("正在看…").waitFor({ state: "hidden" });
		await call.evaluate(() => {
			Reflect.deleteProperty(document, "hidden");
			document.dispatchEvent(new Event("visibilitychange"));
		});
		await button("开镜头").click();
		await dialog.getByText("正在分享画面").waitFor();
		model.content = "[[SKIP]]";
		const before = requests.length;
		await call.evaluate(() => {
			const now = performance.now.bind(performance);
			window.offset = 20000;
			performance.now = () => now() + window.offset;
		});
		const skipped = call.waitForResponse("**/facts-model/chat/completions");
		await button("主动观察已关").click();
		await skipped;
		await dialog.getByText("正在看…").waitFor({ state: "hidden" });
		await call.evaluate(() => {
			window.offset += 20000;
		});
		await call.waitForTimeout(1550);
		assert.equal(requests.length, before + 1);
		await button("说话").click();
		await call.waitForFunction(() => window.inputs.at(-1)?.open);
		const mini = call.getByRole("group", { name: "视频通话", exact: true });
		const restore = mini.getByRole("button", { name: "返回通话" });
		const streamCount = await call.evaluate(() => window.cameraStreams.length);
		const camera = await dialog.locator(".wx-video-pip video").elementHandle();
		await button("缩小通话").click();
		await dialog.waitFor({ state: "hidden" });
		await mini.getByText("正在分享画面").waitFor();
		assert(
			await camera.evaluate(
				(el) =>
					el.isConnected &&
					el.srcObject === window.cameraStreams.at(-1) &&
					el.srcObject.active &&
					!el.paused,
			),
		);
		assert(await call.evaluate(() => window.inputs.at(-1).open));
		await save("video-mini");
		model.content = "你那边灯关了吗？";
		await call.evaluate(() => {
			window.room = "#372542";
		});
		await call.waitForFunction((text) => window.voices.includes(text), model.content);
		await call.waitForFunction(() => window.inputs.at(-1)?.open);
		await restore.click();
		await dialog.getByText(model.content).waitFor();
		assert.equal(await call.evaluate(() => window.cameraStreams.length), streamCount);
		assert(await camera.evaluate((el) => el.isConnected && el.srcObject.active && !el.paused));
		assert.equal(requests.length, before + 2);
		assert(!JSON.stringify(requests.at(-1).slice(1, -1)).includes("image_url"));
		if (await call.evaluate(() => document.pictureInPictureEnabled)) {
			await button("画中画").click();
			await button("退出画中画").waitFor();
			await call.evaluate(() => {
				Object.defineProperty(document, "hidden", { configurable: true, value: true });
				document.dispatchEvent(new Event("visibilitychange"));
			});
			assert(
				await call.evaluate(
					() =>
						document.pictureInPictureElement?.srcObject?.active &&
						window.cameraStreams.at(-1).active &&
						window.inputs.at(-1).open,
				),
			);
			await call.evaluate(() => document.exitPictureInPicture());
			await call.waitForFunction(
				() => !window.cameraStreams.at(-1).active && !document.querySelector(".wx-system-video"),
			);
			assert(await call.evaluate(() => window.inputs.at(-1).open));
			await call.evaluate(() => {
				Reflect.deleteProperty(document, "hidden");
				document.dispatchEvent(new Event("visibilitychange"));
			});
			await button("开镜头").click();
			await dialog.getByText("正在分享画面").waitFor();
		}
		await button("缩小通话").click();
		await mini.getByRole("button", { name: "关闭麦克风" }).click();
		assert(await call.evaluate(() => window.cameraStreams.at(-1).active));
		await mini.getByRole("button", { name: "关镜头" }).click();
		assert(await call.evaluate(() => window.cameraStreams.every((s) => !s.active)));
		assert(await call.evaluate(() => window.inputs.every((mic) => !mic.open)));
		await restore.click();
		await button("说话").waitFor();
		await button("开镜头").waitFor();
		await button("切换到语音").click();
		await button("视频通话").click();
		await button("开镜头").waitFor();
		assert(await call.evaluate(() => window.cameraStreams.every((s) => !s.active)));
		await button("挂断").click();
		await dialog.waitFor({ state: "hidden" });
		assert(
			await call.evaluate(() =>
				window.cameraStreams.every((s) => s.getTracks()[0].readyState === "ended"),
			),
		);
		const lines = await call.evaluate(
			async () =>
				(await (await import("/src/services/virtualCalls.ts")).readCalls()).records[0].lines,
		);
		assert.equal(lines.length, 8);
		assert(!lines.some((l) => l.content.includes("迟到回复")));
		assert.doesNotMatch(JSON.stringify(lines), /image_url|base64|SKIP|刚刚分享|看看我现在/);
		assert.doesNotMatch(JSON.stringify(api), /image_url|base64/);
		await call.goto(`${root}/wechat/my/settings/worlds?tab=calls&peer=2`);
		await call.getByText("视频形象", { exact: true }).click();
		await call.getByRole("button", { name: "三笠" }).click();
		await call.getByRole("button", { name: "三笠", pressed: true }).waitFor();
		await call.locator('details img[src$="/mikasa.webp"]').evaluate((img) => img.decode());
		await save("video-look");
		const portraits = await call.evaluate(async () => {
			const { portraits, portraitImage, portraitAvatar } = await import(
				"/src/services/portraits.ts"
			);
			const { callPortrait, validCalls } = await import("/src/services/virtualCalls.ts");
			const { demoMediaSource } = await import("/src/services/demoMedia.ts");
			for (const [source, id] of [
				[`${location.origin}/portraits/bluehour.svg?v=1`, "levi"],
				["/portraits/record.svg", "mikasa"],
				["/portraits/moon.svg", "l"],
				["https://cdn-fakeworld.azureedge.net/fakeworld/kbw.jpg", "light"],
				["/src/assets/demo/kirby.webp", "rem"],
				["/assets/bowser-DxsMsdd0.webp", "light"],
			]) {
				if (
					demoMediaSource(source) !== portraitAvatar(id) ||
					callPortrait({ avatarInfo: source }).source !== portraitImage(id)
				)
					throw Error(source);
			}
			for (const source of [
				"https://example.org/portraits/peach.svg",
				"blob:https://example.org/portraits/record.svg",
				portraitImage("levi"),
			]) {
				if (demoMediaSource(source) !== source) throw Error(source);
			}
			const legacy = { auto: [], records: [], looks: [{ peer: "2", style: "ning" }] };
			if (
				!validCalls(legacy) ||
				callPortrait(undefined, legacy.looks[0]).id !== "rem" ||
				callPortrait({ avatarInfo: "/portraits/peach.svg" }).id !== "rem"
			)
				throw Error("Legacy appearance");
			for (const id of portraits) {
				for (const url of [portraitImage(id), portraitAvatar(id)]) {
					const img = new Image();
					img.src = url;
					await img.decode();
					if (
						!img.naturalWidth ||
						(url === portraitImage(id)
							? img.naturalWidth >= img.naturalHeight
							: img.naturalWidth !== img.naturalHeight)
					)
						throw Error(url);
				}
			}
			return portraits.length;
		});
		assert.equal(portraits, 7);
		const file = call.locator('details input[accept^="image/jpeg"]');
		await file.setInputFiles({
			name: "cover.jpg",
			mimeType: "image/jpeg",
			buffer: Buffer.from(frame.split(",")[1], "base64"),
		});
		await call.getByRole("button", { name: "我的图片", pressed: true }).waitFor();
		await call.getByRole("button", { name: "佐助", exact: true }).click();
		await call.getByRole("button", { name: "我的图片", pressed: false }).click();
		await call.getByRole("button", { name: "我的图片", pressed: true }).waitFor();
		await call.getByRole("button", { name: "移除图片" }).click();
		await call.getByRole("button", { name: "雷姆", pressed: true }).waitFor();
		await call.getByRole("button", { name: "三笠", exact: true }).click();
		await call.getByRole("button", { name: "三笠", pressed: true }).waitFor();
		await call.evaluate(async () => {
			const canvas = document.createElement("canvas");
			const stream = canvas.captureStream(30);
			const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
			const data = new Promise((resolve) => {
				recorder.ondataavailable = (e) => resolve(e.data);
			});
			recorder.start();
			canvas.getContext("2d").fillRect(0, 0, 120, 120);
			await new Promise((resolve) => setTimeout(resolve, 220));
			recorder.stop();
			const files = new DataTransfer();
			files.items.add(new File([await data], "idle.webm", { type: "video/webm" }));
			for (const track of stream.getTracks()) track.stop();
			const upload = document.querySelector('input[accept^="video/mp4"]');
			upload.files = files.files;
			upload.dispatchEvent(new Event("change", { bubbles: true }));
		});
		await call.waitForFunction(() =>
			Array.from(document.querySelectorAll("details video")).some(
				(v) => v.readyState >= 2 && v.loop && v.muted,
			),
		);
		await call.getByRole("button", { name: "艾伦", exact: true }).click();
		await call.getByRole("button", { name: "使用视频", exact: true }).click();
		await call.locator("details video").waitFor();
		await call.getByRole("button", { name: "移除片段" }).click();
		await call.getByRole("button", { name: "艾伦", pressed: true }).waitFor();
		await call.getByLabel("模拟来电时间").fill("2030-06-12T10:23");
		await call.getByRole("button", { name: "预约视频", exact: true }).click();
		await call.getByText("已安排关页来电通知").waitFor();
		assert(api.findLast((r) => r.op === "arm").alarms[0].video);
		await call.clock.setFixedTime(new Date("2030-06-12T10:23:02"));
		model.content = "喂，能听清吗？";
		await dialog.locator('img[src$="/eren-avatar.webp"]').first().waitFor();
		await button("仅语音接听").click();
		await dialog.getByRole("textbox").waitFor();
		await dialog.getByText(model.content).waitFor();
		assert.match(JSON.stringify(requests.at(-1)), /正在语音通话/);
		assert.doesNotMatch(JSON.stringify(requests.at(-1)), /image_url|base64/);
		assert.equal(await call.evaluate(() => window.cameraStreams.length), 0);
		await button("挂断").click();
		await dialog.waitFor({ state: "hidden" });
		const bodies = [];
		await call.route("**/call-provider/**", async (route) => {
			bodies.push(route.request().postDataJSON());
			const parts = [{ text: "收到" }];
			await route.fulfill({
				json: { content: parts, output_text: "收到", candidates: [{ content: { parts } }] },
			});
		});
		const base64 = frame.split(",")[1];
		const responses = await call.evaluate(async (data) => {
			const { requestRoleplayCompletion } = await import("/src/stateV2/modelRequest.ts");
			const config = JSON.parse(localStorage.roleplayApiSettings).configs[0];
			const request = {
				name: "雷姆",
				persona: "画师",
				messages: [
					{ role: "assistant", content: "早安" },
					{ role: "user", content: "看这里" },
				],
			};
			const results = [];
			for (const protocol of ["anthropic", "responses", "gemini"]) {
				const result = await requestRoleplayCompletion(
					{ ...config, protocol, baseUrl: `${location.origin}/call-provider` },
					request,
					new AbortController().signal,
					data,
				);
				results.push(result.text);
			}
			return results;
		}, base64);
		assert.deepEqual(responses, ["收到", "收到", "收到"]);
		assert(bodies[0].messages.at(-1).content[0].source.data === base64);
		assert(bodies[1].input.at(-1).content[1].image_url === frame);
		assert.equal(bodies[1].store, false);
		assert(bodies[2].contents.at(-1).parts[1].inlineData.data === base64);
		assert(bodies.every((b) => JSON.stringify(b).split(base64).length === 2));
		console.log(
			"Cold video invite, permission boundary, idle scene detection, skip, changed frames, manual & spoken turns, flip, camera off, denied, hide, hangup, transcript privacy, local clips, scheduled audio fallback and 4 model protocols passed",
		);
	},
).catch((e) => {
	console.error(e);
	process.exitCode = 1;
});
