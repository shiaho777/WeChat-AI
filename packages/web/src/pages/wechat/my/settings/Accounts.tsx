import { switchAccount } from "@/services/accountSwitch";
import { activeAccount, primaryAccount } from "@/stateV2/identity";
import { allProfilesAtom } from "@/stateV2/profile";
import { showToast } from "@/wechatComponents/Toast";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ProfileRow } from "../profile-edit/ProfilePage";
import { SettingsGroup, SettingsList } from "./SettingsList";

export function useSwitchAccount() {
	const { t } = useTranslation();
	const [pending, setPending] = useState(false);
	return {
		pending,
		enter: async (id: string, roomId?: string) => {
			if (pending || id === activeAccount) return;
			setPending(true);
			try {
				await switchAccount(id, roomId);
			} catch {
				setPending(false);
				showToast({ type: "error", content: t("base.storageWriteError") });
			}
		},
	};
}

export default function Accounts() {
	const { t } = useTranslation();
	const profiles = useAtomValue(allProfilesAtom);
	const { enter, pending } = useSwitchAccount();
	return (
		<SettingsList title={t("wechatPage.life.switch")} back="/wechat/my/settings">
			<SettingsGroup>
				{profiles.map((profile) => (
					<ProfileRow
						flat
						key={profile.id}
						label={profile.nickname}
						description={
							profile.id === primaryAccount ? t("wechatPage.life.original") : profile.wechat
						}
						icon={<UserAvatar id={profile.id} className="size-8 rounded" />}
						value={profile.id === activeAccount ? t("wechatPage.life.current") : undefined}
						disabled={pending || profile.id === activeAccount}
						onClick={() => void enter(profile.id)}
					/>
				))}
			</SettingsGroup>
		</SettingsList>
	);
}
