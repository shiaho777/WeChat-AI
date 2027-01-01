import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink } from "@/router/navigation";
import { friendPath } from "@/router/paths";
import { socialGraph } from "@/services/socialGraph";
import { activeAccount } from "@/stateV2/identity";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { settingsEditorClass as field } from "../my/settings/SettingsList";
import { type Person, panel } from "../my/settings/continuityFields";

export default function Relationships({ people }: { people: Person[] }) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "world" });
	const [center, setCenter] = useState(
		() =>
			people.find((p) => p.id === new URLSearchParams(location.search).get("center"))?.id ??
			activeAccount,
	);
	const [page, setPage] = useState(0);
	const [selected, select] = useState("");
	const result = useLiveQueryResult(socialGraph);
	const links = (result?.value ?? [])
		.filter((r) => r.members.includes(center))
		.map((r) => ({ ...r, id: r.members.find((v) => v !== center)! }))
		.filter((r) => people.some((p) => p.id === r.id))
		.sort(
			(a, b) =>
				(b.changes[0]?.at ?? 0) - (a.changes[0]?.at ?? 0) ||
				Number(b.bond) - Number(a.bond) ||
				b.turns - a.turns ||
				b.groups.length - a.groups.length ||
				a.id.localeCompare(b.id),
		);
	const size = 7;
	const offset = Math.min(page, Math.max(0, Math.ceil(links.length / size) - 1));
	const slice = links.slice(offset * size, offset * size + size);
	const focus = slice.find((v) => v.id === selected) ?? slice[0];
	const name = (id: string) => people.find((p) => p.id === id)?.name;
	const change = (id: string) => {
		setCenter(id);
		select("");
		setPage(0);
	};
	const points = slice.map((r, i) => ({
		...r,
		x: 50 + 38 * Math.sin((i * 2 * Math.PI) / slice.length),
		y: 50 - 36 * Math.cos((i * 2 * Math.PI) / slice.length),
	}));
	if (result?.failed) return <p role="alert">{t("failed")}</p>;
	return (
		<>
			<section className={panel}>
				<select
					className={field}
					aria-label={t("center")}
					value={center}
					onChange={(e) => change(e.target.value)}
				>
					{people.map((p) => (
						<option key={p.id} value={p.id}>
							{p.name}
						</option>
					))}
				</select>
				<div className="relative w-full rounded-xl bg-[#f2f7f4] pt-[100%]">
					<svg viewBox="0 0 100 100" className="absolute inset-0 size-full" aria-hidden="true">
						{points.map((p) => (
							<line
								key={p.id}
								x1={50}
								y1={50}
								x2={p.x}
								y2={p.y}
								stroke={p.id === focus?.id ? "#07a659" : p.bond ? "#829ed3" : "#b9cfc5"}
								strokeWidth={0.5 + Math.min(1.2, p.turns / 10)}
								strokeDasharray={p.turns || p.bond || p.changes.length ? undefined : "2 1"}
							/>
						))}
					</svg>
					{[{ id: center, x: 50, y: 50 }, ...points].map((p) => (
						<button
							type="button"
							key={p.id}
							style={{ left: `${p.x}%`, top: `${p.y}%` }}
							aria-pressed={p.id === focus?.id}
							className="-translate-x-1/2 -translate-y-1/2 absolute flex w-[23%] flex-col items-center gap-1"
							onClick={() => (p.id === center ? change(activeAccount) : select(p.id))}
						>
							<UserAvatar
								id={p.id}
								className={
									p.id === focus?.id ? "rounded-full ring-2 ring-wechatBrand" : "rounded-full"
								}
							/>
							<span className="max-w-full truncate rounded bg-white/90 px-1 text-xs">
								{name(p.id)}
							</span>
						</button>
					))}
				</div>
				{links.length > size && (
					<div className="flex justify-between">
						<button type="button" disabled={!offset} onClick={() => setPage(offset - 1)}>
							{t("prev")}
						</button>
						<span>
							{offset + 1} / {Math.ceil(links.length / size)}
						</span>
						<button
							type="button"
							disabled={(offset + 1) * size >= links.length}
							onClick={() => setPage(offset + 1)}
						>
							{t("next")}
						</button>
					</div>
				)}
				<p className="text-neutral-600 text-xs">{t("graphHint")}</p>
				<AppLink
					className="block py-1 text-[#576b95]"
					to="/wechat/my/settings/agents/continuity?tab=social"
				>
					{t("editBonds")}
				</AppLink>
			</section>
			{focus && (
				<section className={panel}>
					<h3 className="font-medium text-base">
						{name(center)} · {name(focus.id)}
					</h3>
					<p>
						{t(focus.bond ? "bond" : focus.members.includes(activeAccount) ? "contact" : "shared")}{" "}
						· {t("interactions")} {focus.turns}
					</p>
					{!!focus.changes.length && (
						<ol className="space-y-2 rounded-lg bg-[#f2f7f4] p-3">
							{focus.changes.map((m) => (
								<li key={m.actor + m.at} className="flex items-center gap-2">
									<time className="shrink-0 text-neutral-500 text-xs">
										{new Date(m.at).toLocaleString(i18n.language, {
											month: "short",
											day: "numeric",
											hour: "2-digit",
											minute: "2-digit",
										})}
									</time>
									<span className="truncate">
										{name(m.actor)} · {i18n.t(`circles.${m.shift}`)}
									</span>
								</li>
							))}
						</ol>
					)}
					{focus.note && <p className="break-words">{focus.note}</p>}
					{!!focus.groups.length && (
						<p>
							{t("groups")} · {focus.groups.join("、")}
						</p>
					)}
					<div className="flex justify-between text-[#576b95]">
						<button type="button" onClick={() => change(focus.id)}>
							{t("recenter")}
						</button>
						{focus.id !== activeAccount && (
							<AppLink to={friendPath(focus.id)}>{t("profile")}</AppLink>
						)}
					</div>
				</section>
			)}
		</>
	);
}
