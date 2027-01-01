import { ENV_API_BASE_URL } from "@/consts";
import { hasInvalidModelLimits, supportsTextChat } from "@/stateV2/modelBudget";
import { isDirectoryEndpoint } from "@/stateV2/modelCatalog";
import { canSetReasoning, generationOptions } from "@/stateV2/modelGeneration";
import {
	listApiModels,
	modelEndpoint,
	modelProtocol,
	relayedTemplate,
	testApiConnection,
} from "@/stateV2/modelRequest";
import {
	type ModelProvider,
	type RoleplayModel,
	getModelProvider,
	getModelProviderTemplate,
	modelProviderLabel,
	zcodeProviderTemplates,
} from "@/stateV2/roleplayModel";
import PhoneSelect from "@/wechatComponents/PhoneSelect";
import { Alert, Button, Drawer, Input, Modal, Select, Spin } from "antd";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ProfileRow } from "../profile-edit/ProfilePage";
import ModelCatalogSettings from "./ModelCatalogSettings";
import ModelProviderIcon from "./ModelProviderIcon";
import {
	SettingsGroup,
	SettingsRow,
	settingsFieldWidth,
	settingsNoteClass,
	settingsPageColor,
	settingsStackClass,
} from "./SettingsList";

type Result = { type: "success" | "error"; message: string };
type ProviderOption = { value: ModelProvider; label: string };

const availableProviders: ModelProvider[] = [
	"custom",
	...zcodeProviderTemplates
		.filter(({ official }) => !official)
		.map(({ id }) => `zcode:${id}` as const),
];

const ApiProfileEditor = ({
	quick = false,
	initial,
	existing,
	onClose,
	onSave,
	onDelete,
}: {
	quick?: boolean;
	initial: RoleplayModel;
	existing: boolean;
	onClose: () => void;
	onSave: (config: RoleplayModel) => void;
	onDelete: () => void;
}) => {
	const { t, i18n } = useTranslation();
	const title = t(existing ? "wechatPage.model.editProfile" : "wechatPage.model.addProfile");
	const inputId = useId();
	const [draft, setDraft] = useState(initial);
	const [models, setModels] = useState<string[]>([]);
	const [result, setResult] = useState<Result>();
	const [busy, setBusy] = useState<"list" | "test">();
	const [confirming, setConfirming] = useState(false);
	const active = useRef<AbortController>();
	const feedback = useRef<HTMLDivElement>(null);
	const normalized = {
		...draft,
		name: draft.name.trim() || draft.model.trim().slice(0, 80),
		baseUrl: draft.baseUrl.trim(),
		model: draft.model.trim(),
		apiKey: draft.apiKey.trim(),
	};
	const provider = getModelProvider(draft.provider);
	const providerName = (id: ModelProvider) =>
		id === "custom" ? t("wechatPage.model.customProvider") : modelProviderLabel(id, i18n.language);
	const providerOptions: ProviderOption[] = availableProviders.map((value) => ({
		value,
		label: providerName(value),
	}));
	if (initial.provider !== "custom" && !getModelProviderTemplate(initial.provider)) {
		providerOptions.push({ value: initial.provider, label: providerName(initial.provider) });
	}
	const modelOptions = [...new Set([...models, ...(provider.modelIds ?? [])])];
	const modelPickerLabel = t(
		models.length ? "wechatPage.model.chooseModel" : "wechatPage.model.templateModels",
	);
	const protocol = modelProtocol(normalized);
	const generation = normalized.generation;
	const tempMax = generationOptions(normalized, protocol).temperatureMax;
	const invalidGeneration =
		(generation?.reasoning && !canSetReasoning(normalized, protocol, generation.reasoning)) ||
		(generation?.temperature !== undefined &&
			(!Number.isFinite(generation.temperature) ||
				generation.temperature < 0 ||
				generation.temperature > (tempMax ?? -1)));
	const canConnect =
		!!modelEndpoint(normalized, "models") && (draft.provider === "custom" || !!normalized.apiKey);
	const canTest =
		canConnect &&
		!!normalized.model &&
		!hasInvalidModelLimits(normalized.limits) &&
		supportsTextChat(normalized.capabilities) &&
		!invalidGeneration;
	const canSave = canTest && !!normalized.name;

	useEffect(
		() => () => {
			const controller = active.current;
			active.current = undefined;
			controller?.abort();
		},
		[],
	);

	useEffect(() => {
		if (result) feedback.current?.scrollIntoView({ block: "nearest" });
	}, [result]);

	const update = (value: RoleplayModel, resetModels = false) => {
		active.current?.abort();
		active.current = undefined;
		setBusy(undefined);
		setResult(undefined);
		if (resetModels) setModels([]);
		setDraft(value);
	};

	const changeProvider = (provider: ModelProvider) => {
		if (provider === draft.provider) return;
		update(
			{
				id: draft.id,
				name: draft.name,
				provider,
				baseUrl: "",
				apiKey: "",
				model: "",
			},
			true,
		);
	};

	const renderProvider = ({ value, label }: ProviderOption, wrap = false) => (
		<span className="inline-flex min-w-0 max-w-full items-center gap-2 align-middle">
			<ModelProviderIcon provider={value} />
			<span className={wrap ? "whitespace-normal leading-snug" : "truncate"}>{label}</span>
		</span>
	);

	const changeModel = (model: string) => {
		const same = draft.model.trim() === model.trim();
		update(
			same
				? { ...draft, model }
				: {
						...draft,
						model,
						limits: undefined,
						catalogLimits: undefined,
						capabilities: undefined,
						generation: undefined,
					},
		);
	};
	const changeAddress = (baseUrl: string) => {
		const before = draft.baseUrl.trim() || provider.baseUrl;
		const after = baseUrl.trim() || provider.baseUrl;
		const same = before === after || isDirectoryEndpoint(before, after);
		update(
			same || !draft.capabilities
				? { ...draft, baseUrl }
				: {
						...draft,
						baseUrl,
						limits: undefined,
						catalogLimits: undefined,
						capabilities: undefined,
						generation: undefined,
					},
			true,
		);
	};

	const run = async (operation: "list" | "test") => {
		if (active.current) return;
		const controller = new AbortController();
		active.current = controller;
		setBusy(operation);
		setResult(undefined);
		const timer = window.setTimeout(() => controller.abort(), 25000);
		try {
			if (operation === "list") {
				const fetched = await listApiModels(normalized, controller.signal);
				if (active.current !== controller) return;
				setModels(fetched);
				setResult({
					type: fetched.length ? "success" : "error",
					message: fetched.length
						? t("wechatPage.model.modelCount", { count: fetched.length })
						: t("wechatPage.model.noModels"),
				});
			} else {
				const reply = await testApiConnection(normalized, controller.signal);
				if (active.current !== controller) return;
				setResult({
					type: "success",
					message: t("wechatPage.model.testReply", { reply: reply.slice(0, 100) }),
				});
			}
		} catch (error) {
			if (active.current !== controller) return;
			if (operation === "list") setModels([]);
			const message = controller.signal.aborted
				? t("wechatPage.conversation.replyTimeout")
				: error instanceof TypeError
					? t("wechatPage.model.network")
					: error instanceof Error
						? error.message
						: t("wechatPage.model.requestFailed");
			setResult({ type: "error", message });
		} finally {
			window.clearTimeout(timer);
			if (active.current === controller) {
				active.current = undefined;
				setBusy(undefined);
			}
		}
	};

	const save = () => {
		if (canSave && !active.current) onSave(normalized);
	};

	return (
		<>
			<Drawer
				title={title}
				aria-label={title}
				placement="bottom"
				height="min(690px, 94dvh)"
				getContainer={false}
				rootStyle={{ position: "absolute" }}
				open
				onClose={onClose}
				styles={{
					body: { padding: 0, background: settingsPageColor },
					footer: { padding: "10px 16px", background: "#f7f7f7" },
					header: { minHeight: 52, padding: "0 16px", background: settingsPageColor },
				}}
				footer={
					<div className="flex flex-wrap justify-end gap-3">
						{quick && (
							<Button
								loading={busy === "test"}
								disabled={!canTest || !!busy}
								onClick={() => void run("test")}
							>
								{t("wechatPage.model.test")}
							</Button>
						)}
						{existing && (
							<Button danger onClick={() => setConfirming(true)}>
								{t("base.delete")}
							</Button>
						)}
						<Button type="primary" disabled={!canSave || !!busy} onClick={save}>
							{t("base.save")}
						</Button>
					</div>
				}
			>
				<form
					className={settingsStackClass}
					onSubmit={(event) => {
						event.preventDefault();
						save();
					}}
				>
					<SettingsGroup
						footer={provider.baseUrl && <p>{t("wechatPage.model.officialEndpoint")}</p>}
					>
						<SettingsRow
							label={t("wechatPage.model.profileName")}
							htmlFor={`${inputId}-name`}
							controlClassName={settingsFieldWidth}
							control={
								<Input
									id={`${inputId}-name`}
									variant="filled"
									className="w-full text-right"
									maxLength={80}
									placeholder={draft.model || t("start.optional")}
									value={draft.name}
									onChange={(event) => update({ ...draft, name: event.target.value })}
								/>
							}
						/>
						<SettingsRow
							label={t("wechatPage.model.provider")}
							htmlFor={`${inputId}-provider`}
							controlClassName={settingsFieldWidth}
							control={
								<Select<ModelProvider, ProviderOption>
									id={`${inputId}-provider`}
									variant="filled"
									popupClassName="phone-select-popup"
									className="w-full text-right"
									value={draft.provider}
									options={providerOptions}
									showSearch
									optionFilterProp="label"
									virtual={false}
									listHeight={288}
									optionRender={({ data }) => renderProvider(data as ProviderOption, true)}
									labelRender={() =>
										renderProvider({ value: draft.provider, label: providerName(draft.provider) })
									}
									onChange={changeProvider}
								/>
							}
						/>
						<SettingsRow
							label={t("wechatPage.model.address")}
							htmlFor={`${inputId}-address`}
							controlClassName={settingsFieldWidth}
							control={
								<Input
									id={`${inputId}-address`}
									variant="filled"
									className="w-full text-right"
									type="url"
									inputMode="url"
									autoComplete="off"
									maxLength={2048}
									value={draft.baseUrl}
									placeholder={provider.baseUrl || "https://api.example.com/v1"}
									onChange={(event) => changeAddress(event.target.value)}
								/>
							}
						/>
						<SettingsRow
							label={t("wechatPage.model.key")}
							htmlFor={`${inputId}-key`}
							controlClassName={settingsFieldWidth}
							control={
								<Input.Password
									id={`${inputId}-key`}
									variant="filled"
									className="w-full [&_input]:text-right"
									autoComplete="new-password"
									maxLength={4096}
									value={draft.apiKey}
									onChange={(event) => update({ ...draft, apiKey: event.target.value }, true)}
								/>
							}
						/>
					</SettingsGroup>

					<SettingsGroup>
						<SettingsRow
							label={t("wechatPage.modelCatalog.modelId")}
							htmlFor={`${inputId}-model`}
							controlClassName={settingsFieldWidth}
							control={
								<Input
									id={`${inputId}-model`}
									variant="filled"
									className="w-full text-right"
									maxLength={200}
									value={draft.model}
									onChange={(event) => changeModel(event.target.value)}
								/>
							}
						/>
						{!!modelOptions.length && (
							<SettingsRow
								label={modelPickerLabel}
								controlClassName={settingsFieldWidth}
								control={
									<PhoneSelect
										className="w-full text-right"
										aria-label={modelPickerLabel}
										showSearch
										value={modelOptions.includes(draft.model) ? draft.model : ""}
										onChange={changeModel}
										options={[
											{ value: "", label: modelPickerLabel },
											...modelOptions.map((value) => ({ value, label: value })),
										]}
									/>
								}
							/>
						)}
						<ProfileRow
							flat
							label={t("wechatPage.model.fetchModels")}
							disabled={!canConnect || !!busy}
							onClick={() => void run("list")}
							value={busy === "list" ? <Spin size="small" /> : undefined}
						/>
					</SettingsGroup>

					{!quick && (
						<ModelCatalogSettings
							config={draft}
							onChange={(value) =>
								update(value, value.baseUrl !== draft.baseUrl || value.protocol !== draft.protocol)
							}
						/>
					)}

					<SettingsGroup
						footer={
							<p>
								{t(
									relayedTemplate(normalized)
										? "wechatPage.model.relayHelp"
										: "wechatPage.model.browserHelp",
									{ server: ENV_API_BASE_URL },
								)}
								<span className="mt-1 block break-all">
									{modelEndpoint(normalized, "chat")?.origin}
								</span>
								<span className="mt-1 block">{t("storage.context")}</span>
							</p>
						}
					>
						{!quick && (
							<ProfileRow
								flat
								label={t("wechatPage.model.test")}
								disabled={!canTest || !!busy}
								onClick={() => void run("test")}
								value={busy === "test" ? <Spin size="small" /> : undefined}
							/>
						)}
						{result && (
							<div ref={feedback} className={settingsNoteClass}>
								<Alert type={result.type} showIcon message={result.message} />
							</div>
						)}
					</SettingsGroup>
				</form>
			</Drawer>
			{existing && (
				<Modal
					open={confirming}
					centered
					title={t("wechatPage.model.deleteProfile")}
					okText={t("base.delete")}
					okButtonProps={{ danger: true }}
					cancelText={t("wechatPage.character.cancel")}
					onCancel={() => setConfirming(false)}
					onOk={onDelete}
				>
					<p>{t("wechatPage.model.deleteDetails", { name: initial.name })}</p>
				</Modal>
			)}
		</>
	);
};
export default ApiProfileEditor;
