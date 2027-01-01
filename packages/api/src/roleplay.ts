import { generateText } from "ai";
import { env } from "bun";
import { Elysia, t } from "elysia";
import { rateLimit } from "elysia-rate-limit";
import {
	compileRoleplaySystem,
	roleplayMemoryLimit,
	roleplayStickerLimit,
	roleplayTextLimit,
} from "../../shared/roleplayContext";
import { openai } from "./provider";

const chatSticker = t.Object({
	id: t.String({ pattern: "^bqb:[0-9]{3}-(?:[0-9]+|cover)(?:-[0-9a-f]+)?$" }),
	label: t.String({ minLength: 1, maxLength: 100 }),
});

const memoryOriginal = t.Object({
	messageId: t.Optional(t.String()),
	localTime: t.Optional(t.String({ maxLength: 32 })),
	fact: t.Optional(
		t.Object({
			kind: t.Union([
				t.Literal("transfer"),
				t.Literal("redPacket"),
				t.Literal("personalCard"),
				t.Literal("voice"),
				t.Literal("image"),
				t.Literal("video"),
				t.Literal("audio"),
				t.Literal("file"),
			]),
			state: t.Optional(
				t.Union([
					t.Literal("awaiting"),
					t.Literal("accepted"),
					t.Literal("rejected"),
					t.Literal("expired"),
				]),
			),
			amount: t.Optional(t.String()),
			receiptFor: t.Optional(t.String()),
			name: t.Optional(t.String()),
			duration: t.Optional(t.Number()),
			count: t.Optional(t.Integer({ minimum: 1 })),
		}),
	),
	text: t.String({ maxLength: roleplayTextLimit }),
	author: t.Optional(t.String()),
	role: t.Optional(t.Union([t.Literal("user"), t.Literal("character")])),
	replyTo: t.Optional(
		t.Object({
			author: t.Optional(t.String()),
			role: t.Optional(t.Union([t.Literal("user"), t.Literal("character")])),
			seq: t.Optional(t.Integer({ minimum: 1 })),
		}),
	),
	post: t.Optional(t.Boolean()),
	edited: t.Optional(t.Boolean()),
	quotedRole: t.Optional(t.Union([t.Literal("user"), t.Literal("character")])),
	at: t.Optional(t.Number()),
	seq: t.Optional(t.Integer({ minimum: 1 })),
	sticker: t.Optional(chatSticker),
	emoji: t.Optional(
		t.Array(
			t.Object({
				offset: t.Integer({ minimum: 0 }),
				symbol: t.String(),
			}),
		),
	),
});

const originalMemory = t.Object({
	room: t.Optional(t.String()),
	source: t.Union([
		t.Literal("manual"),
		t.Literal("group"),
		t.Literal("direct"),
		t.Literal("moments"),
	]),
	likedBy: t.Optional(t.Union([t.Literal("user"), t.Literal("character")])),
	kind: t.Optional(t.Union([t.Literal("post"), t.Literal("comment")])),
	event: t.Optional(
		t.Object({
			room: t.String(),
			topic: t.String(),
			revision: t.Integer({ minimum: 1 }),
			status: t.Union([t.Literal("active"), t.Literal("resolved"), t.Literal("cancelled")]),
			scheduledFor: t.Optional(t.String()),
		}),
	),
	originals: t.Array(memoryOriginal, { minItems: 1, maxItems: 8 }),
});

export const roleplay = new Elysia({ name: "roleplay", prefix: "/api/v1/roleplay" })
	.use(rateLimit({ max: 20, duration: 60_000, scoping: "scoped" }))
	.post(
		"/reply",
		async ({ body, request, set }) => {
			if (!env.OPENAI_apiKey && !env.OPENAI_API_KEY) {
				set.status = 503;
				return { error: "服务端还未配置模型 API Key。" };
			}
			try {
				const model =
					(body.frame && env.OPENAI_VISION_MODEL) || env.OPENAI_model || "gpt-3.5-turbo";
				const frame = body.frame;
				const result = await generateText({
					model: openai(model),
					system: compileRoleplaySystem(body),
					messages: body.messages.map((message, index) =>
						frame && message.role === "user" && index === body.messages.length - 1
							? {
									role: "user" as const,
									content: [
										{ type: "text" as const, text: message.content },
										{ type: "image" as const, image: frame, mimeType: "image/jpeg" },
									],
								}
							: message,
					),
					maxTokens: body.outputLimit,
					maxRetries: 0,
					abortSignal: request.signal,
				});
				const reply = result.text;
				if (reply.trim())
					return {
						reply,
						model,
						usage: {
							input: result.usage.promptTokens,
							output: result.usage.completionTokens,
						},
					};
				set.status = 502;
				return { error: "模型没有返回可用内容。" };
			} catch {
				set.status = 502;
				return { error: "模型请求失败，请检查服务端的模型、地址和密钥。" };
			}
		},
		{
			body: t.Object({
				frame: t.Optional(t.String({ maxLength: 360000, pattern: "^/9j/[a-zA-Z0-9+/]+={0,2}$" })),
				name: t.String({ minLength: 1, maxLength: 120 }),
				followUp: t.Optional(
					t.Object({
						now: t.String({ maxLength: 64 }),
						pending: t.Optional(t.String({ maxLength: 500 })),
					}),
				),
				paymentOffer: t.Optional(t.Union([t.Literal("transfer"), t.Literal("redPacket")])),
				status: t.Optional(t.String({ maxLength: 120 })),
				voice: t.Optional(t.String({ maxLength: 1200 })),
				persona: t.String({ minLength: 1, maxLength: 4000 }),
				background: t.Optional(t.String({ maxLength: 2000 })),
				partner: t.Optional(
					t.Object({
						name: t.String({ maxLength: 120 }),
						introduction: t.Optional(t.String({ maxLength: 500 })),
						previousTurn: t.Optional(t.String({ maxLength: 32 })),
						relationship: t.Optional(t.String({ maxLength: 400 })),
					}),
				),
				contactDecision: t.Optional(t.Boolean()),
				purpose: t.Optional(
					t.Union([
						t.Literal("reply"),
						t.Literal("initiative"),
						t.Literal("routine"),
						t.Literal("social"),
						t.Literal("moment"),
						t.Literal("comment"),
						t.Literal("journal"),
						t.Literal("story"),
						t.Literal("group-turn"),
						t.Literal("group-memory"),
					]),
				),
				narrative: t.Optional(t.Boolean()),
    scenario: t.Optional(t.String({ maxLength: 2000 })),
				historyTimes: t.Optional(t.Array(t.String({ maxLength: 32 }), { maxItems: 8 })),
				wechatTools: t.Optional(t.String({ maxLength: 4000 })),
				privateNotes: t.Optional(t.String({ maxLength: 1200 })),
				examples: t.Optional(t.String({ maxLength: 2500 })),
				worldContext: t.Optional(
					t.Array(t.String({ minLength: 1, maxLength: 1200 }), { maxItems: 6 }),
				),
				stickers: t.Optional(t.Array(chatSticker, { maxItems: roleplayStickerLimit })),
				memories: t.Optional(
					t.Array(t.Union([originalMemory, t.String({ minLength: 1, maxLength: 600 })]), {
						maxItems: roleplayMemoryLimit,
					}),
				),
				outputLimit: t.Optional(t.Integer({ minimum: 1, maximum: 4096 })),
				messages: t.Array(
					t.Object({
						role: t.Union([t.Literal("user"), t.Literal("assistant")]),
						content: t.String({ minLength: 1, maxLength: roleplayTextLimit }),
					}),
					{ minItems: 1, maxItems: 20 },
				),
			}),
		},
	);
