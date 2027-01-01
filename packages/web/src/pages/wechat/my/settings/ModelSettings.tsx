import { ENV_API_BASE_URL } from "@/consts";
import { testApiConnection } from "@/stateV2/modelRequest";
import {
	type RoleplayModel,
	apiSettingsAtom,
	deleteApiConfig,
	modelProviderLabel,
} from "@/stateV2/roleplayModel";
import { ApiOutlined } from "@ant-design/icons";
import { Alert, Spin } from "antd";
import { useAtom } from "jotai";
import { nanoid } from "nanoid";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ProfileRow } from "../profile-edit/ProfilePage";
import ApiProfileEditor from "./ApiProfileEditor";
import ModelProviderIcon from "./ModelProviderIcon";
import { SettingsGroup, SettingsList, SettingsRow, settingsNoteClass } from "./SettingsList";

const ModelSettings = () => {
	const { t, i18n } = useTranslation();
	const [settings, update] = useAtom(apiSettingsAtom);
	const [editing, setEditing] = useState<RoleplayModel>();
	const [testing, setTesting] = useState(false);
	const [result, setResult] = useState<{ type: "success" | "error"; message: string }>();
	const defaultTitle = settings.configs.find(({ id }) => id === settings.defaultId)?.name;
	const existing = editing && settings.configs.some(({ id }) => id === editing.id);

	const add = () =>
		setEditing({ id: nanoid(), provider: "custom", name: "", model: "", baseUrl: "", apiKey: "" });
	const save = (config: RoleplayModel) => {
		update((current) => ({
			...current,
			defaultId: current.defaultId ?? config.id,
			configs: current.configs.some(({ id }) => id === config.id)
				? current.configs.map((item) => (item.id === config.id ? config : item))
				: [...current.configs, config],
		}));
		setEditing(undefined);
	};

	const testDefault = async () => {
		setTesting(true);
		setResult(undefined);
		try {
			const reply = await testApiConnection(null, AbortSignal.timeout(25000));
			setResult({
				type: "success",
				message: t("wechatPage.model.testReply", { reply: reply.slice(0, 100) }),
			});
		} catch (error) {
			const message =
				error instanceof TypeError
					? t("wechatPage.conversation.replyOffline")
					: error instanceof DOMException && error.name === "TimeoutError"
						? t("wechatPage.conversation.replyTimeout")
						: error instanceof Error
							? error.message
							: t("wechatPage.model.requestFailed");
			setResult({ type: "error", message });
		} finally {
			setTesting(false);
		}
	};

	return (
		<>
			<SettingsList
				title={t("wechatPage.model.title")}
				back="/wechat/my/settings"
				action={
					<button
						type="button"
						className="mr-4 min-h-11 justify-self-end whitespace-nowrap font-medium text-sm text-wechatBrand"
						onClick={add}
					>
						{t("wechatPage.model.addProfile")}
					</button>
				}
			>
				<SettingsGroup>
					{!settings.configs.length && (
						<SettingsRow
							label={
								<span className="text-neutral-600 text-sm">
									{t("wechatPage.model.emptyProfiles")}
								</span>
							}
						/>
					)}
					{settings.configs.map((config) => {
						const providerName =
							config.provider === "custom"
								? t("wechatPage.model.customProvider")
								: modelProviderLabel(config.provider, i18n.language);
						return (
							<ProfileRow
								key={config.id}
								flat
								onClick={() => setEditing(config)}
								icon={<ModelProviderIcon provider={config.provider} fallback={<ApiOutlined />} />}
								label={config.name}
								description={`${providerName} · ${config.model}`}
								truncateDescription
								value={
									settings.defaultId === config.id ? (
										<span className="text-neutral-600 text-xs">
											{t("wechatPage.model.globalDefault")}
										</span>
									) : undefined
								}
							/>
						);
					})}
				</SettingsGroup>
				<SettingsGroup>
					<ProfileRow
						flat
						to="/wechat/my/settings/speech"
						label={t("speech.title")}
						description={t("speech.entry")}
					/>
					<ProfileRow
						flat
						to="/wechat/my/settings/bindings"
						label={t("wechatPage.model.bindings")}
						value={defaultTitle ?? t(ENV_API_BASE_URL ? "wechatPage.model.serverDefault" : "storage.noModel")}
					/>
					<ProfileRow
						flat
						label={t("wechatPage.model.testServer")}
						description={ENV_API_BASE_URL || t("wechatPage.model.noServer")}
						disabled={testing || !ENV_API_BASE_URL}
						onClick={() => void testDefault()}
						value={testing ? <Spin size="small" /> : undefined}
					/>
					{result && (
						<div className={settingsNoteClass}>
							<Alert type={result.type} showIcon message={result.message} />
						</div>
					)}
				</SettingsGroup>
			</SettingsList>
			{editing && (
				<ApiProfileEditor
					key={editing.id}
					initial={editing}
					existing={!!existing}
					onClose={() => setEditing(undefined)}
					onSave={save}
					onDelete={() => {
						update((current) => deleteApiConfig(current, editing.id));
						setEditing(undefined);
					}}
				/>
			)}
		</>
	);
};
export default ModelSettings;
