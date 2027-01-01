import {
	type ModelCapabilities,
	type ModelLimits,
	type ModelProtocol,
	type RoleplayModel,
	defaultCatalogProvider,
	getModelProvider,
} from "./roleplayModel";

export type CatalogEntry = {
	identity: string;
	canonicalId?: string;
	capabilities: ModelCapabilities;
	limits: ModelLimits;
	connection?: { baseUrl: string; protocol: ModelProtocol };
};

export type CatalogIndex = {
	byId: Map<string, CatalogEntry[]>;
	entries: CatalogEntry[];
	providers: { id: string; name: string }[];
};

const directoryUrl = "https://models.dev/api.json";
const cacheDuration = 15 * 60 * 1000;

const alias = (value: string) =>
	value
		.trim()
		.replace(/^models\//i, "")
		.toLowerCase();
const asRecord = (value: unknown): Record<string, unknown> =>
	value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
const text = (value: unknown) => (typeof value === "string" ? value : "");
const flag = (value: unknown) => (typeof value === "boolean" ? value : undefined);
const modes = (value: unknown): string[] =>
	Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
const tokenLimit = (value: unknown) =>
	typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;

function parseConnection(
	providerId: string,
	provider: Record<string, unknown>,
	model: Record<string, unknown>,
): CatalogEntry["connection"] {
	const modelProvider = asRecord(model.provider);
	const official = defaultCatalogProvider(providerId);
	const sdk = text(modelProvider.npm) || text(provider.npm);
	const raw = text(modelProvider.api) || text(provider.api) || official?.baseUrl;
	const protocol: ModelProtocol | undefined =
		sdk === "@ai-sdk/openai"
			? "responses"
			: sdk === "@ai-sdk/anthropic"
				? "anthropic"
				: sdk === "@ai-sdk/google"
					? "gemini"
					: sdk === "@ai-sdk/openai-compatible" || sdk === "@openrouter/ai-sdk-provider"
						? "openai"
						: official?.protocol;
	if (!raw || !protocol) return;
	try {
		const url = new URL(raw);
		if (url.protocol !== "https:" || url.username || url.password || url.hash || url.search) return;
		return { baseUrl: url.href.replace(/\/$/, ""), protocol };
	} catch {
		return;
	}
}

function readReasoningOptions(value: unknown): ModelCapabilities["reasoningOptions"] {
	if (!Array.isArray(value)) return;
	const options = value.map(asRecord);
	const efforts = modes(options.find((option) => option.type === "effort")?.values);
	const range = options.find((option) => option.type === "budget_tokens");
	const toggle = options.some((option) => option.type === "toggle");
	if (!efforts.length && !range && !toggle) return;
	return {
		efforts: efforts.length ? efforts : undefined,
		toggle,
		budget: range ? { min: tokenLimit(range.min), max: tokenLimit(range.max) } : undefined,
	};
}

export function indexModelCatalog(raw: unknown): CatalogIndex {
	const byId = new Map<string, CatalogEntry[]>();
	const entries: CatalogEntry[] = [];
	const providers: CatalogIndex["providers"] = [];
	for (const [providerId, value] of Object.entries(asRecord(raw))) {
		const provider = asRecord(value);
		const providerName = text(provider.name) || providerId;
		const models = Object.entries(asRecord(provider.models));
		if (!models.length) continue;
		providers.push({ id: providerId, name: providerName });
		for (const [key, entry] of models) {
			const model = asRecord(entry);
			const modelId = text(model.id) || key;
			const modelName = text(model.name) || modelId;
			const limit = asRecord(model.limit);
			const modalities = asRecord(model.modalities);
			const candidate: CatalogEntry = {
				identity: `${providerId}:${key}`,
				canonicalId: text(model.canonical_model_id) || undefined,
				capabilities: {
					providerId,
					providerName,
					modelId,
					modelName,
					type: text(model.type) || undefined,
					lastUpdated: text(model.last_updated) || undefined,
					inputModalities: modes(modalities.input),
					outputModalities: modes(modalities.output),
					temperature: flag(model.temperature),
					reasoning: flag(model.reasoning),
					toolCall: flag(model.tool_call),
					structuredOutput: flag(model.structured_output),
					reasoningOptions: readReasoningOptions(model.reasoning_options),
				},
				limits: {
					context: tokenLimit(limit.context),
					input: tokenLimit(limit.input),
					output: tokenLimit(limit.output),
				},
				connection: parseConnection(providerId, provider, model),
			};
			entries.push(candidate);
			for (const id of new Set([
				alias(modelId),
				alias(key),
				alias(candidate.canonicalId ?? ""),
				alias(`${providerId}/${modelId}`),
			])) {
				if (!id) continue;
				const matches = byId.get(id);
				if (matches) matches.push(candidate);
				else byId.set(id, [candidate]);
			}
		}
	}
	providers.sort((a, b) => a.name.localeCompare(b.name));
	return { byId, entries, providers };
}

function addressIdentity(value: string) {
	try {
		const url = new URL(value);
		return {
			origin: url.origin,
			path: url.pathname
				.replace(/\/+$/, "")
				.replace(
					/\/(?:chat\/completions|messages|responses|models(?:\/[^/]+:generateContent)?)$/i,
					"",
				)
				.replace(/\/v1$/, ""),
		};
	} catch {
		return;
	}
}

export function isDirectoryEndpoint(current: string, directory: string) {
	const first = addressIdentity(current);
	const second = addressIdentity(directory);
	return !!first && !!second && first.origin === second.origin && first.path === second.path;
}

export function matchModelCatalog(
	index: CatalogIndex,
	config: Pick<RoleplayModel, "model" | "provider" | "baseUrl">,
) {
	const id = alias(config.model);
	const selectedProvider = getModelProvider(config.provider).catalogId ?? config.provider;
	const explicitAddress = addressIdentity(config.baseUrl);
	const defaultAddress = addressIdentity(getModelProvider(config.provider).baseUrl);
	const usesProviderDefault =
		!config.baseUrl.trim() ||
		(explicitAddress?.origin === defaultAddress?.origin &&
			explicitAddress?.path === defaultAddress?.path);
	const score = (entry: CatalogEntry) => {
		const address = addressIdentity(entry.connection?.baseUrl ?? "");
		const exactProvider = usesProviderDefault && selectedProvider === entry.capabilities.providerId;
		const exactAddress =
			explicitAddress &&
			explicitAddress.origin === address?.origin &&
			explicitAddress.path === address?.path;
		return (
			(exactProvider || exactAddress ? 8 : 0) +
			(alias(entry.capabilities.modelId) === id ? 4 : 0) +
			(selectedProvider === entry.capabilities.providerId ? 1 : 0)
		);
	};
	const matches = [...(index.byId.get(id) ?? [])].sort(
		(a, b) =>
			score(b) - score(a) || a.capabilities.providerName.localeCompare(b.capabilities.providerName),
	);
	return {
		entries: matches,
		recommended:
			matches.length === 1 || (matches.length > 1 && score(matches[0]) > score(matches[1]))
				? matches[0].identity
				: "",
	};
}

export function catalogProviderFor(index: CatalogIndex, provider: RoleplayModel["provider"]) {
	const id = getModelProvider(provider).catalogId ?? provider;
	return index.providers.some((item) => item.id === id) ? id : "";
}

export function browseModelCatalog(index: CatalogIndex, query: string, providerId: string) {
	const normalized = alias(query);
	const terms = normalized.split(/\s+/).filter(Boolean);
	return index.entries
		.flatMap((entry) => {
			const c = entry.capabilities;
			if (providerId && providerId !== c.providerId) return [];
			const modelId = alias(c.modelId);
			const canonical = alias(entry.canonicalId ?? "");
			const name = alias(c.modelName);
			const search = `${modelId} ${canonical} ${name} ${alias(c.providerName)} ${c.providerId}/${modelId}`;
			if (!terms.every((term) => search.includes(term))) return [];
			const rank = !normalized
				? 0
				: [modelId, canonical, name, `${c.providerId}/${modelId}`].includes(normalized)
					? 3
					: modelId.startsWith(normalized) || name.startsWith(normalized)
						? 2
						: 1;
			return [{ entry, rank }];
		})
		.sort(
			(a, b) =>
				b.rank - a.rank ||
				(b.entry.capabilities.lastUpdated ?? "").localeCompare(
					a.entry.capabilities.lastUpdated ?? "",
				) ||
				a.entry.capabilities.modelName.localeCompare(b.entry.capabilities.modelName) ||
				a.entry.capabilities.providerName.localeCompare(b.entry.capabilities.providerName),
		)
		.map(({ entry }) => entry);
}

let cached: { loaded: number; index: CatalogIndex } | undefined;
let pending: Promise<CatalogIndex> | undefined;

export function loadModelCatalog(refresh = false): Promise<CatalogIndex> {
	if (!refresh && cached && Date.now() - cached.loaded < cacheDuration)
		return Promise.resolve(cached.index);
	if (!pending) {
		pending = fetch(directoryUrl, {
			credentials: "omit",
			referrerPolicy: "no-referrer",
			cache: refresh ? "reload" : "default",
			signal: AbortSignal.timeout(15000),
		})
			.then(async (response) => {
				if (!response.ok) throw new Error("Model catalog unavailable");
				const index = indexModelCatalog(await response.json());
				if (!index.entries.length) throw new Error("Model catalog was empty");
				cached = { loaded: Date.now(), index };
				return index;
			})
			.finally(() => {
				pending = undefined;
			});
	}
	return pending;
}
