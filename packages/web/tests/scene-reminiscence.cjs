const assert = require("node:assert/strict");
module.exports = async function checkReminiscence({ page, root, requests, respond, shot }) {
	const at = (date) => page.clock.setFixedTime(new Date(date));
	const visit = async () => {
		await page.goto(`${root}/wechat/conversation/m`);
		await page.getByText("三笠", { exact: true }).first().waitFor();
	};
	await visit();
	await page.evaluate(async () => {
		const { sendDirectMessages } = await import("/src/services/chat.ts");
		const { plainChatContent } = await import("/src/services/chatStickers.ts");
		const send = async (id, role, text, extra = {}) => {
			if (
				!(await sendDirectMessages("m", [
					{ id, role, emojiPreview: "", content: plainChatContent(text), ...extra },
				]))
			)
				throw Error(id);
		};
		await send("lantern", "mine", "你不想说就不用说。我把灯留在窗边，等你回来。");
		await send("lantern-answer", "friend", "嗯。我回来的时候，看见光了。", {
			replyAnchor: "lantern",
			report: {
				kind: "impression",
				to: "m",
				source: "lantern",
				word: "",
				lasting: true,
				impression: "那盏窗灯让我知道阿澄愿意等我，也给了我沉默的自由",
			},
		});
	});
	const setup = async (share, channels) =>
		page.evaluate(
			async ({ share, channels }) => {
				const { agentAutomationSettingsAtom, changeAgentChannel } = await import(
					"/src/pages/wechat/characters/agentAutomation.ts"
				);
				const { localSettings } = await import(
					"/src/pages/wechat/characters/automationPreferences.ts"
				);
				const { mainStore } = await import("/src/stateV2/store.ts");
				const { storeRoutine } = await import("/src/services/characterLife.ts");
				const { localDay } = await import("/src/services/dailyRoutine.ts");
				const scenes = [
					{ time: "09:00", event: "收好晾干的衣服。", mood: "平静", share: false },
					{ time: "20:30", event: "回到住处，窗台上的灯还亮着。", mood: "心里一暖", share },
					{ time: "22:00", event: "把披风折好。", mood: "有些困", share: false },
				];
				if (!(await storeRoutine("m", { day: localDay(), scenes, tomorrow: "" }, () => true)))
					throw Error("store");
				let settings = {
					...localSettings(),
					paused: false,
					characters: { m: { daily: true, responsive: true } },
				};
				for (const channel of channels) {
					settings = changeAgentChannel(settings, "m", channel, { enabled: true });
					settings.characters.m[channel].initialAt = Date.now() + 86400000;
				}
				mainStore.set(agentAutomationSettingsAtom, settings);
			},
			{ share, channels },
		);
	const check = async (clock) =>
		page.evaluate(async (clock) => {
			const { eventFor } = await import("/src/pages/wechat/characters/eventTriggers.ts");
			const value = async (action) => await eventFor("m", action, 0, new Date(clock).getTime());
			return [await value("initiative"), await value("moment")];
		}, clock);
	const enableComments = () =>
		page.evaluate(async () => {
			const { agentAutomationSettingsAtom, changeAgentChannel } = await import(
				"/src/pages/wechat/characters/agentAutomation.ts"
			);
			const { localSettings } = await import(
				"/src/pages/wechat/characters/automationPreferences.ts"
			);
			const { mainStore } = await import("/src/stateV2/store.ts");
			let settings = localSettings();
			for (const id of ["e", "m"]) {
				settings = changeAgentChannel(settings, id, "comment", { enabled: true });
				settings.characters[id].responsive = true;
				settings.characters[id].comment.initialAt = Date.now() + 86400000;
			}
			mainStore.set(agentAutomationSettingsAtom, settings);
		});
	const wait = async (action, result = "published", actor = "m") => {
		let latest;
		for (let i = 0; i < 85; i++) {
			latest = await page.evaluate(async () => {
				window.dispatchEvent(new Event("world-present"));
				const { localRuntime } = await import("/src/pages/wechat/characters/agentAutomation.ts");
				return (await localRuntime()).activity[0];
			});
			if (
				latest?.trigger === (action === "comment" ? "newPost" : "reminiscence") &&
				latest.characterId === actor &&
				latest.action === action &&
				latest.result === result &&
				new Date(latest.at).getFullYear() === (await page.evaluate(() => new Date().getFullYear()))
			)
				return latest;
			await page.waitForTimeout(80);
		}
		throw Error(
			JSON.stringify({
				latest,
				requests: requests.length,
				last: requests.at(-1)?.at(-1)?.content.slice(-280),
			}),
		);
	};
	await at("2034-09-04T19:50:00");
	await setup(false, ["initiative", "moment"]);
	assert(!JSON.stringify(await check("2034-09-04T20:29:00")).includes("reminiscence"));
	const [trigger, other] = await check("2034-09-04T20:31:00");
	assert.equal(trigger?.focus, "direct:lantern");
	assert.equal(other, undefined);
	const routes = await page.evaluate(async () => {
		const { readLife } = await import("/src/services/characterLife.ts");
		const { parseRoutine } = await import("/src/services/dailyRoutine.ts");
		const { recallOccasion } = await import("/src/services/reminiscence.ts");
		const log = await readLife("m");
		const now = new Date("2034-09-04T20:32:00").getTime();
		const routes = [];
		for (const impulse of ["chat", "moment", "quiet"]) {
			const day = log.days[0];
			Object.assign(day.scenes[1], { share: true, impulse });
			log.days = [parseRoutine(JSON.stringify(day), now)];
			routes.push((await recallOccasion("m", log, now, true, true, true))?.route ?? "silence");
		}
		for (const event of ["起身关了灯。", "刚刚回到家，准备休息。"]) {
			Object.assign(log.days[0].scenes[1], { event, impulse: "chat" });
			routes.push((await recallOccasion("m", log, now, true, true, true))?.route ?? "silence");
		}
		return routes;
	});
	assert.deepEqual(routes, ["initiative", "moment", "silence", "initiative", "silence"]);
	const scans = await page.evaluate(async () => {
		const { appDB } = await import("/src/db/appDatabase.ts");
		const { readLife } = await import("/src/services/characterLife.ts");
		const { recallOccasion } = await import("/src/services/reminiscence.ts");
		const log = await readLife("m");
		const now = new Date("2034-09-04T20:32:00").getTime();
		const scene = log.days[0].scenes[1];
		const where = appDB.state.where;
		let reads = 0;
		appDB.state.where = function (...args) {
			if (args[0] === "key") reads++;
			return where.apply(this, args);
		};
		try {
			const poll = async (offset) => {
				reads = 0;
				await recallOccasion("m", log, now + offset, true, true, true, true);
				return reads > 0;
			};
			scene.event = "闻到一阵桂花香。";
			const checks = [await poll(0), await poll(15000), await poll(300000)];
			scene.event = "窗边的灯亮了。";
			return [...checks, await poll(315000)];
		} finally {
			appDB.state.where = where;
		}
	});
	assert.deepEqual(scans, [true, false, true, true]);
	const privateText = "刚才走到楼下，看见窗边亮着灯。那天，其实我也在楼下站了一会儿。";
	respond(JSON.stringify({ action: "send", text: privateText }));
	await at("2034-09-04T20:31:00");
	await wait("initiative");
	const prompt = JSON.stringify(requests.at(-1));
	assert.match(prompt, /我把灯留在窗边/);
	assert.match(prompt, /窗台上的灯/);
	assert.doesNotMatch(prompt, /把披风折好/);
	await page.getByText(privateText, { exact: true }).first().waitFor();
	await page
		.getByText(/2030.*10:00/)
		.first()
		.waitFor();
	await shot("light-chat");
	assert.equal(requests.length, 1);
	await page.evaluate(async () => {
		const { saveLife } = await import("/src/services/characterLife.ts");
		await saveLife("m", { event: "路过窗边的灯。", share: true });
	});
	assert.deepEqual(await check("2034-09-04T20:46:00"), [undefined, undefined]);
	const after = await page.evaluate(async () => {
		const { readLife } = await import("/src/services/characterLife.ts");
		const { recallOccasion } = await import("/src/services/reminiscence.ts");
		const log = await readLife("m");
		const recall = (now) => recallOccasion("m", log, now, true, true, true);
		const expired = await recall(log.current.at + 4 * 3600000);
		log.current.at += 4 * 86400000;
		const suppressed = await recall(log.current.at);
		return [expired, suppressed];
	});
	assert.deepEqual(after, [undefined, null]);
	await at("2035-11-24T20:02:00");
	await setup(true, ["moment"]);
	const later = "2035-11-24T20:39:00";
	const [none, post] = await check(later);
	assert.equal(none, undefined);
	assert.equal(post?.kind, "reminiscence");
	assert.equal(post?.focus, undefined);
	assert.doesNotMatch(post.scene, /我把灯留在窗边|沉默的自由/);
	const hide = async (enabled) =>
		page.evaluate(async (enabled) => {
			const { setContactMemoryIgnored } = await import("/src/stateV2/contactMemory.ts");
			await setContactMemoryIgnored("m", "direct:lantern", enabled);
		}, enabled);
	await hide(true);
	assert.notEqual((await check(later))[1]?.kind, "reminiscence");
	await hide(false);
	await page.evaluate(async () => (await import("/src/services/away.ts")).visitWorld(true));
	await page.goto(`${root}/wechat/moments`);
	await page.getByText("朋友圈", { exact: true }).first().waitFor();
	const moment = "窗边那盏灯，今晚也留着。";
	respond(moment);
	await at(later);
	const activity = await wait("moment");
	assert.match(JSON.stringify(requests.at(-1)), /窗台上的灯/);
	assert.doesNotMatch(
		JSON.stringify(requests.at(-1)),
		/沉默的自由|你不想说就不用说|我把灯留在窗边|楼下站了|把披风折好/,
	);
	const visible = await page.evaluate(async (id) => {
		const { storedMoment } = await import("/src/stateV2/moments/index.ts");
		const { appDB } = await import("/src/db/appDatabase.ts");
		const { prepareRecovery, exportApplicationData } = await import("/src/db/backup.ts");
		await prepareRecovery(await exportApplicationData());
		const data = await appDB.state.get("life/m");
		return {
			audience: (await storedMoment(id, "m"))?.audience,
			other: await storedMoment(id, "e"),
			notes: data.value.recollections,
		};
	}, activity.id);
	assert.equal(visible.audience, undefined);
	assert.equal(visible.other.userId, "m");
	assert.doesNotMatch(
		JSON.stringify(visible.other),
		/memoryId|momentStamp|灯留在窗边|沉默的自由|lantern|阿澄/,
	);
	assert.ok(visible.notes[0].momentStamp);
	assert.equal(visible.notes.length, 1);
	assert.doesNotMatch(JSON.stringify(visible.notes), /lantern|窗边/);
	await page.getByText(moment, { exact: true }).first().waitFor();
	assert.equal(await page.getByText("仅你们两人可见", { exact: true }).count(), 0);
	assert.equal(requests.length, 2);
	const targets = await page.evaluate(async (id) => {
		const { findAgentCommentTarget, publishAgentComment } = await import(
			"/src/pages/wechat/characters/agentWorkspace.ts"
		);
		const { updateFeedList } = await import("/src/stateV2/moments/index.ts");
		const target = async (actor) => findAgentCommentTarget(actor, Date.now(), new Set());
		const peer = await target("e");
		const outsiders = await Promise.all(["other", "canon", "k"].map(target));
		const narrow = async (audience) =>
			updateFeedList((posts) => posts.map((p) => (p.id === id ? { ...p, audience } : p)));
		await narrow({ type: "include", ids: ["0"] });
		const hidden = await target("e");
		const stale = await publishAgentComment(
			{
				characterId: "e",
				targetFeedId: id,
				action: "comment",
				text: "这条不能发出去",
				id: "stale",
			},
			peer,
		);
		await narrow(undefined);
		return [peer?.dialogue?.step, ...outsiders, hidden, stale];
	}, activity.id);
	assert.deepEqual(targets, ["notice", undefined, undefined, undefined, undefined, false]);
	const question = "……也？你以前也这样等过谁吗？";
	const reply = "嗯。亮着的话，回来的人就知道还有人没睡。";
	respond(question);
	await enableComments();
	await at("2035-11-24T20:42:00");
	const first = await wait("comment", "published", "e");
	assert.equal(first.targetFeedId, activity.id);
	const observer = JSON.stringify(requests.at(-1));
	assert.match(observer, /一起长大的家人/);
	assert.match(observer, /窗边那盏灯，今晚也留着/);
	assert.doesNotMatch(
		observer,
		/阿澄|回忆|你不想说就不用说|窗台上的灯|我把灯留在窗边|楼下站了|沉默的自由|有自己的回忆|心里一暖/,
	);
	respond(reply);
	await at("2035-11-24T20:45:00");
	const answer = await wait("comment");
	assert.equal(answer.targetCommentId, first.id);
	assert.match(JSON.stringify(requests.at(-1)), /有自己的回忆.*心里一暖.*艾伦.*以前也这样等过谁/);
	assert.doesNotMatch(
		JSON.stringify(requests.at(-1)),
		/阿澄|你不想说就不用说|我把灯留在窗边|沉默的自由|楼下站了/,
	);
	const conversation = await page.evaluate(async (id) => {
		const { storedMoment } = await import("/src/stateV2/moments/index.ts");
		const { findAgentCommentTarget } = await import(
			"/src/pages/wechat/characters/agentWorkspace.ts"
		);
		const { readContactMemory } = await import("/src/stateV2/contactMemory.ts");
		const { safePublicLine, peerComment } = await import(
			"/src/pages/wechat/characters/momentDialogue.ts"
		);
		const { plainChatContent } = await import("/src/services/chatStickers.ts");
		const entry = await storedMoment(id, "e");
		const rows = entry.comments;
		const canFollow = (line, extra = []) => {
			const last = { ...rows[1], text: plainChatContent(line) };
			return peerComment({ ...entry, comments: [rows[0], last, ...extra] }, "e", last, new Set());
		};
		const memories = await Promise.all(
			["m", "e"].map(async (actor) =>
				(await readContactMemory(actor, { kind: "private" }, "moments"))
					.filter((r) => r.kind === "comment")
					.map((r) => r.originals),
			),
		);
		return {
			rows: rows.map((c) => [c.fromUserId, c.replyUserId, c.replyCommentId]),
			memories,
			more: await findAgentCommentTarget("e", Date.now(), new Set()),
			guard: safePublicLine("就是阿澄在等我。"),
			follow: [
				canFollow("你那边还亮着吗？"),
				canFollow("别再问了，好吗？"),
				canFollow("你那边还亮着吗？", [
					{ id: "from-user", fromUserId: "0", sendTimestamp: Date.now() },
				]),
			],
		};
	}, activity.id);
	assert.deepEqual(conversation.rows, [
		["e", undefined, undefined],
		["m", "e", first.id],
	]);
	assert.equal(conversation.more, undefined);
	assert.equal(conversation.guard, false);
	assert.deepEqual(conversation.follow, [true, false, false]);
	for (const records of conversation.memories) {
		assert.match(JSON.stringify(records), /以前也这样等过谁/);
		assert.match(JSON.stringify(records), /回来的人就知道/);
		assert.doesNotMatch(JSON.stringify(records), /阿澄|我把灯留在窗边|沉默的自由/);
	}
	const recalled = await page.evaluate(async (id) => {
		const { getProfileValueSnapshot } = await import("/src/stateV2/profile/index.ts");
		const { buildCharacterRequest } = await import("/src/pages/wechat/conversation/roleplay.ts");
		const { setContactMemoryIgnored } = await import("/src/stateV2/contactMemory.ts");
		const { conversationTopic } = await import("/src/services/conversationTopic.ts");
		const about = "你那条朋友圈，是想起以前的事了？";
		const ask = async (actor, content, focus) => {
			const p = getProfileValueSnapshot(actor);
			const { request, recall } = await buildCharacterRequest(
				p,
				p.roleplay,
				[{ role: "user", content }],
				"reply",
				{ focus, previousTurn: Date.parse("2030-06-12T10:00:00") },
			);
			return {
				ids: recall.refs.map((r) => r.ref.id),
				context: JSON.stringify(request.memories ?? []),
				voice: request.voice,
				stickers: request.stickers?.length ?? 0,
			};
		};
		const prompt = await ask("m", about);
		const quoted = await ask("m", "你说的「今晚也留着」指什么呀？");
		const chat = [
			{ role: "user", content: about },
			{ role: "assistant", content: "嗯。" },
			{ role: "user", content: "那你记得我说了什么吗？" },
			{ role: "assistant", content: "记得。" },
		];
		const follow = await ask(
			"m",
			conversationTopic([...chat, { role: "user", content: "那我说了什么？" }]),
		);
		const exchange = await ask("m", "艾伦在下面问了什么？", `moment:${id}`);
		const other = await ask("e", about);
		const changed = await ask(
			"m",
			conversationTopic([...chat, { role: "user", content: "手划了个口子，没事。别跟他们说。" }]),
		);
		const detail = await ask("m", "还记得当年那盏灯吗？");
		await setContactMemoryIgnored("m", "direct:lantern", true);
		try {
			return {
				prompt,
				quoted,
				follow,
				exchange,
				other,
				changed,
				detail,
				hidden: await ask("m", about),
			};
		} finally {
			await setContactMemoryIgnored("m", "direct:lantern", false);
		}
	}, activity.id);
	assert.deepEqual(recalled.prompt.ids.slice(0, 2), [`moment:${activity.id}`, "direct:lantern"]);
	for (const turn of [recalled.prompt, recalled.quoted, recalled.follow, recalled.detail]) {
		assert.match(turn.context, /我把灯留在窗边/);
		assert.match(turn.context, /回来的时候，看见光了/);
	}
	assert.match(recalled.exchange.context, /以前也这样等过谁/);
	assert.match(recalled.exchange.context, /回来的人就知道/);
	for (const turn of [recalled.other, recalled.changed, recalled.hidden])
		assert.doesNotMatch(turn.context, /我把灯留在窗边|回来的时候，看见光了|沉默的自由/);
	assert.doesNotMatch(recalled.changed.context, /今晚也留着/);
	assert.notEqual(recalled.prompt.voice, recalled.other.voice);
	assert.equal(recalled.prompt.stickers + recalled.changed.stickers, 0);
	await page.getByText(reply, { exact: false }).first().waitFor();
	await shot("light-moment");
	assert.equal(requests.length, 4);
	await at("2036-10-04T20:12:00");
	await setup(true, ["moment"]);
	respond("[[SKIP]]");
	await at("2036-10-04T20:32:00");
	await wait("moment", "skipped");
	assert.deepEqual(await check("2036-10-04T21:00:00"), [undefined, undefined]);
	assert.equal(requests.length, 5);
	await at("2037-07-15T19:50:00");
	await setup(true, ["moment"]);
	const offline = [
		"走到楼下才发现，原来一小点光也能照那么远。",
		"你今天回去得很晚吗？",
		"没。只是在楼下多站了一会儿。",
	];
	respond(() => offline.shift() ?? "[[SKIP]]");
	await enableComments();
	await at("2037-07-15T21:45:00");
	const replay = await page.evaluate(async () => {
		const { appDB } = await import("/src/db/appDatabase.ts");
		const { awayKey, readAway } = await import("/src/services/away.ts");
		const { resumeLife } = await import("/src/pages/wechat/characters/offlineRuntime.ts");
		const { planLife } = await import("/src/pages/wechat/characters/offlinePlan.ts");
		const { storedMoment } = await import("/src/stateV2/moments/index.ts");
		const from = new Date("2037-07-15T20:00:00").getTime();
		const to = Date.now();
		const hosted = await planLife(from, to, true);
		const local = await planLife(from, to);
		await appDB.state.put({
			key: awayKey,
			value: { from, to, replay: true, attempts: [], limit: 3 },
		});
		await resumeLife(new AbortController().signal);
		const away = await readAway();
		const attempt = away.attempts[0];
		const post = attempt?.item && (await storedMoment(attempt.item, "m"));
		return {
			hosted,
			local,
			attempt,
			at: post?.sendTimestamp,
			audience: post?.audience,
			others: post && (await storedMoment(post.id, "e"))?.comments,
			attempts: away.attempts,
		};
	});
	assert(!replay.hosted.some((slot) => slot.reminiscence));
	assert.equal(replay.local.length, 3, JSON.stringify(replay));
	assert(replay.local[0].reminiscence);
	assert.equal(replay.attempt?.result, "published", JSON.stringify(replay));
	assert.equal(replay.at, replay.local[0].at);
	assert.equal(replay.audience, undefined);
	assert.equal(replay.others?.length, 2, JSON.stringify(replay));
	assert.equal(replay.others[0].fromUserId, "e");
	assert.equal(replay.others[1].replyCommentId, replay.others[0].id);
	assert.equal(replay.others[1].fromUserId, "m");
	assert.equal(replay.others[1].sendTimestamp, replay.local[2].at);
	assert.equal(replay.attempts[2].item, replay.attempt.item);
	assert.doesNotMatch(
		JSON.stringify(requests.at(-2)),
		/心里一暖|有自己的回忆|我把灯留在窗边|沉默的自由|阿澄/,
	);
	assert.doesNotMatch(JSON.stringify(requests.at(-1)), /我把灯留在窗边|沉默的自由|把披风折好/);
	assert.equal(requests.length, 8);
	const oldPost = await page.evaluate(async (id) => {
		const { readLife } = await import("/src/services/characterLife.ts");
		const { rememberOccasion, momentOrigin } = await import("/src/services/reminiscence.ts");
		const { prepareRecovery, exportApplicationData } = await import("/src/db/backup.ts");
		const log = await readLife("m");
		const record = log.recollections[0];
		for (let i = 0; i < 17; i++)
			await rememberOccasion("m", record, { id: `later-${i}`, text: `later ${i}` });
		await prepareRecovery(await exportApplicationData());
		const old = await momentOrigin("m", Date.now(), "", `moment:${id}`);
		return {
			text: old?.text,
			source: old?.source,
			posts: (await readLife("m")).recollections.length,
		};
	}, activity.id);
	assert.equal(oldPost.text, moment);
	assert.equal(oldPost.source, "direct:lantern");
	assert.ok(oldPost.posts > 16);
	console.log(
		"Spontaneous four-year private recall, public Moment, friends asking and replying with separate knowledge, no leaks, revocation, silence, cooldown and local replay passed",
	);
};
