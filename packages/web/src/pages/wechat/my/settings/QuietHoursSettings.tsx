import { Switch, TimePicker } from "antd";
import dayjs from "dayjs";
import { useAtom } from "jotai";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { agentAutomationSettingsAtom } from "../../characters/automationPreferences";
import { SettingsGroup, SettingsRow } from "./SettingsList";

export default function QuietHoursSettings() {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.agent" });
	const [settings, setSettings] = useAtom(agentAutomationSettingsAtom);
	const timeId = useId();
	const { enabled, start, end } = settings.quiet;
	return (
		<SettingsGroup footer={t(enabled && start === end ? "quietEqual" : "quietHelp")}>
			<SettingsRow
				label={t("quietHours")}
				control={
					<Switch
						aria-label={t("quietHours")}
						checked={settings.quiet.enabled}
						onChange={(enabled) =>
							setSettings((current) => ({ ...current, quiet: { ...current.quiet, enabled } }))
						}
					/>
				}
			/>
			{settings.quiet.enabled &&
				(["start", "end"] as const).map((field) => {
					const label = t(
						field === "start" ? "quietStart" : start > end ? "quietTomorrow" : "quietEnd",
					);
					const id = `${timeId}-${field}`;
					return (
						<SettingsRow
							key={field}
							label={label}
							htmlFor={id}
							control={
								<TimePicker
									id={id}
									aria-label={label}
									className="w-28"
									variant="filled"
									format="HH:mm"
									value={dayjs(`2000-01-01T${settings.quiet[field]}`)}
									allowClear={false}
									showNow={false}
									onChange={(time) => {
										if (!time) return;
										setSettings((current) => ({
											...current,
											quiet: { ...current.quiet, [field]: time.format("HH:mm") },
										}));
									}}
								/>
							}
						/>
					);
				})}
		</SettingsGroup>
	);
}
