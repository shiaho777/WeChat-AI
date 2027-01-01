import { AppLink } from "@/router/navigation";
import { momentPath } from "@/router/paths";
import { momentOriginal } from "@/services/messageFacts";
import { activeAccount } from "@/stateV2/identity";
import { canReadMoment, feedAtom } from "@/stateV2/moments";
import { momentAudienceAtom } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import { useConversationAPI } from "./context";

export default function MomentQuote({ id, dismiss }: { id: string; dismiss?: () => void }) {
	const { t } = useTranslation();
	const { conversationId } = useConversationAPI();
	const post = useAtomValue(feedAtom(id));
	const audience = useAtomValue(momentAudienceAtom);
	const visible =
		post &&
		post.sendTimestamp <= worldNow() &&
		(post.userId === conversationId || (!dismiss && post.userId === activeAccount)) &&
		canReadMoment(post, conversationId, audience) &&
		canReadMoment(post, activeAccount, audience);
	const original = visible ? momentOriginal(post.content) : undefined;
	const caption =
		original?.text.trim() ||
		(original?.fact
			? t(`messageFacts.${original.fact.kind}`)
			: t("wechatPage.conversation.emojiPreview"));
	return (
		<div
			className={
				dismiss
					? "flex shrink-0 items-center gap-2 border-black/5 border-t bg-white px-3 py-1 text-sm"
					: "mx-[54px] mt-1 max-w-[72%] self-end rounded bg-black/5 px-2.5 py-1.5 text-[13px]"
			}
		>
			{visible ? (
				<AppLink to={momentPath(id)} className="flex min-w-0 flex-1 items-center gap-2">
					<span className="shrink-0 border-[#7894b5] border-l-2 pl-2 text-[#576b95]">
						{t("circleStory.fromMoment")}
					</span>
					<span className="truncate text-neutral-600">{caption}</span>
				</AppLink>
			) : (
				<span className="flex-1 text-neutral-500">{t("circleStory.gone")}</span>
			)}
			{dismiss && (
				<button
					type="button"
					aria-label={t("wechatPage.group.agenda.cancelQuote")}
					className="size-9 shrink-0 text-lg text-neutral-500"
					onClick={dismiss}
				>
					×
				</button>
			)}
		</div>
	);
}
