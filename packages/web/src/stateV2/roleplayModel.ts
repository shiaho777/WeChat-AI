import { atom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import {
	type ProviderTemplate,
	getZcodeProviderTemplate,
	zcodeProviderTemplates,
} from "../../../shared/modelProviderTemplates";
import { worldKey } from "./world";

export { zcodeProviderTemplates };

const legacyProviders = {
	custom: { label: "Custom", baseUrl: "", protocol: "openai" },
	openai: { label: "OpenAI", baseUrl: "https://api.openai.com/v1", protocol: "openai" },
	anthropic: { label: "Anthropic", baseUrl: "https://api.anthropic.com/v1", protocol: "anthropic" },
	google: {
		label: "Google Gemini",
		baseUrl: "https://generativelanguage.googleapis.com/v1beta",
		protocol: "gemini",
	},
	deepseek: { label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", protocol: "openai" },
	openrouter: { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", protocol: "openai" },
	moonshot: { label: "Kimi (Moonshot)", baseUrl: "https://api.moonshot.cn/v1", protocol: "openai" },
	zhipu: {
		label: "Zhipu (GLM)",
		baseUrl: "https://open.bigmodel.cn/api/paas/v4",
		protocol: "openai",
	},
	siliconflow: {
		label: "SiliconFlow",
		baseUrl: "https://api.siliconflow.cn/v1",
		protocol: "openai",
	},
	groq: { label: "Groq", baseUrl: "https://api.groq.com/openai/v1", protocol: "openai" },
	together: { label: "Together AI", baseUrl: "https://api.together.xyz/v1", protocol: "openai" },
} as const;

export type ModelProtocol = "openai" | "responses" | "anthropic" | "gemini";

type LegacyProvider = keyof typeof legacyProviders;
export type ModelProvider = LegacyProvider | `zcode:${string}`;

type ModelProviderDefinition = {
	label: string;
	labelZh?: string;
	baseUrl: string;
	protocol: ModelProtocol;
	catalogId?: string;
	modelIds?: string[];
	templateId?: string;
};

const legacyCatalogIds: Partial<Record<LegacyProvider, string>> = {
	zhipu: "zhipuai",
	moonshot: "moonshotai-cn",
	together: "togetherai",
};

export function getModelProviderTemplate(id: ModelProvider): ProviderTemplate | undefined {
	return id.startsWith("zcode:") ? getZcodeProviderTemplate(id.slice(6)) : undefined;
}

export function getModelProvider(id: ModelProvider): ModelProviderDefinition {
	const template = getModelProviderTemplate(id);
	if (template) return { ...template, templateId: template.id };
	const legacy = legacyProviders[id as LegacyProvider] ?? legacyProviders.custom;
	return { ...legacy, catalogId: legacyCatalogIds[id as LegacyProvider] ?? id };
}

export function modelProviderLabel(id: ModelProvider, locale: string) {
	const definition = getModelProvider(id);
	return locale.startsWith("zh") ? definition.labelZh ?? definition.label : definition.label;
}

export function defaultCatalogProvider(providerId: string) {
	const legacy = (Object.keys(legacyProviders) as LegacyProvider[]).find(
		(key) => (legacyCatalogIds[key] ?? key) === providerId,
	);
	if (legacy) return getModelProvider(legacy);
	const template = zcodeProviderTemplates.find((entry) => entry.catalogId === providerId);
	return template ? getModelProvider(`zcode:${template.id}`) : undefined;
}

export type ModelCapabilities = {
	providerId: string;
	providerName: string;
	modelId: string;
	modelName: string;
	type?: string;
	lastUpdated?: string;
	inputModalities: string[];
	outputModalities: string[];
	temperature?: boolean;
	reasoning?: boolean;
	toolCall?: boolean;
	structuredOutput?: boolean;
	reasoningOptions?: {
		efforts?: string[];
		toggle?: boolean;
		budget?: { min?: number; max?: number };
	};
};

export type ModelLimits = {
	context?: number;
	input?: number;
	output?: number;
	reply?: number;
};

export type ReasoningSetting =
	| { kind: "effort"; value: string }
	| { kind: "budget"; value: number }
	| { kind: "toggle"; value: boolean };

export type ModelGeneration = {
	temperature?: number;
	reasoning?: ReasoningSetting;
};

export type RoleplayModel = {
	id: string;
	name: string;
	provider: ModelProvider;
	baseUrl: string;
	model: string;
	apiKey: string;
	protocol?: ModelProtocol;
	limits?: ModelLimits;
	catalogLimits?: ModelLimits;
	generation?: ModelGeneration;
	capabilities?: ModelCapabilities;
};

type ApiSettings = {
	configs: RoleplayModel[];
	defaultId: string | null;
	characterBindings: Record<string, string>;
};

const emptySettings: ApiSettings = { configs: [], defaultId: null, characterBindings: {} };
const legacyKey = worldKey("roleplayModel");

function readLegacySettings(): ApiSettings {
	try {
		const old = JSON.parse(localStorage.getItem(legacyKey) ?? "null");
		if (
			!old ||
			typeof old.baseUrl !== "string" ||
			!old.baseUrl.trim() ||
			typeof old.model !== "string" ||
			!old.model.trim() ||
			typeof old.apiKey !== "string"
		) {
			return emptySettings;
		}
		const id = "legacy-model";
		return {
			configs: [
				{
					id,
					name: old.model,
					provider: "custom",
					baseUrl: old.baseUrl,
					model: old.model,
					apiKey: old.apiKey,
				},
			],
			defaultId: id,
			characterBindings: {},
		};
	} catch {
		return emptySettings;
	}
}

const persisted = atomWithStorage<ApiSettings>(
	worldKey("roleplayApiSettings"),
	readLegacySettings(),
	undefined,
	{ getOnInit: true },
);

export const apiSettingsAtom = atom(
	(get) => get(persisted),
	(_get, set, update: (settings: ApiSettings) => ApiSettings) => {
		set(persisted, update);
		try {
			localStorage.removeItem(legacyKey);
		} catch {}
	},
);

export function resolveRoleplayModel(settings: ApiSettings, characterId?: string) {
	const binding = characterId ? settings.characterBindings[characterId] : undefined;
	return (
		settings.configs.find(({ id }) => id === binding) ??
		settings.configs.find(({ id }) => id === settings.defaultId) ??
		null
	);
}

export function bindCharacterModel(settings: ApiSettings, characterId: string, configId: string) {
	const characterBindings = { ...settings.characterBindings };
	if (settings.configs.some(({ id }) => id === configId)) characterBindings[characterId] = configId;
	else delete characterBindings[characterId];
	return { ...settings, characterBindings };
}

export function deleteApiConfig(settings: ApiSettings, configId: string): ApiSettings {
	return {
		configs: settings.configs.filter(({ id }) => id !== configId),
		defaultId: settings.defaultId === configId ? null : settings.defaultId,
		characterBindings: Object.fromEntries(
			Object.entries(settings.characterBindings).filter(([, id]) => id !== configId),
		),
	};
}
