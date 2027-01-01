const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";
const room = "legacy-integration-group";

async function seed(page) {
	await page.goto(`${root}/src/i18n/locales/zh-CN.json`);
	return page.evaluate(async (roomId) => {
		const at = Date.now() - 10_000;
		const text = (value) => [{ type: "paragraph", children: [{ text: value }] }];
		const emoji = [
			{
				type: "paragraph",
				children: [
					{ text: "群内  " },
					{ type: "emoji", emojiSymbol: "wechat:ogpjfkbcbakm", children: [{ text: "" }] },
					{ text: " 原文" },
				],
			},
		];
		localStorage.setItem(
			"conversationList-2",
			JSON.stringify([
				{
					id: "legacy-direct",
					type: "text",
					role: "friend",
					sendTimestamp: at,
					textContent: text("  旧私聊原文  "),
				},
			]),
		);
		localStorage.setItem("conversationDraft-2", JSON.stringify(text("旧草稿")));
		localStorage.setItem(
			"conversationList-1",
			JSON.stringify([
				{
					id: "legacy-red-packet",
					type: "redPacket",
					role: "friend",
					originalSender: "friend",
					redPacketStatus: "awaiting",
					amount: "12.34",
					sendTimestamp: at,
				},
			]),
		);
		localStorage.setItem(
			"agentMemories",
			JSON.stringify([
				{ id: "legacy-note", text: "旧手工记忆", characterIds: ["2"], sharedInMoments: false },
			]),
		);
		localStorage.setItem("mySavedEmoji", JSON.stringify(["wechat:cemmpfijdogh"]));
		const { getFileMD5 } = await import("/src/utils.ts");
		const oldImage = new File(
			[
				Uint8Array.from(
					atob(
						"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
					),
					(char) => char.charCodeAt(0),
				),
				new Uint8Array([1]),
			],
			"旧资料图.png",
			{ type: "image/png", lastModified: 1999 },
		);
		const oldImageId = await getFileMD5(oldImage);
		localStorage.setItem(
			"myFavorites",
			JSON.stringify([
				{
					id: "chat:2:legacy-direct",
					title: "旧收藏入口",
					detail: "原文快照",
					kind: "chat",
					reference: "/wechat/conversation/2",
				},
				{
					id: "legacy-media",
					title: "旧资料图",
					kind: "media",
					attachment: { source: oldImageId, mime: "image/png", name: oldImage.name },
				},
			]),
		);
		localStorage.setItem(
			"wallet",
			JSON.stringify({ balance: "49.50", miniFund: "80.00", miniFundYield: "2.75" }),
		);
		localStorage.setItem(
			"agentAutomationSettings",
			JSON.stringify({ paused: true, quiet: { enabled: false }, dailyLimit: 12, characters: {} }),
		);
		localStorage.setItem(
			"roleplayApiSettings",
			JSON.stringify({
				defaultId: "",
				configs: [],
				characterBindings: {},
				apiKey: "TEST_SECRET_NOT_IN_BACKUP",
			}),
		);
		const write = (name, schema, data) =>
			new Promise((resolve, reject) => {
				const request = indexedDB.open(name, 1);
				request.onupgradeneeded = () => {
					for (const [table, keyPath] of Object.entries(schema))
						request.result.createObjectStore(table, { keyPath });
				};
				request.onerror = () => reject(request.error);
				request.onsuccess = () => {
					const db = request.result;
					const tx = db.transaction(Object.keys(data), "readwrite");
					for (const [table, values] of Object.entries(data)) {
						for (const value of values) tx.objectStore(table).put(value);
					}
					tx.oncomplete = () => {
						db.close();
						resolve();
					};
					tx.onerror = () => {
						db.close();
						reject(tx.error);
					};
				};
			});
		const room = {
			id: roomId,
			name: "旧群数据",
			memberIds: ["1", "2", "3"],
			enabled: false,
			minutes: 60,
			head: 1,
			revision: 1,
			lastAt: at,
			lastText: "群内原文",
			unread: 0,
			plan: { kind: "opening", at: at + 10_000, anchor: 1, remaining: 3, spokenIds: [] },
			index: { through: 1, at, failures: 0 },
			turnFailures: 0,
		};
		const event = {
			roomId,
			seq: 1,
			id: "legacy-group",
			actorId: "2",
			actorName: "星之笨比",
			at,
			text: "群内   原文",
			textContent: emoji,
		};
		const memory = {
			roomId,
			id: "agreement",
			revision: 2,
			topic: "集合",
			detail: "索引摘要",
			status: "active",
			sourceSeqs: [1],
			updatedAt: at,
		};
		const trace = {
			id: "legacy-trace",
			roomId,
			actorId: "2",
			kind: "reply",
			at,
			elapsed: 1,
			promptVersion: 6,
			result: "published",
			sourceSeqs: [1],
			memoryRevisions: [{ id: "agreement", revision: 2 }],
		};
		await Promise.all([
			write("HashAssetsDB", { images: "id" }, { images: [{ id: oldImageId, file: oldImage }] }),
			write(
				"RoleplayGroupsDB",
				{
					rooms: "id",
					events: ["roomId", "seq"],
					memories: ["roomId", "id"],
					revisions: ["roomId", "id", "revision"],
					traces: "id",
				},
				{
					rooms: [room],
					events: [event],
					memories: [memory],
					revisions: [{ ...memory, revision: 1 }, memory],
					traces: [trace],
				},
			),
			write(
				"FileTransferNotebookDB",
				{ items: "id" },
				{
					items: [
						{
							id: "legacy-file",
							at,
							text: "旧附件说明",
							file: new File(["original bytes"], "原件.txt", {
								type: "text/plain",
								lastModified: 1991,
							}),
						},
					],
				},
			),
			write(
				"ContactMemoryDB",
				{ ignored: ["contactId", "recordId"], runs: "id" },
				{ ignored: [{ contactId: "2", recordId: "manual:legacy-note" }], runs: [] },
			),
		]);
		const { appDB } = await import("/src/db/appDatabase.ts");
		await appDB.state.put({ key: "conversationDraft-orphan", value: text("未完成迁移") });
		await appDB.meta.put({
			key: "legacy-import-progress",
			value: { digest: "interrupted", offsets: { state: 1 } },
		});
		appDB.close();
	}, room);
}

(async () => {
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	try {
		const context = await browser.newContext({
			viewport: { width: 393, height: 852 },
			isMobile: true,
			hasTouch: true,
		});
		await context.addInitScript(() => {
			window.SpeechRecognition = class {
				start() {
					queueMicrotask(() => {
						if (window.dictationFixture.error)
							this.onerror?.({ error: window.dictationFixture.error });
						else this.onresult?.({ results: [[{ transcript: window.dictationFixture.interim }]] });
					});
				}
				stop() {
					this.onresult?.({ results: [[{ transcript: window.dictationFixture.final }]] });
					this.onend?.();
				}
				abort() {}
			};
		});
		const page = await context.newPage();
		const errors = [];
		page.setDefaultTimeout(15000);
		page.on("pageerror", (error) => errors.push(error.message));
		await context.route(
			(url) => url.origin !== new URL(root).origin,
			(route) => route.abort(),
		);
		await seed(page);
		const twin = await context.newPage();
		await Promise.all([
			page.goto(`${root}/wechat/conversation/2?lng=zh-CN`),
			twin.goto(`${root}/wechat/conversation/2?lng=zh-CN`),
		]);
		await page.getByText("旧私聊原文", { exact: true }).waitFor();
		await twin.getByText("旧私聊原文", { exact: true }).waitFor();
		const migration = await page.evaluate(async (roomId) => {
			const { appDB } = await import("/src/db/appDatabase.ts");
			const { readNotebookItems } = await import("/src/pages/wechat/index/notebookStore.ts");
			const { readContactMemory } = await import("/src/stateV2/contactMemory.ts");
			const [file] = await readNotebookItems(1, 0, Date.now(), () => true);
			const note = (await readContactMemory("2")).find((item) => item.id === "manual:legacy-note");
			return {
				name: appDB.name,
				count: await appDB.messages.count(),
				assets: await appDB.assets.count(),
				revisions: await appDB.revisions.where("roomId").equals(roomId).count(),
				file: await file.file.text(),
				filename: file.file.name,
				modified: file.file.lastModified,
				note: note.ignored,
				migratedBalance: (await appDB.state.get("wallet")).value.balance,
				staged: !!(await appDB.state.get("conversationDraft-orphan")),
			};
		}, room);
		assert.deepEqual(migration, {
			name: "SmallIPhoneDB",
			count: 4,
			assets: 2,
			revisions: 2,
			file: "original bytes",
			filename: "原件.txt",
			modified: 1991,
			note: true,
			migratedBalance: "49.50",
			staged: false,
		});
		const send = async (tab, line) => {
			const input = tab.getByRole("textbox", { name: "发消息" });
			if (!(await input.isVisible()))
				await tab.getByRole("button", { name: "可按住 转文字", exact: true }).click();
			await input.fill(line);
			await tab.getByRole("button", { name: "发送", exact: true }).click();
		};
		await Promise.all([send(page, "标签页甲发送"), send(twin, "标签页乙发送")]);
		for (const tab of [page, twin]) {
			await tab.locator("#conversation-list").getByText("标签页甲发送", { exact: true }).waitFor();
			await tab.locator("#conversation-list").getByText("标签页乙发送", { exact: true }).waitFor();
		}
		await page.getByRole("link", { name: "聊天记录", exact: true }).click();
		const search = page.getByRole("searchbox", { name: "搜索聊天记录" });
		await search.fill("标签页甲");
		await page.getByText("标签页甲发送", { exact: true }).waitFor();
		await page.getByRole("button", { name: "返回", exact: true }).click();
		await page.waitForURL(`${root}/wechat/conversation/2?lng=zh-CN`);
		await page.goto(`${root}/wechat/search`);
		await page.getByRole("searchbox", { name: "搜索本地内容" }).fill("旧私聊原文");
		await page.getByText("旧私聊原文", { exact: true }).click();
		await page.waitForURL(`${root}/wechat/conversation/2?message=legacy-direct`);
		await page.getByRole("button", { name: "回到最新消息", exact: true }).click();
		await page.getByRole("button", { name: "返回", exact: true }).click();
		await page.waitForURL(`${root}/wechat/search`);
		const debit = (tab, id) =>
			tab.evaluate(async (entryId) => {
				const { postWalletEntry } = await import("/src/stateV2/wallet.ts");
				return postWalletEntry({ id: entryId, kind: "pay", cents: 4000, timestamp: Date.now() });
			}, id);
		assert.equal(
			(await Promise.all([debit(page, "pay-1"), debit(twin, "pay-2")])).filter(Boolean).length,
			1,
		);
		const addContact = (tab) =>
			tab.evaluate(async () => {
				const { saveContact } = await import("/src/services/contacts.ts");
				return (await saveContact({ nickname: "验证联系人", wechat: "regression_contact" })).id;
			});
		const [firstContact, secondContact] = await Promise.all([addContact(page), addContact(twin)]);
		assert.equal(firstContact, secondContact);
		await twin.close();

		await page.goto(`${root}/wechat/groups/${room}?message=1`);
		await page
			.locator("#group-message-1")
			.getByRole("img", { name: "旺柴", exact: true })
			.waitFor();
		await page.getByRole("button", { name: "表情", exact: true }).click();
		const pack = page.getByRole("region", { name: "微信", exact: true });
		assert.equal(await pack.getByRole("button").count(), 108);
		await pack.getByRole("button", { name: "合十", exact: true }).click();
		await page.getByRole("button", { name: "发送", exact: true }).click();
		await page
			.locator("#group-message-2")
			.getByRole("img", { name: "合十", exact: true })
			.waitFor();
		await page.getByRole("textbox", { name: "发消息" }).fill("未发送的群草稿");
		await page.waitForFunction(async (id) => {
			const { appDB } = await import("/src/db/appDatabase.ts");
			const draft = await appDB.state.get(`groupDraft-${id}`);
			return JSON.stringify(draft?.value ?? []).includes("未发送的群草稿");
		}, room);
		await page.reload();
		await page.getByRole("textbox", { name: "发消息" }).getByText("未发送的群草稿").waitFor();
		await page.evaluate(async (id) => {
			const { groupDraftAtom } = await import("/src/stateV2/conversation/inputter.ts");
			const { mainStore } = await import("/src/stateV2/store.ts");
			const { flushDatabaseWrites } = await import("/src/stateV2/databaseAtom.ts");
			mainStore.set(groupDraftAtom(id), [{ type: "paragraph", children: [{ text: "" }] }]);
			await flushDatabaseWrites();
		}, room);
		await page.reload();
		const attach = async (label, file) => {
			await page.getByRole("button", { name: "添加附件", exact: true }).click();
			await page.getByLabel(label, { exact: true }).setInputFiles(file);
			await page.getByRole("button", { name: "发送", exact: true }).click();
		};
		await attach("添加文件", {
			name: "群共享原件.txt",
			mimeType: "text/plain",
			buffer: Buffer.from("original bytes"),
		});
		await page
			.locator("#group-message-3")
			.getByRole("link", { name: "群共享原件.txt", exact: true })
			.waitFor();
		await attach("照片和视频", {
			name: "群相册.png",
			mimeType: "image/png",
			buffer: Buffer.from(
				"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
				"base64",
			),
		});
		await page
			.locator("#group-message-4")
			.getByRole("img", { name: "群相册.png", exact: true })
			.waitFor();
		const holdDictation = async (fixture) => {
			await page.evaluate((value) => {
				window.dictationFixture = value;
			}, fixture);
			const hold = page.getByRole("button", { name: "可按住 转文字", exact: true });
			await hold.waitFor({ state: "visible" });
			const { x, y, width, height } = await hold.boundingBox();
			await page.mouse.move(x + width / 2, y + height / 2);
			await page.mouse.down();
			return page.getByRole("region", { name: "语音转文字" });
		};
		const dictate = async (interim, final, action = "send") => {
			const overlay = await holdDictation({ interim, final });
			await overlay.getByText(interim, { exact: true }).waitFor();
			if (action !== "send") {
				const label = action === "edit" ? "编辑" : "取消";
				const target = await overlay
					.getByRole("button", { name: label, exact: true })
					.boundingBox();
				await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2);
				await overlay.getByText(`松手${label}`, { exact: true }).waitFor();
			} else await overlay.getByText("松手发送", { exact: true }).waitFor();
			await page.mouse.up();
			await overlay.waitFor({ state: "hidden" });
		};
		await dictate("正在说的词", "群聊转写完成");
		await page.locator("#group-message-5").getByText("群聊转写完成", { exact: true }).waitFor();
		await dictate("先取消", "这句不能发送", "cancel");
		assert.equal(await page.locator("#group-message-6").count(), 0);
		await holdDictation({ error: "not-allowed" });
		await page.getByText("麦克风权限不可用，请在浏览器中允许后再试。", { exact: true }).waitFor();
		await page.mouse.up();
		await dictate("我想先改", "这句先留作草稿", "edit");
		const edited = page.getByRole("textbox", { name: "发消息" });
		await edited.getByText("这句先留作草稿", { exact: true }).waitFor();
		assert.equal(await page.locator("#group-message-6").count(), 0);
		await edited.fill("编辑后发送 https://example.com/group-note");
		await page.getByRole("button", { name: "发送", exact: true }).click();
		await page
			.locator("#group-message-6")
			.getByText("编辑后发送 https://example.com/group-note", { exact: true })
			.waitFor();
		await page.getByRole("link", { name: "聊天记录", exact: true }).click();
		await page.waitForURL(`${root}/wechat/groups/${room}/history`);
		await page.getByRole("button", { name: "图片与视频", exact: true }).click();
		await page.getByRole("img", { name: "群相册.png", exact: true }).waitFor();
		assert.equal(await page.getByRole("link", { name: "群共享原件.txt", exact: true }).count(), 0);
		await page.getByRole("button", { name: "链接", exact: true }).click();
		await page.getByRole("link", { name: "https://example.com/group-note", exact: true }).waitFor();
		await page.getByRole("button", { name: "文件", exact: true }).click();
		await page.getByRole("searchbox", { name: "搜索聊天记录" }).fill("共享原件");
		await page.getByRole("link", { name: "群共享原件.txt", exact: true }).waitFor();
		await page.getByRole("button", { name: "收藏聊天记录", exact: true }).click();
		await page.getByRole("button", { name: "已添加到收藏", exact: true }).waitFor();
		await page.getByRole("link", { name: "定位到聊天位置", exact: true }).click();
		await page.waitForURL(`${root}/wechat/groups/${room}?message=3`);
		await page
			.locator("#group-message-3")
			.getByRole("link", { name: "群共享原件.txt", exact: true })
			.waitFor();
		await page.goto(`${root}/wechat/search`);
		await page.getByRole("searchbox", { name: "搜索本地内容" }).fill("群共享原件");
		await page
			.locator(`a[href="/wechat/groups/${room}?message=3"]`)
			.filter({ hasText: "群共享原件.txt" })
			.click();
		await page.waitForURL(`${root}/wechat/groups/${room}?message=3`);
		await page.goto(`${root}/wechat/file-transfer/history?category=historyFiles`);
		await page.getByText("旧附件说明", { exact: true }).waitFor();
		await page.getByRole("link", { name: "定位到聊天位置", exact: true }).click();
		await page.getByRole("link", { name: "原件.txt", exact: true }).waitFor();
		const backup = await page.evaluate(async (id) => {
			const { clearImageAssets, exportApplicationData, recoverApplicationData } = await import(
				"/src/db/backup.ts"
			);
			const { appDB } = await import("/src/db/appDatabase.ts");
			const { readAttachment, groupMessagesAt } = await import("/src/db/messageRepository.ts");
			const [file, photo] = await groupMessagesAt([
				[id, 3],
				[id, 4],
			]);
			await appDB.assets.update(photo.attachment.id, { legacy: true });
			await clearImageAssets();
			const backup = await exportApplicationData();
			const invalid = structuredClone(backup);
			invalid.tables.messages[0].kind = "invalid";
			let rejected = false;
			try {
				await recoverApplicationData(invalid);
			} catch {
				rejected = true;
			}
			const beforeRecover = await appDB.messages.count();
			await recoverApplicationData(backup);
			return {
				version: backup.version,
				count: await appDB.messages.count(),
				beforeRecover,
				rejected,
				assets: await appDB.assets.count(),
				groupFile: await (await readAttachment(file.attachment)).text(),
				groupCaption: file.text,
				groupPhoto: (await readAttachment(photo.attachment)).name,
				text: JSON.stringify(backup),
			};
		}, room);
		assert.equal(backup.version, 1);
		assert.equal(backup.count, 11);
		assert.equal(backup.beforeRecover, 11);
		assert.equal(backup.rejected, true);
		assert.equal(backup.assets, 3);
		assert.equal(backup.groupFile, "original bytes");
		assert.equal(backup.groupCaption, "");
		assert.equal(backup.groupPhoto, "群相册.png");
		assert(!backup.text.includes("TEST_SECRET_NOT_IN_BACKUP"));
		await page.reload();
		await page.getByRole("link", { name: "原件.txt", exact: true }).waitFor();
		await dictate("备忘开头", "文件助手转写完成");
		await page.getByText("文件助手转写完成", { exact: true }).waitFor();
		await page.goto(`${root}/wechat/my/library/favorites`);
		await page.getByRole("button", { name: "群共享原件.txt", exact: true }).click();
		const favorite = page.getByRole("dialog");
		await favorite.getByRole("link", { name: "群共享原件.txt", exact: true }).waitFor();
		await favorite.getByRole("link", { name: "查看原内容", exact: true }).click();
		await page.waitForURL(`${root}/wechat/groups/${room}?message=3`);
		await page.getByRole("button", { name: "返回", exact: true }).click();
		await page.waitForURL(`${root}/wechat/my/library/favorites`);
		await page.getByRole("button", { name: "群共享原件.txt", exact: true }).click();
		await favorite.getByRole("button", { name: "转发", exact: true }).click();
		const contactPicker = favorite.getByRole("combobox", { name: "选择联系人" });
		await contactPicker.fill("星之笨比");
		await page.getByRole("option", { name: "星之笨比", exact: true }).waitFor();
		await contactPicker.press("Enter");
		await page.getByRole("dialog", { name: "转发", exact: true }).getByRole("button", { name: "转发", exact: true }).click();
		await page.getByText("已转发到聊天", { exact: true }).waitFor();
		await page.getByRole("button", { name: "旧资料图", exact: true }).click();
		await page.getByRole("dialog").getByRole("img", { name: "旧资料图.png" }).waitFor();
		await page.getByRole("dialog").locator(".ant-modal-close").click();
		await page.locator("button").filter({ hasText: "旧收藏入口" }).click();
		await page.getByRole("dialog").getByRole("link", { name: "查看原内容", exact: true }).click();
		await page.waitForURL(`${root}/wechat/conversation/2?message=legacy-direct`);
		await page.getByText("旧私聊原文", { exact: true }).waitFor();
		await page
			.locator("#conversation-list")
			.getByRole("link", { name: "群共享原件.txt", exact: true })
			.waitFor();
		const payment = await page.evaluate(async () => {
			const { acceptChatPaymentExample } = await import("/src/services/chat.ts");
			const { readConversationList } = await import("/src/stateV2/conversation/core.ts");
			const { appDB } = await import("/src/db/appDatabase.ts");
			const balance = (await appDB.state.get("wallet")).value.balance;
			const settled = await Promise.all([
				acceptChatPaymentExample("1", "legacy-red-packet"),
				acceptChatPaymentExample("1", "legacy-red-packet"),
			]);
			const messages = await readConversationList("1");
			return {
				settled,
				status: messages[0].redPacketStatus,
				count: messages.length,
				balanceUnchanged: (await appDB.state.get("wallet")).value.balance === balance,
			};
		});
		assert.deepEqual(payment, {
			settled: [true, false],
			status: "accepted",
			count: 2,
			balanceUnchanged: true,
		});
		await page.goto(`${root}/wechat/file-transfer?tab=runs&q=${encodeURIComponent("旧")}`);
		await page.waitForURL(/\/wechat\/file-transfer\/history\?category=runs&q=/);
		await page.goto(`${root}/wechat/transaction/qr-transfer`);
		await page.waitForURL(`${root}/wechat/wallet/bills`);
		await page.goto(`${root}/wechat/discover`);
		await page.waitForURL(`${root}/wechat/moments`);
		for (const [path, title] of [
			[`/wechat/groups/${room}/settings`, "群聊设置"],
			["/wechat/my/settings/agents/memories", "事件记忆"],
			["/wechat/my/settings/agents/drafts", "角色工作台"],
			["/wechat/my/settings/model", "API 设置"],
		]) {
			await page.goto(root + path);
			await page.getByRole("heading", { name: title, exact: true }).waitFor();
			assert.equal(
				await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
				true,
			);
			assert(!(await page.locator("body").innerText()).includes("wechatPage."));
		}
		assert.deepEqual(errors, []);
		console.log(
			"Migration, concurrent sends, group emoji, attachments, dictation, history and backup passed",
		);
	} finally {
		await browser.close();
	}
})().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
