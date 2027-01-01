import { useAppNavigate } from "@/router/navigation";
import { markMomentActivityRead, momentActivityAtom } from "@/stateV2/moments/activity";
import { showToast } from "@/wechatComponents/Toast";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import SlateText from "@/wechatComponents/SlateText";
import UserName from "@/wechatComponents/User/UserName";
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import { SettingsList } from "../my/settings/SettingsList";

export default function MomentActivity() {
	const { t, i18n } = useTranslation();
	const entries = useAtomValue(momentActivityAtom);
	const navigate = useAppNavigate();
	const open = async (items: typeof entries, href?: string) => {
		try {
			await markMomentActivityRead(items);
			if (href) navigate(href);
		} catch {
			showToast({ type: "error", content: t("base.storageWriteError") });
		}
	};
	return (
		<SettingsList
			title={t("circle.activity")}
			back="/wechat/moments"
			action={
				entries.some((e) => e.unread) && (
					<button
						className="min-h-11 px-3 text-sm text-wechatLink-1"
						onClick={() => void open(entries)}
					>
						{t("circle.readAll")}
					</button>
				)
			}
		>
			{entries.length === 0 && (
				<p className="p-6 text-center text-neutral-500">{t("circle.noActivity")}</p>
			)}
			{entries.map((entry) => (
				<button
					key={entry.key}
					type="button"
					onClick={() => void open([entry], entry.href)}
					className="flex w-full gap-3 bg-white pl-4 text-left active:bg-neutral-100"
				>
					<UserAvatar id={entry.actor} size="middle" className="mt-3 size-10 shrink-0 rounded" />
					<span className="flex min-w-0 flex-1 flex-col gap-1 border-b border-neutral-200 py-3 pr-4">
						<span className="flex items-center gap-2">
							<UserName id={entry.actor} />
							{entry.unread && (
								<span aria-label={t("circle.unread")} className="size-2 rounded-full bg-red-500" />
							)}
						</span>
						<span className="text-sm text-neutral-600">{t(`circle.${entry.kind}`)}</span>
						{entry.text && (
							<SlateText
								content={entry.text}
								classNames={{ base: "line-clamp-3 whitespace-pre-wrap break-words" }}
							/>
						)}
						{!!entry.at && (
							<time className="text-xs text-neutral-500">
								{new Date(entry.at).toLocaleString(i18n.language)}
							</time>
						)}
					</span>
				</button>
			))}
		</SettingsList>
	);
}
