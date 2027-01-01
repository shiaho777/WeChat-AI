import { Elysia, t } from "elysia";
import { rateLimit } from "elysia-rate-limit";
import {
	getZcodeProviderTemplate,
	templateEndpoint,
	templateHeaders,
} from "../../shared/modelProviderTemplates";

export const modelTemplate = (injectServer: () => Elysia["server"]) =>
	new Elysia({ name: "model-template", prefix: "/api/v1" })
		.use(rateLimit({ max: 60, duration: 60_000, scoping: "scoped", injectServer }))
		.post(
			"/model-template",
			async ({ body, request, set }) => {
				const template = getZcodeProviderTemplate(body.templateId);
				if (!template) {
					set.status = 404;
					return;
				}
				const chat = body.operation === "chat";
				if (chat && (typeof body.payload?.model !== "string" || !body.payload.model.trim())) {
					set.status = 400;
					return;
				}
				const payload = chat ? JSON.stringify({ ...body.payload, stream: false }) : undefined;
				if (payload && Buffer.byteLength(payload) > 2_000_000) {
					set.status = 413;
					return;
				}
				const endpoint = templateEndpoint(template, body.operation);
				if (!chat && template.protocol === "anthropic" && body.cursor)
					endpoint.searchParams.set("after_id", body.cursor);
				const headers = templateHeaders(template, body.apiKey);
				const controller = new AbortController();
				const abort = () => controller.abort();
				const timer = setTimeout(abort, chat ? 45_000 : 24_000);
				request.signal.addEventListener("abort", abort, { once: true });
				try {
					if (request.signal.aborted) abort();
					const upstream = await fetch(endpoint, {
						method: chat ? "POST" : "GET",
						headers: { ...headers, ...(chat && { "Content-Type": "application/json" }) },
						body: payload,
						signal: controller.signal,
						redirect: "error",
					});
					set.headers["cache-control"] = "no-store";
					if (!upstream.ok) {
						await upstream.body?.cancel();
						set.status = upstream.status;
						return;
					}
					return await upstream.json();
				} catch {
					set.status = 502;
				} finally {
					clearTimeout(timer);
					request.signal.removeEventListener("abort", abort);
				}
			},
			{
				body: t.Object({
					templateId: t.String({ minLength: 1, maxLength: 80 }),
					apiKey: t.String({ minLength: 1, maxLength: 4096, pattern: "^[!-~]+$" }),
					operation: t.Union([t.Literal("models"), t.Literal("chat")]),
					cursor: t.Optional(t.String({ maxLength: 512 })),
					payload: t.Optional(t.Record(t.String(), t.Unknown())),
				}),
				error: ({ code, set }) => {
					if (code === "VALIDATION" || code === "PARSE") {
						set.status = 400;
						return { error: "Invalid model template request." };
					}
				},
			},
		);
