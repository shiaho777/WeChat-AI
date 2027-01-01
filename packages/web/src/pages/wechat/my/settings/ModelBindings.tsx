import { MYSELF_ID } from "@/faker/wechat/user";
import { allProfilesAtom } from "@/stateV2/profile";
import { apiSettingsAtom, bindCharacterModel, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { useAtom, useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import { ProfileRow } from "../profile-edit/ProfilePage";
import ModelBindingSelect from "./ModelBindingSelect";
import { SettingsGroup, SettingsList } from "./SettingsList";

const ModelBindings = () => {
	const { t } = useTranslation();
	const [settings, update] = useAtom(apiSettingsAtom);
	const profiles = useAtomValue(allProfilesAtom);
	const server = t("wechatPage.model.serverDefault");
	const global = resolveRoleplayModel(settings)?.name ?? server;

	return (
		<SettingsList title={t("wechatPage.model.bindings")} back="/wechat/my/settings">
			<SettingsGroup>
				<ModelBindingSelect
					inList
					label={t("wechatPage.model.globalDefault")}
					fallback={server}
					configs={settings.configs}
					value={settings.defaultId}
					onChange={(id) =>
						update((current) => ({
							...current,
							defaultId: current.configs.some((config) => config.id === id) ? id : null,
						}))
					}
				/>
			</SettingsGroup>
			{profiles.some(({ id }) => id !== MYSELF_ID) && (
				<SettingsGroup title={t("wechatPage.model.characterBindings")}>
					{profiles
						.filter(({ id }) => id !== MYSELF_ID)
						.map((profile) => (
							<ModelBindingSelect
								key={profile.id}
								inList
								label={profile.remark || profile.nickname}
								icon={<UserAvatar id={profile.id} size="small" className="size-8" />}
								fallback={t("wechatPage.model.inheritGlobal", { name: global })}
								configs={settings.configs}
								value={settings.characterBindings[profile.id]}
								onChange={(id) => update((current) => bindCharacterModel(current, profile.id, id))}
							/>
						))}
				</SettingsGroup>
			)}
			<SettingsGroup>
				<ProfileRow flat to="/wechat/my/settings/model" label={t("wechatPage.model.title")} />
			</SettingsGroup>
		</SettingsList>
	);
};

export default ModelBindings;
