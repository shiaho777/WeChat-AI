const assert = require("node:assert/strict");
const { chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = process.env.TEST_BASE_URL || "http://127.0.0.1:5173";

async function check() {
	const browser = await chromium.launch(
		process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {},
	);
	try {
		const page = await browser.newPage({ ...devices["iPhone 13"], locale: "zh-CN" });
		page.setDefaultTimeout(12000);
		await page.goto(`${root}/wechat`);
		const button = (name) => page.getByRole("button", { name, exact: typeof name === "string" });
		await button("添加第一位好友").click();
		await button(/夜神月.*死亡笔记/).click();
		await button("扮演流河").click();
		assert.equal(await button("开场 2").count(), 0);
		await button("添加并聊天").click();
		await page.getByText("暂无聊天记录").waitFor();
		const data = await page.evaluate(async () => {
			const { default: i18n, ALL_LANGUAGES } = await import("/src/i18n/index.ts");
			const { makeStarter, starters, starterAvatar, sceneMode, scenePartner } = await import(
				"/src/pages/wechat/characters/starters.ts"
			);
			const { saveContact } = await import("/src/services/contacts.ts");
			const { readProfiles } = await import("/src/stateV2/profile/core.ts");
			const { socialGraph } = await import("/src/services/socialGraph.ts");
			const { sharedStarterTies } = await import("/src/services/starterTies.ts");
			for (const { value } of ALL_LANGUAGES) {
				const t = i18n.getFixedT(value);
				const cards = starters.map((item) => makeStarter(t, item));
				for (const [index, item] of starters.entries()) {
					const self = cards[index];
					const canon = makeStarter(t, item, "0", "canon");
					const scout = ["levi", "mikasa", "eren"].includes(item.key);
					if (scout && self.background !== t("start.world.scouts")) throw Error("world missing");
					if (
						self.persona !== canon.persona ||
						sceneMode(self) !== "self" ||
						scenePartner(self) ||
						!self.background
					)
						throw Error("wrong default");
					if (
						scenePartner({ ...self, relationships: canon.relationships }) ||
						sceneMode(self, "other") ||
						scenePartner(canon, "other")
					)
						throw Error("identity leaked");
					if (sceneMode({ ...canon, relationships: {} }) !== "canon") throw Error("lost identity");
					for (const card of [self, canon]) {
						if (
							card.scenario ||
							card.relationships?.["0"] ||
							card.greeting ||
							card.greetings ||
							!card.voiceCustom
						)
							throw Error("scripted contact");
					}
				}
				for (const field of ["persona", "name", "voiceCustom"])
					if (new Set(cards.map((c) => c[field])).size !== 7) throw Error(field);
			}
			for (const item of [...starters].reverse()) {
				if (item.key === "light") continue;
				const { name, ...roleplay } = makeStarter(
					i18n.t.bind(i18n),
					item,
					"0",
					item.key === "l" ? "canon" : "self",
				);
				await saveContact({ nickname: name, avatarInfo: starterAvatar(item), roleplay }, true);
			}
			const cast = (await readProfiles()).filter((p) => p.roleplay?.starterId);
			const byKey = Object.fromEntries(cast.map((p) => [p.roleplay.starterId, p]));
			const { makeLifeTask } = await import("/src/pages/wechat/characters/offlinePlan.ts");
			const { buildCharacterRequest } = await import("/src/pages/wechat/conversation/roleplay.ts");
			for (const person of [byKey.mikasa, byKey.light]) {
				const task = async (kind) =>
					makeLifeTask({ kind, id: "test", actor: person.id, at: Date.now() }, Date.now());
				const direct = await task("initiative");
				const moment = await task("moment");
				const { request } = await buildCharacterRequest(person, person.roleplay, [], "reply");
				const self = person.id === byKey.mikasa.id;
				const rule = self ? "对方以自己的身份" : "对方扮演流河";
				if (
					!direct.persona.includes(rule) ||
					!request.scenario.includes(rule) ||
					moment.persona.includes(rule)
				)
					throw Error("wrong recipient");
				if (request.partner.name !== (self ? "你" : "流河"))
					throw Error(`wrong name ${request.partner.name}`);
				if (
					person.roleplay.relationships?.["0"] ||
					!direct.background ||
					!moment.background ||
					!request.background
				)
					throw Error("private bond sent to hosted task");
			}
			const views = (a, b) => byKey[a].roleplay.relationships?.[byKey[b].id];
			const graph = (await socialGraph()).filter((pair) => !pair.members.includes("0"));
			const group = sharedStarterTies(
				byKey.l,
				cast.map((p) => p.id),
				(id) => cast.find((p) => p.id === id),
			);
			return {
				count: cast.length,
				graph,
				group,
				investigator: views("l", "light"),
				suspect: views("light", "l"),
				family: views("mikasa", "eren"),
				other: views("sasuke", "eren"),
			};
		});
		assert.equal(data.count, 7);
		assert.equal(data.graph.length, 4);
		assert(data.graph.every((edge) => !edge.bond && !edge.turns && edge.note));
		assert.match(data.investigator, /缺乏证据/);
		assert.match(data.suspect, /流河/);
		assert.match(data.family, /红围巾/);
		assert.equal(data.other, undefined);
		assert.equal(data.group.length, 1);
		assert.equal(data.group[0][0], "夜神月");
		assert.doesNotMatch(JSON.stringify([data.group, data.graph]), /基拉|文件夹|泄露|清点单|红围巾/);
		console.log(
			"Seven localized starters, fresh contacts, public ties and directional relationships passed",
		);
	} finally {
		await browser.close();
	}
}

check().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
