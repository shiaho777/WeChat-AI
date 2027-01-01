import { unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cors } from "@elysiajs/cors";
import { Elysia } from "elysia";
import { lifeService } from "../src/offlineLife";

let now = process.env.QUIET_TEST === "1" ? new Date("2030-06-12T09:00:10").getTime() : Date.now();
const history: string[] = [];
const notifications: object[] = [];
const file = join(tmpdir(), `small-life-${process.pid}.sqlite`);
const app = new Elysia();
const service = lifeService(
	file,
	"life-fixture-2030",
	async (request) => {
		const content = JSON.stringify(request);
		history.push(content);
		if (request.living && request.name === "小秋") {
			const choices = [
				{ action: "like", reconsiderInMinutes: 1 },
				{ action: "comment", text: "这家我去过。", reconsiderInMinutes: 30 },
				{ action: "send", text: "你说的那家是不是在车站旁边？" },
			];
			return { model: "fixture", text: JSON.stringify(choices[history.length - 1]) };
		}
		if (request.living) {
			const step = history.length;
			const seq = [
				{ action: "group", text: "书店又收到一箱旧杂志。[微信:redPacket|6|请你们喝茶|2]" },
				{ action: "group", text: "有没有上期的电影月刊？", claimGift: true },
				{ action: "wait" },
				{ action: "meet", engaged: true, text: "想问问那本月刊还有吗？", view: "私密印象乙" },
				{ action: "meet", engaged: true, text: "有，我给你留着。", view: "私密印象甲" },
				{ action: "peer", text: "我先付定金。[微信:transfer|3.21|月刊]" },
				{ action: "peer", text: "收到啦。", receipt: "accepted" },
				{ action: "send", text: "今天开张啦。[微信:redPacket|2.22|开张啦]" },
				{ action: "send", text: "上次那份我来吧。[微信:transfer|12.34|午茶]" },
			];
			return {
				model: "fixture",
				text: JSON.stringify({
					...(seq[step - 1] ?? { action: "group", text: `新到的第${step}期杂志` }),
					reconsiderInMinutes: 1,
				}),
			};
		}
		if (["晴子", "未央"].includes(request.name)) {
			const first = request.name === "晴子";
			const choice = content.includes("私聊对象")
				? first
					? { action: "speak", text: "收到啦。", receipt: "accepted" }
					: { action: "speak", text: "我先付定金。[微信:transfer|3.21|月刊]" }
				: request.purpose === "group-turn"
					? first
						? { action: "speak", text: "书店又收到一箱旧杂志。[微信:redPacket|6|请你们喝茶|2]" }
						: { action: "speak", text: "有没有上期的电影月刊？", claimGift: true }
					: request.purpose === "social"
						? {
								action: "speak",
								add: true,
								engaged: true,
								text: first ? "有，我给你留着。" : "想问问那本月刊还有吗？",
								view: first ? "私密印象甲" : "私密印象乙",
							}
						: first
							? { action: "send", text: "上次那份我来吧。[微信:transfer|12.34|午茶]" }
							: { action: "send", text: "今天开张啦。[微信:redPacket|2.22|开张啦]" };
			return { model: "fixture", text: JSON.stringify(choice) };
		}
		const text =
			request.offlineActions && content.includes("聊天对象公开的朋友圈")
				? JSON.stringify(
						request.offlineActions.includes("like")
							? { action: "like", reconsiderInMinutes: 0 }
							: request.offlineActions.includes("comment")
								? { action: "comment", text: "这家我去过。", reconsiderInMinutes: 30 }
								: { action: "send", text: "你说的那家是不是在车站旁边？" },
					)
				: request.purpose === "social" && content.includes("刚才的群友")
					? JSON.stringify({
							action: "speak",
							text: "行，给小海獭画条红围巾吧。",
							move: "accept",
							thread: 0,
						})
					: request.purpose === "social"
						? JSON.stringify({
								action: "speak",
								text: "打样剩下的纸做一套海獭贴纸怎么样？",
								detail: "海獭贴纸",
								move: "propose",
								share: "both",
								to: 2,
							})
						: request.purpose === "initiative"
							? request.contactDecision
								? JSON.stringify({ action: "send", text: "喂，刚把画纸铺了一地，猫就趴上来了。" })
								: "喂，刚把画纸铺了一地，猫就趴上来了。"
							: request.purpose === "moment" && content.includes("海獭贴纸")
								? "海獭贴纸的第一张，留给今天陪我裁纸的小猫。"
								: request.purpose === "comment" && content.includes("陪我裁纸")
									? "那我排第二张，先给它盖个爪印。"
									: "[[SKIP]]";
		return { model: "fixture", input: 40, output: 22, text };
	},
	() => now,
	() => app.server,
	{
		publicKey: `B${"A".repeat(86)}`,
		send: async (_, notice) => {
			notifications.push(notice);
			return 201;
		},
	},
);
const server = app.use(cors()).use(service.api).listen({ hostname: "127.0.0.1", port: 0 });
console.log(JSON.stringify({ url: `http://127.0.0.1:${server.server!.port}` }));
const reader = Bun.stdin.stream().getReader();
while (true) {
	const { done, value: input } = await reader.read();
	if (done) break;
	now += Number(new TextDecoder().decode(input).trim()) * 60000;
	await service.tick();
	console.log(JSON.stringify({ history, notifications }));
}
await server.stop();
service.close();
unlinkSync(file);
process.exit(0);
