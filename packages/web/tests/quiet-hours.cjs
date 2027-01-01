const assert = require("node:assert/strict");
const circleFixture = require("./circle-fixture.cjs");

circleFixture(async ({ page, root }) => {
	await page.clock.setFixedTime(new Date("2030-06-12T23:00:00"));
	await page.goto(`${root}/wechat/my/settings/notifications`);
	const toggle = page.getByRole("switch", { name: "定时免打扰" });
	await page.getByText("结束（次日）", { exact: true }).waitFor();
	assert.equal(await toggle.getAttribute("aria-checked"), "true");
	const state = await page.evaluate(async () => {
		const { notificationsQuiet } = await import(
			"/src/pages/wechat/characters/automationPreferences.ts"
		);
		const { agentAutomaticWindowOpen } = await import(
			"/src/pages/wechat/characters/agentAutomation.ts"
		);
		const { nextActiveTime } = await import("/src/pages/wechat/characters/card.ts");
		const { appendCharacterMessage } = await import("/src/pages/wechat/conversation/roleplay.ts");
		const { readDirectTail } = await import("/src/stateV2/conversation/index.ts");
		const { startCall, readCalls, checkIncoming } = await import("/src/services/virtualCalls.ts");
		const { pairReady } = await import("/src/pages/wechat/characters/independentSocial.ts");
		const { setAllProfilesValue } = await import("/src/stateV2/profile/index.ts");
		const activeHours = { start: "08:03", end: "22:00" };
		await setAllProfilesValue((people) =>
			people.map((p) => (p.id === "2" ? { ...p, roleplay: { ...p.roleplay, activeHours } } : p)),
		);
		const bond = { members: ["1", "2"], enabled: true, turns: 0 };
		await appendCharacterMessage("1", "quiet-test", "夜里的留言");
		await startCall("1", Date.now() + 1000);
		await checkIncoming();
		return {
			window: agentAutomaticWindowOpen(),
			quiet: ["22:59", "23:00", "00:00", "07:59", "08:00"].map((t) =>
				notificationsQuiet(new Date(`2030-06-12T${t}`).getTime()),
			),
			start: new Date(nextActiveTime({ activeHours }, Date.now())).toTimeString().slice(0, 5),
			message: (await readDirectTail("1", 1)).length,
			call: (await readCalls()).records[0]?.state,
			speakers: ["1", "2"].map((id) => !!pairReady(bond, Date.now(), id)),
		};
	});
	assert.deepEqual(state, {
		window: true,
		quiet: [false, true, true, true, false],
		start: "08:03",
		message: 1,
		call: "scheduled",
		speakers: [true, false],
	});
	assert.equal(await page.getByRole("button", { name: /夜里的留言/ }).count(), 0);
	await page.clock.setFixedTime(new Date("2030-06-12T23:00:02"));
	const call = await page.evaluate(async () => {
		const { readCalls, checkIncoming } = await import("/src/services/virtualCalls.ts");
		await checkIncoming();
		return (await readCalls()).records[0]?.state;
	});
	assert.equal(call, "missed");
	await toggle.click();
	await page.evaluate(async () => {
		const { appendCharacterMessage } = await import("/src/pages/wechat/conversation/roleplay.ts");
		await appendCharacterMessage("1", "quiet-end-test", "新的提醒");
	});
	await page.getByRole("button", { name: /新的提醒/ }).waitFor();
	await page.goto(`${root}/wechat/my/settings/agents`);
	assert.equal(await toggle.getAttribute("aria-checked"), "false");
	console.log(
		"Quiet hours: independent schedules, overnight delivery, silent missed call, shared controls and banner recovery passed",
	);
}).catch((e) => {
	console.error(e);
	process.exitCode = 1;
});
