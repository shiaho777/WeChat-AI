import useLiveQueryResult from "@/db/useLiveQueryResult";
import { changeAgentChannel } from "@/pages/wechat/characters/agentAutomation";
import { canRunAgent } from "@/pages/wechat/characters/agentWorkspace";
import { awayLimit } from "@/services/away";
import { readDevice } from "@/services/hostedLife";
import {
	type Registration,
	bannerAtom,
	changePush,
	disablePush,
	enablePush,
	preparePush,
	testPush,
} from "@/services/notifications";
import { needsInstall, supportsPush } from "@/services/pushPrefs";
import { preferVideo, readCalls, toggleIncoming } from "@/services/virtualCalls";
import { dialogueListAtom } from "@/stateV2/dialogueList";
import { allProfilesAtom } from "@/stateV2/profile";
import { worldSpeed } from "@/stateV2/world";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { Switch } from "antd";
import { useAtom, useAtomValue } from "jotai";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
	agentAutomationSettingsAtom,
	supportsBackgroundContact,
} from "../../characters/automationPreferences";
import NativeSettings from "../../world/NativeSettings";
import { ProfileRow } from "../profile-edit/ProfilePage";
import QuietHoursSettings from "./QuietHoursSettings";
import { SettingsGroup, SettingsList, SettingsRow } from "./SettingsList";

function reason(e: unknown) {
	if ("Notification" in window && Notification.permission === "denied") return "denied";
	if (e instanceof Error) {
		if (e.message === "503") return "unconfigured";
		if (e.message === "403") return "pairAgain";
		if (e.message === "410") return "expired";
		if (e.message === "429") return "slowDown";
		if (e.name === "NotAllowedError") return "permission";
	}
	return "error";
}
function Contacts() {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "notifications" });
	const [settings, set] = useAtom(agentAutomationSettingsAtom);
	const calls = useLiveQueryResult(readCalls)?.value;
	const [failed, fail] = useState(false);
	const contacts = useAtomValue(allProfilesAtom).filter(canRunAgent);
	const chats = useAtomValue(dialogueListAtom);
	const enabled = contacts.filter((c) => supportsBackgroundContact(settings, c.id));
	const summary = enabled.map((c) => c.remark || c.nickname);
	if (!contacts.length) return null;
	return (
		<details className="bg-white">
			<summary className="flex min-h-14 cursor-pointer list-none items-center gap-2 px-4 py-2">
				<span>{t("people")}</span>
				<span className="ml-auto min-w-0 max-w-[46%] truncate text-[15px] text-black/55">
					{summary.length
						? summary.join(i18n.language.startsWith("zh") ? "、" : ", ")
						: t("choose")}
				</span>
			</summary>
			<p className="border-black/5 border-y bg-wechatSurface px-4 py-2 text-neutral-600 text-xs leading-relaxed">
				{t("peopleHint")} {t("callHint")}
			</p>
			{contacts.map((p) => {
				const enabledForPush = supportsBackgroundContact(settings, p.id);
				const name = p.remark || p.nickname;
				const muted = chats.find((d) => d.friendId === p.id)?.isMuted;
				return (
					<div key={p.id}>
						<SettingsRow
							controlClassName="max-w-[66%]"
							label={<span className="block truncate">{name}</span>}
							icon={<UserAvatar id={p.id} className="size-8 rounded-md" />}
							description={muted ? t("muted") : undefined}
							control={
								<Switch
									aria-label={t("allow", { name })}
									checked={enabledForPush}
									onChange={(enabled) =>
										set((old) => changeAgentChannel(old, p.id, "initiative", { enabled }))
									}
								/>
							}
						/>
						{enabledForPush && (
							<div className="flex min-h-11 items-center justify-between gap-2 pr-4 pb-2 pl-14 text-black/60 text-sm">
								{t("calls")}
								<Switch
									aria-label={t("caller", { name })}
									checked={!!calls?.auto.includes(p.id)}
									disabled={!calls}
									onChange={(on) =>
										void toggleIncoming(p.id, on)
											.then(() => fail(false))
											.catch(() => fail(true))
									}
								/>
							</div>
						)}
						{enabledForPush && calls?.auto.includes(p.id) && (
							<div className="flex min-h-11 items-center justify-between gap-2 pr-4 pb-2 pl-14 text-black/60 text-sm">
								{t("videoCalls")}
								<Switch
									aria-label={t("videoCaller", { name })}
									checked={!!calls?.video?.includes(p.id)}
									onChange={(on) =>
										void preferVideo(p.id, on)
											.then((ok) => fail(!ok))
											.catch(() => fail(true))
									}
								/>
							</div>
						)}
					</div>
				);
			})}
			{failed && (
				<p role="alert" className="px-4 text-red-700">
					{t("error")}
				</p>
			)}
		</details>
	);
}
export default function NotificationSettings() {
	const { t } = useTranslation(undefined, { keyPrefix: "notifications" });
	const [banners, show] = useAtom(bannerAtom);
	const device = useLiveQueryResult(readDevice)?.value;
	const settings = useAtomValue(agentAutomationSettingsAtom);
	const muted = useAtomValue(dialogueListAtom).filter((d) => d.isMuted).length;
	const [setup, ready] = useState<Registration>();
	const [busy, wait] = useState(false);
	const [problem, fail] = useState("");
	const [sent, confirm] = useState(false);
	const [revision, refresh] = useState(0);
	const token = device?.token;
	const installed = needsInstall();
	const unsupported = !supportsPush();
	const push = device?.push;
	useEffect(() => {
		if (!device || unsupported || installed) return;
		let stopped = false;
		ready(undefined);
		fail("");
		preparePush(device)
			.then((s) => {
				if (!stopped) ready(s);
			})
			.catch((e) => {
				if (!stopped) fail(reason(e));
			});
		return () => {
			stopped = true;
		};
	}, [token, revision, unsupported, installed]);
	useEffect(() => {
		const focus = () => {
			if (!document.hidden && !busy) refresh((n) => n + 1);
		};
		document.addEventListener("visibilitychange", focus);
		return () => document.removeEventListener("visibilitychange", focus);
	}, [busy]);
	const paused = settings.paused || !awayLimit(settings.awayLimit) || worldSpeed() !== 1;
	const active = !!(push && setup?.subscribed && !push.expired);
	const blocked = "Notification" in window && Notification.permission === "denied";
	const state = installed
		? "install"
		: unsupported
			? "unsupported"
			: !device
				? "pair"
				: blocked
					? "denied"
					: problem ||
						(!setup
							? "loading"
							: push && !active
								? "expired"
								: paused
									? "paused"
									: device.error
										? "error"
										: active
											? "enabled"
											: "ready");
	const run = async (op: () => Promise<unknown>, test = false) => {
		wait(true);
		fail("");
		confirm(false);
		try {
			await op();
			if (test) confirm(true);
			else refresh((n) => n + 1);
		} catch (e) {
			fail(reason(e));
		} finally {
			wait(false);
		}
	};
	const toggle = (
		label: string,
		value: boolean,
		action: (on: boolean) => void,
		disabled = false,
	) => (
		<Switch aria-label={t(label)} checked={value} disabled={busy || disabled} onChange={action} />
	);
	return (
		<SettingsList title={t("title")} back="/wechat/my/settings" historyBack>
			<NativeSettings />
			<QuietHoursSettings />
			<SettingsGroup footer={t("bannerHelp")}>
				<SettingsRow label={t("banner")} control={toggle("banner", banners, show)} />
			</SettingsGroup>
			<SettingsGroup
				title={t("closed")}
				footer={
					<>
						<p role="status" className={state === "enabled" ? "text-green-700" : ""}>
							{t(state)}
						</p>
						{sent && (
							<p role="status" className="text-green-700">
								{t("sent")}
							</p>
						)}
						<p>{t("privacy")}</p>
					</>
				}
			>
				<SettingsRow
					label={t("push")}
					description={t("pushHelp")}
					control={toggle(
						"push",
						active,
						(enabled) => {
							if (device && setup)
								void run(() => (enabled ? enablePush(device, setup) : disablePush(device)));
						},
						!device || !setup || (!active && (blocked || paused)),
					)}
				/>
				{active && device && setup && push && (
					<>
						<SettingsRow
							label={t("preview")}
							description={t("previewHelp")}
							control={toggle(
								"preview",
								push.preview,
								(preview) => void run(() => changePush(device, setup, { preview })),
							)}
						/>
						<SettingsRow
							label={t("moments")}
							description={t("momentsHelp")}
							control={toggle(
								"moments",
								push.moments,
								(moments) => void run(() => changePush(device, setup, { moments })),
							)}
						/>
						<button
							type="button"
							className="min-h-12 w-full text-center text-wechatLink-1 disabled:opacity-50"
							disabled={busy}
							onClick={() => void run(() => testPush(device), true)}
						>
							{t("sendTest")}
						</button>
					</>
				)}
				{push && !active && device && (
					<button
						type="button"
						className="min-h-12 w-full text-red-700"
						disabled={busy}
						onClick={() => void run(() => disablePush(device))}
					>
						{t("stop")}
					</button>
				)}
				{problem && (
					<button
						type="button"
						className="min-h-12 w-full text-wechatLink-1"
						disabled={busy}
						onClick={() => refresh((n) => n + 1)}
					>
						{t("retry")}
					</button>
				)}
			</SettingsGroup>
			<SettingsGroup footer={t("muteHelp", { value: muted })}>
				<Contacts />
				<ProfileRow flat label={t("log")} to="/wechat/my/settings/worlds?tab=calls" />
				<ProfileRow
					flat
					label={t("host")}
					to="/wechat/my/settings/agents#offline-life"
					value={t(device ? "paired" : "configure")}
				/>
				<ProfileRow flat label={t("channels")} to="/wechat/my/settings/agents" />
			</SettingsGroup>
		</SettingsList>
	);
}
