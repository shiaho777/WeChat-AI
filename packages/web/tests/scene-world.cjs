const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";

async function check(scenario) {
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	try {
		const page = await browser.newPage({ ...devices["iPhone 13"], locale: "zh-CN" });
		const requests = [];
		const errors = [];
		let answer = "";
		page.setDefaultTimeout(8000);
		page.on("pageerror", (e) => errors.push(e.message));
		await page.route(
			(url) => url.origin !== new URL(root).origin,
			(route) => route.abort(),
		);
		await page.route("**/world-model/chat/completions", async (route) => {
			requests.push(route.request().postDataJSON().messages);
			await route.fulfill({
				json: {
					choices: [{ message: { content: typeof answer === "function" ? answer() : answer } }],
				},
			});
		});
		await page.clock.setFixedTime(new Date("2030-06-12T10:00:00"));
		await page.goto(`${root}/src/i18n/locales/zh-CN.json`);
		await page.evaluate(
			(base) =>
				localStorage.setItem(
					"roleplayApiSettings",
					JSON.stringify({
						defaultId: "world",
						characterBindings: {},
						configs: [
							{
								id: "world",
								name: "本地测试",
								apiKey: "test-only",
								provider: "custom",
								protocol: "openai",
								model: "stub",
								baseUrl: `${base}/world-model`,
							},
						],
					}),
				),
			root,
		);
		const shot = async (name) => {
			if (process.env.FIRST_CHAT_SCREENSHOTS)
				await page.screenshot({
					path: `${process.env.FIRST_CHAT_SCREENSHOTS}/${name}.png`,
					animations: "disabled",
				});
		};
		await page.goto(`${root}/wechat`);
		await page.getByText("添加第一位好友").waitFor();
		await page.evaluate(async () => {
			const { updateContact, saveContact } = await import("/src/services/contacts.ts");
			const { makeStarter, starters, starterAvatar } = await import(
				"/src/pages/wechat/characters/starters.ts"
			);
			const { default: i18n } = await import("/src/i18n/index.ts");
			await updateContact("0", { nickname: "阿澄" });
			for (const [key, id, mode] of [
				["mikasa", "m", "self"],
				["eren", "e", "self"],
				["eren", "other", "self"],
				["eren", "canon", "canon"],
				["light", "k", "self"],
			]) {
				const item = starters.find((s) => s.key === key);
				const { name, ...roleplay } = makeStarter(i18n.t.bind(i18n), item, "0", mode);
				roleplay.replyMode = "manual";
				await saveContact({ id, nickname: name, avatarInfo: starterAvatar(item), roleplay }, true);
			}
		});
		if (scenario) {
			const test =
				scenario === "perception"
					? require("./scene-perception.cjs")
					: scenario === "actions"
						? require("./scene-actions.cjs")
						: scenario === "meetings" || scenario === "discovery"
							? require("./scene-meetings.cjs")
							: scenario === "companions"
								? require("./scene-companions.cjs")
								: scenario === "hearsay"
									? require("./scene-hearsay.cjs")
									: scenario === "custom"
										? require("./scene-custom.cjs")
										: scenario === "reminiscence"
											? require("./scene-reminiscence.cjs")
											: scenario === "memory"
												? require("./scene-memory.cjs")
												: scenario === "later"
													? require("./scene-later.cjs")
													: require("./scene-public.cjs");
			await test({
				scenario,
				page,
				root,
				requests,
				shot,
				respond: (value) => {
					answer =
						typeof value === "string" || typeof value === "function"
							? value
							: JSON.stringify(value);
				},
			});
			assert.deepEqual(errors, []);
			return;
		}
		await page.goto(`${root}/wechat/add-friend`);
		await page.getByRole("button", { name: /利威尔.*进击/ }).click();
		await page.getByText(/同一条时间线.*三笠.*艾伦/).waitFor();
		await shot("timeline");
		await page.getByRole("button", { name: "添加并聊天" }).click();
		await page.waitForURL("**/wechat/conversation/*");
		const levi = new URL(page.url()).pathname.split("/").pop();
		await page.goto(`${root}/wechat/friend/m/together`);
		await page.getByText("同一条时间线 · 第 1 天").waitFor();
		await shot("companions");
		await page.getByRole("link", { name: /艾伦.*去聊天/ }).click();
		await page.waitForURL("**/wechat/conversation/e");
		const turn = async (id, msg, response) => {
			answer = response;
			const result = await page.evaluate(
				async ({ id, msg }) => {
					const { sendChatMessage } = await import("/src/services/chat.ts");
					const { plainChatContent } = await import("/src/services/chatStickers.ts");
					const { requestRoleplayReply, roleplayStatusAtom } = await import(
						"/src/pages/wechat/conversation/roleplay.ts"
					);
					const { mainStore } = await import("/src/stateV2/store.ts");
					const sent = await sendChatMessage(
						{ kind: "direct", id },
						{ role: "mine", emojiPreview: "", content: plainChatContent(msg) },
					);
					if (!sent) throw Error("send failed");
					const ok = await requestRoleplayReply(id);
					if (!ok) throw Error(`No reply ${JSON.stringify(mainStore.get(roleplayStatusAtom))}`);
					const { readDirectTail } = await import("/src/stateV2/conversation/core.ts");
					return JSON.stringify(await readDirectTail(id, 1));
				},
				{ id, msg },
			);
			assert.doesNotMatch(result, /转告:|印象:/);
			return requests.at(-1)[0].content;
		};
		const cue = async (id) =>
			page.evaluate(
				async (id) => (await import("/src/services/sceneReports.ts")).sceneCue(id, Date.now()),
				id,
			);
		const first = await turn(
			"m",
			"我把捡到的白色贝壳送给你，刚才差点被浪打湿袖子。",
			"谢谢你，阿澄。我会收好的。[转告:eren|gift|白色贝壳]",
		);
		assert.match(first, /同伴代号/);
		assert.match(first, /夺回了玛利亚之墙/);
		assert.doesNotMatch(first, /第59集|在海边相识|水只会到脚踝/);
		assert.doesNotMatch(await cue("e"), /白色贝壳/);
		await page.goto(`${root}/wechat/conversation/m`);
		await page.getByText("谢谢你，阿澄。我会收好的。").waitFor();
		await shot("world-mikasa");
		await page.clock.setFixedTime(new Date("2030-06-12T10:03:00"));
		await page.reload();
		await page.getByText("谢谢你，阿澄。我会收好的。").waitFor();
		const heard = await cue("e");
		assert.match(heard, /三笠告诉了你.*白色贝壳/);
		assert.doesNotMatch(heard, /袖子|谢谢你/);
		for (const id of [levi, "other", "canon", "k"]) assert.doesNotMatch(await cue(id), /白色贝壳/);
		const trigger = await page.evaluate(async () =>
			(await import("/src/pages/wechat/characters/eventTriggers.ts")).eventFor(
				"e",
				"initiative",
				Date.now() - 180000,
				Date.now(),
			),
		);
		assert.equal(trigger?.kind, "circleStory");
		assert.match(await cue("m"), /你告诉了艾伦.*白色贝壳/);
		answer = "今天的海风很大。";
		await page.evaluate(async () => {
			const { createAgentDraft } = await import("/src/pages/wechat/characters/agentWorkspace.ts");
			await createAgentDraft("e", "说说海边的事", "moment", new AbortController().signal);
		});
		assert.doesNotMatch(JSON.stringify(requests.at(-1)), /白色贝壳|袖子|三笠告诉了你|转告:/);
		answer = "你刚刚捡到什么了？";
		await page.evaluate(async () => {
			const { createAgentDraft } = await import("/src/pages/wechat/characters/agentWorkspace.ts");
			await createAgentDraft("e", "跟朋友聊聊近况", "initiative", new AbortController().signal);
		});
		assert.match(requests.at(-1)[0].content, /三笠告诉了你.*白色贝壳/);
		const prompt = await turn(
			"e",
			"刚才你一直在看什么呀？",
			"海那边。……三笠刚跟我说，你送了她一枚白色贝壳。你在哪儿捡到的？",
		);
		assert.match(prompt, /三笠告诉了你.*白色贝壳/);
		assert.doesNotMatch(prompt, /袖子|我会收好的/);
		await page.goto(`${root}/wechat/conversation/e`);
		await page.getByText(/海那边。……三笠/).waitFor();
		await shot("world-eren");
		const secret = await turn(
			"m",
			"我送给你一朵蓝色小花，别告诉别人。",
			"嗯。[转告:eren|gift|蓝色小花]",
		);
		assert.doesNotMatch(secret, /同伴代号/);
		await turn("m", "我送给你一枚圆石头。", "很光滑。[转告:levi|gift|圆石头]");
		await turn("m", "刚才那件事要保密。", "知道了。");
		await page.clock.setFixedTime(new Date("2030-06-12T10:06:00"));
		assert.doesNotMatch(await cue("e"), /蓝色小花/);
		assert.doesNotMatch(await cue(levi), /圆石头/);
		await page.evaluate(async () => {
			const { appDB } = await import("/src/db/appDatabase.ts");
			const [entry] = (await appDB.state.get("sceneReports/m")).value;
			await appDB.ignored.put({ contactId: "m", recordId: `direct:${entry.source}` });
		});
		assert.doesNotMatch(await cue("e"), /白色贝壳/);
		const verified = await page.evaluate(async () => {
			const { appDB } = await import("/src/db/appDatabase.ts");
			const { updateContact } = await import("/src/services/contacts.ts");
			const { sceneCue } = await import("/src/services/sceneReports.ts");
			const { exportApplicationData, prepareRecovery } = await import("/src/db/backup.ts");
			await prepareRecovery(await exportApplicationData());
			const [entry] = (await appDB.state.get("sceneReports/m")).value;
			await appDB.ignored.delete(["m", `direct:${entry.source}`]);
			await updateContact("e", (p) => ({ roleplay: { ...p.roleplay, shareWithPeers: false } }));
			const off = await sceneCue("e", Date.now());
			await updateContact("e", (p) => ({ roleplay: { ...p.roleplay, shareWithPeers: true } }));
			const reset = await sceneCue("e", Date.now());
			const { default: previous } = await import("/src/db/starterDefaultsV3.json?import");
			const { default: i18n } = await import("/src/i18n/index.ts");
			const { upgradeWorlds } = await import("/src/db/starterWorlds.ts");
			const { starters, makeStarter } = await import("/src/pages/wechat/characters/starters.ts");
			const mock = ["levi", "mikasa"].map((id, i) => {
				const lang = i ? "zh-TW" : "zh-CN";
				const t = i18n.getFixedT(lang);
				const old = previous[lang][id];
				const card = makeStarter(
					t,
					starters.find((s) => s.key === id),
				);
				return {
					id,
					nickname: card.name,
					roleplay: {
						...card,
						greeting: old.greeting,
						persona: i ? "手动修改过的人设" : t("start.levi.persona"),
						scenario: old.scenario,
						relationships: { 0: old.bond },
					},
				};
			});
			const upgraded = upgradeWorlds(mock);
			return {
				off,
				reset,
				upgraded: upgraded.map((p) => p.roleplay),
				intact: upgraded.every((p, i) => p.roleplay.greeting === mock[i].roleplay.greeting),
			};
		});
		assert.doesNotMatch(verified.off + verified.reset, /白色贝壳/);
		assert(verified.intact);
		assert(
			verified.upgraded.every(
				(r) =>
					/玛利亚|瑪利亞/.test(r.background) && !r.relationships[0] && r.sceneIdentity.track === 1,
			),
		);
		assert.equal(verified.upgraded[1].persona, "手动修改过的人设");

		const advance = async (clock) => page.clock.setFixedTime(new Date(`2030-06-12T${clock}:00`));
		await advance("10:07");
		const original = await turn(
			"m",
			"今天什么也没说，你却往旁边挪了一点。我就坐在那里，直到天黑。",
			"嗯。不知道从哪天起，我已经习惯你坐在旁边了。[印象:我开始愿意在阿澄面前卸下戒备][转告:eren|我已经习惯你坐在旁边了]",
		);
		assert.match(original, /同伴代号/);
		assert.match(await cue("m"), /卸下戒备/);
		assert.doesNotMatch(await cue("e"), /坐在旁边/);
		await page.goto(`${root}/wechat/friend/e/together`);
		const enable = async (name) => {
			await page.getByRole("switch", { name, checked: false, exact: true }).click();
			const toggle = page.getByRole("switch", { name, checked: true, exact: true });
			await toggle.waitFor();
			await toggle.evaluate((el) => el.scrollIntoView({ block: "center" }));
		};
		await enable("看到或听说后私下聊聊");
		await shot("inquiry");
		const run = async (clock, output, count) => {
			answer = typeof output === "string" ? output : JSON.stringify(output);
			await advance(clock);
			for (let i = 0; i < 65; i++) {
				const status = await page.evaluate(async () => {
					const { localRuntime, agentAutomationUnavailableAtom } = await import(
						"/src/pages/wechat/characters/agentAutomation.ts"
					);
					const { mainStore } = await import("/src/stateV2/store.ts");
					window.dispatchEvent(new Event("world-change"));
					return {
						log: (await localRuntime()).activity,
						failed: mainStore.get(agentAutomationUnavailableAtom),
					};
				});
				if (status.log.length >= count) return status.log[0];
				if (status.failed || i === 64)
					throw Error(
						`No scheduled action ${clock} ${JSON.stringify(status)} ${requests.at(-1).at(-1).content.slice(-250)}`,
					);
				await page.waitForTimeout(60);
			}
		};
		const question = "你最近总会给阿澄留位置。你在意这个人吗？";
		const reaction = await run(
			"10:10",
			{
				action: "speak",
				text: question,
				view: "我不确定阿澄能否让人放心",
				peerView: "三笠有了自己的选择",
				contact: true,
				feeling: "curious",
				shift: "disagree",
			},
			1,
		);
		assert.equal(reaction.result, "published", JSON.stringify(reaction));
		assert.match(JSON.stringify(requests.at(-1)), /习惯你坐在旁边/);
		assert.doesNotMatch(JSON.stringify(requests.at(-1)), /直到天黑|卸下戒备/);
		const contact = () =>
			page.evaluate(async () =>
				(await import("/src/pages/wechat/characters/eventTriggers.ts")).eventFor(
					"e",
					"initiative",
					0,
					Date.now(),
					true,
				),
			);
		assert.equal(await contact(), undefined);
		const reply = "他从来不替我做决定。你可以自己去认识他。";
		const response = await run(
			"10:13",
			{
				action: "speak",
				text: reply,
				advice: "ask",
				view: "阿澄让我有选择的余地",
				peerView: "艾伦也愿意听我说完了",
				shift: "trust",
				feeling: "calm",
			},
			2,
		);
		assert.equal(response.result, "published", JSON.stringify(response));
		const promptForM = JSON.stringify(requests.at(-1));
		assert.match(promptForM, /你在意这个人吗/);
		assert.match(promptForM, /卸下戒备/);
		assert.doesNotMatch(promptForM, /能否让人放心/);
		const peer = await page.evaluate(async () => {
			const { peerSnapshot } = await import("/src/services/peerConversation.ts");
			const { socialGraph } = await import("/src/services/socialGraph.ts");
			const { groupTone } = await import("/src/services/sceneReports.ts");
			const { exportApplicationData, prepareRecovery } = await import("/src/db/backup.ts");
			await prepareRecovery(await exportApplicationData());
			return {
				chat: (await peerSnapshot("e", "m", [])).lines.map((l) => l.text),
				tone: await groupTone("e", ["m", "e", "0"], Date.now(), { m: "同桌" }),
				absent: await groupTone("e", ["k", "e", "0"], Date.now()),
				edge: (await socialGraph()).find((e) => e.members.includes("e") && e.members.includes("m")),
			};
		});
		assert.deepEqual(peer.chat, [question, reply]);
		assert.match(peer.tone, /同桌.*分歧.*交心/);
		assert.doesNotMatch(peer.tone, /三笠|阿澄|坐在旁边|空间|让我|习惯|戒备/);
		assert.equal(peer.absent, undefined);
		assert.deepEqual(
			peer.edge.changes.map((c) => [c.actor, c.shift]),
			[
				["m", "trust"],
				["e", "disagree"],
			],
		);
		assert.match(await cue("e"), /能否让人放心/);
		assert.doesNotMatch(await cue("e"), /直到天黑|卸下戒备|有选择的余地/);
		for (const id of [levi, "other", "canon", "k"])
			assert.doesNotMatch(await cue(id), /习惯你坐在旁边|能否让人放心/);
		await advance("10:16");
		assert.equal((await contact())?.kind, "circleStory");
		const message = "你晚上还有空吗？……我想自己听听你的想法。";
		answer = message;
		await enable("主动找我聊天");
		const reached = await run("10:17", message, 3);
		assert.equal(reached.result, "published", JSON.stringify(reached));
		assert.equal(reached.trigger, "circleStory");
		assert.match(JSON.stringify(requests.at(-1)), /同伴建议你自己去问/);
		assert.match(JSON.stringify(requests.at(-1)), /能否让人放心/);
		assert.doesNotMatch(JSON.stringify(requests.at(-1)), /直到天黑|卸下戒备|有选择的余地/);
		await page.goto(`${root}/wechat/conversation/e`);
		await page.getByText(message).waitFor();
		await shot("outreach");
		await advance("11:20");
		const changed = await turn(
			"m",
			"你先把话说完。就算我们的想法不一样，我也愿意听。",
			"刚才我以为你会走。原来你肯留下听我说完。[印象:阿澄和我争执也会认真听][转告:eren|原来你肯留下听我说完]",
		);
		assert.match(changed, /卸下戒备.*有选择的余地/);
		const concern = await run(
			"11:24",
			{
				action: "speak",
				text: "既然他会听，那你们把分歧说清楚了吗？",
				view: "也许我低估了阿澄",
				peerView: "我得学着尊重三笠的选择",
				contact: true,
				shift: "repair",
			},
			4,
		);
		assert.equal(concern.result, "published", JSON.stringify(concern));
		const second = JSON.stringify(requests.at(-1));
		assert.match(second, /能否让人放心/);
		assert.match(second, /三笠有了自己的选择/);
		assert.match(second, /原来你肯留下听我说完/);
		assert.doesNotMatch(second, /你先把话说完|争执也会认真听/);
		const refusal = await run(
			"11:27",
			{ action: "speak", text: "我会跟他谈。别再问了。", shift: "distance", advice: "stop" },
			5,
		);
		assert.equal(refusal.result, "published", JSON.stringify(refusal));
		await advance("11:32");
		assert.equal(await contact(), undefined);
		assert.match(await cue("e"), /能否让人放心.*低估了阿澄/);
		assert.match(await cue("e"), /不要主动提起/);
		await advance("12:30");
		await turn(
			"m",
			"哪怕你现在还生气，我也会照常给你留座。",
			"嗯。[印象:我记住阿澄为我留了座位][转告:eren|感受|我好像没那么生气了]",
		);
		const silent = await run(
			"12:33",
			{ action: "pass", view: "我对阿澄多了几分信任", contact: false },
			6,
		);
		assert.equal(silent.result, "skipped");
		assert.match(JSON.stringify(requests.at(-1)), /我好像没那么生气了/);
		assert.doesNotMatch(JSON.stringify(requests.at(-1)), /阿澄为我留了座位|给你留座/);
		await advance("12:36");
		assert.equal(await contact(), undefined);
		assert.match(await cue("e"), /低估了阿澄.*几分信任/);
		assert.doesNotMatch(await cue("m"), /低估了阿澄|几分信任/);
		await page.evaluate(async () => {
			const { appDB } = await import("/src/db/appDatabase.ts");
			const list = (await appDB.state.get("sceneReports/m")).value;
			const entry = list.find((r) => r.word.includes("坐在旁边"));
			await appDB.ignored.put({ contactId: "m", recordId: `direct:${entry.source}` });
		});
		assert.doesNotMatch(await cue("e"), /坐在旁边|能否让人放心/);
		assert.doesNotMatch(await cue("m"), /卸下戒备|有选择的余地/);
		assert.match(await cue("e"), /几分信任/);
		await require("./scene-witness.cjs")({
			page,
			root,
			levi,
			advance,
			turn,
			cue,
			shot,
			run,
			requests,
			contact,
		});
		assert.deepEqual(errors, []);
		console.log(
			"Shared timeline, evolving impressions, private exchange, outreach, refusal, silent reaction and source withdrawal passed",
		);
	} finally {
		await browser.close();
	}
}
const selected = [
	"perception",
	"actions",
	"discovery",
	"meetings",
	"companions",
	"public",
	"later",
	"reminiscence",
	"memory",
	"hearsay",
	"custom",
].find((k) => process.argv.includes(`--${k}-only`));
async function run() {
	if (process.argv.includes("--timeline-only")) return check();
	if (selected) return check(selected);
	for (const scenario of [
		"perception",
		"actions",
		"discovery",
		"meetings",
		"public",
		"later",
		"reminiscence",
		"memory",
		"hearsay",
		"companions",
		"custom",
		undefined,
	])
		await check(scenario);
}
run().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
