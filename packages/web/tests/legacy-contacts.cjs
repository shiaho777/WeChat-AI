module.exports = async function seedLegacyContacts(context) {
	const page = await context.newPage();
	try {
		await page.goto(
			`${process.env.TEST_BASE_URL || "http://127.0.0.1:5173"}/src/i18n/locales/zh-CN.json`,
		);
		await page.evaluate(async () => {
			const { INIT_MY_PROFILE, INIT_FRIENDS } = await import("/src/faker/wechat/user/consts.ts");
			localStorage.setItem("allProfiles", JSON.stringify([INIT_MY_PROFILE, ...INIT_FRIENDS]));
		});
	} finally {
		await page.close();
	}
};
