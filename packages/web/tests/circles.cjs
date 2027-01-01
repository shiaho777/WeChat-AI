const assert = require("node:assert/strict");
const circleFixture = require("./circle-fixture.cjs");
circleFixture(async ({ page, button, form, tick, model, shot, root }) => {
	await form.getByLabel("允许群友另开两人私聊").check();
	await form.getByPlaceholder("例如，最近在学做书。留空则不提。").fill("最近学做书");
	await shot("circle-create");
	await button("建群并开启互动").click();
	await button("管理").waitFor();

	const id = await page.evaluate(async () => {
		const { circleDirectory } = await import("/src/services/circleStore.ts");
		const { readGroupRooms } = await import("/src/pages/wechat/group/groupState.ts");
		const { publishMoment, postMomentComment } = await import("/src/services/moments.ts");
		const { plainChatContent } = await import("/src/services/chatStickers.ts");
		const { saveLife } = await import("/src/services/characterLife.ts");
		await saveLife("1", { event: "只跟我说的秘密" });
		const { sendDirectMessages } = await import("/src/services/chat.ts");
		await sendDirectMessages("1", [
			{ id: "first", content: plainChatContent("我们第一次见面是在旧书店。"), emojiPreview: "" },
		]);
		await publishMoment({
			id: "post",
			userId: "1",
			sendTimestamp: Date.now(),
			content: { type: "text", text: plainChatContent("这张纸好薄") },
		});
		await publishMoment({
			id: "only",
			userId: "1",
			sendTimestamp: Date.now(),
			audience: { type: "include", ids: ["0", "2"] },
			content: { type: "text", text: plainChatContent("只有个别人能看到") },
		});
		await postMomentComment("post", {
			id: "peer-note",
			fromUserId: "2",
			generated: true,
			sendTimestamp: Date.now(),
			text: plainChatContent("用蓝纸怎么样"),
		});
		const { findAgentCommentTarget } = await import(
			"/src/pages/wechat/characters/agentWorkspace.ts"
		);
		const target = await findAgentCommentTarget("1", Date.now(), new Set());
		if (target?.reply?.id !== "peer-note") throw Error("Circle reply unavailable");
		const [r] = await circleDirectory();
		if ((await readGroupRooms()).some((group) => group.id === r.id))
			throw Error("Owner joined group");
		return r.id;
	});

	const start = await tick("12T10:02", {
		action: "speak",
		text: "封面只印一只蓝鲸怎么样？我明天九点交样。",
		feeling: "curious",
		move: "propose",
		when: "2030-06-13T09:00",
		to: 2,
	});
	assert.match(start, /这张纸好薄/);
	assert.match(start, /调查兵团兵长/);
	assert.doesNotMatch(start, /建筑模型/);
	assert.doesNotMatch(
		start,
		/秘密|旧书店|只有个别人|以前的同桌|蓝伞|由你负责看管的艾伦|你称他为昴君/,
	);
	const second = await tick("12T10:04", {
		action: "speak",
		text: "蓝鲸可以。L，我还是觉得别满版，留块空白给我写标题吧。",
		feeling: "worried",
		shift: "disagree",
		move: "accept",
		thread: 1,
		to: 3,
	});
	assert.match(second, /蓝鲸/);
	assert.match(second, /2030-06-13T09:00/);
	await tick("12T10:09", {
		action: "private",
		to: 2,
		text: "我把笔刷悄悄给你寄过去。",
		shift: "support",
		feeling: "grateful",
	});
	const peer = await tick("12T10:12", {
		action: "speak",
		text: "谢啦。其实我一直怕这次画不好。",
		feeling: "relieved",
		shift: "trust",
		lasting: true,
	});
	assert.match(peer, /笔刷/);
	assert.match(peer, /蓝鲸/);
	assert.doesNotMatch(peer, /秘密|旧书店/);
	await shot("circle-list");
	assert.doesNotMatch(await page.locator("body").innerText(), /&#x2F;/i);
	const result = await page.evaluate(async (id) => {
		const { appDB } = await import("/src/db/appDatabase.ts");
		const { socialAtmosphere } = await import("/src/services/socialAtmosphere.ts");
		const { socialGraph } = await import("/src/services/socialGraph.ts");
		const { circleDirectory, circleLines, setCircleEnabled } = await import(
			"/src/services/circleStore.ts"
		);
		const { readBonds, originActive } = await import(
			"/src/pages/wechat/characters/independentSocial.ts"
		);
		const { exportApplicationData, prepareRecovery } = await import("/src/db/backup.ts");
		const room = await appDB.rooms.get(id);
		const [bond] = await readBonds();
		const chat = await socialAtmosphere("2", "reply");
		const post = await socialAtmosphere("2", "moment");
		const faded = await socialAtmosphere("2", "reply", Date.now() + 2 * 86400000);
		const { sendDirectMessages } = await import("/src/services/chat.ts");
		const { plainChatContent } = await import("/src/services/chatStickers.ts");
		await sendDirectMessages("1", [
			{
				id: "response",
				role: "friend",
				content: plainChatContent("就是下雨那天。"),
				emojiPreview: "",
			},
		]);
		const { eventFor } = await import("/src/pages/wechat/characters/eventTriggers.ts");
		const { setContactMemoryIgnored } = await import("/src/stateV2/contactMemory.ts");
		const onDate = () =>
			eventFor("1", "initiative", Date.now(), new Date("2030-07-12T11:00:00").getTime());
		const memory = await onDate();
		if (memory?.kind !== "throwback" || memory.focus !== "direct:first")
			throw Error(`Missing dated shared memory ${JSON.stringify(memory)}`);
		await setContactMemoryIgnored("1", "direct:first", true);
		if ((await onDate())?.kind === "throwback") throw Error("Ignored memory returned");
		const graph = (await socialGraph()).filter((edge) => edge.groups.includes(room.name));
		const backup = JSON.parse(JSON.stringify(await exportApplicationData()));
		await prepareRecovery(backup);
		backup.tables.rooms.find((r) => r.id === id).circle.marks[0].feeling = "forged";
		if (
			await prepareRecovery(backup).then(
				() => true,
				() => false,
			)
		)
			throw Error("Accepted forged mood");
		await setCircleEnabled(id, false);
		const active = await originActive(bond);
		const paused = await socialAtmosphere("2", "reply");
		await setCircleEnabled(id, true);
		return {
			active,
			paused,
			graph,
			chat,
			post,
			faded,
			lines: await circleLines(room),
			directory: await circleDirectory(),
			turns: bond.turns,
		};
	}, id);
	assert.deepEqual(
		[
			result.active,
			result.paused,
			result.faded,
			result.lines.length,
			result.turns,
			result.graph.length,
		],
		[false, "", "", 2, 2, 3],
	);
	assert.deepEqual(
		result.graph.find((g) => g.bond).changes.map((m) => m.shift),
		["trust", "support", "disagree"],
	);
	assert.match(result.chat, /担心.*释然/);
	assert.match(result.post, /最近学做书/);
	assert.doesNotMatch(result.post, /释然|担心|笔刷|蓝鲸/);
	assert.doesNotMatch(JSON.stringify([result.directory, result.chat, result.lines]), /笔刷/);
	assert.doesNotMatch(await page.locator("body").innerText(), /蓝鲸|笔刷/);
	const resume = await tick("12T10:14", {
		action: "speak",
		text: "那就留白。我再调一版底色，等明天看样。",
		to: 1,
		move: "advance",
		thread: 1,
		feeling: "calm",
	});
	assert.doesNotMatch(resume, /笔刷/);
	await page.evaluate(async () => {
		const { readBonds, saveBond } = await import(
			"/src/pages/wechat/characters/independentSocial.ts"
		);
		const [b] = await readBonds();
		await saveBond(b.members, "", b.minutes, false, false, b.id);
	});
	const end = await tick("13T09:00", {
		action: "speak",
		text: "样张到了，蓝鲸这版定啦。",
		move: "finish",
		thread: 1,
		feeling: "delighted",
	});
	assert.match(end, /进展/);
	assert.doesNotMatch(end, /笔刷/);
	assert.equal(
		await page.evaluate(async (id) => {
			const { appDB } = await import("/src/db/appDatabase.ts");
			const { storyContext, remember, nextPeerTime, decodeSocialTurn, validMarks } = await import(
				"/src/services/socialStory.ts"
			);
			const at = Date.now();
			const { readBonds } = await import("/src/pages/wechat/characters/independentSocial.ts");
			const { peerSnapshot } = await import("/src/services/peerConversation.ts");
			const [bond] = await readBonds();
			let peerMarks = bond.marks;
			const [one, two] = bond.members;
			const { lines } = await peerSnapshot(
				one,
				two,
				peerMarks.map((m) => m.id),
			);
			for (let i = 0; i < 93; i++)
				peerMarks = remember(peerMarks, {
					id: `subsequent-${i}`,
					actor: one,
					target: two,
					at: at + i,
					shift: "disagree",
				});
			const distant = (sources) =>
				storyContext(peerMarks, sources, one, new Map(), at + 365 * 4 * 86400000);
			const lasting = distant(lines);
			if (
				!validMarks(peerMarks) ||
				lasting.context.相处片段.length !== 1 ||
				!lasting.context.相处片段[0].原话.includes("其实我一直怕") ||
				lasting.context.上次自己的心情 ||
				lasting.open.length
			)
				throw Error("Peer relationship lost or obsolete events replayed");
			if (
				distant([]).context.相处片段.length ||
				validMarks([{ id: "invalid", actor: one, at, lasting: true }])
			)
				throw Error("Unverified peer memory");
			const proposal = {
				id: "promise",
				actor: "1",
				root: "promise",
				move: "propose",
				due: at + 3600000,
				at,
			};
			let marks = [proposal];
			for (let i = 0; i < 90; i++) marks = remember(marks, { id: String(i), actor: "1", at });
			if (
				!marks.includes(proposal) ||
				marks.length > 64 ||
				nextPeerTime(marks, 360, false, at) !== proposal.due
			)
				throw Error("Old plan lost");
			if (
				nextPeerTime([{ actor: "1", id: "a", at, shift: "distance" }], 60, true, at) <
				at + 86400000
			)
				throw Error("Ignored request for space");
			if (
				decodeSocialTurn('{"action":"private","text":"no target"}', "1", ["1", "2", "3"], []) ||
				decodeSocialTurn("invalid", "1", ["1", "2", "3"], [])
			)
				throw Error("Malformed private message published");
			const { circleLines } = await import("/src/services/circleStore.ts");
			const r = await appDB.rooms.get(id);
			return storyContext(r.circle.marks, await circleLines(r), "1", new Map()).open.length;
		}, id),
		0,
	);
	model.intercept = async () => {
		await page.evaluate(async (id) => {
			const { setCircleEnabled } = await import("/src/services/circleStore.ts");
			await setCircleEnabled(id, false);
		}, id);
		model.intercept = undefined;
	};
	await tick("13T09:03", { action: "speak", text: "暂停时不要送达。" }, "failed");
	assert.equal(
		await page.evaluate(
			async (id) => (await (await import("/src/db/appDatabase.ts")).appDB.rooms.get(id)).head,
			id,
		),
		4,
	);
	const path = page.url();
	await page.getByRole("link", { name: "关系图谱" }).click();
	await page.getByRole("button", { name: "雷姆", exact: true }).click();
	await page.getByRole("button", { name: "以此人为中心" }).click();
	await page.getByText(/L · 给了对方支持/).waitFor();
	await page.getByText(/L · 给了对方支持/).evaluate((el) => el.scrollIntoView({ block: "center" }));
	await shot("circle-graph");
	await page.goto(path);
	await button("切换为雷姆查看群聊").click();
	await page.waitForURL("**/wechat/groups/*");
	await page.getByText("样张到了，蓝鲸这版定啦。", { exact: true }).last().waitFor();
	await shot("circle-chat");
	await page.getByRole("link", { name: /群约定/ }).click();
	await page.getByText("2030-06-13", { exact: true }).waitFor();
	await page.getByText(/利威尔 · 样张到了/).waitFor();
	await shot("circle-agenda");
	const agenda = await page.evaluate(async (id) => {
		const { readGroupMemories } = await import("/src/pages/wechat/group/groupState.ts");
		const [item] = await readGroupMemories(id);
		return [item.status, item.revision, item.sourceSeqs];
	}, id);
	assert.deepEqual(agenda, ["resolved", 4, [1, 2, 3, 4]]);
	await page.goto(`${root}/wechat/conversation/3`);
	await page.getByText("我把笔刷悄悄给你寄过去。", { exact: true }).waitFor();

	console.log(
		"Circle chat, private follow-up, public replies, moods, group visibility, plans and backup passed",
	);
}).catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
