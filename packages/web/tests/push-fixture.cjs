const assert = require("node:assert/strict");
const circleFixture = require("./circle-fixture.cjs");
const withLifeServer = require("./life-server.cjs");
async function run(host, args, test) {
	const { page, root, button, shot } = args;
	const ctx = page.context();
	const messages = [];
	const errors = [];
	const api = [];
	let missing = true;
	const settings = `${root}/wechat/my/settings/notifications`;
	await ctx.grantPermissions(["notifications"], { origin: root });
	await ctx.addInitScript(() => {
		Object.defineProperty(navigator, "standalone", { value: true });
		const sub = {
			toJSON: () => ({
				endpoint: "https://fcm.googleapis.com/fcm/send/test",
				keys: { p256dh: `B${"A".repeat(86)}`, auth: "A".repeat(22) },
			}),
			unsubscribe: async () => {
				localStorage.removeItem("testSubscription");
				return true;
			},
		};
		PushManager.prototype.subscribe = async (options) => {
			if (!options.userVisibleOnly || options.applicationServerKey.length !== 65)
				throw Error("setup");
			localStorage.testSubscription = "1";
			return sub;
		};
		PushManager.prototype.getSubscription = async () =>
			localStorage.testSubscription ? sub : null;
	});
	await ctx.route("**/api/v1/life", async (route) => {
		const body = route.request().postDataJSON();
		api.push(body);
		if (missing && body.op === "pushKey")
			return route.fulfill({ status: 503, json: { error: "disabled" } });
		const response = await route.fetch({ url: `${host.url}/api/v1/life` });
		if (!response.ok()) errors.push([body.op, response.status()]);
		await route.fulfill({ response });
	});
	const getSwitch = (p, name) => p.getByRole("switch", { name, exact: true });
	await page.evaluate(async () => {
		await (await import("/src/services/agentJobs.ts")).beginForegroundAgentJob(
			"leave-before-first-turn",
		);
	});
	await button("建群并开启互动").click();
	await button("管理").waitFor();
	await page.getByText(/设置谁会主动分享/).click();
	await button("利威尔 · 发动态").click();
	await button("雷姆 · 主动私聊").click();
	await button("雷姆 · 评论").click();
	await page.goto(`${root}/wechat/my/settings/agents`);
	await button("6 次").last().click();
	await getSwitch(page, "定时免打扰").click();
	await page.getByText("关闭网页后也继续", { exact: true }).click();
	await page.getByLabel("托管服务地址").fill(root);
	await page.getByLabel("服务端配对码").fill("life-fixture-2030");
	await button("同意并连接").click();
	await page.getByText(/已安排 5 次互动/).waitFor();
	await page.goto(settings);
	let current = page;
	try {
		await page.getByText(/还没有配置 Web Push/).waitFor();
		assert.equal(await getSwitch(page, "接收系统通知").isDisabled(), true);
		missing = false;
		await button("重新检查").click();
		await getSwitch(page, "接收系统通知").click();
		await page.getByText(/已连接，可以关闭/).waitFor();
		assert.equal(await getSwitch(page, "显示消息详情").getAttribute("aria-checked"), "false");
		await getSwitch(page, "朋友圈通知").click();
		await page.getByText(/已连接，可以关闭/).waitFor();
		await button("发送测试通知").click();
		await page.getByText(/推送服务已接收/).waitFor();
		await shot("push-settings");
		await page.getByText("谁会主动找我", { exact: true }).click();
		const allow = getSwitch(page, "允许雷姆主动联系我");
		assert.equal(await allow.getAttribute("aria-checked"), "true");
		await allow.scrollIntoViewIfNeeded();
		await shot("push-contacts");
		await allow.click();
		assert.equal(await allow.getAttribute("aria-checked"), "false");
		await allow.click();
		assert.equal(await allow.getAttribute("aria-checked"), "true");
		await page.getByText("谁会主动找我", { exact: true }).click();
		const worker = ctx.serviceWorkers().find((w) => w.url().endsWith("wechat-push.js"));
		assert(worker);
		await worker.evaluate(() => {
			self.__alerts = [];
			self.registration.showNotification = async (title, options) => {
				self.__alerts.push({ title, ...options });
			};
			self.clients.openWindow = async (url) => {
				self.__target = url;
			};
			self.__run = async (type, fields) => {
				const event = Object.assign(new Event(type), fields);
				let pending;
				event.waitUntil = (p) => {
					pending = p;
				};
				self.dispatchEvent(event);
				await pending;
			};
		});
		const receive = async (payload) =>
			worker.evaluate(async (data) => {
				await self.__run("push", { data: { json: () => data } });
				return self.__alerts;
			}, payload);
		const click = async (payload) =>
			worker.evaluate(async (data) => {
				self.__target = null;
				await self.__run("notificationclick", { notification: { data, close: () => {} } });
				return self.__target;
			}, payload);
		const waitForArm = async (condition) => {
			for (let i = 0; i < 65; i++) {
				const slots = api.findLast((r) => r.op === "arm")?.tasks ?? [];
				if (condition(slots)) return;
				await page.waitForTimeout(100);
			}
			throw Error("Missing notification schedule");
		};
		await test({
			...args,
			host,
			ctx,
			messages,
			errors,
			api,
			getSwitch,
			settings,
			worker,
			click,
			receive,
			waitForArm,
			track: (p) => {
				current = p;
			},
		});
		assert.deepEqual(errors, []);
	} catch (e) {
		console.error(
			JSON.stringify([
				api.map((r) => r.op),
				messages,
				errors,
				!current.isClosed() && [
					current.url(),
					(await current.locator("body").innerText()).slice(0, 400),
				],
			]),
		);
		throw e;
	}
}
module.exports = (test) => withLifeServer((host) => circleFixture((args) => run(host, args, test)));
