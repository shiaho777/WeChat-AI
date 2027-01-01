import { ENV_API_BASE_URL } from "@/consts";
import { ALL_LANGUAGES, changeAppLanguage, getCurrentLanguage } from "@/i18n";
import { useAppSearchParams } from "@/router/navigation";
import { normalizeSearch, searchMatches } from "@/services/search";
import { contactMemoryDirectoryPath } from "@/stateV2/contactMemory";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import BackupOptions from "@/wechatComponents/Page/BackupOptions";
import SearchField from "@/wechatComponents/Page/SearchField";
import PhoneSelect from "@/wechatComponents/PhoneSelect";
import {
	ApiOutlined,
	BellOutlined,
	BookOutlined,
	ClockCircleOutlined,
	CloseCircleFilled,
	EnvironmentOutlined,
	FormOutlined,
	GlobalOutlined,
	HistoryOutlined,
	IdcardOutlined,
	LinkOutlined,
	QrcodeOutlined,
	ReadOutlined,
	SoundOutlined,
	SwapOutlined,
	UserOutlined,
} from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import { ProfileRow, profilePath } from "../profile-edit/ProfilePage";
import { settingsHistoryBackState } from "./SettingsHeader";
import { SettingsGroup, SettingsList, SettingsRow } from "./SettingsList";

const Settings = () => {
	const { t } = useTranslation();
	const model = resolveRoleplayModel(useAtomValue(apiSettingsAtom));
	const [params, setParams] = useAppSearchParams();
	const query = params.get("q") ?? "";
	const search = (value: string) => {
		const next = new URLSearchParams(params);
		if (value) next.set("q", value);
		else next.delete("q");
		setParams(next, { replace: true, preventScrollReset: true });
	};
	const term = normalizeSearch(query);
	const match = (...values: (string | undefined)[]) => searchMatches(term, ...values);
	const api =
		model?.name ?? t(ENV_API_BASE_URL ? "wechatPage.model.serverDefault" : "storage.noModel");
	const base = "/wechat/my/settings";
	const groups = [
		[
			{
				to: `${base}/notifications`,
				title: t("notifications.title"),
				icon: BellOutlined,
				color: "#ee645e",
			},
			{
				to: `${base}/worlds`,
				title: t("world.title"),
				icon: GlobalOutlined,
				color: "#3385ed",
				hint: t("world.intro"),
			},
			{
				to: `${base}/agents`,
				title: t("wechatPage.agent.automation"),
				icon: ClockCircleOutlined,
				color: "#19b17a",
				hint: [t("wechatPage.agent.quietHours"), t("offlineLife.title")].join(" · "),
			},
			{
				to: contactMemoryDirectoryPath,
				title: t("wechatPage.contactMemory.title"),
				icon: ReadOutlined,
				color: "#9b71da",
			},
		],
		[
			{
				to: `${base}/model`,
				title: t("wechatPage.model.title"),
				hint: t("wechatPage.model.name"),
				icon: ApiOutlined,
				color: "#3684e5",
				value: api,
			},
			{
				to: `${base}/bindings`,
				title: t("wechatPage.model.bindings"),
				icon: LinkOutlined,
				color: "#7385ab",
			},
			{
				to: `${base}/speech`,
				title: t("speech.title"),
				icon: SoundOutlined,
				color: "#ea9e32",
				hint: t("speech.entry"),
			},
		],
		[
			{
				to: `${base}/accounts`,
				title: t("wechatPage.life.switch"),
				icon: SwapOutlined,
				color: "#20b376",
			},
		],
		...(term
			? [
					[
						{
							to: profilePath,
							hint: [
								t("wechatPage.my.profile.wid"),
								t("wechatPage.my.profile.signatureRow"),
								t("wechatPage.my.profile.name"),
							].join(" · "),
							title: t("wechatPage.my.profile.title"),
							icon: UserOutlined,
							color: "#20b376",
						},
						{
							to: `${profilePath}/qr`,
							title: t("wechatPage.my.profile.qr"),
							icon: QrcodeOutlined,
							color: "#576b95",
						},
						{
							to: `${profilePath}/ringtone`,
							title: t("wechatPage.my.profile.icr"),
							icon: SoundOutlined,
							color: "#20b376",
						},
						{
							to: `${profilePath}/address`,
							title: t("wechatPage.my.profile.address"),
							icon: EnvironmentOutlined,
							color: "#3385ed",
						},
						{
							to: `${profilePath}/avatar`,
							title: t("wechatPage.my.profile.photo"),
							icon: IdcardOutlined,
							color: "#9b71da",
						},
						{
							to: `${base}/agents/continuity`,
							title: t("continuity.title"),
							icon: HistoryOutlined,
							color: "#3385ed",
						},
						{
							to: `${base}/agents/memories`,
							title: t("wechatPage.agent.memories"),
							icon: BookOutlined,
							color: "#9b71da",
						},
						{
							to: `${base}/agents/drafts`,
							title: t("wechatPage.agent.drafts"),
							icon: FormOutlined,
							color: "#ea9e32",
						},
					],
				]
			: []),
	];
	const results = groups
		.map((group) =>
			group.filter((row) =>
				match(
					row.title,
					"hint" in row ? row.hint : undefined,
					"value" in row ? row.value : undefined,
				),
			),
		)
		.filter((group) => group.length);
	const language = match(t("base.lang"), ...ALL_LANGUAGES.map((item) => String(item.label)));
	const storage = match(t("storage.title"), t("base.storageExport"), t("base.storageRestore"));
	return (
		<SettingsList title={t("wechatPage.my.settings")} back="/wechat/my">
			<div
				className="wx-search-settings"
				onKeyDown={(e) => {
					if (e.key === "Escape" && query) {
						e.stopPropagation();
						search("");
					}
				}}
			>
				<SearchField
					label={t("detailUI.search")}
					value={query}
					onChange={search}
					white
					trailing={
						query && (
							<button
								type="button"
								className="grid size-9 place-items-center text-neutral-400"
								aria-label={t("chatTools.cancel")}
								onClick={() => search("")}
							>
								<CloseCircleFilled />
							</button>
						)
					}
				/>
			</div>
			{results.map((group) => (
				<SettingsGroup key={group[0].to}>
					{group.map((row) => (
						<ProfileRow
							key={row.to}
							flat
							to={row.to}
							label={row.title}
							state={settingsHistoryBackState}
							value={"value" in row ? row.value : undefined}
							description={
								term && "hint" in row && searchMatches(term, row.hint) ? row.hint : undefined
							}
							icon={
								<span className="wx-setting-icon" style={{ backgroundColor: row.color }}>
									<row.icon aria-hidden="true" />
								</span>
							}
						/>
					))}
				</SettingsGroup>
			))}
			{language && (
				<SettingsGroup>
					<SettingsRow
						label={t("base.lang")}
						control={
							<PhoneSelect
								className="w-36"
								aria-label={t("base.lang")}
								value={getCurrentLanguage()}
								onChange={(language) => void changeAppLanguage(language)}
								options={[...ALL_LANGUAGES]}
							/>
						}
					/>
				</SettingsGroup>
			)}
			{storage && (
				<SettingsGroup>
					<BackupOptions />
				</SettingsGroup>
			)}
			{!language && !storage && !results.length && (
				<p role="status" className="p-8 text-center text-neutral-500 text-sm">
					{t("detailUI.empty")}
				</p>
			)}
		</SettingsList>
	);
};
export default Settings;
