export { default as PickerSearch } from "@/wechatComponents/Page/SearchField";
export { normalizeSearch as normalizeGroupSearch } from "@/services/search";
import type { IStateProfile } from "@/stateV2/profile";
import GroupAvatar from "@/wechatComponents/User/GroupAvatar";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { RightOutlined } from "@ant-design/icons";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { groupProfileName } from "./groupContext";
import type { GroupRoom } from "./groupState";

export const pickerActionClass =
	"min-h-9 rounded-md bg-wechatBrand px-3 font-medium text-sm text-white disabled:bg-[#dedede] disabled:text-[#757575]";

export function GroupPickerRow({
	room,
	count,
	arrow = false,
	children,
}: {
	room: GroupRoom;
	count: number;
	arrow?: boolean;
	children?: ReactNode;
}) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.group" });

	return (
		<span className="flex min-h-[58px] w-full items-center gap-3 px-4 text-left">
			<GroupAvatar memberIds={room.memberIds} />
			<span className="flex min-h-[58px] min-w-0 flex-1 flex-col justify-center gap-0.5 border-[#e8e8e8] border-b py-2">
				<span className="flex min-w-0 items-center gap-2">
					<span className="min-w-0 flex-1 truncate text-base text-neutral-900">{room.name}</span>
					<span className="shrink-0 text-neutral-500 text-xs">{t("pickerCount", { count })}</span>
					{arrow && <RightOutlined className="text-neutral-500 text-xs" aria-hidden="true" />}
				</span>
				{children && <span className="truncate text-neutral-500 text-sm">{children}</span>}
			</span>
		</span>
	);
}

export function PickerCheckbox({
	label,
	checked,
	disabled,
	onChange,
}: {
	label: string;
	checked: boolean;
	disabled?: boolean;
	onChange: (value: boolean) => void;
}) {
	return (
		<span className="relative grid size-6 shrink-0 place-items-center">
			<input
				type="checkbox"
				aria-label={label}
				checked={checked}
				disabled={disabled}
				onChange={(event) => onChange(event.target.checked)}
				className="size-[22px] cursor-pointer appearance-none !rounded-full border border-[#aaa] bg-white checked:border-wechatBrand checked:bg-wechatBrand focus-visible:outline-wechatBrand disabled:cursor-default disabled:opacity-55"
			/>
		</span>
	);
}

export function MemberPickerRow({
	profile,
	checked,
	disabled,
	onChange,
}: {
	profile: IStateProfile;
	checked: boolean;
	disabled?: boolean;
	onChange: (value: boolean) => void;
}) {
	const name = groupProfileName(profile);
	return (
		<label
			className={`flex min-h-14 items-center gap-3 px-4 ${disabled ? "cursor-default" : "cursor-pointer hover:bg-black/[.025]"}`}
		>
			<PickerCheckbox label={name} checked={checked} disabled={disabled} onChange={onChange} />
			<UserAvatar
				id={profile.id}
				className="size-9 shrink-0 rounded-md bg-neutral-200 text-neutral-700"
			/>
			<span className="flex min-h-14 min-w-0 flex-1 items-center border-[#e8e8e8] border-b pr-1">
				<span className="truncate text-base text-neutral-900">{name}</span>
			</span>
		</label>
	);
}
