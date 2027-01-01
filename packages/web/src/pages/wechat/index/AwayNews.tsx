import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink } from "@/router/navigation";
import { conversationMessagePath, groupMessagePath, momentPath } from "@/router/paths";
import { dismissAway, readAway } from "@/services/away";
import { hostedGroupLine } from "@/services/hostedLife";
import { directOriginal, momentOriginal } from "@/services/messageFacts";
import { readDirectMessage } from "@/stateV2/conversation";
import { storedMoment } from "@/stateV2/moments";
import { allProfilesAtom } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { inboxTime } from "./inboxTime";

async function news() {
	const away = await readAway();
	if (
		!away ||
		(away.continuous && away.replay) ||
		away.acknowledged ||
		worldNow() - away.to > 86400000
	)
		return;
	const items = [];
	for (const entry of away.attempts) {
		const { kind, item, actor, at, id } = entry;
		if (entry.result !== "published" || !item || at > worldNow()) continue;
		if (kind === "group") {
			const line = await hostedGroupLine(actor, item);
			if (line)
				items.push({
					actor: line.actorId,
					at,
					kind,
					text: line.text,
					to: groupMessagePath(actor, line.seq),
				});
		} else if (kind === "initiative") {
			const row = await readDirectMessage(actor, item);
			const text = row && directOriginal(row)?.text;
			if (text) items.push({ actor, at, kind, text, to: conversationMessagePath(actor, item) });
		} else if (kind === "moment" || kind === "comment") {
			const post = await storedMoment(item, actor);
			if (!post) continue;
			const comment = post.comments?.find(
				(c) => c.id === `agent-auto-${id}` && c.fromUserId === actor,
			);
			const text =
				kind === "moment" && post.userId === actor
					? momentOriginal(post.content).text
					: comment && getSlateText(comment.text);
			if (text) items.push({ actor, at, kind, text, to: momentPath(item, comment?.id) });
		}
	}
	if (items.length) return { to: away.to, items: items.sort((a, b) => b.at - a.at) };
}
export default function AwayNews() {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "offlineLife" });
	const value = useLiveQueryResult(news)?.value;
	const people = useAtomValue(allProfilesAtom);
	const [open, toggle] = useState(false);
	if (!value) return null;
	const { items, to } = value;
	return (
		<section className="shrink-0 border-black/5 border-b bg-[#f4f7f5] px-4">
			<div className="flex items-center">
				<button
					type="button"
					className="flex min-h-12 flex-1 items-center gap-2 text-[#385d4a] text-[14px]"
					aria-expanded={open}
					onClick={() => toggle(!open)}
				>
					<span className="-space-x-1.5 flex">
						{[...new Set(items.map((i) => i.actor))].slice(0, 3).map((id) => (
							<UserAvatar key={id} id={id} className="size-6 rounded-lg ring-1 ring-white" />
						))}
					</span>
					{t("news", { value: items.length })}
					<span aria-hidden="true" className={open ? "rotate-90 text-xl" : "text-xl"}>
						›
					</span>
				</button>
				<button
					type="button"
					className="size-10 text-lg text-neutral-500"
					aria-label={t("dismiss")}
					onClick={() => void dismissAway(to)}
				>
					×
				</button>
			</div>
			{open && (
				<div className="max-h-[45dvh] overflow-y-auto overscroll-contain">
					{items.map((row) => {
						const person = people.find((p) => p.id === row.actor);
						if (!person) return null;
						return (
							<AppLink
								key={row.to}
								to={row.to}
								className="flex items-center gap-3 border-black/5 border-t py-3"
							>
								<UserAvatar id={row.actor} className="size-9 shrink-0 rounded-md" />
								<div className="min-w-0 flex-1">
									<div className="flex items-center gap-2">
										<span className="truncate font-medium text-sm">
											{person.remark || person.nickname}
										</span>
										<span className="shrink-0 text-[#617568] text-xs">{t(row.kind)}</span>
										<span className="ml-auto shrink-0 text-neutral-500 text-xs">
											{inboxTime(row.at, i18n.language)}
										</span>
									</div>
									<p className="mt-0.5 truncate text-[13px] text-neutral-600">{row.text}</p>
								</div>
							</AppLink>
						);
					})}
				</div>
			)}
		</section>
	);
}
