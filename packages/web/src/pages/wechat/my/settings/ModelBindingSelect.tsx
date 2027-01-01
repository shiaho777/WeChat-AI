import type { RoleplayModel } from "@/stateV2/roleplayModel";
import PhoneSelect from "@/wechatComponents/PhoneSelect";
import type { ReactNode } from "react";
import { SettingsRow, settingsFieldWidth } from "./SettingsList";

const ModelBindingSelect = ({
	label,
	icon,
	inList,
	fallback,
	configs,
	value,
	onChange,
}: {
	label: string;
	icon?: ReactNode;
	inList?: boolean;
	fallback: string;
	configs: RoleplayModel[];
	value?: string | null;
	onChange: (id: string) => void;
}) => {
	const select = (
		<PhoneSelect
			className="w-full"
			aria-label={label}
			placement={inList ? "bottomRight" : undefined}
			popupMatchSelectWidth={inList ? 224 : undefined}
			showSearch
			value={configs.some(({ id }) => id === value) ? value ?? "" : ""}
			onChange={onChange}
			options={[
				{ value: "", label: fallback },
				...configs.map((config) => ({
					value: config.id,
					label: `${config.name} · ${config.model}`,
				})),
			]}
		/>
	);
	return inList ? (
		<SettingsRow label={label} icon={icon} controlClassName={settingsFieldWidth} control={select} />
	) : (
		<label className="block min-w-0 space-y-1">
			<span className="block truncate">{label}</span>
			{select}
		</label>
	);
};

export default ModelBindingSelect;
