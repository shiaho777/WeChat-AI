import { worldNow } from "@/stateV2/world";
import PhoneSelect from "@/wechatComponents/PhoneSelect";
import { InputNumber } from "antd";
import { useAtom, useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import {
	agentAutomationRuntimeAtom,
	agentAutomationSettingsAtom,
} from "../../characters/agentAutomation";
import { agentAttemptsToday, dailyLimitFor, dailyMode } from "../../characters/dailyUsage";
import { SettingsGroup, SettingsRow } from "./SettingsList";

function Amount({
	label,
	value,
	change,
}: { label: string; value: number; change: (n: number) => void }) {
	return (
		<InputNumber
			className="w-24"
			variant="filled"
			inputMode="numeric"
			aria-label={label}
			min={1}
			max={1000000}
			precision={0}
			value={value}
			onChange={(n) => {
				if (n !== null && Number.isSafeInteger(n) && n > 0 && n <= 1000000) change(n);
			}}
		/>
	);
}
export function AutomationBudget() {
	const { t } = useTranslation(undefined, { keyPrefix: "automationBudget" });
	const [settings, set] = useAtom(agentAutomationSettingsAtom);
	const runtime = useAtomValue(agentAutomationRuntimeAtom);
	const mode = dailyMode(settings);
	const shared = mode === "shared";
	const amount = shared ? settings.dailyLimit : settings.individualLimit ?? settings.dailyLimit;
	const change = (n: number) =>
		set((s) => (shared ? { ...s, dailyLimit: n } : { ...s, individualLimit: n }));
	const count = agentAttemptsToday(runtime, worldNow());
	return (
		<SettingsGroup
			title={t("title")}
			footer={
				<>
					<p>{t(`${mode}Hint`)}</p>
					<p>{t("billing")}</p>
					{(mode === "unlimited" || (mode === "individual" && !amount)) && (
						<p className="text-amber-800">{t("warning")}</p>
					)}
				</>
			}
		>
			<SettingsRow
				label={t("mode")}
				description={shared ? t("progress", { count, limit: amount }) : t("total", { count })}
				control={
					<PhoneSelect
						className="w-36"
						aria-label={t("mode")}
						value={mode}
						options={["individual", "shared", "unlimited"].map((value) => ({
							value,
							label: t(value),
						}))}
						onChange={(dailyMode) =>
							set((s) => ({ ...s, dailyMode, individualLimit: s.individualLimit ?? s.dailyLimit }))
						}
					/>
				}
			/>
			{mode === "individual" && (
				<SettingsRow
					label={t("default")}
					control={
						<PhoneSelect
							className="w-36"
							aria-label={t("default")}
							value={amount ? "custom" : "unlimited"}
							options={["custom", "unlimited"].map((value) => ({ value, label: t(value) }))}
							onChange={(v) => change(v === "unlimited" ? 0 : settings.dailyLimit)}
						/>
					}
				/>
			)}
			{mode !== "unlimited" && amount > 0 && (
				<SettingsRow
					label={t(shared ? "sharedAmount" : "defaultAmount")}
					control={
						<Amount
							label={t(shared ? "sharedAmount" : "defaultAmount")}
							value={amount}
							change={change}
						/>
					}
				/>
			)}
		</SettingsGroup>
	);
}
export function ActorBudget({ id, name }: { id: string; name: string }) {
	const { t } = useTranslation(undefined, { keyPrefix: "automationBudget" });
	const [settings, set] = useAtom(agentAutomationSettingsAtom);
	const runtime = useAtomValue(agentAutomationRuntimeAtom);
	const mode = dailyMode(settings);
	const entry = settings.characters[id]?.dailyLimit;
	const limit = dailyLimitFor(settings, id);
	const count = agentAttemptsToday(runtime, worldNow(), id);
	const choice = entry === undefined ? "inherit" : entry === 0 ? "unlimited" : "custom";
	const change = (dailyLimit?: number) =>
		set((s) => ({
			...s,
			characters: { ...s.characters, [id]: { ...s.characters[id], dailyLimit } },
		}));
	const label = (key: string) => t(key, { name, interpolation: { escapeValue: false } });
	const progress =
		mode === "individual" && limit ? t("progress", { count, limit }) : t("used", { count });
	return (
		<>
			<SettingsRow
				label={t("actor")}
				description={mode === "individual" ? progress : `${t(mode)} · ${progress}`}
				control={
					mode === "individual" && (
						<PhoneSelect
							className="w-32"
							aria-label={label("actorLabel")}
							value={choice}
							options={["inherit", "custom", "unlimited"].map((value) => ({
								value,
								label: t(value),
							}))}
							onChange={(v) =>
								change(
									v === "inherit"
										? undefined
										: v === "unlimited"
											? 0
											: limit || settings.individualLimit || settings.dailyLimit,
								)
							}
						/>
					)
				}
			/>
			{mode === "individual" && choice === "custom" && (
				<SettingsRow
					label={t("amount")}
					control={<Amount label={label("amountLabel")} value={limit} change={change} />}
				/>
			)}
			{mode === "individual" && choice === "unlimited" && (
				<p className="px-4 pb-2 text-amber-800 text-xs">{t("warning")}</p>
			)}
		</>
	);
}
