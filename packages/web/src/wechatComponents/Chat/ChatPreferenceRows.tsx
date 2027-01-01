import { SettingsRow } from "@/wechatComponents/Page/GroupedList";
import { Switch } from "antd";
import { useTranslation } from "react-i18next";

export default function ChatPreferenceRows({
	pinned,
	muted,
	pin,
	mute,
}: {
	pinned: boolean;
	muted: boolean;
	pin: (checked: boolean) => void;
	mute: (checked: boolean) => void;
}) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.collections" });
	return (
		<>
			<SettingsRow
				label={t("pin")}
				control={<Switch aria-label={t("pin")} checked={pinned} onChange={pin} />}
			/>
			<SettingsRow
				label={t("mute")}
				control={<Switch aria-label={t("mute")} checked={muted} onChange={mute} />}
			/>
		</>
	);
}
