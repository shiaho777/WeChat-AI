import { replyTokenLimit } from "./modelBudget";
import {
	type ModelProtocol,
	type ReasoningSetting,
	type RoleplayModel,
	getModelProvider,
} from "./roleplayModel";

const hostFor = (config: RoleplayModel) => {
	try {
		return new URL(config.baseUrl.trim() || getModelProvider(config.provider).baseUrl).hostname;
	} catch {
		return "";
	}
};

export function generationOptions(config: RoleplayModel, protocol: ModelProtocol) {
	const options = config.capabilities?.reasoningOptions;
	const host = hostFor(config);
	const deepseek = host === "api.deepseek.com";
	const openrouter = host === "openrouter.ai";
	const officialOpenAI = host === "api.openai.com";
	const supportsEffort = protocol !== "openai" || deepseek || openrouter || officialOpenAI;
	const efforts = (supportsEffort ? options?.efforts ?? [] : []).filter(
		(effort) =>
			protocol !== "gemini" ||
			["minimal", "low", "medium", "high", "xhigh", "max"].includes(effort),
	);
	const supportsBudget = protocol === "anthropic" || protocol === "gemini";
	const canToggle =
		protocol === "gemini" ||
		protocol === "anthropic" ||
		(protocol === "openai" && (deepseek || openrouter));
	const budget =
		supportsBudget && options?.budget
			? {
					min: Math.max(protocol === "anthropic" ? 1024 : 1, options.budget.min ?? 1),
					max: options.budget.max,
				}
			: undefined;
	return {
		efforts,
		budget,
		toggle: !!options?.toggle && canToggle,
		temperatureMax:
			config.capabilities?.temperature === false ? undefined : protocol === "anthropic" ? 1 : 2,
		deepseek,
		openrouter,
	};
}

export function canSetReasoning(
	config: RoleplayModel,
	protocol: ModelProtocol,
	reasoning: ReasoningSetting,
) {
	const options = generationOptions(config, protocol);
	if (reasoning.kind === "effort") return options.efforts.includes(reasoning.value);
	if (reasoning.kind === "toggle") {
		return (
			options.toggle &&
			!(
				reasoning.value &&
				protocol === "anthropic" &&
				options.budget &&
				options.budget.min >= (replyTokenLimit(config.limits) ?? 4096)
			)
		);
	}
	return (
		!!options.budget &&
		Number.isSafeInteger(reasoning.value) &&
		reasoning.value >= options.budget.min &&
		(options.budget.max === undefined || reasoning.value <= options.budget.max) &&
		(protocol !== "anthropic" || reasoning.value < (replyTokenLimit(config.limits) ?? 4096))
	);
}

export function canSetTemperature(config: RoleplayModel, protocol: ModelProtocol) {
	const generation = config.generation;
	const options = generationOptions(config, protocol);
	if (options.temperatureMax === undefined) return false;
	const reasoning = generation?.reasoning;
	const isThinking =
		reasoning &&
		(reasoning.kind === "toggle"
			? reasoning.value
			: reasoning.kind === "effort"
				? reasoning.value !== "none"
				: true);
	return !(isThinking && (protocol === "anthropic" || options.deepseek));
}

export function modelGenerationFields(config: RoleplayModel, protocol: ModelProtocol) {
	const { temperature, reasoning } = config.generation ?? {};
	const options = generationOptions(config, protocol);
	const fields: Record<string, unknown> = {};
	const gemini: Record<string, unknown> = {};
	if (
		typeof temperature === "number" &&
		Number.isFinite(temperature) &&
		temperature >= 0 &&
		temperature <= (options.temperatureMax ?? -1) &&
		canSetTemperature(config, protocol)
	)
		(protocol === "gemini" ? gemini : fields).temperature = temperature;

	if (reasoning && canSetReasoning(config, protocol, reasoning)) {
		if (protocol === "gemini") {
			gemini.thinkingConfig =
				reasoning.kind === "effort"
					? { thinkingLevel: reasoning.value.toUpperCase() }
					: {
							thinkingBudget:
								reasoning.kind === "budget" ? reasoning.value : reasoning.value ? -1 : 0,
						};
		} else if (protocol === "anthropic") {
			if (reasoning.kind === "effort") fields.output_config = { effort: reasoning.value };
			else
				fields.thinking =
					reasoning.kind === "budget"
						? { type: "enabled", budget_tokens: reasoning.value }
						: reasoning.value
							? config.capabilities?.reasoningOptions?.budget
								? { type: "enabled", budget_tokens: options.budget?.min ?? 1024 }
								: { type: "adaptive" }
							: { type: "disabled" };
		} else if (protocol === "responses") {
			if (reasoning.kind === "effort") fields.reasoning = { effort: reasoning.value };
		} else if (options.openrouter) {
			fields.reasoning =
				reasoning.kind === "effort" ? { effort: reasoning.value } : { enabled: reasoning.value };
		} else if (reasoning.kind === "effort") {
			fields.reasoning_effort = reasoning.value;
		} else if (options.deepseek) {
			fields.thinking = { type: reasoning.value ? "enabled" : "disabled" };
		}
	}
	return { fields, gemini };
}
