import { ENV_API_BASE_URL } from "@/consts";
import i18n from "@/i18n";
import { templateEndpoint, templateHeaders } from "../../../shared/modelProviderTemplates";
import type { RoleplayRequest } from "../../../shared/roleplayContext";
import { fitRoleplayRequest, replyTokenLimit } from "./modelBudget";
import { modelGenerationFields } from "./modelGeneration";
import {
	type ModelProtocol,
	type RoleplayModel,
	getModelProvider,
	getModelProviderTemplate,
} from "./roleplayModel";

export type { RoleplayRequest } from "../../../shared/roleplayContext";
export type RoleplayUsage = { input?: number; output?: number };

const errorText = (key: string) => i18n.t(`wechatPage.model.${key}`);

function baseUrlFor(config: RoleplayModel) {
	const configured = config.baseUrl.trim();
	return configured || getModelProvider(config.provider).baseUrl;
}

export function modelProtocol(config: RoleplayModel): ModelProtocol {
	if (config.protocol) return config.protocol;
	try {
		const url = new URL(baseUrlFor(config));
		const path = url.pathname.replace(/\/+$/, "");
		if (/\/responses$/i.test(path)) return "responses";
		if (/\/chat\/completions$/i.test(path)) return "openai";
		if (/\/messages$/i.test(path) || url.hostname === "api.anthropic.com") return "anthropic";
		if (
			/\/models\/[^/]+:(?:generateContent|streamGenerateContent)$/i.test(path) ||
			(url.hostname === "generativelanguage.googleapis.com" && !/\/openai(?:\/|$)/i.test(path))
		)
			return "gemini";
	} catch {}
	return getModelProvider(config.provider).protocol;
}

function matchingTemplate(config: RoleplayModel) {
	const template = getModelProviderTemplate(config.provider);
	if (!template || modelProtocol(config) !== template.protocol) return;
	const address = config.baseUrl.trim().replace(/\/+$/, "");
	const models = templateEndpoint(template, "models");
	const chat = templateEndpoint(template, "chat");
	const base = models.href.replace(/\/models$/, "");
	if (!address || [template.baseUrl, base, models.href, chat.href].includes(address))
		return template;
}

export function relayedTemplate(config: RoleplayModel) {
	return ENV_API_BASE_URL ? matchingTemplate(config) : undefined;
}

export function modelEndpoint(config: RoleplayModel, operation: "models" | "chat") {
	const template = matchingTemplate(config);
	if (template) return templateEndpoint(template, operation);
	try {
		const url = new URL(baseUrlFor(config));
		if (
			(url.protocol !== "http:" && url.protocol !== "https:") ||
			url.username ||
			url.password ||
			url.hash
		)
			return;
		const protocol = modelProtocol(config);
		const path = url.pathname
			.replace(/\/+$/, "")
			.replace(
				/\/(?:models\/[^/]+:(?:streamGenerateContent|generateContent)|chat\/completions|messages|completions|responses|embeddings|models)$/i,
				"",
			);
		const model = encodeURIComponent(config.model.trim().replace(/^models\//, ""));
		const suffix =
			operation === "models"
				? "/models"
				: protocol === "gemini"
					? `/models/${model}:generateContent`
					: protocol === "anthropic"
						? "/messages"
						: protocol === "responses"
							? "/responses"
							: "/chat/completions";
		url.pathname = path + suffix;
		return url;
	} catch {
		return;
	}
}

function requestHeaders(config: RoleplayModel): Record<string, string> {
	const protocol = modelProtocol(config);
	const key = config.apiKey.trim();
	if (protocol === "gemini") return { "x-goog-api-key": key };
	const template = getModelProviderTemplate(config.provider);
	if (
		template &&
		template.protocol === protocol &&
		new URL(template.baseUrl).origin === new URL(baseUrlFor(config)).origin
	) {
		const headers = templateHeaders(template, key);
		if (headers["x-api-key"]) headers["anthropic-dangerous-direct-browser-access"] = "true";
		return headers;
	}
	if (protocol === "anthropic")
		return {
			"x-api-key": key,
			"anthropic-version": "2023-06-01",
			"anthropic-dangerous-direct-browser-access": "true",
		};
	return key ? { Authorization: `Bearer ${key}` } : {};
}

export class ModelRequestError extends Error {
	constructor(
		readonly reason:
			| "authFailed"
			| "notFound"
			| "rateLimited"
			| "emptyResponse"
			| "invalidAddress"
			| "noServer",
	) {
		super(errorText(reason));
	}
}
async function requestJson(endpoint: URL | string, init: RequestInit, serverDefault = false) {
	const response = await fetch(endpoint, { ...init, redirect: "error", credentials: "omit" });
	const payload = await response.json().catch(() => null);
	if (response.ok) return payload;
	if (serverDefault && typeof payload?.error === "string") throw new Error(payload.error);
	if (response.status === 401 || response.status === 403) throw new ModelRequestError("authFailed");
	if (response.status === 404) throw new ModelRequestError("notFound");
	if (response.status === 429) throw new ModelRequestError("rateLimited");
	throw new Error(`${errorText("requestFailed")} (HTTP ${response.status})`);
}

function requestProvider(
	config: RoleplayModel,
	endpoint: URL,
	operation: "models" | "chat",
	signal: AbortSignal,
	payload?: object,
) {
	const template = relayedTemplate(config);
	if (template) {
		return requestJson(`${ENV_API_BASE_URL ?? ""}/api/v1/model-template`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				templateId: template.id,
				apiKey: config.apiKey.trim(),
				operation,
				payload,
				cursor: endpoint.searchParams.get("after_id") ?? undefined,
			}),
			signal,
		});
	}
	return requestJson(endpoint, {
		method: payload ? "POST" : "GET",
		headers: { ...requestHeaders(config), ...(payload && { "Content-Type": "application/json" }) },
		body: payload ? JSON.stringify(payload) : undefined,
		signal,
	});
}

export async function listApiModels(config: RoleplayModel, signal: AbortSignal) {
	const endpoint = modelEndpoint(config, "models");
	if (!endpoint) throw new ModelRequestError("invalidAddress");
	const protocol = modelProtocol(config);
	const models = new Set<string>();

	for (let page = 0; page < 10; page++) {
		const data = await requestProvider(config, endpoint, "models", signal);
		const entries: unknown = protocol === "gemini" ? data?.models : data?.data;
		if (!Array.isArray(entries)) throw new Error(errorText("invalidModels"));
		for (const entry of entries) {
			const id: unknown = protocol === "gemini" ? entry?.name : entry?.id;
			const methods = entry?.supportedGenerationMethods;
			if (typeof id !== "string" || !id.trim()) continue;
			if (protocol === "gemini" && Array.isArray(methods) && !methods.includes("generateContent"))
				continue;
			models.add(protocol === "gemini" ? id.replace(/^models\//, "") : id);
		}
		if (protocol === "gemini" && typeof data.nextPageToken === "string" && data.nextPageToken) {
			endpoint.searchParams.set("pageToken", data.nextPageToken);
		} else if (
			protocol === "anthropic" &&
			data.has_more &&
			typeof data.last_id === "string" &&
			data.last_id
		) {
			endpoint.searchParams.set("after_id", data.last_id);
		} else break;
	}
	return [...models].sort((a, b) => a.localeCompare(b));
}

const getTextParts = (parts: unknown) =>
	Array.isArray(parts)
		? parts
				.filter((part) => !part?.thought && typeof part?.text === "string")
				.map((part) => part.text)
				.join("")
		: "";

function providerCompletionText(
	protocol: ModelProtocol,
	data:
		| {
				content?: unknown;
				candidates?: { content?: { parts?: unknown } }[];
				choices?: { message?: { content?: unknown } }[];
				output_text?: unknown;
				output?: unknown;
		  }
		| null
		| undefined,
): unknown {
	if (protocol === "anthropic") return getTextParts(data?.content);
	if (protocol === "gemini") return getTextParts(data?.candidates?.[0]?.content?.parts);
	if (protocol !== "responses") return data?.choices?.[0]?.message?.content;
	if (typeof data?.output_text === "string") return data.output_text;
	return getTextParts(
		Array.isArray(data?.output)
			? data.output.flatMap((item: { type?: string; content?: unknown[] }) =>
					item?.type === "message" && Array.isArray(item.content) ? item.content : [],
				)
			: [],
	);
}

export async function requestPhotoDescription(
	config: RoleplayModel,
	photoBase64: string,
	instruction: string,
	signal: AbortSignal,
	onUsage?: (usage: RoleplayUsage, actual?: string) => void,
) {
	const endpoint = modelEndpoint(config, "chat");
	if (!endpoint) throw new ModelRequestError("invalidAddress");
	const protocol = modelProtocol(config);
	const model = config.model.trim();
	const photoUrl = `data:image/jpeg;base64,${photoBase64}`;
	const body = { model, stream: false };
	let payload: object;
	switch (protocol) {
		case "anthropic":
			payload = {
				model,
				max_tokens: 800,
				messages: [
					{
						role: "user",
						content: [
							{
								type: "image",
								source: { type: "base64", media_type: "image/jpeg", data: photoBase64 },
							},
							{ type: "text", text: instruction },
						],
					},
				],
			};
			break;
		case "gemini":
			payload = {
				contents: [
					{
						role: "user",
						parts: [
							{ inlineData: { mimeType: "image/jpeg", data: photoBase64 } },
							{ text: instruction },
						],
					},
				],
				generationConfig: { maxOutputTokens: 800 },
			};
			break;
		case "responses":
			payload = {
				...body,
				store: false,
				max_output_tokens: 800,
				input: [
					{
						role: "user",
						content: [
							{ type: "input_text", text: instruction },
							{ type: "input_image", image_url: photoUrl, detail: "auto" },
						],
					},
				],
			};
			break;
		default:
			payload = {
				...body,
				...(config.provider === "openai" || endpoint.hostname === "api.openai.com"
					? { max_completion_tokens: 800 }
					: { max_tokens: 800 }),
				messages: [
					{
						role: "user",
						content: [
							{ type: "text", text: instruction },
							{ type: "image_url", image_url: { url: photoUrl } },
						],
					},
				],
			};
	}
	const data = await requestProvider(config, endpoint, "chat", signal, payload);
	onUsage?.(
		{
			input:
				data?.usage?.prompt_tokens ??
				data?.usage?.input_tokens ??
				data?.usageMetadata?.promptTokenCount,
			output:
				data?.usage?.completion_tokens ??
				data?.usage?.output_tokens ??
				data?.usageMetadata?.candidatesTokenCount,
		},
		data?.model ?? data?.modelVersion,
	);
	const content = providerCompletionText(protocol, data);
	if (typeof content !== "string" || !content.trim()) throw new ModelRequestError("emptyResponse");
	return content.trim();
}

export function videoMessages(
	messages: RoleplayRequest["messages"],
	protocol: ModelProtocol,
	frame?: string,
) {
	const last = messages.at(-1);
	if (!frame || !last || last.role !== "user") return messages;
	const photoUrl = `data:image/jpeg;base64,${frame}`;
	const content =
		protocol === "anthropic"
			? [
					{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: frame } },
					{ type: "text", text: last.content },
				]
			: protocol === "responses"
				? [
						{ type: "input_text", text: last.content },
						{ type: "input_image", image_url: photoUrl, detail: "auto" },
					]
				: [
						{ type: "text", text: last.content },
						{ type: "image_url", image_url: { url: photoUrl } },
					];
	return [...messages.slice(0, -1), { role: "user", content }];
}
export async function requestRoleplayCompletion(
	config: RoleplayModel | null,
	request: RoleplayRequest,
	signal: AbortSignal,
	frame?: string,
) {
	let content: unknown;
	let usage: RoleplayUsage | undefined;
	let actualModel: string | undefined;
	if (!config) {
		if (!ENV_API_BASE_URL) throw new ModelRequestError("noServer");
		const data = await requestJson(
			`${ENV_API_BASE_URL ?? ""}/api/v1/roleplay/reply`,
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(frame ? { ...request, frame } : request),
				signal,
			},
			true,
		);
		content = data?.reply;
		usage = data?.usage;
		actualModel = data?.model;
	} else {
		const endpoint = modelEndpoint(config, "chat");
		if (!endpoint) throw new ModelRequestError("invalidAddress");

		const protocol = modelProtocol(config);
		const configuredLimit = replyTokenLimit(config.limits);
		const replyLimit = request.outputLimit
			? Math.min(request.outputLimit, configuredLimit ?? Number.POSITIVE_INFINITY)
			: configuredLimit;
		const { system, messages: requestMessages } = fitRoleplayRequest(request, config, replyLimit);
		const messages =
			protocol === "gemini" ? requestMessages : videoMessages(requestMessages, protocol, frame);
		const generation = modelGenerationFields(config, protocol);
		const model = config.model.trim();
		const body =
			protocol === "anthropic"
				? {
						model,
						system,
						max_tokens: replyLimit ?? 4096,
						messages,
						...generation.fields,
					}
				: protocol === "gemini"
					? {
							systemInstruction: { parts: [{ text: system }] },
							contents: requestMessages.map(({ role, content }, index) => ({
								role: role === "assistant" ? "model" : "user",
								parts: [
									{ text: content },
									...(frame && index === requestMessages.length - 1 && role === "user"
										? [{ inlineData: { mimeType: "image/jpeg", data: frame } }]
										: []),
								],
							})),
							...((replyLimit || Object.keys(generation.gemini).length) && {
								generationConfig: {
									...generation.gemini,
									...(replyLimit && { maxOutputTokens: replyLimit }),
								},
							}),
						}
					: protocol === "responses"
						? {
								model,
								instructions: system,
								input: messages,
								store: false,
								...(replyLimit && { max_output_tokens: replyLimit }),
								...generation.fields,
							}
						: {
								model,
								messages: [{ role: "system", content: system }, ...messages],
								stream: false,
								...generation.fields,
								...(replyLimit &&
									(config.provider === "openai" || endpoint.hostname === "api.openai.com"
										? { max_completion_tokens: replyLimit }
										: { max_tokens: replyLimit })),
							};
		const data = await requestProvider(config, endpoint, "chat", signal, body);
		actualModel = data?.model ?? data?.modelVersion;
		usage = {
			input:
				data?.usage?.prompt_tokens ??
				data?.usage?.input_tokens ??
				data?.usageMetadata?.promptTokenCount,
			output:
				data?.usage?.completion_tokens ??
				data?.usage?.output_tokens ??
				data?.usageMetadata?.candidatesTokenCount,
		};
		content = providerCompletionText(protocol, data);
	}
	if (typeof content !== "string" || !content.trim()) throw new ModelRequestError("emptyResponse");
	return {
		text: content,
		usage,
		actualModel: typeof actualModel === "string" ? actualModel.slice(0, 180) : undefined,
	};
}

export async function requestRoleplayModel(
	config: RoleplayModel | null,
	request: RoleplayRequest,
	signal: AbortSignal,
): Promise<string> {
	return (await requestRoleplayCompletion(config, request, signal)).text;
}

export function testApiConnection(config: RoleplayModel | null, signal: AbortSignal) {
	return requestRoleplayModel(
		config,
		{
			name: "Connection test",
			persona: "Reply with OK.",
			messages: [{ role: "user", content: "Connection test. Reply with OK." }],
		},
		signal,
	);
}
