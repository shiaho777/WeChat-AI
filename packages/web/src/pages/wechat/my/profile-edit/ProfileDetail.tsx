import { useAppNavigate as useNavigate } from "@/router/navigation";
import { updateContact } from "@/services/contacts";
import { type IStateProfile, myProfileAtom } from "@/stateV2/profile";
import { showToast } from "@/wechatComponents/Toast";
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import { Navigate, useParams } from "react-router-dom";
import ProfileAddresses from "./ProfileAddresses";
import ProfileAvatar from "./ProfileAvatar";
import { profilePath } from "./ProfilePage";
import ProfileQr from "./ProfileQr";
import ProfileRegion from "./ProfileRegion";
import ProfileRingtone from "./ProfileRingtone";
import ProfileTextEditor, { ProfileAccount, ProfileGender } from "./ProfileTextEditor";

export type ProfileSave = (patch: Partial<IStateProfile>) => void;

export default function ProfileDetail() {
	const profile = useAtomValue(myProfileAtom);
	const { section, itemId } = useParams();
	const navigate = useNavigate();
	const { t } = useTranslation();
	if (!profile) return null;
	const save: ProfileSave = (patch) => {
		void updateContact(profile.id, patch)
			.then((saved) => {
				if (!saved) throw new Error("Contact update rejected");
				navigate(profilePath, { replace: true });
			})
			.catch(() => showToast({ type: "error", content: t("base.storageWriteError") }));
	};
	if (
		itemId &&
		["avatar", "name", "tickle", "signature", "gender", "region", "more"].includes(section ?? "")
	) {
		return <Navigate to={profilePath} replace />;
	}
	switch (section) {
		case "avatar":
			return <ProfileAvatar profile={profile} save={save} />;
		case "name":
		case "tickle":
		case "signature":
			return <ProfileTextEditor key={section} field={section} profile={profile} save={save} />;
		case "phone":
		case "wechat":
			if (!itemId) return <ProfileAccount field={section} profile={profile} />;
			if (itemId !== "edit") return <Navigate to={`${profilePath}/${section}`} replace />;
			return <ProfileTextEditor key={section} field={section} profile={profile} save={save} />;
		case "qr":
			return <ProfileQr profile={profile} view={itemId} />;
		case "more":
			return <Navigate to={profilePath} replace />;
		case "gender":
			return <ProfileGender profile={profile} save={save} />;
		case "region":
			return <ProfileRegion profile={profile} save={save} />;
		case "ringtone":
			return <ProfileRingtone profile={profile} view={itemId} />;
		case "address":
			return <ProfileAddresses itemId={itemId} />;
		default:
			return <Navigate to={profilePath} replace />;
	}
}
