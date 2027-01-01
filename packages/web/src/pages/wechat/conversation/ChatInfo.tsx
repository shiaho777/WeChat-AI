import { AppLink } from "@/router/navigation";
import {
	callLogPath,
	contactMemoryPath,
	conversationHistoryPath,
	conversationPath,
	friendPath,
	groupPath,
	togetherPath,
} from "@/router/paths";
import { profileAtom } from "@/stateV2/profile";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { PlusOutlined } from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useParams } from "react-router-dom";
import { ProfileRow } from "../my/profile-edit/ProfilePage";
import { SettingsGroup, SettingsList } from "../my/settings/SettingsList";
import CompanionSettings from "./CompanionSettings";
import ChatHistoryLinks from "./ChatHistoryLinks";
import RoleplaySettings, { DirectPreferences } from "./RoleplaySettings";

export default function ChatInfo() {
	const { id = "" } = useParams();
	const profile = useAtomValue(profileAtom(id));
	const { t } = useTranslation();
	const [editing, edit] = useState(false);
	if (!profile) return <Navigate replace to="/wechat" />;
	const history = conversationHistoryPath(id);
	return (
		<>
			<SettingsList title={t("socialUI.info")} back={conversationPath(id)}>
				<SettingsGroup>
					<div className="wx-member-grid">
						<AppLink to={friendPath(id)}>
							<UserAvatar id={id} size="middle" />
							<span>{profile.remark || profile.nickname}</span>
						</AppLink>
						<AppLink
							to={`${groupPath}?${new URLSearchParams({ new: "1", with: id })}`}
							aria-label={t("wechatPage.inbox.startGroup")}
						>
							<span className="wx-member-plus">
								<PlusOutlined />
							</span>
							<span>{t("wechatPage.inbox.startGroup")}</span>
						</AppLink>
					</div>
				</SettingsGroup>
				<ChatHistoryLinks history={history} />
 <CompanionSettings key={id} id={id} name={profile.remark||profile.nickname}/>
				<SettingsGroup>
					<DirectPreferences id={id} />
				</SettingsGroup>
				<SettingsGroup>
					<ProfileRow
						label={t("wechatPage.conversation.roleplaySettings")}
						onClick={() => edit(true)}
					/>
					<ProfileRow label={t("wechatPage.contactMemory.title")} to={contactMemoryPath(id)} />
					<ProfileRow label={t("together.title")} to={togetherPath(id)} />
					<ProfileRow label={t("notifications.log")} to={callLogPath(id)} />
				</SettingsGroup>
			</SettingsList>
			{editing && <RoleplaySettings id={id} close={() => edit(false)} />}
		</>
	);
}
