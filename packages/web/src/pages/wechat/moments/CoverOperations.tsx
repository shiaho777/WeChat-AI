import LikeFilledSVG from "@/assets/like-filled.svg?react";
import LikeOutlinedSVG from "@/assets/like-outlined.svg?react";
import { MYSELF_ID } from "@/faker/wechat/user";
import { updateContact } from "@/services/contacts";
import { getModeValueSnapshot } from "@/stateV2/mode";
import { showToast } from "@/wechatComponents/Toast";
import { usePrevious } from "ahooks";
import { useTranslation } from "react-i18next";
import { twJoin } from "tailwind-merge";
import { useProfile } from "./hook";

const CoverOperations = () => {
	const { id, momentsBackgroundLike } = useProfile();
	const previousMomentsBackgroundLike = usePrevious(momentsBackgroundLike);
	const { t } = useTranslation();
	if (id === MYSELF_ID) return null;

	const handleChangeLike = () => {
		if (getModeValueSnapshot() === "edit") return;
		void updateContact(id, { momentsBackgroundLike: !momentsBackgroundLike }).catch(() =>
			showToast({ type: "error", content: t("base.storageWriteError") }),
		);
	};

	return (
		<button
			type="button"
			className="-top-12 absolute right-4 flex origin-center scale-90 items-center space-x-[2px] rounded-xl border border-white px-1 py-[1px]"
			onClick={handleChangeLike}
		>
			{momentsBackgroundLike ? (
				<LikeFilledSVG
					fill="#E14949"
					className={twJoin(
						"h-5 w-5",
						previousMomentsBackgroundLike === false && "animate-jump animate-once",
					)}
				/>
			) : (
				<LikeOutlinedSVG fill="white" className="h-5 w-5" />
			)}
			<span className="text-sm text-white">{t("wechatPage.moments.like")}</span>
		</button>
	);
};

export default CoverOperations;
