import useLiveQueryResult from "@/db/useLiveQueryResult";
import { useAppNavigate } from "@/router/navigation";
import { AppLink } from "@/router/navigation";
import { groupChatPath } from "@/router/paths";
import { acceptInvite, previewInvite } from "@/services/groupInvite";
import { type Listing, featured, lookup, marketPath, original } from "@/services/market";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { readGroupRoom } from "../../group/groupState";

type ScanTarget = { group: string; invite?: string } | { id: string; slot: number };
export function appTarget(raw: string): ScanTarget | undefined {
	if (!raw) return;
	try {
		const url = new URL(raw, location.origin);
		if (!["http:", "https:", "capacitor:"].includes(url.protocol)) return;
		const group = url.pathname.match(/^\/wechat\/groups\/([a-zA-Z0-9_-]{1,128})$/);
		if (group) return { group: group[1], invite: url.searchParams.get("invite") ?? undefined };
		const id =
			url.pathname === marketPath ? url.searchParams.get("id") : original(raw) ? raw : undefined;
		const slot = Number(url.searchParams.get("slot") ?? 0);
		if (
			id &&
			(original(id) || /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(id)) &&
			Number.isInteger(slot) &&
			slot >= 0 &&
			slot <= 7
		)
			return { id, slot };
	} catch {}
}
const action =
	"inline-flex min-h-10 items-center rounded-md bg-wechatBrand px-4 text-[15px] text-white";
function GroupResult({ id, invite }: { id: string; invite?: string }) {
	const { t } = useTranslation();
	const data = useLiveQueryResult(useCallback(() => readGroupRoom(id), [id]));
	const nav = useAppNavigate();
	const [error, fail] = useState(false);
	const offer = useLiveQueryResult(
		useCallback(
			() => (invite ? previewInvite(id, invite) : Promise.resolve(undefined)),
			[invite, id],
		),
	)?.value;
	if (offer && !data?.value && invite)
		return (
			<>
				<h2 className="font-medium">
					{offer.name} ({offer.memberIds.length + 1})
				</h2>
				<p className="text-neutral-500 text-sm">{t("links.joinHint")}</p>
				<button
					type="button"
					className={action}
					onClick={async () => {
						if (await acceptInvite(id, invite).catch(() => false))
							nav(groupChatPath(id), { replace: true });
						else fail(true);
					}}
				>
					{t("links.join")}
				</button>
				{error && <p role="alert">{t("links.joinFailed")}</p>}
			</>
		);
	return data?.value ? (
		<>
			<p>{data.value.name}</p>
			<AppLink className={action} to={groupChatPath(id)}>
				{t("social.openGroup")}
			</AppLink>
		</>
	) : (
		<p>{t(data ? "social.noGroup" : "market.loading")}</p>
	);
}
export function ScanResult({ target }: { target: ScanTarget }) {
	const { t } = useTranslation();
	const [listing, show] = useState<Listing>();
	const [error, warn] = useState("");
	const [attempt, retry] = useState(0);
	const id = "id" in target ? target.id : "";
	const slot = "slot" in target ? target.slot : 0;
	useEffect(() => {
		if (!id) return;
		const ctl = new AbortController();
		warn("");
		async function load() {
			const items = original(id) ? featured() : (await lookup(ctl.signal, attempt > 0)).items;
			if (ctl.signal.aborted) return;
			const item = items.find((i) => i.id === id);
			if (!item?.faces[slot]) warn("gone");
			else show(item);
		}
		load().catch(() => {
			if (!ctl.signal.aborted) warn("offline");
		});
		return () => ctl.abort();
	}, [attempt, id, slot]);
	if ("group" in target) return <GroupResult id={target.group} invite={target.invite} />;
	if (!listing)
		return (
			<p>
				{t(`market.${error || "loading"}`)}{" "}
				{error && (
					<button type="button" className="text-wechatLink-3" onClick={() => retry(attempt + 1)}>
						{t("market.retry")}
					</button>
				)}
			</p>
		);
	return (
		<>
			<h2 className="font-medium text-lg">{listing.faces[slot]}</h2>
			<p className="text-neutral-500 text-sm">
				{listing.title} · {listing.author}
			</p>
			<p className="break-words text-sm">{listing.summary}</p>
			{listing.faces.length > 1 && <p className="text-sm">{listing.faces.join(" · ")}</p>}
			<AppLink
				className={action}
				to={`${marketPath}?${new URLSearchParams({ id, slot: String(slot) })}`}
			>
				{t("social.preview")}
			</AppLink>
		</>
	);
}
