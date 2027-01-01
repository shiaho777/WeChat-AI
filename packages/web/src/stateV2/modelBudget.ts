import i18n from "@/i18n";
import { type RoleplayRequest, compileRoleplaySystem } from "../../../shared/roleplayContext";
import type { ModelCapabilities, ModelLimits, RoleplayModel } from "./roleplayModel";

const defaultReplyLimit = 4096;

export function replyTokenLimit(limits?: ModelLimits) {
	if (!limits || (!limits.context && !limits.input && !limits.output && !limits.reply))
		return undefined;
	const suggested = Math.min(
		defaultReplyLimit,
		limits.context ? Math.max(1, Math.floor(limits.context / 2)) : Number.POSITIVE_INFINITY,
	);
	return Math.min(
		limits.reply ?? suggested,
		limits.output ?? Number.POSITIVE_INFINITY,
		limits.context ? limits.context - 1 : Number.POSITIVE_INFINITY,
	);
}

export function hasInvalidModelLimits(limits?: ModelLimits) {
	if (!limits) return false;
	const { context, input, output, reply } = limits;
	return (
		Object.values(limits).some(
			(value) => value !== undefined && (!Number.isSafeInteger(value) || value < 1),
		) ||
		(context !== undefined && context < 2) ||
		(input !== undefined && context !== undefined && input > context) ||
		(reply !== undefined && output !== undefined && reply > output) ||
		(reply !== undefined && context !== undefined && reply >= context)
	);
}

export function estimateTokens(text: string) {
	const ascii = text.match(/[A-Za-z0-9 ]+/g) ?? [];
	const asciiLength = ascii.reduce((total, part) => total + part.length, 0);
	const asciiTokens = ascii.reduce((total, part) => total + Math.ceil(part.length / 3), 0);
	return asciiTokens + text.length - asciiLength;
}

export function supportsTextChat(capabilities?: ModelCapabilities) {
	if (capabilities?.type && capabilities.type !== "chat") return false;
	return ![capabilities?.inputModalities, capabilities?.outputModalities].some(
		(modes) => modes?.length && !modes.includes("text"),
	);
}

function inputBudget(limits?: ModelLimits, outputReserve?: number) {
	const available = Math.min(
		limits?.input ?? Number.POSITIVE_INFINITY,
		limits?.context ? limits.context - (outputReserve ?? 0) : Number.POSITIVE_INFINITY,
	);
	return Math.floor(available * 0.9) - 16;
}

export function roleplayMemoryBudget(request: RoleplayRequest, config?: RoleplayModel | null) {
	const configured = replyTokenLimit(config?.limits);
	const reserve = request.outputLimit
		? Math.min(request.outputLimit, configured ?? Number.POSITIVE_INFINITY)
		: configured;
	const available = inputBudget(config?.limits, reserve);
	if (!Number.isFinite(available)) return 2200;
	const latest = request.messages.slice(-3);
	return Math.max(
		0,
		available -
			estimateTokens(compileRoleplaySystem(request)) -
			latest.reduce((cost, { content }) => cost + estimateTokens(content) + 8, 0) -
			180,
	);
}

export function fitModelMessages<T extends { content: string }>(
	messages: T[],
	system: string,
	config: RoleplayModel,
	outputReserve = replyTokenLimit(config.limits),
) {
	const { capabilities, limits } = config;
	if (!supportsTextChat(capabilities))
		throw new Error(i18n.t("wechatPage.modelCatalog.textUnsupported"));
	const available = inputBudget(limits, outputReserve);
	if (!Number.isFinite(available)) return messages;
	let remaining = available - estimateTokens(system);
	let start = messages.length;
	while (start > 0) {
		const cost = estimateTokens(messages[start - 1].content) + 8;
		if (cost > remaining) break;
		remaining -= cost;
		start--;
	}
	if (start === messages.length) throw new Error(i18n.t("wechatPage.modelCatalog.overBudget"));
	return messages.slice(start);
}

export function fitRoleplayRequest(
	request: RoleplayRequest,
	config: RoleplayModel,
	outputReserve?: number,
) {
	let system = compileRoleplaySystem(request);
	let messages = request.messages;
	const count = request.historyTimes?.length ?? 0;
	if (count && count < messages.length) {
		const cost =
			estimateTokens(system) + messages.reduce((n, m) => n + estimateTokens(m.content) + 8, 0);
		if (cost > inputBudget(config.limits, outputReserve)) {
			messages = messages.slice(count);
			system = compileRoleplaySystem({ ...request, historyTimes: undefined, messages });
		}
	}
	const fitted = fitModelMessages(messages, system, config, outputReserve);
	if (request.partner && fitted.length < messages.length)
		system = compileRoleplaySystem({ ...request, historyTimes: undefined, messages: fitted });
	return { system, messages: fitted };
}
