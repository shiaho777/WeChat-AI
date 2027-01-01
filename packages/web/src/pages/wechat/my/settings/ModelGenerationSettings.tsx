import { replyTokenLimit } from "@/stateV2/modelBudget";
import { canSetReasoning, canSetTemperature, generationOptions } from "@/stateV2/modelGeneration";
import { modelProtocol } from "@/stateV2/modelRequest";
import type { ReasoningSetting, RoleplayModel } from "@/stateV2/roleplayModel";
import PhoneSelect from "@/wechatComponents/PhoneSelect";
import { InputNumber } from "antd";
import { useTranslation } from "react-i18next";
import { SettingsRow, settingsFieldWidth, settingsNoteClass } from "./SettingsList";

const ModelGenerationSettings = ({
	config,
	onChange,
}: {
	config: RoleplayModel;
	onChange: (config: RoleplayModel) => void;
}) => {
	const { t } = useTranslation();
	const label = (key: string) => t(`wechatPage.modelCatalog.${key}`);
	const protocol = modelProtocol(config);
	const options = generationOptions(config, protocol);
	const reasoning = config.generation?.reasoning;
	const picked =
		reasoning?.kind === "effort"
			? `effort:${reasoning.value}`
			: reasoning?.kind === "budget"
				? "budget"
				: reasoning?.kind === "toggle"
					? reasoning.value
						? "enabled"
						: "disabled"
					: "";
	const updateReasoning = (setting?: ReasoningSetting) => {
		const next = { ...config, generation: { ...config.generation, reasoning: setting } };
		if (!canSetTemperature(next, protocol)) next.generation.temperature = undefined;
		onChange(next);
	};
	const choose = (value: string) => {
		if (value === "budget" && options.budget)
			updateReasoning({ kind: "budget", value: options.budget.min });
		else if (value === "enabled" || value === "disabled")
			updateReasoning({ kind: "toggle", value: value === "enabled" });
		else if (value.startsWith("effort:"))
			updateReasoning({ kind: "effort", value: value.slice(7) });
		else updateReasoning(undefined);
	};
	const maxBudget =
		protocol === "anthropic"
			? Math.min(
					options.budget?.max ?? Number.POSITIVE_INFINITY,
					(replyTokenLimit(config.limits) ?? 4096) - 1,
				)
			: options.budget?.max;
	const budgetAvailable =
		!!options.budget && (maxBudget === undefined || maxBudget >= options.budget.min);
	const canEnable = canSetReasoning(config, protocol, { kind: "toggle", value: true });

	return (
		<div>
			<h3 className="bg-[#f7f7f7] px-4 py-2 text-neutral-600 text-sm">{label("generation")}</h3>
			<SettingsRow
				label={label("temperature")}
				controlClassName={settingsFieldWidth}
				control={
					<InputNumber
						aria-label={label("temperature")}
						variant="filled"
						className="[&_.ant-input-number-input]:!text-right w-full"
						min={0}
						step={0.1}
						max={options.temperatureMax ?? 2}
						value={config.generation?.temperature ?? null}
						disabled={!canSetTemperature(config, protocol)}
						placeholder={label("providerDefault")}
						onChange={(value) =>
							onChange({
								...config,
								generation: { ...config.generation, temperature: value ?? undefined },
							})
						}
					/>
				}
			/>
			{!canSetTemperature(config, protocol) && (
				<p className={settingsNoteClass}>{label("temperatureDisabled")}</p>
			)}
			{(options.efforts.length > 0 || options.toggle || options.budget || reasoning) && (
				<SettingsRow
					label={label("reasoningMode")}
					controlClassName={settingsFieldWidth}
					control={
						<PhoneSelect
							className="w-full text-right"
							aria-label={label("reasoningMode")}
							value={picked}
							onChange={choose}
							options={[
								{ value: "", label: label("providerDefault") },
								...options.efforts.map((effort) => ({ value: `effort:${effort}`, label: effort })),
								...(options.toggle
									? [
											{ value: "enabled", label: label("thinkingEnabled"), disabled: !canEnable },
											{ value: "disabled", label: label("thinkingDisabled") },
										]
									: []),
								...(options.budget
									? [
											{
												value: "budget",
												label: label("thinkingBudget"),
												disabled: !budgetAvailable,
											},
										]
									: []),
							]}
						/>
					}
				/>
			)}
			{reasoning?.kind === "budget" && options.budget && (
				<SettingsRow
					label={label("thinkingBudget")}
					controlClassName={settingsFieldWidth}
					control={
						<InputNumber
							aria-label={label("thinkingBudget")}
							variant="filled"
							className="[&_.ant-input-number-input]:!text-right w-full"
							min={options.budget.min}
							max={maxBudget}
							value={reasoning.value}
							precision={0}
							onChange={(value) => {
								if (value !== null) updateReasoning({ kind: "budget", value });
							}}
						/>
					}
				/>
			)}
			{reasoning && !canSetReasoning(config, protocol, reasoning) && (
				<p role="alert" className={`${settingsNoteClass} text-red-700`}>
					{label("invalidReasoning")}
				</p>
			)}
			{config.capabilities?.reasoning === true &&
				!options.efforts.length &&
				!options.toggle &&
				!options.budget && <p className={settingsNoteClass}>{label("reasoningManaged")}</p>}
		</div>
	);
};

export default ModelGenerationSettings;
