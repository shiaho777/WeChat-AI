import { sameTimeline, sharedWorld } from "@/services/sceneWorld";
import type { Connection, WorldChanges } from "@/services/worldBonds";
import { activeAccount, primaryAccount } from "@/stateV2/identity";
import { type IRoleplaySettings, allProfilesAtom } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import { Input, Switch } from "antd";
import { useAtomValue } from "jotai";
import { useId } from "react";
import { useTranslation } from "react-i18next";

type Identity = IRoleplaySettings["sceneIdentity"];

export default function WorldFields({
	id,
	name,
	role,
	changes,
	edit,
	choose,
}: {
	id: string;
	name: string;
	role: IRoleplaySettings;
	changes: WorldChanges;
	edit: (changes: WorldChanges) => void;
	choose?: (identity: Identity) => void;
}) {
	const profiles = useAtomValue(allProfilesAtom);
	const prefix = useId();
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "companions" });
	if (
		id === primaryAccount ||
		id === activeAccount ||
		(role.sceneIdentity && role.sceneIdentity.owner !== activeAccount)
	)
		return null;
	const original = profiles.find((p) => p.id === id)?.roleplay;
	const custom = !role.starterId;
	const people = profiles.filter(
		(p) =>
			p.id !== primaryAccount &&
			p.id !== activeAccount &&
			p.roleplay?.sceneIdentity?.owner === activeAccount &&
			sharedWorld(p.roleplay),
	);
	const members = people.filter(
		(p) =>
			p.id !== id && sameTimeline(role, p.roleplay) && (custom || p.roleplay?.sceneIdentity?.world),
	);
	if (!custom && !members.length) return null;
	const current = role.sceneIdentity;
	const key = (world: string, track = 1) => JSON.stringify([world, track]);
	const worlds = new Map<string, { identity: Identity; label: string; names: string[] }>();
	for (const p of people) {
		const world = sharedWorld(p.roleplay)!;
		const track = p.roleplay?.sceneIdentity?.track ?? 1;
		const code = key(world, track);
		if (!worlds.has(code))
			worlds.set(code, {
				identity: {
					owner: activeAccount,
					mode: "self",
					world,
					track,
					since: p.roleplay?.sceneIdentity?.since,
					setting: p.roleplay?.sceneIdentity?.setting,
					discoverSince: p.roleplay?.sceneIdentity?.discoverSince,
				},
				label: world.startsWith("oc:")
					? world.slice(3)
					: t(world === "scouts" ? "scouts" : "toOh") +
						(track > 1 ? ` · ${i18n.t("start.world.branch", { n: track })}` : ""),
				names: [],
			});
		worlds.get(code)!.names.push(p.nickname);
	}
	const code = current?.world ? key(sharedWorld(role) ?? current.world, current.track) : "";
	const selected = code && (!worlds.has(code) || current?.since === undefined) ? "new" : code;
	const set = (identity: Identity) => {
		edit({});
		choose?.(identity);
	};
	const moved = original?.sceneIdentity?.world && !sameTimeline(original, role);
	const person = name.trim() || t("character");
	return (
		<section className="space-y-2 rounded-lg border border-black/10 p-3 text-sm">
			{custom && (
				<>
					<label className="block font-medium" htmlFor={prefix}>
						{t("title")}
					</label>
					<select
						id={prefix}
						className="min-h-10 w-full min-w-0 rounded-md bg-wechatField px-2 text-base"
						value={selected}
						onChange={(e) =>
							set(
								e.target.value === "new"
									? { owner: activeAccount, mode: "self", world: "oc:", track: 1 }
									: worlds.get(e.target.value)?.identity,
							)
						}
					>
						<option value="">{t("solo")}</option>
						{Array.from(worlds, ([value, world]) => (
							<option value={value} key={value}>
								{world.label} · {world.names.slice(0, 3).join("、")}
							</option>
						))}
						<option value="new">{t("create")}</option>
					</select>
					{selected === "new" && (
						<Input
							maxLength={40}
							aria-label={t("name")}
							placeholder={t("name")}
							value={current?.world?.slice(3)}
							onChange={(e) => set({ ...current!, world: `oc:${e.target.value}` })}
						/>
					)}
					<p className="text-neutral-500 text-xs leading-5">{t("hint")}</p>
					{current?.world?.startsWith("oc:") && (
						<label className="block">
							{t("setting")}
							<Input.TextArea
								rows={2}
								maxLength={400}
								readOnly={worlds.has(code) && !sameTimeline(role, original)}
								value={
									(worlds.has(code) && !sameTimeline(role, original)
										? worlds.get(code)?.identity?.setting
										: current.setting) ?? ""
								}
								placeholder={t("settingHint")}
								onChange={(e) => choose?.({ ...current, setting: e.target.value })}
							/>
						</label>
					)}
					{selected === "new" && worlds.has(code) && (
						<p className="text-wechatLink-1">{t("existing")}</p>
					)}
					{moved && (
						<p className="text-amber-800" role="status">
							{t("leave")}
						</p>
					)}
				</>
			)}
			{current && sharedWorld(role) && (
				<div className="space-y-1 border-black/5 border-t pt-2">
					<div className="flex min-h-10 items-center justify-between gap-2">
						<label htmlFor={`${prefix}-meet`}>{t("discover")}</label>
						<Switch
							id={`${prefix}-meet`}
							checked={!!current.discoverSince}
							onChange={(v) => choose?.({ ...current, discoverSince: v ? worldNow() : 0 })}
						/>
					</div>
					<p className="text-neutral-500 text-xs leading-5">{t("discoverHint")}</p>
				</div>
			)}
			{members.length > 0 && <p className="font-medium">{t("links")}</p>}
			{members.map((p) => {
				const saved = role.scenePeers?.[p.id];
				const value = Object.prototype.hasOwnProperty.call(changes, p.id)
					? changes[p.id]
					: saved
						? {
								label: saved.label,
								view: saved.view,
								other: p.roleplay?.scenePeers?.[id]?.view ?? "",
								chat: saved.chat,
							}
						: null;
				const update = (patch: Partial<Connection>) =>
					edit({
						...changes,
						[p.id]: { label: "", view: "", other: "", chat: false, ...value, ...patch },
					});
				const peer = p.nickname;
				return (
					<div className="space-y-2 border-black/5 border-t py-1" key={p.id}>
						<div className="flex min-h-10 items-center justify-between gap-2">
							<label className="min-w-0 break-words" htmlFor={prefix + p.id}>
								{t("knows", { name: peer })}
								{members.some((m) => m !== p && m.nickname === peer) && (
									<span className="ml-1 text-neutral-500">{p.wechat}</span>
								)}
							</label>
							<Switch
								id={prefix + p.id}
								checked={!!value}
								onChange={(v) => (v ? update({}) : edit({ ...changes, [p.id]: null }))}
							/>
						</div>
						{value && (
							<>
								<label className="block">
									{t("bond")}
									<Input
										value={value.label}
										placeholder={t("example")}
										maxLength={350}
										onChange={(e) => update({ label: e.target.value })}
									/>
								</label>
								{(["view", "other"] as const).map((side, i) => (
									<label className="block" key={side}>
										{t("view", { a: i ? peer : person, b: i ? person : peer })}
										<Input.TextArea
											rows={2}
											maxLength={400}
											aria-label={t("view", { a: i ? peer : person, b: i ? person : peer })}
											placeholder={t("private")}
											value={value[side]}
											onChange={(e) => update({ [side]: e.target.value })}
										/>
									</label>
								))}
								<div className="flex min-h-10 items-center justify-between gap-2">
									<label htmlFor={`${prefix + p.id}chat`}>{i18n.t("continuity.enablePair")}</label>
									<Switch
										id={`${prefix + p.id}chat`}
										checked={value.chat}
										onChange={(chat) => update({ chat })}
									/>
								</div>
								<p className="text-neutral-500 text-xs leading-5">{t("cost")}</p>
							</>
						)}
					</div>
				);
			})}
		</section>
	);
}
