import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink, useAppSearchParams } from "@/router/navigation";
import { conversationPath } from "@/router/paths";
import { readDevice } from "@/services/hostedLife";
import { nativePlatform } from "@/services/nativeVoice";
import { localTime } from "@/services/privateFollowUp";
import {
	changeCall,
	isVideoSession,
	liveCall,
	preferVideo,
	readCalls,
	startCall,
	toggleIncoming,
} from "@/services/virtualCalls";
import { worldNow } from "@/stateV2/world";
import { useAtom } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
	agentAutomationSettingsAtom,
	changeAgentChannel,
	getAgentChannel,
} from "../characters/agentAutomation";
import { settingsEditorClass as field } from "../my/settings/SettingsList";
import { type Person, button, panel } from "../my/settings/continuityFields";
import NativeSettings from "./NativeSettings";
import VideoLookEditor from "./VideoLookEditor";
import { duration } from "./callSummary";

export default function CallLog({ people }: { people: Person[] }) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "world" });
	const result = useLiveQueryResult(readCalls);
	const device = useLiveQueryResult(readDevice)?.value;
	const [query] = useAppSearchParams();
	const [preferences, setPreferences] = useAtom(agentAutomationSettingsAtom);
	const [peer, choose] = useState(
		people.find((p) => p.id === query.get("peer"))?.id ?? people[0]?.id,
	);
	const [onlyPeer, setOnlyPeer] = useState(() => people.some((p) => p.id === query.get("peer")));
	const records = result?.value?.records
		.filter((c) => !onlyPeer || c.peer === peer)
		.sort((a, b) => b.at - a.at);
	const auto = result?.value?.auto.includes(peer);
	const push = !!device?.push && !device.push.expired && !device.error;
	const [time, setTime] = useState(() => localTime(worldNow() + 3600000));
	const [error, setError] = useState(false);
	const run = async (task: Promise<boolean>) => setError(!(await task.catch(() => false)));
	if (!people.length) return <p className={panel}>{t("empty")}</p>;
	const name = (id: string) => people.find((p) => p.id === id)?.name;
	return (
		<>
			<NativeSettings />
			<section className={panel}>
				<select
					className={field}
					aria-label={t("actor")}
					value={peer}
					onChange={(e) => choose(e.target.value)}
				>
					{people.map((p) => (
						<option key={p.id} value={p.id}>
							{p.name}
						</option>
					))}
				</select>
				<div className="grid grid-cols-2 gap-3">
					<button
						className="min-h-10 rounded-lg bg-emerald-50 text-green-700"
						type="button"
						onClick={() => void run(startCall(peer))}
					>
						{t("call")}
					</button>
					<button
						type="button"
						className={button}
						onClick={() => void run(startCall(peer, undefined, undefined, true))}
					>
						{t("videoCall")}
					</button>
				</div>
				<VideoLookEditor
					key={peer}
					peer={peer}
					look={result?.value?.looks?.find((l) => l.peer === peer)}
				/>
				<label className="block">
					{t("arrival")}
					<input
						className={field}
						type="datetime-local"
						value={time}
						onChange={(e) => setTime(e.target.value)}
					/>
				</label>
				<div className="flex items-center justify-between">
					<button
						className="min-h-10 text-[#576b95]"
						type="button"
						onClick={() => void run(startCall(peer, new Date(time).getTime()))}
					>
						{t("schedule")}
					</button>
					<button
						type="button"
						className="min-h-10 text-[#576b95]"
						onClick={() => void run(startCall(peer, new Date(time).getTime(), undefined, true))}
					>
						{t("scheduleVideo")}
					</button>
				</div>
				<label className="flex gap-2">
					<input
						type="checkbox"
						checked={!!auto}
						onChange={(e) => void run(toggleIncoming(peer, e.target.checked))}
					/>
					{t("auto")}
				</label>
				{auto && (
					<label className="flex gap-2">
						<input
							type="checkbox"
							checked={!!result?.value?.video?.includes(peer)}
							onChange={(e) => void run(preferVideo(peer, e.target.checked))}
						/>
						{t("preferVideo")}
					</label>
				)}
				{auto && !getAgentChannel(preferences, peer, "initiative").enabled && (
					<button
						type="button"
						className="min-h-10 text-[#576b95]"
						onClick={() =>
							setPreferences((old) =>
								changeAgentChannel(old, peer, "initiative", { enabled: true }),
							)
						}
					>
						{t("enableChat", { name: name(peer) })}
					</button>
				)}
				{!nativePlatform && <p className="text-neutral-600 text-xs">{t("callHint")}</p>}
				<p className="text-neutral-600 text-xs">{t("historyHint")}</p>
				<AppLink className="block text-[#576b95]" to="/wechat/my/settings/notifications">
					{t(push ? "pushOn" : "pushSetup")}
				</AppLink>
				<AppLink className="block text-[#576b95]" to="/wechat/my/settings/agents">
					{t("settings")}
				</AppLink>
				{(error || result?.failed) && <p role="alert">{t("failed")}</p>}
			</section>
			<section className={panel}>
				<div className="flex items-center justify-between gap-2">
					<h2>{t("log")}</h2>
					<label className="flex min-h-10 items-center gap-2 text-sm">
						<input
							type="checkbox"
							checked={onlyPeer}
							onChange={(e) => setOnlyPeer(e.target.checked)}
						/>
						{i18n.t("daily.contactCalls")}
					</label>
				</div>
				{!records?.length && <p className="text-neutral-500">{t("noHistory")}</p>}
				{records?.map((c) => (
					<article key={c.id} className="space-y-2 border-black/5 border-t pt-3">
						<p>
							{name(c.peer)} ·{" "}
							{c.mediaMode
								? `${t(isVideoSession(c) ? "videoCall" : "call")} · `
								: c.video && `${t("videoCall")} · `}{" "}
							{t(c.incoming ? "incoming" : "outgoing")} ·{" "}
							{c.video &&
								c.answeredAs &&
								`${t(c.answeredAs === "text" ? "textAnswer" : "audioAnswer")} · `}
							{t(c.state)} {c.seconds !== undefined && duration(c.seconds)}
						</p>
						<p className="text-neutral-600 text-xs">{new Date(c.at).toLocaleString()}</p>
						{c.state === "scheduled" && (
							<p className="text-[#576b95] text-xs" role="status">
								{t(push && device?.alarms?.includes(c.id) ? "alarmReady" : "alarmLocal")}
							</p>
						)}
						{!!c.lines.length && (
							<details>
								<summary>{t("transcript")}</summary>
								{c.lines.map((l, i) => (
									<p key={i} className="my-2 break-words">
										{l.role === "user" ? t("me") : name(c.peer)} · {l.content}
									</p>
								))}
							</details>
						)}
						{name(c.peer) && (
							<AppLink
								className="block py-1 text-sm text-wechatLink-1"
								to={conversationPath(c.peer)}
							>
								{i18n.t("daily.open")}
							</AppLink>
						)}
						{!liveCall(c) && (
							<div className="flex justify-between">
								<button
									type="button"
									className="min-h-9 text-[#576b95]"
									onClick={() =>
										void run(startCall(c.peer, undefined, undefined, isVideoSession(c)))
									}
								>
									{t("redial")}
								</button>
								<button
									type="button"
									className="text-red-700"
									onClick={() =>
										void run(changeCall(c.id, c.state === "scheduled" ? "cancel" : "delete"))
									}
								>
									{t(c.state === "scheduled" ? "cancel" : "remove")}
								</button>
							</div>
						)}
					</article>
				))}
			</section>
		</>
	);
}
