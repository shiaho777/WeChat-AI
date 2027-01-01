import useLiveQueryResult from "@/db/useLiveQueryResult";
import {
	type World,
	createWorld,
	deleteWorld,
	enterWorld,
	listWorlds,
	renameWorld,
	saveClock,
} from "@/db/worlds";
import { useAppSearchParams } from "@/router/navigation";
import { readAway } from "@/services/away";
import { localTime } from "@/services/privateFollowUp";
import { activeAccount } from "@/stateV2/identity";
import { allProfilesAtom } from "@/stateV2/profile";
import { homeWorld, speeds, worldId, worldNow, worldSpeed } from "@/stateV2/world";
import { useAtomValue } from "jotai";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { readGroupRooms } from "../group/groupState";
import { SettingsList, settingsEditorClass as field } from "../my/settings/SettingsList";
import { button, panel } from "../my/settings/continuityFields";
import CallLog from "./CallLog";
import Relationships from "./Relationships";

const tabs = ["time", "saves", "graph", "calls"] as const;
export default function WorldCenter() {
	const { t } = useTranslation(undefined, { keyPrefix: "world" });
	const [query, setQuery] = useAppSearchParams();
	const tab = tabs.find((v) => v === query.get("tab")) ?? "time";
	const people = useAtomValue(allProfilesAtom).map((p) => ({
		id: p.id,
		name: p.remark || p.nickname,
	}));
	return (
		<SettingsList title={t("title")} back="/wechat/my/settings">
			<nav className="mx-3 flex rounded-lg bg-black/5 p-1">
				{tabs.map((k) => (
					<button
						key={k}
						type="button"
						aria-pressed={tab === k}
						className="min-h-10 flex-1 rounded-md text-sm aria-pressed:bg-white"
						onClick={() => setQuery({ tab: k }, { replace: true })}
					>
						{t(k)}
					</button>
				))}
			</nav>
			{tab === "time" ? (
				<WorldTime />
			) : tab === "saves" ? (
				<Saves />
			) : tab === "graph" ? (
				<Relationships people={people} />
			) : (
				<CallLog people={people.filter((p) => p.id !== activeAccount)} />
			)}
		</SettingsList>
	);
}
function WorldTime() {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "world" });
	const [now, setNow] = useState(worldNow);
	const [speed, setSpeed] = useState(worldSpeed);
	const [time, setTime] = useState("");
	const [status, setStatus] = useState("");
	const away = useLiveQueryResult(readAway)?.value;
	const people = useAtomValue(allProfilesAtom);
	const groups = useLiveQueryResult(readGroupRooms)?.value;
	const world = listWorlds().find((w) => w.id === worldId);
	useEffect(() => {
		const tick = setInterval(() => setNow(worldNow()), 1000);
		return () => clearInterval(tick);
	}, []);
	const apply = async (value: number, rate: number) => {
		try {
			await saveClock(value, rate);
			setTime("");
			setSpeed(rate);
			setNow(worldNow());
			setStatus("saved");
		} catch {
			setStatus("failed");
		}
	};
	return (
		<>
			<section className={panel}>
				<div className="rounded-xl bg-[#163d35] p-4 text-white">
					<p className="break-words text-sm text-white/75">
						{world?.name || t("home")} · {worldSpeed() ? `${worldSpeed()}×` : t("pause")}
					</p>
					<p className="mt-2 font-medium text-3xl tabular-nums">
						{new Date(now).toLocaleTimeString(i18n.resolvedLanguage, { hour12: false })}
					</p>
					<p>{new Date(now).toLocaleDateString(i18n.resolvedLanguage, { dateStyle: "full" })}</p>
				</div>
				<label className="block">
					{t("speed")}
					<select
						className={field}
						value={speed}
						onChange={(e) => setSpeed(Number(e.target.value))}
					>
						{speeds.map((n) => (
							<option key={n} value={n}>
								{n ? `${n}×` : t("pause")}
							</option>
						))}
					</select>
				</label>
				<label className="block">
					{t("jump")}
					<input
						className={field}
						type="datetime-local"
						value={time}
						onChange={(e) => setTime(e.target.value)}
					/>
				</label>
				<div className="flex gap-3">
					{[1, 24].map((hours) => (
						<button
							key={hours}
							type="button"
							className="min-h-10 rounded-lg bg-wechatField px-3"
							onClick={() =>
								setTime(localTime((time ? new Date(time).getTime() : worldNow()) + hours * 3600000))
							}
						>
							+{hours} h
						</button>
					))}
				</div>
				<p className="text-neutral-600 text-xs">{t("timeHint")}</p>
				<div className="flex items-center justify-between">
					<button
						className={button}
						type="button"
						onClick={() => void apply(time ? new Date(time).getTime() : worldNow(), speed)}
					>
						{t("apply")}
					</button>
					<button
						type="button"
						className="text-[#576b95]"
						onClick={() => void apply(Date.now(), 1)}
					>
						{t("sync")}
					</button>
				</div>
				{status && <p role="status">{t(status)}</p>}
			</section>
			<section className={panel}>
				<h2>{t("away")}</h2>
				<p className="text-neutral-600 text-xs">{t("awayHint")}</p>
				{away ? (
					<>
						<p>
							{new Date(away.from).toLocaleString()} → {new Date(away.to).toLocaleString()}
						</p>
						<p>
							{away.continuous && <>{i18n.t("offlineLife.continuous")} · </>}
							{t("attempts")} {away.attempts.length}
							{!away.continuous && ` / ${away.limit ?? 3}`}
						</p>
						{(away.continuous ? away.attempts.slice().reverse() : away.attempts).map((a) => (
							<p key={a.id} className="text-sm">
								{away.continuous && <>{new Date(a.at).toLocaleDateString()} </>}
								{new Date(a.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} ·{" "}
								{a.source && i18n.t(`offlineLife.${a.source}`)}{" "}
								{(a.kind === "group"
									? groups?.find((g) => g.id === a.actor)?.name
									: people.find((p) => p.id === a.actor)?.nickname) ?? "—"}{" "}
								·{" "}
								{a.kind === "group"
									? t("group")
									: a.kind === "meeting"
										? i18n.t("offlineLife.meeting")
										: i18n.t(`continuity.${a.kind === "dialogue" ? "peer" : a.kind}`)}{" "}
								· {t(a.result)}
							</p>
						))}
					</>
				) : (
					<p>{t("noHistory")}</p>
				)}
			</section>
		</>
	);
}
function Saves() {
	const { t } = useTranslation(undefined, { keyPrefix: "world" });
	const [worlds, refresh] = useState(listWorlds);
	const [name, setName] = useState("");
	const [editing, setEditing] = useState<World>();
	const [deleting, setDeleting] = useState<World>();
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		const update = () => refresh(listWorlds());
		window.addEventListener("storage", update);
		return () => window.removeEventListener("storage", update);
	}, []);
	const run = async (fn: () => Promise<void> | void) => {
		if (busy) return;
		setBusy(true);
		setFailed(false);
		try {
			await fn();
			refresh(listWorlds());
			setEditing(undefined);
			setDeleting(undefined);
			setName("");
		} catch {
			setFailed(true);
		} finally {
			setBusy(false);
		}
	};
	const title = (world: World) => world.name || t("home");
	return (
		<fieldset className="space-y-3" disabled={busy}>
			<div className={panel}>
				<p>{editing ? t("rename") : t("new")}</p>
				<input
					maxLength={48}
					value={name}
					placeholder={t("name")}
					aria-label={t("name")}
					onChange={(e) => setName(e.target.value)}
					className={field}
				/>
				<p className="text-neutral-600 text-xs">{t("saveHint")}</p>
				<div className="flex flex-wrap items-center gap-4">
					{editing ? (
						<>
							<button
								className={button}
								type="button"
								disabled={!name.trim()}
								onClick={() => void run(() => renameWorld(editing.id, name))}
							>
								{t("apply")}
							</button>
							<button
								type="button"
								onClick={() => {
									setEditing(undefined);
									setName("");
								}}
							>
								{t("cancel")}
							</button>
						</>
					) : (
						<>
							<button
								className={button}
								type="button"
								disabled={!name.trim()}
								onClick={() => void run(() => createWorld(name, true))}
							>
								{t("copy")}
							</button>
							<button
								className="min-h-10 text-[#576b95] disabled:opacity-40"
								type="button"
								disabled={!name.trim()}
								onClick={() => void run(() => createWorld(name, false))}
							>
								{t("fresh")}
							</button>
						</>
					)}
				</div>
				{busy && <p role="status">{t("working")}</p>}
				{failed && <p role="alert">{t("failed")}</p>}
			</div>
			{worlds.map((w) => (
				<section className={panel} key={w.id}>
					<h2 className="break-words font-medium text-base">
						{title(w)}{" "}
						{w.id === worldId && <span className="text-green-700">· {t("current")}</span>}
					</h2>
					{!!w.created && (
						<p className="text-neutral-500 text-xs">
							{new Date(w.created).toLocaleString()} ·{" "}
							{t(w.fork ? "fork" : w.source ? "copyLabel" : "fresh")}
						</p>
					)}
					<div className="flex gap-5 text-[#576b95]">
						{w.id !== worldId && (
							<button
								type="button"
								className="min-h-10"
								onClick={() => void run(() => enterWorld(w.id))}
							>
								{t("enter")}
							</button>
						)}
						<button
							className="min-h-10"
							type="button"
							onClick={(e) => {
								setEditing(w);
								setName(title(w));
								e.currentTarget.closest("fieldset")?.scrollIntoView({ block: "start" });
							}}
						>
							{t("rename")}
						</button>
						{w.id !== worldId && w.id !== homeWorld && (
							<button className="ml-auto text-red-700" type="button" onClick={() => setDeleting(w)}>
								{t("remove")}
							</button>
						)}
					</div>
					{deleting?.id === w.id && (
						<div>
							<p>{t("deleteHint")}</p>
							<div className="flex justify-between">
								<button type="button" onClick={() => setDeleting(undefined)}>
									{t("cancel")}
								</button>
								<button
									className="min-h-10 text-red-700"
									type="button"
									onClick={() => void run(() => deleteWorld(w.id))}
								>
									{t("confirmDelete")}
								</button>
							</div>
						</div>
					)}
				</section>
			))}
		</fieldset>
	);
}
