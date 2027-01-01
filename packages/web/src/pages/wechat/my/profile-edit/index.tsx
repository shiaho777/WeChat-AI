import { canBeDetected } from "@/components/NodeDetected";
import { useMemoScrollPos } from "@/components/useMemoScrollPos";
import { EMetaDataType } from "@/stateV2/detectedNode";
import { myProfileAtom } from "@/stateV2/profile";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { QrcodeOutlined } from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import SettingsHeader from "../settings/SettingsHeader";
import CopyHandle from "./CopyHandle";
import { ProfileRow, profilePath } from "./ProfilePage";
import { regionName } from "./ProfileRegion";
import { profileRingtone } from "./ProfileRingtone";

export default function ProfileEdit() {
	const profile = useAtomValue(myProfileAtom);
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.my.profile" });
	const { scrollRef } = useMemoScrollPos("myProfileDetails");
	if (!profile) return null;
	const addressCount = profile.addresses?.length ?? 0;
	const mobile = profile.mobileNumber?.replace(/\D/g, "") ?? "";
	return (
		<canBeDetected.div
			className="flex min-h-0 flex-1 flex-col"
			metaData={{
				treeItemDisplayName: (data) => `个人信息编辑（${data.nickname}）`,
				type: EMetaDataType.MyProfile,
			}}
		>
			<SettingsHeader title={t("title")} back="/wechat/my" />
			<div
				ref={scrollRef}
				className="wx-personal min-h-0 flex-1 overflow-y-auto overscroll-y-contain"
			>
				<div className="bg-white">
					<ProfileRow
						flat
						to={`${profilePath}/avatar`}
						label={t("photo")}
						value={<UserAvatar id={profile.id} size="large" className="size-16 rounded-[15px]" />}
					/>
					<ProfileRow flat to={`${profilePath}/name`} label={t("name")} value={profile.nickname} />
				</div>
				<div className="bg-white">
					<ProfileRow
						flat
						to={`${profilePath}/gender`}
						label={t("gender")}
						value={t(profile.gender && !profile.hideGender ? profile.gender : "genderHidden")}
					/>
					<ProfileRow
						flat
						to={`${profilePath}/region`}
						label={t("region")}
						value={profile.areaCountry ? regionName(profile.areaCountry) : profile.area}
					/>
					<ProfileRow
						flat
						to={`${profilePath}/phone`}
						label={t("phone")}
						value={
							mobile
								? `${mobile.length > 8 ? mobile.slice(0, 3) : ""}••••${mobile.slice(-2)}`
								: undefined
						}
					/>
					<div className="wx-handle-row">
						<ProfileRow flat to={`${profilePath}/wechat`} label={t("wid")} value={profile.wechat} />
						<CopyHandle value={profile.wechat} />
					</div>
					<ProfileRow
						flat
						to={`${profilePath}/qr`}
						label={t("qr")}
						value={
							<span className="grid size-[18px] place-items-center text-[18px]" aria-hidden="true">
								<QrcodeOutlined />
							</span>
						}
					/>
					<ProfileRow
						flat
						to={`${profilePath}/tickle`}
						label={t("tickle")}
						value={profile.tickleText}
					/>
					<ProfileRow
						flat
						to={`${profilePath}/signature`}
						label={t("signatureRow")}
						wrapValue
						value={profile.signature}
					/>
				</div>
				<div className="bg-white">
					<ProfileRow
						flat
						to={`${profilePath}/ringtone`}
						label={t("icr")}
						value={t(`tones.${profileRingtone(profile.ringtone)}`)}
					/>
				</div>
				<div className="bg-white">
					<ProfileRow
						flat
						to={`${profilePath}/address`}
						label={t("address")}
						value={addressCount ? t("addressCount", { count: addressCount }) : undefined}
					/>
				</div>
			</div>
		</canBeDetected.div>
	);
}
