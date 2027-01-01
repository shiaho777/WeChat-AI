const assert = require("node:assert/strict");

module.exports = async function checkSpeakers({ page, requests, respond }) {
	const evidence = await page.evaluate(async () => {
		const { fitRoleplayRequest } = await import("/src/stateV2/modelBudget.ts");
		const { newGroup } = await import("/src/pages/wechat/group/groupState.ts");
		const { eventRenderer } = await import("/src/pages/wechat/group/groupContext.ts");
		const { readDirectTail } = await import("/src/stateV2/conversation/core.ts");
		const { directOriginal } = await import("/src/services/messageFacts.ts");
		const { sendChatMessage } = await import("/src/services/chat.ts");
		const { plainChatContent } = await import("/src/services/chatStickers.ts");
		const model = (messages, extras, limits) =>
			fitRoleplayRequest(
				{ name: "安", persona: "寡言", partner: { name: "安" }, messages, ...extras },
				{ limits },
			);
		const render = (content) => model([{ role: "user", content }]).system;
		const ambiguous = [
			"我答应你了吗？",
			"如果我答应你，会怎样",
			"他跟我说「我答应你，周六去。」",
			"我没有答应你。",
			"你替我答应他了吗？",
			"我答应你们去问问。",
			"我保证不了。",
			"我答应你朋友的事，他知道。",
			JSON.stringify({ message: "这件事呢", quoted: { text: "我答应你，今天去。" } }),
		].map(render);
		const original = "我答应你，周六去。";
		const twins = model([
			{ role: "user", content: original },
			{ role: "assistant", content: "我答应你，周日去。" },
			{ role: "user", content: "咱俩哪天去？" },
		]).system;
		const fitted = model(
			[
				{ role: "user", content: original },
				{ role: "assistant", content: "很久以前".repeat(1600) },
				{ role: "user", content: "早啊" },
			],
			{ historyTimes: ["2010-02-02", "2010-02-02"] },
			{ input: 1600 },
		);
		const memories = [
			{
				source: "direct",
				originals: [
					{ role: "user", text: original, edited: true },
					{ role: "character", text: original, quotedRole: "user" },
					{
						role: "character",
						text: "",
						fact: { kind: "transfer", receiptFor: "a", state: "rejected" },
					},
				],
			},
		];
		const revisions = model([{ role: "user", content: "哪笔钱？" }], { memories }).system;
		const group = newGroup("编辑室", ["a", "b"], false, "0");
		const messages = [
			"可以周六去吗？",
			original,
			"我只是听说你们要去",
			"他说“我答应你，周六去。”",
		].map((text, i) => ({
			roomId: group.id,
			seq: i + 1,
			at: i,
			actorId: ["a", "0", "b", "a"][i],
			actorName: "安",
			replyTo: [undefined, 1, undefined, 2][i],
			text,
		}));
		const rows = messages.map(eventRenderer(group, messages));
		const routed = { ...messages[1], text: "我答应了阿柏，周六帮他搬书。" };
		const named = [messages[0], routed, { ...messages[2], actorName: "阿柏" }];
		const matches = eventRenderer(group, named)(routed);
		const conflict = eventRenderer(group, [...named, { ...messages[3], actorName: "阿柏" }])(
			routed,
		);
		const relay = render(routed.text);
		const refused = render("她问我是不是答应了阿柏。");
		const missing = eventRenderer(group, [messages[1], { ...messages[0], roomId: "elsewhere" }])(
			messages[1],
		);
		const ref = (await readDirectTail("quiet", 6)).find(
			(m) => m.role === "friend" && directOriginal(m)?.text.includes("我答应你"),
		);
		if (
			!ref ||
			!(await sendChatMessage(
				{ kind: "direct", id: "quiet" },
				{
					role: "mine",
					emojiPreview: "",
					content: plainChatContent("是这条吧？"),
					referenceId: ref.id,
				},
			))
		)
			throw Error("quote setup");
		return {
			ambiguous,
			twins,
			fitted,
			revisions,
			rows,
			matches,
			conflict,
			relay,
			refused,
			missing,
			ref: ref.id,
		};
	});
	for (const system of evidence.ambiguous) assert.doesNotMatch(system, /作承诺的是/);
	assert.match(evidence.twins, /作承诺的是安（对方），向安（你本人）承诺.*周六/);
	assert.match(evidence.twins, /作承诺的是安（你本人），向安（对方）承诺.*周日/);
	assert.deepEqual(evidence.fitted.messages, [{ role: "user", content: "早啊" }]);
	assert.doesNotMatch(evidence.fitted.system, /周六|2010-02-02|作承诺的是|依次发言/);
	assert.doesNotMatch(evidence.revisions, /作承诺的是/);
	assert.match(evidence.revisions, /回执 安（你）→安（对方），原款项 安（对方）→安（你）/);
	const [first, second, third, fourth] = evidence.rows;
	assert.notEqual(first.member, second.member);
	assert.equal(second.replyingTo.member, first.member);
	assert.equal(second.promisor.member, second.member);
	assert(!third.replyingTo && !third.promisor && !fourth.promisor);
	assert.equal(fourth.replyingTo.member, second.member);
	assert(!evidence.missing.replyingTo);
	assert.equal(evidence.matches.replyingTo.member, first.member);
	assert.equal(evidence.matches.promisor.member, second.member);
	assert.equal(evidence.matches.promisor.toMember, third.member);
	assert.equal(evidence.conflict.promisor.toMember, undefined);
	assert.match(evidence.relay, /作承诺的是安（对方）.*我答应了阿柏/);
	assert.doesNotMatch(evidence.relay, /向安（你本人）承诺/);
	assert.doesNotMatch(evidence.refused, /作承诺的是/);
	respond("嗯。");
	assert(
		await page.evaluate(async () =>
			(await import("/src/pages/wechat/conversation/roleplay.ts")).requestRoleplayReply("quiet"),
		),
	);
	const quote = JSON.parse(requests.at(-1).at(-1).content);
	assert.equal(quote.引用原话来自, "沈檐（你）→阿澄（对方）");
	assert.equal(quote.message, "是这条吧？");
	assert.match(quote.quoted.text, /我答应你，寄出之前/);
	const record = await page.evaluate(async (id) => {
		const { readContactMemory, setContactMemoryIgnored } = await import(
			"/src/stateV2/contactMemory.ts"
		);
		const read = async () =>
			(await readContactMemory("quiet", { kind: "private" }, "direct")).find(
				(r) => r.originals[0].text === "是这条吧？",
			).originals[0];
		const before = await read();
		await setContactMemoryIgnored("quiet", `direct:${id}`, true);
		return { before, after: await read() };
	}, evidence.ref);
	assert.equal(record.before.role, "user");
	assert.equal(record.before.quotedRole, "character");
	assert.equal(record.after.quotedRole, undefined);
	console.log(
		"Speaker attribution, quoted messages, ambiguous statements, budget trimming, receipts, namesakes and missing parents passed",
	);
};
