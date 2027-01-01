import ArrowOutlinedSVG from "@/assets/arrow-outlined.svg?react";
import { h } from "@/components/HashAssets";
import useModeNavigate from "@/components/useModeNavigate";
import { conversationPath, momentPath } from "@/router/paths";
import { momentOriginal } from "@/services/messageFacts";
import { activeAccount } from "@/stateV2/identity";
import { canReadMoment, userFeedListAtom } from "@/stateV2/moments";
import { type IStateProfile, momentAudienceAtom } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import { MessageOutlined } from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import { inboxTime } from "../index/inboxTime";

export default function FriendMoments({ profile }: { profile: IStateProfile }) {
	const { t, i18n } = useTranslation();
	const navigate = useModeNavigate();
	const posts = useAtomValue(userFeedListAtom(profile.id));
	const now = worldNow();
	const audience = useAtomValue(momentAudienceAtom);
	const latest = posts.reduce<(typeof posts)[number] | undefined>(
		(prev, post) =>
			post.sendTimestamp <= now &&
			(!prev || post.sendTimestamp > prev.sendTimestamp) &&
			canReadMoment(post, activeAccount, audience)
				? post
				: prev,
		undefined,
	);
	const original = latest && momentOriginal(latest.content);
	const thumbnails =
		latest?.content.type === "textWithImages"
			? latest.content.imagesInfo.slice(0, 3)
			: latest
				? []
				: profile.thumbnailInfo;
	return (
		<section className="mt-2 bg-white px-4">
			<button
				type="button"
				className="flex min-h-14 w-full items-center gap-2 text-left active:bg-wechatPressed"
				onClick={() => navigate(`/wechat/moments/user/${encodeURIComponent(profile.id)}`)}
			>
				<span className="flex-1">{t("wechatPage.friend.moments")}</span>
				{thumbnails.slice(0, 5).map((src, i) => (
					<h.img key={i} src={src} className="size-9 rounded-sm object-cover" />
				))}
				<ArrowOutlinedSVG fill="rgba(0,0,0,0.3)" className="w-[18px]" />
			</button>
			{latest && original && (
				<div className="flex items-center gap-4 border-black/5 border-t py-3">
					<button
						type="button"
						className="min-w-0 flex-1 text-left"
						onClick={() => navigate(momentPath(latest.id))}
					>
						<span className="line-clamp-2 text-[15px] leading-6 [overflow-wrap:anywhere]">
							{original.text.trim() ||
								(original.fact
									? t(`messageFacts.${original.fact.kind}`)
									: t("wechatPage.conversation.emojiPreview"))}
						</span>
						<span className="mt-1 block text-neutral-500 text-xs">
							{t("daily.recent")} · {inboxTime(latest.sendTimestamp, i18n.language)}
						</span>
					</button>
					{profile.id !== activeAccount && (
						<button
							type="button"
							className="flex min-h-10 items-center gap-1 text-sm text-wechatLink-1"
							onClick={() =>
								navigate(
									`${conversationPath(profile.id)}?${new URLSearchParams({ moment: latest.id })}`,
								)
							}
						>
							<MessageOutlined aria-hidden="true" />
							{t("circleStory.ask")}
						</button>
					)}
				</div>
			)}
		</section>
	);
}
