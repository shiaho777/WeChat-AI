import { AppLink } from "@/router/navigation";
import { FolderOutlined, LinkOutlined, PictureOutlined, SearchOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { ProfileRow } from "../my/profile-edit/ProfilePage";
import { SettingsGroup } from "../my/settings/SettingsList";

export default function ChatHistoryLinks({ history }: { history: string }) {
	const { t } = useTranslation();
	return (
		<SettingsGroup>
			<ProfileRow
				to={history}
				label={t("wechatPage.collections.history")}
				icon={<SearchOutlined />}
			/>
			<div className="wx-media-links">
				{(
					[
						["historyMedia", PictureOutlined],
						["historyFiles", FolderOutlined],
						["historyLinks", LinkOutlined],
					] as const
				).map(([key, Icon]) => (
					<AppLink key={key} to={`${history}?category=${key}`}>
						<Icon aria-hidden="true" />
						{t(`wechatPage.inbox.${key}`)}
					</AppLink>
				))}
			</div>
		</SettingsGroup>
	);
}
