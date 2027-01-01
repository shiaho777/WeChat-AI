const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";
const go = (page, path) => page.goto(`${root}/wechat${path}`, { waitUntil: "domcontentloaded" });
const button = (page, name) => page.getByRole("button", { name, exact: true });
const link = (page, name) => page.getByRole("link", { name, exact: true });

async function contacts(page) {
	await go(page, "/contacts");
	await link(page, "标签").click();
	await link(page, "新建标签").click();
	await page.getByLabel("标签名称").fill("周末读书群");
	await page.getByRole("checkbox", { name: "老婆", exact: true }).check();
	await page.getByRole("checkbox", { name: "星之笨比", exact: true }).check();
	await button(page, "保存").click();
	await link(page, "老婆").waitFor();
	await page.reload({ waitUntil: "domcontentloaded" });
	await link(page, "老婆").click();
	await page.getByRole("link", { name: /朋友权限/ }).click();
	await page.getByRole("radio", { name: "仅聊天", exact: true }).check();
	await page
		.getByRole("radio", { name: "仅聊天", exact: true, checked: true, disabled: false })
		.waitFor();
	await go(page, "/contacts");
	await link(page, "仅聊天的朋友").click();
	await link(page, "老婆").click();
	assert.equal(await page.getByRole("button", { name: "朋友圈", exact: true }).count(), 0);
	await page.getByRole("link", { name: /朋友权限/ }).click();
	await page.getByRole("radio", { name: "聊天和朋友圈" }).check();
	await page.getByRole("radio", { name: "聊天和朋友圈", checked: true, disabled: false }).waitFor();
	await go(page, "/friend/1");
	await button(page, "朋友圈").waitFor();
}

async function codeImage(page, section) {
	await go(page, `/my/profile-edit/qr/${section}`);
	const canvas = page.locator("canvas");
	await canvas.waitFor();
	return canvas.evaluate(async (canvas) => {
		const { readQr } = await import("/src/pages/wechat/my/profile-edit/scanImage.ts");
		const url = await readQr(canvas, canvas.width, canvas.height);
		return { url, bytes: canvas.toDataURL().split(",")[1] };
	});
}

async function exchange(owner, peer) {
	const files = await codeImage(owner, "files");
	const gifts = await codeImage(owner, "gifts");
	assert(files.url && gifts.url);
	await go(peer, "/my/profile-edit/qr/scan");
	await peer.getByLabel("从图片识别").setInputFiles({
		name: "收件码.png",
		mimeType: "image/png",
		buffer: Buffer.from(files.bytes, "base64"),
	});
	await peer
		.getByLabel("选择照片、视频或文件")
		.setInputFiles({ name: "车票.txt", mimeType: "text/plain", buffer: Buffer.from("周末 14:00") });
	await peer.getByLabel("留言（选填）").fill("这是改期后的车票");
	await button(peer, "确认发送").click();
	await peer.getByText("已送达", { exact: true }).waitFor();
	await link(peer, "查看文件传输助手").click();
	await peer.locator("li.mine").getByText("这是改期后的车票").waitFor();
	await go(owner, "");
	await owner.getByRole("link", { name: /^1 文件传输助手/ }).click();
	await owner.waitForFunction(async () => {
		const { appDB } = await import("/src/db/appDatabase.ts");
		return Object.keys((await appDB.state.get("notebookUnread"))?.value ?? {}).length === 0;
	});
	await owner.locator("li.friend").getByText("这是改期后的车票").waitFor();
	await go(owner, `/file-transfer/history?q=${encodeURIComponent("车票")}`);
	await owner.getByText("这是改期后的车票", { exact: true }).waitFor();
	await peer.goto(gifts.url);
	await peer.getByLabel("红包金额", { exact: false }).fill("8.88");
	await button(peer, "确认发送").click();
	await peer.getByText("已送达", { exact: true }).waitFor();
	await link(peer, "查看账单").click();
	await peer.getByRole("link", { name: /红包 · 发给/ }).click();
	await peer.getByText("−¥8.88", { exact: true }).waitFor();
	await go(owner, "/wallet/bills");
	await owner.getByRole("link", { name: /红包 · 来自/ }).click();
	await owner.getByText("+¥8.88", { exact: true }).waitFor();
	await go(owner, "/my/profile-edit/qr/gifts");
	await button(owner, "更换收取码").click();
	await owner.getByText("已换新码，旧码已失效。").waitFor();
	await peer.goto(gifts.url);
	await peer.getByText(/这张收取码在当前小手机中无效/).waitFor();
}

async function chatChoices(owner, peer) {
	await go(owner, "/contacts/tags");
	await owner.getByRole("link", { name: /周末读书群/ }).click();
	await link(owner, "发起群聊").click();
	await owner.getByRole("checkbox", { name: "老婆", checked: true }).waitFor();
	await owner.getByRole("checkbox", { name: "星之笨比", checked: true }).waitFor();
	await owner.getByRole("button", { name: /完成.*2/ }).click();
	await owner.waitForURL((url) => /\/wechat\/groups\/[^/]+$/.test(url.pathname));
	const room = new URL(owner.url()).pathname.split("/").pop();
	await owner.evaluate(async () => {
		const { saveFavorite } = await import("/src/services/favorites.ts");
		await saveFavorite(
			{ id: "reading-favorite", title: "周末清单", detail: "请带上这份书单" },
			new File(["书签"], "书单.txt", { type: "text/plain" }),
		);
	});
	await peer.evaluate(async () => {
		const { publishMoment } = await import("/src/services/moments.ts");
		const { plainChatContent } = await import("/src/services/chatStickers.ts");
		await publishMoment({
			id: "reading-post",
			userId: "1",
			sendTimestamp: Date.now(),
			content: { type: "text", text: plainChatContent("周末书签，  原话。") },
		});
	});
	const recall = await owner.evaluate(async (room) => {
		const { recallContactMemory } = await import("/src/stateV2/contactMemory.ts");
		return await recallContactMemory("1", { kind: "group", roomId: room }, "周末书签", {
			source: "moments",
		});
	}, room);
	assert(recall.memories.some((m) => m.originals[0]?.text === "周末书签，  原话。"));
	await go(peer, "/friend/2/privacy");
	const privacy = peer.getByRole("radio", { name: /不让.*看朋友圈/ });
	await privacy.check();
	await peer
		.getByRole("radio", { name: /不让.*看朋友圈/, checked: true, disabled: false })
		.waitFor();
	assert.deepEqual(
		await owner.evaluate(
			async ({ room, previous }) => {
				const { recallContactMemory, contactRecallIsCurrent } = await import(
					"/src/stateV2/contactMemory.ts"
				);
				const find = async (scope) =>
					(
						await recallContactMemory("1", scope, "周末书签", { source: "moments" })
					).recall.refs.some((x) => x.ref.id === "moment:reading-post");
				return Promise.all([
					find({ kind: "private" }),
					find({ kind: "group", roomId: room }),
					contactRecallIsCurrent(previous),
				]);
			},
			{ room, previous: recall.recall },
		),
		[true, false, false],
	);
	const settings = `/groups/${room}/settings`;
	await go(owner, settings);
	const toggle = (page, name, checked) => page.getByRole("switch", { name, checked, exact: true });
	for (const name of ["消息免打扰", "置顶聊天"]) {
		await toggle(owner, name, false).click();
		await toggle(owner, name, true).waitFor();
	}
	await owner.reload();
	await toggle(owner, "消息免打扰", true).waitFor();
	await toggle(owner, "置顶聊天", true).waitFor();
	await go(peer, settings);
	await toggle(peer, "消息免打扰", false).waitFor();
	await toggle(peer, "置顶聊天", false).waitFor();
	await peer.evaluate(async (room) => {
		const { sendGroupMessage } = await import("/src/pages/wechat/group/groupState.ts");
		await sendGroupMessage(room, "老婆", "这周读哪本书？", "unread-quiet");
	}, room);
	await go(owner, "");
	const counts = async (room) => {
		const { readGroupRoom } = await import("/src/pages/wechat/group/groupState.ts");
		const { mainStore } = await import("/src/stateV2/store.ts");
		const { groupUnreadCountAtom } = await import("/src/stateV2/unreadCount.ts");
		return [(await readGroupRoom(room)).unread, mainStore.get(groupUnreadCountAtom)];
	};
	assert.deepEqual(await owner.evaluate(counts, room), [1, 0]);
	await go(owner, settings);
	await toggle(owner, "消息免打扰", true).click();
	await toggle(owner, "消息免打扰", false).waitFor();
	await go(owner, "");
	await owner.waitForFunction(async () => {
		const { mainStore } = await import("/src/stateV2/store.ts");
		const { groupUnreadCountAtom } = await import("/src/stateV2/unreadCount.ts");
		return mainStore.get(groupUnreadCountAtom) === 1;
	});
	for (const [target, destination] of [
		["周末读书群", `/groups/${room}`],
		["文件传输助手", "/file-transfer"],
	]) {
		await go(owner, "/my/library/favorites");
		await owner.getByRole("button", { name: /^周末清单 请带上这份书单/ }).click();
		await owner.getByRole("dialog").getByRole("button", { name: "转发", exact: true }).click();
		const dialog = owner.getByRole("dialog", { name: "转发", exact: true });
		const picker = dialog.getByRole("combobox", { name: "选择联系人" });
		await picker.fill(target);
		await owner.getByRole("option", { name: target, exact: true }).waitFor();
		await picker.press("Enter");
		await dialog.getByRole("button", { name: "转发", exact: true }).click();
		await owner.getByText("已转发到聊天", { exact: true }).waitFor();
		await go(owner, destination);
		const file = owner.getByRole("link", { name: "书单.txt", exact: true });
		await file.waitFor();
		assert.equal(await file.evaluate(async (a) => (await fetch(a.href)).text()), "书签");
	}
	const rejected = await owner.evaluate(async (room) => {
		const { forwardFavorites } = await import("/src/services/forwardFavorites.ts");
		const { appDB } = await import("/src/db/appDatabase.ts");
		const { notebookThread } = await import("/src/db/appDatabase.ts");
		const before = await appDB.messages.count();
		const favorites = [
			{ id: "available", title: "整批转发", detail: "可用的文字", kind: "note" },
			{
				id: "missing",
				title: "遗失的原件",
				detail: "",
				kind: "file",
				attachment: { source: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", name: "已删除.txt" },
			},
		];
		for (const thread of [
			{ kind: "direct", id: "1" },
			{ kind: "group", id: room },
			notebookThread,
		]) {
			const ok = await forwardFavorites(thread, favorites, "我", "转发", "missing-test").catch(
				() => false,
			);
			if (ok) return false;
		}
		return (await appDB.messages.count()) === before;
	}, room);
	assert(rejected);
}

async function orders(page) {
	await page.evaluate(async () => {
		const { appDB } = await import("/src/db/appDatabase.ts");
		const { accountKey } = await import("/src/stateV2/identity.ts");
		const { applyWalletEntry, initialWallet } = await import("/src/stateV2/wallet.ts");
		const key = accountKey("wallet");
		await appDB.state.put({
			key: accountKey("invoiceTitles"),
			value: [{ id: "legacy", name: "周末读书会", company: false, taxId: "" }],
		});
		const order = {
			id: "old-jd",
			service: "jd",
			text: "给读书会的书签",
			invoice: "周末读书会",
			at: Date.now(),
			cents: 1250,
			status: "placed",
		};
		const wallet = applyWalletEntry((await appDB.state.get(key))?.value ?? initialWallet, {
			id: order.id,
			orderId: order.id,
			kind: "pay",
			timestamp: order.at,
			cents: order.cents,
		});
		await appDB.state.put({ key, value: { ...wallet, orders: [order] } });
	});
	await go(page, "/service");
	await link(page, "我的发票抬头").click();
	await page
		.getByText(/周末读书会/)
		.first()
		.waitFor();
	assert.equal(await button(page, "添加抬头").count(), 0);
	await go(page, "/wallet");
	await link(page, "历史服务单").click();
	await page.getByText("给读书会的书签", { exact: true }).click();
	await page.getByRole("heading", { name: "服务单详情" }).waitFor();
	const url = page.url();
	await page.reload({ waitUntil: "domcontentloaded" });
	await page.getByText("给读书会的书签", { exact: true }).waitFor();
	await link(page, "查看支付账单").click();
	await page.getByText("−¥12.50", { exact: true }).waitFor();
	await link(page, "服务单详情").click();
	await button(page, "取消服务单").click();
	await page.getByRole("tooltip").getByRole("button", { name: "取消服务单" }).click();
	await link(page, "查看退款账单").click();
	await page.getByText("+¥12.50", { exact: true }).waitFor();
	await page.goto(url);
	await button(page, "存到文件传输助手").click();
	await link(page, "文件传输助手").click();
	await page
		.locator("li.mine")
		.getByText(/给读书会的书签/)
		.waitFor();
}

(async () => {
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	try {
		const context = await browser.newContext({ ...devices["iPhone 13"], locale: "zh-CN" });
		await require("./legacy-contacts.cjs")(context);
		await context.route(
			(url) => url.origin !== new URL(root).origin,
			(route) => route.abort(),
		);
		const owner = await context.newPage();
		const peer = await context.newPage();
		const faults = [];
		for (const page of [owner, peer]) {
			page.setDefaultTimeout(15000);
			page.on("pageerror", (e) => faults.push(e.message));
		}
		await go(peer, "/friend/1");
		await button(peer, "进入这个微信").click();
		await peer.waitForURL(`${root}/wechat`);
		await contacts(owner);
		await go(peer, "/contacts/tags");
		assert.equal(await peer.getByRole("link", { name: /周末读书群/ }).count(), 0);
		await exchange(owner, peer);
		await orders(owner);
		await chatChoices(owner, peer);
		const concurrency = await peer.evaluate(async () => {
			const { deliverToCode, issueReceiveCode } = await import("/src/services/receiveCode.ts");
			const { appDB } = await import("/src/db/appDatabase.ts");
			const { accountKey, activeAccount } = await import("/src/stateV2/identity.ts");
			const { finishServiceOrder } = await import("/src/services/serviceOrders.ts");
			const key = accountKey("wallet");
			const wallet = async () => (await appDB.state.get(key)).value;
			const start = (await wallet()).balance;
			const order = { id: "parallel", service: "jd", text: "书", cents: 100 };
			const { applyWalletEntry } = await import("/src/stateV2/wallet.ts");
			const updated = applyWalletEntry(await wallet(), {
				id: order.id,
				orderId: order.id,
				kind: "pay",
				timestamp: Date.now(),
				cents: order.cents,
			});
			await appDB.state.put({
				key,
				value: { ...updated, orders: [{ ...order, at: Date.now(), status: "placed" }] },
			});
			await Promise.all([
				finishServiceOrder(order.id, "cancelled"),
				finishServiceOrder(order.id, "cancelled"),
			]);
			const after = await wallet();
			const own = await issueReceiveCode("gifts");
			const denied = await deliverToCode(own, { kind: "gifts", cents: 10 }, "self");
			const ownerTokens = (await appDB.state.get("receiveCodes")).value;
			const code = { kind: "gifts", owner: "0", token: ownerTokens.gifts };
			await Promise.all(
				[1, 2].map(() => deliverToCode(code, { kind: "gifts", cents: 100 }, "same-request")),
			);
			const excessive = await deliverToCode(code, { kind: "gifts", cents: 30000 }, "too-large");
			const { exportApplicationData, recoverApplicationData } = await import("/src/db/backup.ts");
			const backup = await exportApplicationData();
			await recoverApplicationData(backup);
			return {
				account: activeAccount,
				start,
				end: after.balance,
				entries: after.entries.filter((e) => e.orderId === "parallel").length,
				once: (await wallet()).entries.filter((e) => e.id.endsWith("same-request")).length,
				denied,
				excessive,
			};
		});
		assert.equal(concurrency.account, "1");
		assert.equal(concurrency.start, concurrency.end);
		assert.equal(concurrency.entries, 2);
		assert.equal(concurrency.once, 1);
		assert.equal(concurrency.denied, "invalid");
		assert.equal(concurrency.excessive, "invalid");
		assert.deepEqual(faults, []);
		console.log(
			"Contact permissions and group recall, per-account chat preferences and tags, forwarded attachments, scanned delivery and unread badges, red packets, code rotation, orders, refunds, concurrent retries and backup passed",
		);
	} finally {
		await browser.close();
	}
})().catch((e) => {
	console.error(e);
	process.exitCode = 1;
});
