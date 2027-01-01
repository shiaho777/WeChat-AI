import { hasInvalidModelLimits, replyTokenLimit, supportsTextChat } from "@/stateV2/modelBudget";
import {
	type CatalogEntry,
	isDirectoryEndpoint,
	loadModelCatalog,
	matchModelCatalog,
} from "@/stateV2/modelCatalog";
import { canSetReasoning, canSetTemperature } from "@/stateV2/modelGeneration";
import { modelProtocol } from "@/stateV2/modelRequest";
import {
	type ModelCapabilities,
	type ModelLimits,
	type ModelProtocol,
	type RoleplayModel,
	getModelProvider,
} from "@/stateV2/roleplayModel";
import PhoneSelect from "@/wechatComponents/PhoneSelect";
import { Button, InputNumber, Modal } from "antd";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ProfileRow } from "../profile-edit/ProfilePage";
import ModelCatalogPicker from "./ModelCatalogPicker";
import ModelGenerationSettings from "./ModelGenerationSettings";
import { SettingsGroup, SettingsRow, settingsFieldWidth, settingsNoteClass } from "./SettingsList";

const protocols: Record<ModelProtocol, string> = {
	openai: "OpenAI Chat Completions",
	responses: "OpenAI Responses",
	anthropic: "Anthropic Messages",
	gemini: "Gemini GenerateContent",
};
const fields = ["context", "input", "output", "reply"] as const;

type MatchResult = ReturnType<typeof matchModelCatalog>;

const ModelCatalogSettings = ({
	config,
	onChange,
}: {
	config: RoleplayModel;
	onChange: (config: RoleplayModel) => void;
}) => {
	const { t, i18n } = useTranslation();
	const label = (key: string, values?: Record<string, string>) =>
		t(`wechatPage.modelCatalog.${key}`, values);
	const { model, provider, baseUrl, capabilities, limits, catalogLimits } = config;
	const identity = JSON.stringify([model.trim(), provider, baseUrl.trim()]);
	const [result, setResult] = useState<MatchResult | "error">();
	const [resultFor, setResultFor] = useState("");
	const [selected, setSelected] = useState("");
	const [refresh, setRefresh] = useState<{ identity: string; version: number }>();
	const [browseOpen, setBrowseOpen] = useState(false);
	const [confirmation, setConfirmation] = useState<{
		scope: string;
		entry: CatalogEntry;
		picked: boolean;
	}>();
	const [applyConnection, setApplyConnection] = useState(false);
	const [advanced, setAdvanced] = useState(false);
	const [appliedCatalog, setAppliedCatalog] = useState<ModelCapabilities>();
	const activeResult = resultFor === identity ? result : undefined;
	const candidate =
		activeResult && activeResult !== "error"
			? activeResult.entries.find((item) => item.identity === selected)
			: undefined;
	const entry = confirmation?.scope === identity ? confirmation.entry : undefined;

	useEffect(() => {
		if (!model.trim()) return;
		let current = true;
		const timer = window.setTimeout(
			async () => {
				try {
					const directory = await loadModelCatalog(refresh?.identity === identity);
					if (!current) return;
					const matches = matchModelCatalog(directory, { provider, baseUrl, model });
					setResult(matches);
					const saved = matches.entries.find(
						(item) =>
							item.capabilities.providerId === capabilities?.providerId &&
							item.capabilities.modelId === capabilities?.modelId,
					);
					setSelected(saved?.identity ?? matches.recommended);
				} catch {
					if (!current) return;
					setResult("error");
					setSelected("");
				}
				setResultFor(identity);
			},
			refresh?.identity === identity ? 0 : 450,
		);
		return () => {
			current = false;
			window.clearTimeout(timer);
		};
	}, [
		identity,
		model,
		provider,
		baseUrl,
		refresh,
		capabilities?.providerId,
		capabilities?.modelId,
	]);

	const format = (value?: number) =>
		value === undefined ? "—" : value.toLocaleString(i18n.language);
	const definition = getModelProvider(provider);
	const scope = baseUrl.trim() || definition.baseUrl;
	const canFillEndpoint = (item: CatalogEntry) =>
		!!item.connection && provider === "custom" && !baseUrl.trim();
	const canAlignProtocol = (item: CatalogEntry) =>
		!!item.connection &&
		isDirectoryEndpoint(scope, item.connection.baseUrl) &&
		item.connection.protocol !== modelProtocol(config);
	const wireId =
		entry &&
		(confirmation?.picked ||
			(entry.connection &&
				isDirectoryEndpoint(scope, entry.connection.baseUrl) &&
				config.model.trim().toLowerCase() ===
					`${entry.capabilities.providerId}/${entry.capabilities.modelId}`.toLowerCase()))
			? entry.capabilities.modelId
			: undefined;
	const ask = (item: CatalogEntry, picked = false) => {
		setApplyConnection(
			(canFillEndpoint(item) && !config.apiKey.trim()) ||
				(canAlignProtocol(item) && !config.protocol && !definition.templateId),
		);
		setConfirmation({ scope: identity, entry: item, picked });
	};
	const confirm = () => {
		if (!entry) return;
		const apply =
			applyConnection && (canFillEndpoint(entry) || canAlignProtocol(entry)) && entry.connection;
		const modelId =
			apply && canFillEndpoint(entry) ? entry.capabilities.modelId : wireId ?? config.model;
		const sameModel =
			modelId.trim() === config.model.trim() &&
			(!capabilities || capabilities.providerId === entry.capabilities.providerId);
		const next: RoleplayModel = {
			...config,
			baseUrl: apply && canFillEndpoint(entry) ? apply.baseUrl : config.baseUrl,
			protocol: apply ? apply.protocol : config.protocol,
			model: modelId,
			limits: { ...entry.limits, reply: sameModel ? config.limits?.reply : undefined },
			catalogLimits: { ...entry.limits },
			capabilities: entry.capabilities,
			generation: sameModel ? config.generation : undefined,
		};
		if (hasInvalidModelLimits(next.limits)) next.limits = { ...entry.limits };
		const protocol = modelProtocol(next);
		if (next.generation) {
			const { temperature, reasoning } = next.generation;
			next.generation = {
				temperature: canSetTemperature(next, protocol) ? temperature : undefined,
				reasoning: reasoning && canSetReasoning(next, protocol, reasoning) ? reasoning : undefined,
			};
		}
		onChange(next);
		setAppliedCatalog(entry.capabilities);
		setAdvanced(true);
		setConfirmation(undefined);
	};
	const restore = () => {
		if (catalogLimits) onChange({ ...config, limits: { ...catalogLimits } });
	};
	const refreshCatalog = () => {
		setResultFor("");
		setRefresh({ identity, version: (refresh?.version ?? 0) + 1 });
	};
	const limitText = (values: ModelLimits) => (
		<dl className="grid grid-cols-3 gap-2 text-xs">
			{fields.slice(0, 3).map((field) => (
				<div key={field}>
					<dt className="text-gray-600">{label(field)}</dt>
					<dd className="m-0 font-medium tabular-nums">{format(values[field])}</dd>
				</div>
			))}
		</dl>
	);

	return (
		<>
			<SettingsGroup>
				<ProfileRow
					flat
					onClick={() => setBrowseOpen(true)}
					label={label("browse")}
					value="Models.dev"
				/>
				{model.trim() && (
					<>
						{activeResult === undefined && (
							<p role="status" className={settingsNoteClass}>
								{label("searching")}
							</p>
						)}
						{activeResult === "error" && (
							<SettingsRow
								label={
									<span role="status" className="text-neutral-600 text-xs">
										{label("unavailable")}
									</span>
								}
								control={
									<Button size="small" onClick={refreshCatalog}>
										{label("refresh")}
									</Button>
								}
							/>
						)}
						{activeResult && activeResult !== "error" && !activeResult.entries.length && (
							<p role="status" className={settingsNoteClass}>
								{label("notFound")}
							</p>
						)}
						{activeResult && activeResult !== "error" && activeResult.entries.length > 1 && (
							<SettingsRow
								label={label("providerMatch")}
								controlClassName={settingsFieldWidth}
								control={
									<PhoneSelect
										className="w-full text-right"
										aria-label={label("providerMatch")}
										placement="bottomRight"
										popupMatchSelectWidth={224}
										value={selected}
										onChange={setSelected}
										options={[
											{ value: "", label: label("pickMatch") },
											...activeResult.entries.map(({ identity, capabilities }) => ({
												value: identity,
												label: `${capabilities.providerName} · ${capabilities.modelId}`,
											})),
										]}
									/>
								}
							/>
						)}
						{candidate && (
							<div className="space-y-2 px-4 py-3">
								<p className="break-words font-medium text-sm">
									{candidate.capabilities.modelName} · {candidate.capabilities.providerName}
								</p>
								{limitText(candidate.limits)}
								<div className="flex flex-wrap items-center justify-end gap-2">
									<Button size="small" onClick={refreshCatalog}>
										{label("refresh")}
									</Button>
									<Button size="small" onClick={() => ask(candidate)}>
										{label(capabilities ? "reapply" : "apply")}
									</Button>
								</div>
							</div>
						)}
					</>
				)}
			</SettingsGroup>
			{browseOpen && (
				<ModelCatalogPicker
					model={model}
					provider={provider}
					onClose={() => setBrowseOpen(false)}
					onPick={(item) => {
						setBrowseOpen(false);
						ask(item, true);
					}}
				/>
			)}

			{!supportsTextChat(capabilities) && (
				<p role="alert" className={`${settingsNoteClass} text-red-700`}>
					{label("textUnsupported")}
				</p>
			)}

			{capabilities && (
				<section className="space-y-2 bg-white px-4 py-3" aria-label={label("effective")}>
					<p className="m-0 break-words font-medium text-sm">
						{label("effective")} · {capabilities.providerName}
					</p>
					{limitText(limits ?? {})}
					{appliedCatalog === capabilities && (
						<p role="status" className="m-0 text-wechatBrand text-xs">
							{label("appliedToDraft")}
						</p>
					)}
					<p className="m-0 text-gray-600 text-xs">
						{label("effectiveReply", { count: format(replyTokenLimit(limits)) })} ·{" "}
						{protocols[modelProtocol(config)]}
					</p>
				</section>
			)}
			<details
				open={advanced}
				onToggle={(event) => setAdvanced(event.currentTarget.open)}
				className="bg-white"
			>
				<summary className="min-h-14 cursor-pointer px-4 font-medium">{label("advanced")}</summary>
				<div className="border-[#ebeeee] border-t">
					{capabilities && (
						<div className={settingsNoteClass}>
							<p className="m-0">
								{label("source")} · {capabilities.providerName} · {capabilities.modelId}
								{capabilities.lastUpdated && ` · ${capabilities.lastUpdated}`}
							</p>
							<p className="m-0">
								{label("inputModalities")}{" "}
								{capabilities.inputModalities
									.map((mode) =>
										t(`wechatPage.modelCatalog.modality.${mode}`, { defaultValue: mode }),
									)
									.join(" / ") || "—"}
							</p>
							<p className="m-0">
								{label("outputModalities")}{" "}
								{capabilities.outputModalities
									.map((mode) =>
										t(`wechatPage.modelCatalog.modality.${mode}`, { defaultValue: mode }),
									)
									.join(" / ") || "—"}
							</p>
							<p className="m-0">
								{(["reasoning", "toolCall", "structuredOutput", "temperature"] as const)
									.filter((field) => capabilities[field] === true)
									.map((field) => label(field))
									.join(" · ")}
							</p>
						</div>
					)}
					{fields.map((field) => (
						<SettingsRow
							key={field}
							label={label(field)}
							controlClassName={settingsFieldWidth}
							control={
								<InputNumber
									aria-label={label(field)}
									variant="filled"
									className="[&_.ant-input-number-input]:!text-right w-full"
									min={field === "context" ? 2 : 1}
									precision={0}
									value={limits?.[field] ?? null}
									placeholder={field === "reply" ? format(replyTokenLimit(limits)) : undefined}
									onChange={(value) =>
										onChange({ ...config, limits: { ...limits, [field]: value ?? undefined } })
									}
								/>
							}
						/>
					))}
					{catalogLimits && <ProfileRow flat label={label("restoreLimits")} onClick={restore} />}
					<div className={settingsNoteClass}>
						{hasInvalidModelLimits(limits) && (
							<p role="alert" className="text-red-700">
								{label("invalidLimits")}
							</p>
						)}
						<p>{label("budgetNote")}</p>
					</div>
					<SettingsRow
						label={label("protocol")}
						controlClassName={settingsFieldWidth}
						control={
							<PhoneSelect<ModelProtocol | "">
								className="w-full text-right"
								aria-label={label("protocol")}
								placement="bottomRight"
								popupMatchSelectWidth={224}
								value={config.protocol ?? ""}
								onChange={(value) => onChange({ ...config, protocol: value || undefined })}
								options={[
									{
										value: "",
										label: `${label("automatic")} · ${protocols[modelProtocol({ ...config, protocol: undefined })]}`,
									},
									...(Object.keys(protocols) as ModelProtocol[]).map((value) => ({
										value,
										label: protocols[value],
									})),
								]}
							/>
						}
					/>
					<ModelGenerationSettings config={config} onChange={onChange} />
				</div>
			</details>
			<Modal
				open={!!entry}
				centered
				title={label("confirmTitle")}
				okText={label("confirm")}
				cancelText={t("wechatPage.character.cancel")}
				onOk={confirm}
				onCancel={() => setConfirmation(undefined)}
			>
				{entry && (
					<div className="space-y-3">
						<p className="m-0 break-words">
							{entry.capabilities.providerName} · {entry.capabilities.modelId}
						</p>
						{limitText(entry.limits)}
						<p className="m-0 text-gray-600 text-sm">{label("confirmDescription")}</p>
						{wireId && (
							<p className="m-0 text-gray-600 text-sm">{label("wireId", { id: wireId })}</p>
						)}
						{(canFillEndpoint(entry) || canAlignProtocol(entry)) && entry.connection && (
							<label className="flex items-start gap-2 text-sm">
								<input
									type="checkbox"
									checked={applyConnection}
									onChange={(event) => setApplyConnection(event.target.checked)}
								/>
								<span>
									{label(canFillEndpoint(entry) ? "includeConnection" : "includeProtocol")}
									<small className="block break-all text-gray-600">
										{entry.connection.baseUrl} · {protocols[entry.connection.protocol]}
									</small>
								</span>
							</label>
						)}
					</div>
				)}
			</Modal>
		</>
	);
};

export default ModelCatalogSettings;
