import { ENV_API_BASE_URL } from "@/consts";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink } from "@/router/navigation";
import {
	contactMemoryNotePath,
	contactMemoryPath,
	conversationPath,
	friendPath,
} from "@/router/paths";
import { readLife } from "@/services/characterLife";
import { socialPath } from "@/services/circleStore";
import { elapsedScenes, localDay } from "@/services/dailyRoutine";
import { privateFollowUps } from "@/services/privateFollowUp";
import { companions, starterWork, timelineDay } from "@/services/sceneWorld";
import { castTie } from "@/services/starterTies";
import { readContactMemory } from "@/stateV2/contactMemory";
import { activeAccount } from "@/stateV2/identity";
import { allProfilesAtom, profileAtom } from "@/stateV2/profile";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { pausedWorld, worldNow } from "@/stateV2/world";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { Switch } from "antd";
import { useAtom, useAtomValue } from "jotai";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useParams } from "react-router-dom";
import {
	agentActions,
	agentAutomationRuntimeAtom,
	agentAutomationSettingsAtom,
	changeAgentChannel,
	getAgentChannel,
} from "../characters/agentAutomation";
import { canRunAgent } from "../characters/agentWorkspace";
import { reactsToEvents } from "../characters/automationPreferences";
import { isCharacterAwake } from "../characters/card";
import { availableAttempts } from "../characters/dailyUsage";
import { sceneLabel } from "../characters/starters";
import { ProfileRow } from "../my/profile-edit/ProfilePage";
import { ActorBudget } from "../my/settings/AutomationBudget";
import { settingsHistoryBackState } from "../my/settings/SettingsHeader";
import { SettingsGroup, SettingsList, SettingsRow } from "../my/settings/SettingsList";

async function highlights(id: string) {
	const [direct, posts, notes] = await Promise.all(
		(["direct", "moments", "manual"] as const).map((source) =>
			readContactMemory(id, { kind: "private" }, source, {
				words: [
					"#bond",
					"#address",
					"#care",
					"#food",
					"#drink",
					"喜欢",
					"喜歡",
					"约定",
					"约好",
					"提醒",
					"生日",
				],
				limit: 6,
			}),
		),
	);
	return [
		...direct.filter(
			(r) =>
				r.pinned ||
				(r.originals[0]?.role === "user" &&
					["relationship", "promise", "emotion", "preference"].includes(r.layer ?? "")),
		),
		...posts.filter((r) => r.kind === "comment" && r.originals.length > 1),
		...notes,
	]
		.filter((r) => !r.ignored && !r.expired && !r.superseded && !!r.originals[0]?.text)
		.sort((a, b) => b.at - a.at)
		.slice(0, 5);
}

export default function Together() {
	const { id = "" } = useParams();
	const profile = useAtomValue(profileAtom(id));
	const cast = companions(profile?.roleplay, useAtomValue(allProfilesAtom));
	const [settings, update] = useAtom(agentAutomationSettingsAtom);
	const runtime = useAtomValue(agentAutomationRuntimeAtom);
	const model = resolveRoleplayModel(useAtomValue(apiSettingsAtom), id);
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "together" });
	const label = (key: string) => i18n.t(`continuity.${key}`);
	const memories = useLiveQueryResult(useCallback(() => highlights(id), [id]));
	const life = useLiveQueryResult(useCallback(() => readLife(id), [id]))?.value;
	const plans = useLiveQueryResult(useCallback(() => privateFollowUps(id), [id]))?.value;
	const [now, setNow] = useState(worldNow);
	useEffect(() => {
		const tick = () => setNow(worldNow());
		const interval = window.setInterval(tick, 10000);
		window.addEventListener("world-change", tick);
		return () => {
			clearInterval(interval);
			window.removeEventListener("world-change", tick);
		};
	}, []);
	if (!profile || id === activeAccount) return <Navigate to="/wechat/contacts" replace />;
	const entry = settings.characters[id];
	const date = localDay(now);
	const scenes = elapsedScenes(
		life?.days?.find((d) => d.day === date),
		now,
	);
	const state = runtime.routines?.[id];
	const identityLabel = sceneLabel(profile.roleplay);
	const status = !canRunAgent(profile)
		? i18n.t("wechatPage.agent.configureCharacter")
		: !model && !ENV_API_BASE_URL
			? i18n.t("start.missing")
			: settings.paused || pausedWorld()
				? label("paused")
				: !availableAttempts(settings, runtime, now, id)
					? label("limit")
					: !isCharacterAwake(profile.roleplay, now)
						? label("asleep")
						: (life?.current.busyUntil ?? 0) > now
							? label("busy")
							: "";
	const setFlag = (key: "daily" | "responsive" | "inquiry", enabled: boolean) =>
		update((s) => ({
			...s,
			characters: { ...s.characters, [id]: { ...s.characters[id], [key]: enabled } },
		}));
	const format = (at: number) =>
		new Date(at).toLocaleString(i18n.resolvedLanguage, {
			month: "short",
			day: "numeric",
			hour: "2-digit",
			minute: "2-digit",
		});
	const toggle = (key: string, checked: boolean, change: (v: boolean) => void) => (
		<SettingsRow
			key={key}
			label={t(key)}
			description={t(`${key}Hint`)}
			control={<Switch aria-label={t(key)} checked={checked} onChange={change} />}
		/>
	);
	return (
		<SettingsList title={t("title")} back={friendPath(id)} historyBack>
			<SettingsGroup>
				<div className="flex items-center gap-3 px-4 py-4">
					<UserAvatar id={id} className="size-12 shrink-0 rounded-lg" />
					<div className="min-w-0">
						<div className="truncate font-medium text-lg">{profile.remark || profile.nickname}</div>
						<div className="line-clamp-3 break-words text-neutral-500 text-sm">
							{identityLabel ? (
								<>
									{i18n.t(starterWork(profile.roleplay?.starterId))}
									<br />
									{identityLabel}
								</>
							) : (
								profile.roleplay?.relationships?.[activeAccount] || profile.status || t("new")
							)}
						</div>
					</div>
				</div>
				{status && (
					<p role="status" className="px-4 pb-3 text-amber-800 text-sm">
						{status}
					</p>
				)}
			</SettingsGroup>
			{cast.length > 0 && (
				<SettingsGroup
					title={i18n.t("start.world.day", { day: timelineDay(profile.roleplay, now) })}
				>
					{cast.map((peer) => (
						<AppLink
							key={peer.id}
							to={conversationPath(peer.id)}
							className="flex items-center gap-3 px-4 py-3 active:bg-wechatPressed"
						>
							<UserAvatar id={peer.id} className="size-10 shrink-0 rounded-md" />
							<div className="min-w-0 flex-1">
								<div className="truncate text-[16px]">{peer.remark || peer.nickname}</div>
								<div className="text-neutral-500 text-sm">{castTie(profile, peer)?.label}</div>
							</div>
							<span className="text-sm text-wechatLink-1">{i18n.t("daily.open")}</span>
						</AppLink>
					))}
				</SettingsGroup>
			)}
			<SettingsGroup title={t("today")} footer={t("cost")}>
				<ActorBudget id={id} name={profile.remark || profile.nickname} />
				{toggle("daily", !!entry?.daily, (v) => setFlag("daily", v))}
				{entry?.daily &&
					(scenes.length ? (
						<ol className="space-y-3 px-4 py-4">
							{scenes.map((s) => (
								<li key={s.time} className="flex gap-3 text-sm">
									<time className="text-neutral-500 tabular-nums">{s.time}</time>
									<div className="min-w-0 flex-1 border-wechatBrand border-l-2 pl-3">
										<p className="break-words">{s.event}</p>
										<div className="mt-1 text-neutral-500 text-xs">
											{s.mood} · {s.share ? t("share") : t("private")}
										</div>
									</div>
								</li>
							))}
						</ol>
					) : (
						<p className="px-4 py-3 text-neutral-500 text-sm">
							{state?.day === date && state.state === "failed"
								? t("failed")
								: status || t("pending")}
						</p>
					))}
			</SettingsGroup>
			<SettingsGroup title={t("interact")}>
				{agentActions.map((action) =>
					toggle(action, getAgentChannel(settings, id, action).enabled, (enabled) =>
						update((s) => changeAgentChannel(s, id, action, { enabled })),
					),
				)}
				{cast.length > 0 &&
					profile.roleplay?.shareWithPeers !== false &&
					toggle("inquiry", !!entry?.inquiry, (v) => setFlag("inquiry", v))}
				{toggle("responsive", reactsToEvents(settings, id), (v) => setFlag("responsive", v))}
				<ProfileRow
					flat
					to={socialPath}
					state={settingsHistoryBackState}
					label={i18n.t("circles.title")}
				/>
				<ProfileRow
					flat
					to="/wechat/my/settings/agents"
					state={settingsHistoryBackState}
					label={t("settings")}
				/>
			</SettingsGroup>
			{plans?.length ? (
				<SettingsGroup title={t("plans")}>
					{plans.map((plan) => (
						<SettingsRow key={plan.id} label={plan.quote} description={format(plan.at)} />
					))}
				</SettingsGroup>
			) : null}
			<SettingsGroup title={t("past")}>
				{memories?.value?.map((item) => (
					<AppLink
						key={item.id}
						to={item.href}
						state={settingsHistoryBackState}
						className="block border-black/5 border-b px-4 py-3"
					>
						<p className="mb-1 text-neutral-500 text-xs">
							{format(item.at)} ·{" "}
							{item.source === "moments"
								? i18n.t("wechatPage.contactMemory.moments")
								: label(item.layer ?? "original")}
						</p>
						<p className="line-clamp-3 break-words text-[15px]">
							{item.originals[0].author && `${item.originals[0].author} · `}
							{item.edits?.at(-1)?.correction.trim() || item.originals[0].text}
						</p>
					</AppLink>
				))}
				{!memories?.value?.length && (
					<p className="px-4 py-3 text-neutral-500 text-sm">
						{memories?.failed ? i18n.t("base.storageWriteError") : t("empty")}
					</p>
				)}
				<ProfileRow
					flat
					label={i18n.t("wechatPage.contactMemory.add")}
					to={contactMemoryNotePath(id)}
					state={settingsHistoryBackState}
				/>
				<ProfileRow
					flat
					label={t("memory")}
					to={contactMemoryPath(id)}
					state={settingsHistoryBackState}
				/>
			</SettingsGroup>
		</SettingsList>
	);
}
