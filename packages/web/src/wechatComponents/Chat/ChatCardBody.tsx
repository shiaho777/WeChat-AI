import "./cards.css";
import RedPacketCloseIMG from "@/assets/red-packet-close.png";
import RedPacketOpenIMG from "@/assets/red-packet-open.png";
import { AvatarImage } from "@/wechatComponents/User/UserAvatar";
import { useTranslation } from "react-i18next";

export function ContactCardBody({
	nickname,
	avatarInfo,
}: { nickname: string; avatarInfo: string }) {
	const { t } = useTranslation();
	return (
		<div className="wx-bubble-card flex flex-col pl-1">
			<div className="flex flex-1 items-center border-black/5 border-b pb-2">
				<AvatarImage name={nickname} src={avatarInfo} className="min-w-10" />
				<div className="ml-3 min-w-0 truncate font-medium">{nickname}</div>
			</div>
			<span className="pt-1 text-black/40 text-xs">
				{t("wechatPage.messageActions.contactCard")}
			</span>
		</div>
	);
}

export function GiftCardBody({
	opened,
	note,
	tips,
}: { opened: boolean; note?: string; tips?: string }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.messageActions" });
	return (
		<div className="wx-bubble-card flex flex-col pl-1 text-white">
			<div className="flex flex-1 items-center border-white/20 border-b pb-2">
				<img alt="" src={opened ? RedPacketOpenIMG : RedPacketCloseIMG} className="w-9" />
				<div className="ml-3 flex h-11 flex-col justify-center overflow-hidden">
					<div className="line-clamp-1 font-medium">{note || t("blessing")}</div>
					{tips && <div className="font-light text-xs">{tips}</div>}
				</div>
			</div>
			<span className="pt-1 font-light text-xs">{t("redPacket")}</span>
		</div>
	);
}
