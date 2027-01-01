import type { ReactNode } from "react";
import { twJoin } from "tailwind-merge";
import SettingsHeader from "./SettingsHeader";

export { SettingsGroup, SettingsRow, settingsNoteClass } from "@/wechatComponents/Page/GroupedList";

export const settingsPageColor = "#ededed";
export const settingsStackClass = "space-y-2 py-2";
export const settingsFieldWidth = "w-[56%]";
export const settingsEditorClass = "block w-full rounded-md bg-wechatField px-3 py-2.5 text-base";

export function SettingsList({
	title,
	back,
	historyBack,
	action,
	children,
}: {
	title: string;
	back: string;
	historyBack?: boolean;
	action?: ReactNode;
	children: ReactNode;
}) {
	return (
		<>
			<SettingsHeader title={title} back={back} historyBack={historyBack} right={action} />
			<div
				className={twJoin(
					"wx-settings-list min-h-0 flex-1 overflow-y-auto bg-wechatSurface",
					settingsStackClass,
				)}
			>
				{children}
			</div>
		</>
	);
}
