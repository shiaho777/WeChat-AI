import assert from "node:assert/strict";
import { env } from "bun";

type Turn = { model: string; messages: { role: string; content: unknown }[] };
const turns: Turn[] = [];
const provider = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	async fetch(request) {
		if (new URL(request.url).pathname !== "/v1/chat/completions")
			return new Response(null, { status: 404 });
		turns.push(await request.json());
		return Response.json({
			id: "call-turn",
			created: 1,
			model: "local",
			choices: [
				{
					index: 0,
					finish_reason: "stop",
					message: { role: "assistant", content: "要不要加点奶？" },
				},
			],
			usage: { prompt_tokens: 42, completion_tokens: 8, total_tokens: 50 },
		});
	},
});
try {
	env.OPENAI_baseURL = `http://127.0.0.1:${provider.port}/v1`;
	env.OPENAI_apiKey = "fixture";
	env.OPENAI_model = "text";
	env.OPENAI_VISION_MODEL = "vision";
	const { roleplay } = await import("../src/roleplay");
	const send = (frame?: string) =>
		roleplay.handle(
			new Request("http://localhost/api/v1/roleplay/reply", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					name: "苏柠",
					persona: "画师",
					messages: [
						{ role: "user", content: "早" },
						{ role: "assistant", content: "早呀" },
						{ role: "user", content: "看看这个" },
					],
					frame,
				}),
			}),
		);
	const image = "/9j/AAECA//Z";
	assert.equal((await send(image)).status, 200);
	assert.equal(turns[0].model, "vision");
	assert.deepEqual(turns[0].messages.at(-1)?.content, [
		{ type: "text", text: "看看这个" },
		{ type: "image_url", image_url: { url: `data:image/jpeg;base64,${image}` } },
	]);
	assert(!JSON.stringify(turns[0].messages.slice(0, -1)).includes(image));
	assert.equal((await send()).status, 200);
	assert.equal(turns[1].model, "text");
	assert(!JSON.stringify(turns[1]).includes(image));
	assert.equal((await send("not-a-jpeg")).status, 422);
	assert.equal((await send(`/9j/${"a".repeat(360000)}`)).status, 422);
	assert.equal(turns.length, 2);
	console.log(
		"Server routes the current JPEG to the vision model only and rejects malformed or oversized frames",
	);
} finally {
	provider.stop(true);
}
