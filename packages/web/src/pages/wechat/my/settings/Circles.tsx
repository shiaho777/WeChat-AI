import { ENV_API_BASE_URL } from "@/consts";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink } from "@/router/navigation";
import { circleDirectory, saveCircle, setCircleEnabled } from "@/services/circleStore";
import type { Sharing } from "@/services/socialStory";
import { allProfilesAtom } from "@/stateV2/profile";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { Switch } from "antd";
import { useAtom, useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { changeAgentChannel } from "../../characters/agentAutomation";
import {
	getAgentChannel,
	reactsToEvents,
	supportsBackgroundContact,
} from "../../characters/automationPreferences";
import { agentAutomationSettingsAtom } from "../../characters/automationPreferences";
import { groupNameLimit, maxGroupMembers } from "../../group/groupState";
import { useSwitchAccount } from "./Accounts";
import { settingsEditorClass as field } from "./SettingsList";
import { type Person, button, panel } from "./continuityFields";

type Room = Awaited<ReturnType<typeof circleDirectory>>[number];
const link = "text-[#576b95] py-1";
export default function Circles({ people }: { people: Person[] }) {
	const { i18n } = useTranslation();
	const t = (key: string, params: Record<string, unknown> = {}) =>
		i18n.t(`circles.${key}`, { ...params, interpolation: { escapeValue: false } });
	const rooms = useLiveQueryResult(circleDirectory);
	const [editing, edit] = useState<Room | "new">();
	const [failed, fail] = useState(false);
	const { enter, pending } = useSwitchAccount();
	const settings = useAtomValue(agentAutomationSettingsAtom);
	const profiles = useAtomValue(allProfilesAtom);
	const models = useAtomValue(apiSettingsAtom);
	const ready = people.filter((p) =>
		profiles.some((a) => a.id === p.id && a.roleplay?.enabled && a.roleplay.persona.trim()),
	);
	const configured = (people: Person[]) =>
		people.some((p) => ENV_API_BASE_URL || resolveRoleplayModel(models, p.id));
	const label = (id: string) => people.find((p) => p.id === id)?.name;
	const time = (at: number) =>
		new Date(at).toLocaleString(i18n.language, {
			month: "short",
			day: "numeric",
			hour: "2-digit",
			minute: "2-digit",
		});
	return (
		<>
			<section className={panel}>
				<div className="flex items-center justify-between">
					<h2 className="font-medium text-[17px]">{t("title")}</h2>
					{!editing && ready.length >= 3 && (
						<button type="button" className={link} onClick={() => edit("new")}>
							＋ {t("create")}
						</button>
					)}
				</div>
				<p className="text-neutral-600 leading-6">{t("hint")}</p>
				{!editing && ready.length < 3 && <p>{t("need")}</p>}
				{settings.paused ? (
					<AppLink to="/wechat/my/settings/agents" className={link}>
						{t("paused")}
					</AppLink>
				) : (
					!configured(ready) && ready.length >= 3 && <p className="text-amber-800">{t("model")}</p>
				)}
				{(failed || rooms?.failed) && <p role="alert">{i18n.t("base.storageWriteError")}</p>}
			</section>
			{editing ? (
				<CircleEditor
					people={ready}
					prior={editing === "new" ? undefined : editing}
					close={() => edit(undefined)}
				/>
			) : (
				rooms?.value?.map((room) => (
					<section key={room.id} className={panel}>
						<div className="flex items-center justify-between gap-3">
							<h3 className="truncate font-medium text-base">{room.name}</h3>
							<Switch
								aria-label={t("run", { name: room.name })}
								checked={room.enabled}
								onChange={async (v) =>
									fail(!(await setCircleEnabled(room.id, v).catch(() => false)))
								}
							/>
						</div>
						<p className="text-[13px] text-neutral-600">
							{room.head
								? t("history", { count: room.head, time: time(room.lastAt) })
								: t("waiting")}{" "}
							·{" "}
							{room.enabled
								? configured(ready.filter((p) => room.members.includes(p.id)))
									? t("autonomous")
									: t("model")
								: t("stopped")}
						</p>
						<div className="flex flex-wrap gap-y-2">
							{room.members.map((id) => (
								<button
									key={id}
									type="button"
									disabled={pending}
									aria-label={t("visit", { name: label(id) })}
									onClick={() => void enter(id, room.id)}
									className="flex w-1/4 flex-col items-center gap-1 text-xs"
								>
									<UserAvatar id={id} className="size-11 rounded-md" />
									<span className="w-full truncate px-1">{label(id)}</span>
								</button>
							))}
						</div>
						{room.sharing === "off" ? (
							<button type="button" onClick={() => edit(room)} className={link}>
								{i18n.t("circleStory.configure")}
							</button>
						) : (
							<CircleChannels room={room} people={people} />
						)}
						<div className="flex items-center justify-between border-black/5 border-t pt-2">
							<span className="text-neutral-500 text-xs">{t("switch")}</span>
							<AppLink
								className={link}
								to={`/wechat/my/settings/worlds?tab=graph&center=${encodeURIComponent(room.members[0])}`}
							>
								{i18n.t("world.graph")}
							</AppLink>
							<button type="button" className={link} onClick={() => edit(room)}>
								{t("manage")}
							</button>
						</div>
					</section>
				))
			)}
		</>
	);
}

function CircleEditor({
	people,
	prior,
	close,
}: { people: Person[]; prior?: Room; close: () => void }) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "circles" });
	const [members, setMembers] = useState(prior?.members ?? []);
	const [name, setName] = useState(prior?.name ?? "");
	const [premise, setPremise] = useState(prior?.premise ?? "");
	const [publicTopic, setPublicTopic] = useState(prior?.publicTopic ?? "");
	const [sharing, share] = useState<Sharing>(prior?.sharing ?? "both");
	const [feedback, setFeedback] = useState(!!prior?.feedback);
	const [sideChats, allow] = useState(!!prior?.sideChats);
	const minutes = prior?.minutes ?? 360;
	const [busy, setBusy] = useState(false);
	const [failed, fail] = useState(false);
	return (
		<form
			className={panel}
			onSubmit={async (e) => {
				e.preventDefault();
				setBusy(true);
				const saved = await saveCircle(
					{
						name,
						premise,
						publicTopic,
						sharing,
						feedback,
						sideChats,
						members,
						minutes,
						enabled: prior?.enabled ?? true,
					},
					prior,
				).catch(() => false);
				if (saved) close();
				else {
					fail(true);
					setBusy(false);
				}
			}}
		>
			<div className="flex items-center justify-between">
				<h3 className="font-medium text-base">{prior ? t("manage") : t("create")}</h3>
				<button className={link} type="button" onClick={close}>
					{t("cancel")}
				</button>
			</div>
			{!prior && (
				<div className="flex flex-wrap gap-2">
					{["zine", "film", "craft"].map((k) => (
						<button
							type="button"
							key={k}
							className="rounded-md bg-[#eff7f1] px-2 py-2 text-[#187445] text-[13px]"
							onClick={() => {
								setName(t(k));
								setPremise(t(`${k}Story`));
							}}
						>
							{t(k)}
						</button>
					))}
				</div>
			)}
			<input
				required
				aria-label={t("name")}
				placeholder={t("name")}
				value={name}
				maxLength={groupNameLimit}
				onChange={(e) => setName(e.target.value)}
				className={field}
			/>
			<textarea
				aria-label={t("premise")}
				placeholder={t("premise")}
				value={premise}
				rows={3}
				maxLength={500}
				onChange={(e) => setPremise(e.target.value)}
				className={field}
			/>
			{prior ? (
				<p className="text-neutral-500 text-xs">{t("membership")}</p>
			) : (
				<fieldset>
					<legend className="pb-1 text-neutral-500 text-xs">
						{t("pick")} · {members.length}/{maxGroupMembers}
					</legend>
					<div className="grid max-h-48 grid-cols-2 gap-x-3 overflow-y-auto">
						{people.map((p) => (
							<label key={p.id} className="flex min-h-12 items-center gap-2">
								<input
									type="checkbox"
									className="size-4 shrink-0 accent-[#07c160]"
									checked={members.includes(p.id)}
									disabled={members.length >= maxGroupMembers && !members.includes(p.id)}
									onChange={(e) =>
										setMembers(
											e.target.checked ? [...members, p.id] : members.filter((id) => id !== p.id),
										)
									}
								/>
								<UserAvatar id={p.id} className="size-8 shrink-0 rounded" />
								<span className="truncate">{p.name}</span>
							</label>
						))}
					</div>
				</fieldset>
			)}

			<label className="flex items-center gap-2">
				<input type="checkbox" checked={sideChats} onChange={(e) => allow(e.target.checked)} />
				{t("side")}
			</label>
			<fieldset className="space-y-2 border-black/5 border-t pt-3">
				<legend className="pr-2 font-medium">{i18n.t("circleStory.title")}</legend>
				<div className="flex rounded-lg bg-wechatField p-1">
					{(["off", "chat", "both"] as const).map((k) => (
						<button
							type="button"
							key={k}
							className="min-h-10 flex-1 rounded-md px-1 text-[13px] aria-pressed:bg-white aria-pressed:text-[#187445] aria-pressed:shadow-sm"
							aria-pressed={sharing === k}
							onClick={() => share(k)}
						>
							{i18n.t(`circleStory.${k}`)}
						</button>
					))}
				</div>
				<p className="text-neutral-600 text-xs leading-5">{i18n.t(`circleStory.${sharing}Hint`)}</p>
				{sharing === "both" && (
					<label className="flex items-start gap-2 pt-1">
						<input
							type="checkbox"
							className="mt-1 shrink-0"
							checked={feedback}
							onChange={(e) => setFeedback(e.target.checked)}
						/>
						{i18n.t("circleStory.feedback")}
					</label>
				)}
			</fieldset>
			<label className="block space-y-2">
				<span>{t("topic")}</span>
				<input
					className={field}
					maxLength={100}
					placeholder={t("example")}
					value={publicTopic}
					onChange={(e) => setPublicTopic(e.target.value)}
				/>
			</label>
			<p className="text-neutral-500 text-xs leading-5">{t("privacy")}</p>
			{failed && <p role="alert">{t("error")}</p>}
			<button
				className={`${button} w-full`}
				type="submit"
				disabled={busy || (!prior && members.length < 3) || !name.trim()}
			>
				{prior ? i18n.t("base.save") : t("start")}
			</button>
		</form>
	);
}

function CircleChannels({ room, people }: { room: Room; people: Person[] }) {
	const { t } = useTranslation(undefined, { keyPrefix: "circleStory" });
	const [settings, update] = useAtom(agentAutomationSettingsAtom);
	const ways =
		room.sharing === "both"
			? (["initiative", "moment", "comment", "responsive"] as const)
			: (["initiative", "responsive"] as const);
	const ready = room.members.filter(
		(id) =>
			supportsBackgroundContact(settings, id) ||
			(room.sharing === "both" && getAgentChannel(settings, id, "moment").enabled),
	);
	return (
		<details className="rounded-lg bg-[#f6f8f7] px-3 text-[13px]">
			<summary className="cursor-pointer py-3 text-[#476387]">
				{t(room.sharing)} · {ready.length ? t("enabled", { count: ready.length }) : t("enable")}
			</summary>
			<p className="pb-3 text-neutral-600 text-xs leading-5">{t("channelHint")}</p>
			{room.members.map((id) => {
				const name = people.find((p) => p.id === id)?.name;
				return (
					<div key={id} className="border-black/5 border-t py-2">
						<p className="truncate font-medium">{name}</p>
						<div className="mt-1.5 flex flex-wrap gap-1.5">
							{ways.map((action) => {
								const enabled =
									action === "responsive"
										? reactsToEvents(settings, id)
										: action === "initiative"
											? supportsBackgroundContact(settings, id)
											: getAgentChannel(settings, id, action).enabled;
								return (
									<button
										key={action}
										type="button"
										className="min-h-9 rounded-md border border-black/10 bg-white px-2 text-neutral-600 text-xs aria-pressed:border-[#b9dfca] aria-pressed:bg-[#e2f5ea] aria-pressed:text-[#10743a]"
										aria-pressed={enabled}
										aria-label={`${name} · ${t(action)}`}
										onClick={() =>
											update((s) =>
												action === "responsive"
													? {
															...s,
															characters: {
																...s.characters,
																[id]: { ...s.characters[id], responsive: !enabled },
															},
														}
													: changeAgentChannel(s, id, action, { enabled: !enabled }),
											)
										}
									>
										{enabled ? "✓ " : ""}
										{t(action)}
									</button>
								);
							})}
						</div>
					</div>
				);
			})}
		</details>
	);
}
