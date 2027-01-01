import { useTranslation } from "react-i18next";

export default function HistoryPosition({
	missing,
	label,
	onReturn,
}: { missing?: boolean; label?: string; onReturn: () => void }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.inbox" });
	return (
		<div className="flex min-h-10 shrink-0 items-center justify-between gap-2 border-wechatDivider border-b bg-white px-3 text-sm">
			<span className="text-neutral-600">
				{missing ? t("missingMessage") : label ?? t("chatHistory")}
			</span>
			<button type="button" className="min-h-10 shrink-0 text-[#435d80]" onClick={onReturn}>
				{t("returnLatest")}
			</button>
		</div>
	);
}
