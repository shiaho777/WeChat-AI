import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink } from "@/router/navigation";
import { conversationPath, friendPath, momentPath } from "@/router/paths";
import { momentOriginal, searchableOriginal } from "@/services/messageFacts";
import { matchesContact, normalizeSearch, searchMatches } from "@/services/search";
import { dialogueListAtom } from "@/stateV2/dialogueList";
import { activeAccount } from "@/stateV2/identity";
import { feedListAtom } from "@/stateV2/moments";
import { libraryAtoms } from "@/stateV2/myLibrary";
import { friendsAtom } from "@/stateV2/profile";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { useDebounce } from "ahooks";
import { useAtomValue } from "jotai";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import MarketResults from "./MarketResults";
import { type Hit, searchChats } from "./localSearch";

export const filters = [
	"all",
	"people",
	"groups",
	"messages",
	"posts",
	"favorites",
	"catalog",
] as const;
export type Scope = (typeof filters)[number];
export function SearchResults({
	query,
	scope,
	select,
	discover,
	remember,
}: {
	query: string;
	scope: Scope;
	select: (s: Scope) => void;
	discover: boolean;
	remember: () => void;
}) {
	const { t } = useTranslation();
	const profiles = useAtomValue(friendsAtom);
	const dialogues = useAtomValue(dialogueListAtom);
	const feeds = useAtomValue(feedListAtom);
	const saved = useAtomValue(libraryAtoms.favorites);
	const [count, expand] = useState(20);
	const limit = scope === "all" ? 4 : count;
	const q = normalizeSearch(query);
	const delayed = useDebounce(q, { wait: 180 });
	const notebook = t("wechatPage.inbox.notebook");
	const search = useCallback(
		async () =>
			!delayed || !["all", "messages", "groups"].includes(scope)
				? { groups: [], messages: [] }
				: searchChats(delayed, profiles, notebook, scope, limit + 1),
		[delayed, profiles, notebook, scope, limit],
	);
	const pending = useLiveQueryResult(search);
	const result = q === delayed ? pending : undefined;
	const includes = (s: Scope) => s === scope || scope === "all";
	const rows: Record<string, Hit[]> = {
		people: [],
		favorites: [],
		posts: [],
		groups: result?.value?.groups ?? [],
		messages: result?.value?.messages ?? [],
	};
	if (includes("people"))
		for (const p of profiles) {
			if (p.id === activeAccount || !matchesContact(p, q, { tags: true, phone: true })) continue;
			rows.people.push({
				title: p.remark || p.nickname,
				detail: [p.remark && p.nickname, p.wechat, ...(p.tags ?? [])].filter(Boolean).join(" · "),
				actor: p.id,
				to: dialogues.some((d) => d.friendId === p.id) ? conversationPath(p.id) : friendPath(p.id),
			});
		}
	if (includes("favorites"))
		for (const f of saved) {
			if (
				searchMatches(
					q,
					f.title,
					f.detail,
					...(f.tags ?? []),
					f.attachment?.name,
					...(f.attachments ?? []).map((a) => a.name),
				)
			)
				rows.favorites.push({
					title: f.title,
					detail: f.detail,
					to: `/wechat/my/library/favorites?${new URLSearchParams({ id: f.id })}`,
					at: f.savedAt,
				});
		}
	if (includes("posts")) {
		const people = new Map(profiles.map((p) => [p.id, p]));
		for (const post of feeds) {
			const author = people.get(post.userId);
			const text = searchableOriginal(momentOriginal(post.content));
			if (searchMatches(q, text, author?.nickname, author?.remark))
				rows.posts.push({
					title: author?.remark || author?.nickname || t("social.posts"),
					detail: text,
					actor: author?.id,
					to: momentPath(post.id),
					at: post.sendTimestamp,
				});
			for (const c of post.comments ?? []) {
				const p = people.get(c.fromUserId);
				const detail = getSlateText(c.text);
				if (searchMatches(q, detail, p?.nickname, p?.remark))
					rows.posts.push({
						title: `${p?.remark || p?.nickname || ""} · ${t("social.comment")}`,
						detail,
						actor: p?.id,
						to: momentPath(post.id, c.id),
						at: c.sendTimestamp,
					});
			}
		}
		rows.posts.sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
	}
	const [matched, setMatched] = useState(false);
	const hasLocal = Object.values(rows).some((r) => r.length);
	const market = includes("catalog") ? (
		<MarketResults query={query} onOpen={remember} onMatch={setMatched} hideEmpty={hasLocal} />
	) : null;
	const show = (value: string) => {
		const start = normalizeSearch(value).indexOf(q);
		if (start < 0) return value;
		return (
			<>
				{start > 18 ? "…" : ""}
				{value.slice(Math.max(0, start - 18), start)}
				<mark className="bg-transparent text-[#078653]">
					{value.slice(start, start + q.length)}
				</mark>
				{value.slice(start + q.length)}
			</>
		);
	};
	return (
		<div className="space-y-2 bg-[#ededed] pb-2">
			{discover && market}
			{Object.entries(rows).map(
				([key, hits]) =>
					!!hits.length &&
					includes(key as Scope) && (
						<section className="bg-white px-4" key={key}>
							<h2 className="py-2.5 text-neutral-500 text-sm">{t(`social.${key}`)}</h2>
							{hits.slice(0, limit).map((h) => (
								<AppLink
									key={h.to}
									to={h.to}
									onClick={remember}
									className="flex min-h-16 items-center gap-3 border-black/5 border-t py-2 active:bg-wechatPressed"
								>
									{h.actor && <UserAvatar id={h.actor} className="size-10 shrink-0 rounded-md" />}
									<div className="min-w-0 flex-1">
										<div className="flex items-center justify-between gap-2">
											<p className="truncate">{show(h.title)}</p>
											{!!h.at && (
												<time className="shrink-0 text-neutral-400 text-xs">
													{new Date(h.at).toLocaleDateString()}
												</time>
											)}
										</div>
										{h.detail && (
											<p className="line-clamp-2 break-words text-neutral-500 text-sm">
												{show(h.detail)}
											</p>
										)}
									</div>
								</AppLink>
							))}
							{hits.length > limit && (
								<button
									type="button"
									className="min-h-11 w-full border-black/5 border-t text-left text-sm text-wechatLink-3"
									onClick={() => (scope === "all" ? select(key as Scope) : expand(count + 20))}
								>
									{t("wechatPage.tools.showMore")} · {t(`social.${key}`)}
								</button>
							)}
						</section>
					),
			)}
			{scope !== "catalog" &&
				(!result || result.failed || (!hasLocal && !(scope === "all" && matched))) && (
					<p className="bg-white px-4 py-5 text-neutral-500 text-sm" role="status">
						{t(
							!result
								? "social.searching"
								: result.failed
									? "social.searchFailed"
									: "social.noLocal",
						)}
					</p>
				)}
			{!discover && market}
		</div>
	);
}
