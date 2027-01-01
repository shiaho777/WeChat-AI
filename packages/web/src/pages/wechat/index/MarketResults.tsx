import { AppLink } from "@/router/navigation";
import { type Listing, featured, lookup, marketPath, marketRank, matches, original } from "@/services/market";
import { matchesPortrait, portraitAvatar } from "@/services/portraits";
import { normalizeSearch } from "@/services/search";
import { RightOutlined } from "@ant-design/icons";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

export default function MarketResults({
	query,
	onOpen,
	hideEmpty = false,
	onMatch,
}: {
	query: string;
	onOpen?: () => void;
	hideEmpty?: boolean;
	onMatch?: (found: boolean) => void;
}) {
	const { t } = useTranslation();
	const [items, set] = useState<Listing[]>([]);
	const [state, status] = useState("loading");
	const [attempt, retry] = useState(0);
	useEffect(() => {
		const ctl = new AbortController();
		status("loading");
		lookup(ctl.signal, !!attempt)
			.then((value) => {
				if (!ctl.signal.aborted) {
					set(value.items);
					status(value.offline ? "cached" : "done");
				}
			})
			.catch(() => {
				if (!ctl.signal.aborted) status("offline");
			});
		return () => ctl.abort();
	}, [attempt]);
	const q = normalizeSearch(query);
	const rows = [...featured(), ...items]
		.flatMap((item) => {
			const slot = item.faces.findIndex((n, i) => {
				const key = original(item.id)?.[i];
				return normalizeSearch(n).includes(q) || (!!key && matchesPortrait(key, q));
			});
			if (slot < 0 && !matches(item, "all", q)) return [];
			return [{ item, slot: Math.max(0, slot) }];
		})
		.sort(
			(a, b) =>
				marketRank(a.item,q)-marketRank(b.item,q)|| Number(normalizeSearch(b.item.faces[b.slot]) === q) -
				Number(normalizeSearch(a.item.faces[a.slot]) === q),
		);
	const found = rows.length > 0;
	useEffect(() => {
		onMatch?.(found);
	}, [found, onMatch]);
	if (hideEmpty && !found && state === "done") return null;
	return (
		<section className="bg-white px-4">
			<AppLink
				className="flex min-h-11 items-center justify-between text-neutral-500 text-sm"
				to={`${marketPath}?${new URLSearchParams({ q: query })}`}
				onClick={onOpen}
			>
				{t("wechatPage.discover.market")}
				<RightOutlined aria-hidden className="text-xs" />
			</AppLink>
			{rows.slice(0, 5).map(({ item, slot }) => {
				const key = original(item.id)?.[slot];
				const avatar = key ? portraitAvatar(key) : slot === 0 ? item.avatar : undefined;
				return (
					<AppLink
						className="flex min-h-16 items-center gap-3 border-black/5 border-t py-2 active:bg-wechatPressed"
						key={item.id}
						to={`${marketPath}?${new URLSearchParams({ id: item.id, slot: String(slot) })}`}
						onClick={onOpen}
					>
						{avatar ? (
							<img className="size-10 rounded-md object-cover" src={avatar} alt="" />
						) : (
							<span className="grid size-10 shrink-0 place-items-center rounded-md bg-[#e7f0fa] text-[#50668a]">
								{item.faces[slot][0]}
							</span>
						)}
						<div className="min-w-0">
							<p className="truncate">
								{item.faces[slot]}
								{item.faces.length > 1 && (
									<span className="ml-2 text-[#576b95] text-xs">{item.title}</span>
								)}
							</p>
							<p className="truncate text-neutral-500 text-sm">
								{item.faces.length > 1 ? item.faces.join(" · ") : item.summary} · {item.author}
							</p>
						</div>
					</AppLink>
				);
			})}
			{state !== "done" ? (
				<p className="pb-3 text-neutral-500 text-sm" role="status">
					{t(`market.${state}`)}{" "}
					{state !== "loading" && (
						<button
							type="button"
							className="p-1 text-wechatLink-3"
							onClick={() => retry(attempt + 1)}
						>
							{t("market.retry")}
						</button>
					)}
				</p>
			) : !rows.length ? (
				<p className="pb-3 text-neutral-500 text-sm">{t("social.noMarket")}</p>
			) : null}
		</section>
	);
}
