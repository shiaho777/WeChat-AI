import "./cards.css";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { useTranslation } from "react-i18next";

export default function GiftCover({
	sender,
	name,
	note,
	busy,
	error,
	open,
}: {
	sender: string;
	name?: string;
	note?: string;
	busy: boolean;
	error: boolean;
	open: () => void;
}) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.messageActions" });
	return (
		<div className="wx-cover">
			<section>
				<div className="wx-flap">
					<div className="flex items-center justify-center gap-2">
						<UserAvatar id={sender} className="size-8 shrink-0 rounded-lg" />
						<p className="min-w-0 break-words">{t("fromGift", { name })}</p>
					</div>
					<h2>{note || t("blessing")}</h2>
				</div>
				<button type="button" aria-label={t("openGift")} disabled={busy} onClick={open}>
					{t("open")}
				</button>
				{error && <p role="alert">{t("writeError")}</p>}
				<small>{t("redPacket")}</small>
			</section>
		</div>
	);
}
