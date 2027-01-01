import templates from "./zcodeProviderTemplates.json";

export type ProviderTemplate = {
	id: string;
	label: string;
	labelZh: string;
	baseUrl: string;
	protocol: "openai" | "responses" | "anthropic";
	catalogId: string;
	modelIds: string[];
	logoKey?: string;
	official?: boolean;
};

export const zcodeProviderTemplates: ProviderTemplate[] = templates as ProviderTemplate[];

const templateById = new Map(zcodeProviderTemplates.map((template) => [template.id, template]));

export const getZcodeProviderTemplate = (id: string) => templateById.get(id);

const chatPaths: Record<ProviderTemplate["protocol"], string> = {
	openai: "/chat/completions",
	responses: "/responses",
	anthropic: "/messages",
};

export function templateEndpoint(template: ProviderTemplate, operation: "models" | "chat") {
	const url = new URL(template.baseUrl);
	const path = url.pathname.replace(/\/+$/, "");
	const version = template.protocol === "anthropic" && !path.endsWith("/v1") ? "/v1" : "";
	url.pathname =
		path + version + (operation === "models" ? "/models" : chatPaths[template.protocol]);
	return url;
}

export function templateHeaders(template: ProviderTemplate, key: string): Record<string, string> {
	if (template.protocol !== "anthropic" || template.id === "openrouter")
		return { Authorization: `Bearer ${key}` };
	return { "x-api-key": key, "anthropic-version": "2023-06-01" };
}
