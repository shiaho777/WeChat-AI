import useLiveQueryResult from "@/db/useLiveQueryResult";
import { MYSELF_ID } from "@/faker/wechat/user";
import { togetherPath } from "@/router/paths";
import { readLife } from "@/services/characterLife";
import { allFollowUps } from "@/services/privateFollowUp";
import { contactMemoryDirectoryPath } from "@/stateV2/contactMemory";
import { allProfilesAtom } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { Switch } from "antd";
import { useAtom, useAtomValue } from "jotai";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
	agentActions,
	agentAutomationRuntimeAtom,
	agentAutomationSettingsAtom,
	agentAutomationUnavailableAtom,
	changeAgentChannel,
	getAgentChannel,
	nextAgentActivity,
} from "../../characters/agentAutomation";
import { agentDestination, canRunAgent } from "../../characters/agentWorkspace";
import { contactEnabled } from "../../characters/automationPreferences";
import { isCharacterAwake } from "../../characters/card";
import { availableAttempts } from "../../characters/dailyUsage";
import { groupPath } from "../../group/groupState";
import { ProfileRow } from "../profile-edit/ProfilePage";
import { ActorBudget, AutomationBudget } from "./AutomationBudget";
import OfflineLife from "./OfflineLife";
import { PlanControls } from "./PlanControls";
import QuietHoursSettings from "./QuietHoursSettings";
import { settingsHistoryBackState } from "./SettingsHeader";
import { SettingsGroup, SettingsList, SettingsRow } from "./SettingsList";

export default function AgentAutomationSettings() {
	const plans = useLiveQueryResult(allFollowUps)?.value ?? [];
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "wechatPage.agent" });
	const { t: group } = useTranslation(undefined, { keyPrefix: "wechatPage.group" });
	const { t: memory } = useTranslation(undefined, { keyPrefix: "wechatPage.contactMemory" });
	const [settings, setSettings] = useAtom(agentAutomationSettingsAtom);
	const runtime = useAtomValue(agentAutomationRuntimeAtom);
	const unavailable = useAtomValue(agentAutomationUnavailableAtom);
	const { t: c } = useTranslation(undefined, { keyPrefix: "continuity" });
	const people = useAtomValue(allProfilesAtom);
	const busy = useLiveQueryResult(
		useCallback(
			async () =>
				Object.fromEntries(
					await Promise.all(
						people.map(async (p) => [p.id, (await readLife(p.id))?.current.busyUntil ?? 0]),
					),
				),
			[people],
		),
	)?.value;
	const profiles = people.filter((profile) => profile.id !== MYSELF_ID);
	const now = worldNow();
	const formatDate = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
		month: "numeric",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	});

	return (
		<SettingsList title={t("automation")} back="/wechat/my/settings">
			<SettingsGroup>
				<ProfileRow
					flat
					to="/wechat/my/settings/agents/continuity"
					label={c("title")}
					description={c("intro")}
				/>
				<ProfileRow
					flat
					to={groupPath}
					label={group("title")}
					description={group("settingsDescription")}
				/>
				<ProfileRow
					flat
					to={contactMemoryDirectoryPath}
					state={settingsHistoryBackState}
					label={memory("title")}
				/>
				<ProfileRow
					flat
					to="/wechat/my/settings/agents/memories"
					label={t("memories")}
					description={t("memoryDescription")}
				/>
				<ProfileRow
					flat
					to="/wechat/my/settings/agents/drafts"
					label={t("title")}
					description={t("manualDescription")}
				/>
			</SettingsGroup>

			<OfflineLife />
			<AutomationBudget />
			<QuietHoursSettings />
			<SettingsGroup
				footer={
					<>
						<p>{t("automaticHelp")}</p>
						<p>{t("commentHelp")}</p>

						{unavailable && (
							<p role="alert" className="text-red-700">
								{t("storageFailed")}
							</p>
						)}
					</>
				}
			>
				<SettingsRow
					label={t("pauseAll")}
					control={
						<Switch
							aria-label={t("pauseAll")}
							checked={settings.paused}
							onChange={(paused) => setSettings((current) => ({ ...current, paused }))}
						/>
					}
				/>
				<SettingsRow
					label={c("proactive")}
					description={c("proactiveHint")}
					control={
						<Switch
							aria-label={c("proactive")}
							checked={contactEnabled(settings)}
							onChange={(proactive) => setSettings((current) => ({ ...current, proactive }))}
						/>
					}
				/>
				<SettingsRow
					label={c("events")}
					description={c("eventHint")}
					control={
						<Switch
							aria-label={c("events")}
							checked={!!settings.events}
							onChange={(events) =>
								setSettings((current) => ({
									...current,
									events,
									characters: Object.fromEntries(
										Object.entries(current.characters).map(([id, entry]) => [
											id,
											{ ...entry, responsive: undefined },
										]),
									),
								}))
							}
						/>
					}
				/>
			</SettingsGroup>

			<section className="space-y-2.5">
				<h2 className="px-4 text-neutral-600 text-sm">{t("characterActivity")}</h2>
				{!profiles.length && (
					<SettingsGroup>
						<ProfileRow flat to="/wechat/contacts" label={t("emptyCharacters")} />
					</SettingsGroup>
				)}
				{profiles.map((profile) => {
					const name = profile.remark || profile.nickname;
					const related = plans.filter((item) => item.characterId === profile.id);
					const active = related.filter((p) => !p.state);
					const history = related.filter((p) => p.state);
					const plan = active[0];
					const blocked = settings.paused
						? "paused"
						: !availableAttempts(settings, runtime, now, profile.id)
							? "limit"
							: !isCharacterAwake(profile.roleplay, now)
								? "asleep"
								: (busy?.[profile.id] ?? 0) > now
									? "busy"
									: undefined;
					return (
						<SettingsGroup key={profile.id}>
							<SettingsRow
								label={<h3 className="font-medium">{name}</h3>}
								icon={<UserAvatar id={profile.id} size="small" className="size-8" />}
							/>
							<ProfileRow
								flat
								to={togetherPath(profile.id)}
								state={settingsHistoryBackState}
								label={i18n.t("together.title")}
							/>
							{canRunAgent(profile) && <ActorBudget id={profile.id} name={name} />}
							{canRunAgent(profile) ? (
								agentActions.map((action) => {
									const label = t(action);
									const channel = getAgentChannel(settings, profile.id, action);
									const next = nextAgentActivity(
										settings,
										runtime,
										profile.id,
										action,
										now,
										action === "initiative" ? plan : undefined,
									);
									const labels = { name, channel: label, interpolation: { escapeValue: false } };
									return (
										<SettingsRow
											key={action}
											label={label}
											description={
												!channel.enabled
													? c("off")
													: blocked
														? c(blocked)
														: next === undefined
															? undefined
															: t("nextActivity", {
																	time: formatDate.format(next),
																	interpolation: { escapeValue: false },
																})
											}
											control={
												<>
													<Switch
														aria-label={t("channelSwitch", labels)}
														checked={channel.enabled}
														onChange={(enabled) =>
															setSettings((current) =>
																changeAgentChannel(current, profile.id, action, { enabled }),
															)
														}
													/>
												</>
											}
										/>
									);
								})
							) : (
								<ProfileRow
									flat
									to={`/wechat/conversation/${encodeURIComponent(profile.id)}`}
									label={t("configureCharacter")}
								/>
							)}
							{active.map((item) => (
								<PlanControls key={item.id} plan={item} />
							))}
							{!!history.length && (
								<details>
									<summary className="px-4 py-3 text-neutral-600 text-sm">
										{c("history")} · {history.length}
									</summary>
									{history.map((item) => (
										<PlanControls key={item.id} plan={item} />
									))}
								</details>
							)}
						</SettingsGroup>
					);
				})}
			</section>

			<SettingsGroup title={t("activityLog")}>
				{runtime.activity.length ? (
					runtime.activity.map((event) => {
						const profile = profiles.find((item) => item.id === event.characterId);
						const peer = profiles.find((p) => p.id === event.meeting?.peer);
						const action = event.meeting
							? i18n.t("companions.meetLog")
							: event.liked
								? i18n.t("together.liked")
								: t(event.action);
						const label = `${profile?.remark || profile?.nickname || t("unavailable")} · ${action}`;
						const status = t(
							event.result === "published"
								? "autoPublished"
								: event.result === "failed"
									? "autoFailed"
									: "autoSkipped",
						);
						const description = [
							status,
							event.meeting
								? event.result === "published" &&
									i18n.t(
										event.meeting.stage === "answer"
											? "companions.accepted"
											: "companions.requested",
										{ name: peer?.remark || peer?.nickname || t("unavailable") },
									)
								: event.trigger && c(event.trigger),
							event.continued && c("continued"),
							event.reason && c(event.reason),
							event.model,
							event.retryAt && `${c("retry")} ${formatDate.format(event.retryAt)}`,
							event.preview,
						]
							.filter(Boolean)
							.join(" · ");
						const time = (
							<time
								key={event.id}
								className="text-neutral-600 text-xs"
								dateTime={new Date(event.at).toISOString()}
							>
								{formatDate.format(event.at)}
							</time>
						);
						return event.result === "published" &&
							profile &&
							event.trigger !== "peer" &&
							event.trigger !== "circle" ? (
							<ProfileRow
								key={event.id}
								flat
								to={
									event.trigger === "call"
										? "/wechat/my/settings/worlds?tab=calls"
										: agentDestination(event)
								}
								label={label}
								description={description}
								value={time}
							/>
						) : (
							<SettingsRow key={event.id} label={label} description={description} control={time} />
						);
					})
				) : (
					<SettingsRow
						label={<span className="text-neutral-600 text-sm">{t("emptyActivity")}</span>}
					/>
				)}
			</SettingsGroup>
		</SettingsList>
	);
}
