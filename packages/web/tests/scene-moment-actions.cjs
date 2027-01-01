const assert = require("node:assert/strict");

module.exports = async function momentActions({ page, respond, requests, id, at }) {
	const branch = async (body, interrupt = false) => {
		const steps = Array.isArray(body) ? [...body] : undefined;
		respond(steps ? () => JSON.stringify(steps.shift()) : body);
		return page.evaluate(
			async ({ id, interrupt, rounds }) => {
				const { appDB } = await import("/src/db/appDatabase.ts");
				const { directThread, messagesFor } = await import("/src/db/messageRepository.ts");
				const { readBonds, bondKey, runPeer } = await import(
					"/src/pages/wechat/characters/independentSocial.ts"
				);
				const { momentForReply } = await import("/src/services/peerMomentActions.ts");
				const { previousReactions } = await import("/src/services/peerReactions.ts");
				const { storyForConversation } = await import("/src/services/circleStories.ts");
				const { peerSnapshot } = await import("/src/services/peerConversation.ts");
				const { accountKey } = await import("/src/stateV2/identity.ts");
				const { getFeedValueSnapshot, canReadMoment, readFeedList } = await import(
					"/src/stateV2/moments/index.ts"
				);
				const { getMomentAudience } = await import("/src/stateV2/profile/index.ts");
				const { publishDurableSnapshot } = await import("/src/stateV2/databaseAtom.ts");
				const { getSlateText } = await import("/src/wechatComponents/SlateText/utils.tsx");
				const { exportApplicationData, prepareRecovery } = await import("/src/db/backup.ts");
				const before = await appDB.state.bulkGet([
					"feedList",
					bondKey,
					accountKey("dialogueList", "a"),
					accountKey("dialogueList", "b"),
				]);
				const original = before[0].value.find((m) => m.id === id);
				const b = (await readBonds())[0];
				if (await momentForReply(b, "b", Date.now())) throw Error("non-author target");
				const thread = directThread("b", "a");
				const count = await messagesFor(thread).count();
				let result = false;
				try {
					for (let step = 0; step < rounds; step++) {
						const current = (await readBonds())[0];
						result = await runPeer(
							current,
							new AbortController().signal,
							async () => !interrupt || (await messagesFor(thread).count()) === count,
							rounds > 1 ? current.next : undefined,
						);
						if (rounds > 1 && !result) throw Error(`failed step ${step}`);
					}
				} catch (e) {
					if (!interrupt || !String(e).includes("Peer turn interrupted")) throw e;
				}
				const after = (await appDB.state.get("feedList")).value;
				const post = after.find((m) => m.id === id);
				const visible = getFeedValueSnapshot(id);
				const current = (await readBonds())[0];
				const receipt = current.sharedMoments.find((m) => m.id === id);
				const last = await peerSnapshot("a", "b", []);
				const author = JSON.stringify(await previousReactions(current, "a", Date.now()));
				const peer = JSON.stringify(await previousReactions(current, "b", Date.now()));
				const audience = getMomentAudience();
				if (
					JSON.stringify(after.filter((p) => p.id !== id)) !==
					JSON.stringify(before[0].value.filter((p) => p.id !== id))
				)
					throw Error("another post changed");
				if (
					post &&
					(post.sendTimestamp !== original.sendTimestamp ||
						JSON.stringify(post.comments) !== JSON.stringify(original.comments) ||
						JSON.stringify(post.likeUserIds) !== JSON.stringify(original.likeUserIds))
				)
					throw Error("lost interactions");
				if (result) {
					if (await momentForReply(current, "a", Date.now())) throw Error("repeated action");
					await prepareRecovery(await exportApplicationData());
				}
				const evidence = {
					result,
					op: receipt.response.resolution?.op,
					exists: !!post,
					visible: !!visible,
					caption: visible && getSlateText(visible.content.text),
					private: post?.audience?.type,
					messages: (await messagesFor(thread).count()) - count,
					tail: last.lines.at(-1)?.text,
					own: !!post && canReadMoment(post, "a", audience),
					other: !!post && canReadMoment(post, "b", audience),
					public: (await readFeedList()).some((m) => m.id === id),
					story: !!(await storyForConversation("b", "", "", id, true)),
					author,
					peer,
					unchanged:
						JSON.stringify(current) === JSON.stringify(b) &&
						JSON.stringify(after) === JSON.stringify(before[0].value),
				};
				if (result) {
					await appDB.transaction("rw", appDB.state, appDB.messages, async () => {
						await appDB.state.bulkPut(before);
						if (evidence.messages) await messagesFor(thread).offset(count).delete();
					});
					publishDurableSnapshot("feedList", before[0].value);
				}
				return evidence;
			},
			{ id, interrupt, rounds: steps?.length ?? 1 },
		);
	};
	const missing = await branch({ action: "speak", text: "已经删了。" });
	assert.ok(missing.unchanged && !missing.result && !missing.messages);
	const remove = { action: "speak", text: "好，删掉了。", momentAction: "delete" };
	const interrupted = await branch(remove, true);
	assert.ok(interrupted.unchanged && !interrupted.result && !interrupted.messages);
	const edited = await branch({
		action: "speak",
		text: "名字去掉了，打字机那段我想留着。",
		momentAction: "anonymize",
	});
	assert.match(JSON.stringify(requests.at(-1)), /处理自己发的动态.*momentAction/);
	assert.ok(edited.result && edited.visible && edited.public && edited.other && !edited.story);
	assert.equal(edited.op, "anonymize");
	assert.match(edited.caption, /朋友.*蓝色打字机/);
	assert.doesNotMatch(edited.caption, /阳生/);
	assert.equal(edited.messages, 1);
	assert.equal(edited.tail, "名字去掉了，打字机那段我想留着。");
	const hidden = await branch({ action: "pass", momentAction: "private" });
	assert.ok(
		hidden.result &&
			hidden.exists &&
			hidden.own &&
			!hidden.other &&
			!hidden.visible &&
			!hidden.public &&
			!hidden.story,
	);
	assert.equal(hidden.private, "private");
	assert.equal(hidden.messages, 0);
	assert.match(hidden.author, /你设成了仅自己可见/);
	assert.match(hidden.peer, /无从确定/);
	assert.doesNotMatch(hidden.peer, /你设成了仅自己可见|蓝色打字机/);
	const deleted = await branch(remove);
	assert.ok(
		deleted.result && !deleted.exists && !deleted.visible && !deleted.public && !deleted.story,
	);
	assert.equal(deleted.messages, 1);
	assert.equal(deleted.tail, remove.text);
	assert.equal(deleted.op, "delete");
	assert.match(deleted.author, /你删除了这条动态/);
	await at(1440);
	const reconsidered = await branch([
		{ action: "speak", momentAction: "keep", text: "我还挺喜欢这条的，留着不行吗？" },
		{ action: "speak", continueMoment: true, text: "那至少别写我名字吧。" },
		{ action: "speak", momentAction: "anonymize", text: "好啦，改成朋友了。" },
	]);
	assert.equal(reconsidered.messages, 3);
	assert.equal(reconsidered.op, "anonymize");
	assert.match(reconsidered.peer, /别写我名字.*改成朋友/);
	assert.doesNotMatch(reconsidered.caption, /阳生/);
	await at(778);
	console.log(
		"Post owner controls, atomic rollback, deletion, private audience, name removal and backup passed",
	);
};
