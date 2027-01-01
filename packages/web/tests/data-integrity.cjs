const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";

async function check() {
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	try {
		const context = await browser.newContext(devices["iPhone 13"]);
		await require("./legacy-contacts.cjs")(context);
		await context.route(
			(url) => url.origin !== new URL(root).origin,
			(route) => route.abort(),
		);
		const page = await context.newPage();
		page.setDefaultTimeout(15000);
		const errors = [];
		page.on("pageerror", (error) => errors.push(error.message));
		await page.goto(root + "/wechat");
		await page.getByRole("navigation").waitFor();
		const result = await page.evaluate(async () => {
			const { appDB } = await import("/src/db/appDatabase.ts");
			const { directMessageRows, storeAttachment, assetReference } = await import(
				"/src/db/messageRepository.ts"
			);
			const { exportBackupFile, recoverApplicationData } = await import("/src/db/backup.ts");
			const { inspectStorage } = await import("/src/db/storage.ts");
			const { sendDirectMessages } = await import("/src/services/chat.ts");
			const { sendChatPayment } = await import("/src/services/chatCards.ts");
			const { changeFollowUp, readPrivateFollowUp } = await import(
				"/src/services/privateFollowUp.ts"
			);
			const { sendGroupCard, settleExpiredGroupGifts } = await import(
				"/src/services/groupCards.ts"
			);
			const { createGroupRoom } = await import("/src/pages/wechat/group/groupState.ts");
			const { removeCharacter } = await import("/src/pages/wechat/characters/manage.ts");
			const { recallContactMemory, contactRecallIsCurrent, setContactMemoryIgnored } = await import(
				"/src/stateV2/contactMemory.ts"
			);
			const text = (text) => [{ type: "paragraph", children: [{ text }] }];
			const content = text("周六去西湖");
			const file = new File(["原件"], "记录.txt", { type: "text/plain" });
			await sendDirectMessages("1", [{ id: "promise", content, file }]);
			await changeFollowUp("1", {
				expected: null,
				next: {
					id: "walk",
					characterId: "1",
					sourceId: "promise",
					quote: "西湖",
					at: Date.now() + 500000,
				},
			});
			const room = await createGroupRoom("测试群", ["1", "2", "3"], false);
			await sendGroupCard(room.id, "gift", { kind: "redPacket", cents: 300, shares: 3 }, "测试");
			const backup = JSON.parse(await (await exportBackupFile(() => {})).text());
			const invalid = structuredClone(backup);
			invalid.tables.assets = [];
			let rejected = false;
			try {
				await recoverApplicationData(invalid);
			} catch {
				rejected = true;
			}
			const intact = await appDB.assets.count();
			await recoverApplicationData(backup);
			const quote = (await readPrivateFollowUp("1")).quote;
			const { recall } = await recallContactMemory("1", { kind: "private" }, "西湖", {
				source: "direct",
			});
			const valid = await contactRecallIsCurrent(recall);
			await setContactMemoryIgnored("1", "direct:promise", true);
			const stale = await contactRecallIsCurrent(recall);
			const unused = new File(["old"], "old.txt", { type: "text/plain" });
			const ref = await assetReference(unused);
			await storeAttachment(ref, unused);
			await appDB.assets.toCollection().modify({ storedAt: 1 });
			const cleaned = await inspectStorage("all");
			const kept = await appDB.assets.count();
			await sendChatPayment("2", "transfer", "10.00", "未收", "pending");
			const blocked = await removeCharacter("2");
			const { claimForMember } = await import("/src/services/groupCards.ts");
			await claimForMember(room.id, 1, "1");
			const partial = JSON.parse(await (await exportBackupFile(() => {})).text());
			await recoverApplicationData(partial);
			const now = Date.now;
			Date.now = () => now() + 25 * 3600000;
			try {
				await Promise.all([settleExpiredGroupGifts(), settleExpiredGroupGifts()]);
			} finally {
				Date.now = now;
			}
			const balance = async () => Number((await appDB.state.get("wallet")).value.balance);
			const before = await balance();
			await appDB.messages.bulkPut(
				directMessageRows(
					"2",
					[{ id: "pair", role: "mine", type: "text", textContent: content }],
					"1",
				),
			);
			const removed = await removeCharacter("2");
			const twice = await removeCharacter("2");
			const refund = Math.round(100 * ((await balance()) - before));
			const left = await appDB.messages.where("[kind+id]").equals(["direct", "pair"]).count();
			const member = (await appDB.rooms.get(room.id)).memberIds.includes("2");
			const status = (await appDB.state.where("key").startsWith("chat-payment:").first()).value
				.status;
			const rows = directMessageRows(
				"3",
				Array.from({ length: 120 }, (_, i) => ({
					id: "q" + i,
					type: "text",
					role: i % 2 ? "mine" : "friend",
					sendTimestamp: Date.now() - (120 - i) * 1000,
					textContent: text(i === 0 ? "最早的话" : "测试" + i),
					referenceId: i === 119 ? "q0" : undefined,
				})),
			);
			await appDB.messages.bulkPut(rows);
			await sendDirectMessages("3", [
				{ id: "last", content: text("最后的消息"), role: "friend", unread: true },
			]);
			return {
				rejected,
				intact,
				quote,
				valid,
				stale,
				clean: cleaned.unused,
				kept,
				blocked,
				removed,
				twice,
				refund,
				left,
				member,
				status,
			};
		});
		assert.deepEqual(result, {
			rejected: true,
			intact: 1,
			quote: "西湖",
			valid: true,
			stale: false,
			clean: 1,
			kept: 1,
			blocked: false,
			removed: true,
			twice: false,
			refund: 1000,
			left: 0,
			member: false,
			status: "rejected",
		});
		await page.goto(root + "/wechat/conversation/3?message=q0");
		await page.locator('[data-conversation-id="q0"]').waitFor();
		const unread = () =>
			page.evaluate(async () => {
				const { appDB } = await import("/src/db/appDatabase.ts");
				return (await appDB.state.get("dialogueList")).value.find((row) => row.friendId === "3")
					.unreadMarkNumber;
			});
		assert.equal(await unread(), 1);
		await page.goto(root + "/wechat/conversation/3");
		await page.locator('[data-conversation-id="last"]').waitFor();
		assert.equal(await unread(), 0);
		await page.getByText("最早的话", { exact: true }).click();
		await page.locator('[data-conversation-id="q0"]').waitFor();
		await page.goto(root + "/wechat/my/settings");
		await page.getByRole("button", { name: "存储空间" }).click();
		await page.getByText(/所有账号共/).waitFor();
		assert.deepEqual(errors, []);
		console.log("Backup, cleanup, recall, refunds, deletion, unread and references passed");
	} finally {
		await browser.close();
	}
}
check().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
