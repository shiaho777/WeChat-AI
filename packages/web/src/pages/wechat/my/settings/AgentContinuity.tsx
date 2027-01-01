import useLiveQueryResult from "@/db/useLiveQueryResult";
import { type LifeLog, lifeFields, lifeToday, readLife, saveLife } from "@/services/characterLife";
import { localTime } from "@/services/privateFollowUp";
import { activeAccount, primaryAccount } from "@/stateV2/identity";
import { allProfilesAtom } from "@/stateV2/profile";
import { useAtomValue } from "jotai";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { type Bond, decideInvite, readBonds, saveBond } from "../../characters/independentSocial";
import { readGroupRooms } from "../../group/groupState";
import Circles from "./Circles";
import { SettingsList, settingsEditorClass as field } from "./SettingsList";
import Usage from "./Usage";
import { type Person, button, panel } from "./continuityFields";

const tabs = ["life", "social", "usage"] as const;
export default function AgentContinuity() {
	const { t } = useTranslation(undefined, { keyPrefix: "continuity" });
	const [tab, setTab] = useState<(typeof tabs)[number]>(
		new URLSearchParams(location.search).get("tab") === "social" ? "social" : "life",
	);
	const people = useAtomValue(allProfilesAtom)
		.filter((p) => p.id !== activeAccount)
		.map((p) => ({ id: p.id, name: p.remark || p.nickname }));
	return (
		<SettingsList title={t("title")} back="/wechat/my/settings/agents">
			<div className="mx-3 flex rounded-lg bg-black/5 p-1">
				{tabs.map((item) => (
					<button
						key={item}
						type="button"
						aria-pressed={item === tab}
						onClick={() => setTab(item)}
						className="min-h-10 flex-1 rounded-md text-sm aria-pressed:bg-white"
					>
						{t(item)}
					</button>
				))}
			</div>
			{tab === "usage" ? (
				<Usage people={people} />
			) : tab === "social" ? (
				<Social people={people.filter((p) => p.id !== primaryAccount)} />
			) : people.length ? (
				<Life people={people} />
			) : (
				<p className={panel}>{t("empty")}</p>
			)}
		</SettingsList>
	);
}
function Life({ people }: { people: Person[] }) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "continuity" });
	const [actor, setActor] = useState(people[0].id);
	const result = useLiveQueryResult(
		useCallback(async () => (await readLife(actor)) ?? null, [actor]),
	);
	return (
		<>
			<div className={panel}>
				<select
					className={field}
					value={actor}
					aria-label={t("actor")}
					onChange={(e) => setActor(e.target.value)}
				>
					{people.map((p) => (
						<option key={p.id} value={p.id}>
							{p.name}
						</option>
					))}
				</select>
			</div>
			{result?.failed ? (
				<p role="alert">{i18n.t("base.storageWriteError")}</p>
			) : (
				result && (
					<LifeForm key={`${actor}-${result.value?.current.at}`} actor={actor} log={result.value} />
				)
			)}
		</>
	);
}
function LifeForm({ actor, log }: { actor: string; log?: LifeLog | null }) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "continuity" });
	const [value, setValue] = useState(() =>
		log ? lifeToday(log.current) : ({ at: 0 } as LifeLog["current"]),
	);
	const [failed, setFailed] = useState(false);
	return (
		<>
			<form
				className={panel}
				onSubmit={async (e) => {
					e.preventDefault();
					setFailed(!(await saveLife(actor, value, value.at).catch(() => false)));
				}}
			>
				{value.status && <p>{value.status}</p>}
				{lifeFields.map((key) => (
					<label className="block space-y-1" key={key}>
						<span>{t(key)}</span>
						<input
							className={field}
							maxLength={160}
							value={value[key] ?? ""}
							onChange={(e) => setValue({ ...value, [key]: e.target.value })}
						/>
					</label>
				))}
				<label className="block">
					{t("busyUntil")}
					<input
						type="datetime-local"
						className={field}
						value={value.busyUntil ? localTime(value.busyUntil) : ""}
						onChange={(e) =>
							setValue({
								...value,
								busyUntil: e.target.value ? new Date(e.target.value).getTime() : undefined,
							})
						}
					/>
				</label>
				{(["completed", "share"] as const).map((k) => (
					<label className="flex items-center gap-2" key={k}>
						<input
							type="checkbox"
							checked={!!value[k]}
							onChange={(e) => setValue({ ...value, [k]: e.target.checked })}
						/>
						{t(k === "completed" ? "done" : "share")}
					</label>
				))}
				<p className="text-neutral-600 text-xs">{t("lifeHint")}</p>
				{failed && <p role="alert">{t("invalid")}</p>}
				<button className={button} type="submit">
					{i18n.t("base.save")}
				</button>
			</form>
			{log && (
				<section className={panel}>
					<h2>{t("timeline")}</h2>
					{[log.current, ...log.history].map((row) => (
						<article key={row.at} className="space-y-1 break-words border-black/5 border-t pt-2">
							<time className="text-neutral-500 text-xs">{new Date(row.at).toLocaleString()}</time>
							<p>
								{[
									row.status,
									...lifeFields.map((k) => row[k] && `${t(k)} · ${row[k]}`),
									row.completed && t("done"),
								]
									.filter(Boolean)
									.join(" / ")}
							</p>
						</article>
					))}
				</section>
			)}
		</>
	);
}
function Social({ people }: { people: Person[] }) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "continuity" });
	const bonds = useLiveQueryResult(readBonds);
	return (
		<>
			<Circles people={people} />
			<div className={panel}>
				<h2 className="font-medium text-base">{i18n.t("circles.pairs")}</h2>
				<p className="text-neutral-600 leading-6">{t("socialHint")}</p>
			</div>
			{people.length < 2 ? (
				<p className={panel}>{t("needPair")}</p>
			) : bonds?.failed ? (
				<p role="alert">{t("invalid")}</p>
			) : (
				bonds?.value && (
					<>
						{bonds.value.map((b) => (
							<Pair key={b.id} people={people} bond={b} />
						))}
						<Pair key={bonds.value.length} people={people} />
					</>
				)
			)}
		</>
	);
}
function Pair({ people, bond }: { people: Person[]; bond?: Bond }) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "continuity" });
	const [members, setMembers] = useState<[string, string]>(
		bond?.members ?? [people[0].id, people[1].id],
	);
	const shifts = bond?.members.flatMap(
		(id) => bond.marks?.filter((m) => m.actor === id && m.shift).slice(-1) ?? [],
	);
	const [note, setNote] = useState(bond?.note ?? "");
	const [suggest, setSuggest] = useState(!!bond?.suggest);
	const [enabled, setEnabled] = useState(!!bond?.enabled);
	const minutes = bond?.minutes ?? 360;
	const [failed, setFailed] = useState(false);
	const save = async (remove = false) =>
		setFailed(
			!(await saveBond(members, note, minutes, enabled, remove, bond?.id, suggest).catch(
				() => false,
			)),
		);
	return (
		<form
			className={panel}
			onSubmit={(e) => {
				e.preventDefault();
				void save();
			}}
		>
			<div className="flex items-center gap-2">
				{members.map((id, i) => (
					<select
						className={`${field} min-w-0`}
						key={i === 0 ? "first" : "second"}
						disabled={!!bond}
						aria-label={t("actor") + (i + 1)}
						value={id}
						onChange={(e) =>
							setMembers(i ? [members[0], e.target.value] : [e.target.value, members[1]])
						}
					>
						{people.map((p) => (
							<option key={p.id} value={p.id}>
								{p.name}
							</option>
						))}
					</select>
				))}
			</div>
			{bond && (
				<p>
					{bond.origin && (
						<span className="mb-2 block text-[#576b95]">{i18n.t("circles.origin")}</span>
					)}
					{shifts?.map((shift) => (
						<span key={shift.id} className="mb-1 block">
							{people.find((p) => p.id === shift.actor)?.name} · {i18n.t(`circles.${shift.shift}`)}
						</span>
					))}
					{t("turns")} {bond.turns}
				</p>
			)}
			<textarea
				className={field}
				placeholder={t("bond")}
				aria-label={t("bond")}
				maxLength={350}
				value={note}
				onChange={(e) => setNote(e.target.value)}
			/>

			<label className="flex items-center gap-2">
				<input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
				{t("enablePair")}
			</label>
			<label className="flex items-center gap-2">
				<input type="checkbox" checked={suggest} onChange={(e) => setSuggest(e.target.checked)} />
				{t("suggest")}
			</label>
			{bond?.invite && <Invitation people={people} bond={bond} />}
			{failed && <p role="alert">{t("invalidPair")}</p>}
			<div className="flex justify-between">
				<button className={button} type="submit" disabled={members[0] === members[1]}>
					{bond ? i18n.t("base.save") : t("addPair")}
				</button>
				{bond && (
					<button type="button" className="text-red-700" onClick={() => void save(true)}>
						{t("remove")}
					</button>
				)}
			</div>
		</form>
	);
}

function Invitation({ people, bond }: { people: Person[]; bond: Bond }) {
	const { t } = useTranslation(undefined, { keyPrefix: "continuity" });
	const [failed, setFailed] = useState(false);
	const invite = bond.invite!;
	const room = useLiveQueryResult(readGroupRooms)?.value?.find((r) => r.id === invite.room);
	const decide = async (ok: boolean) =>
		setFailed(!(await decideInvite(bond, ok).catch(() => false)));
	const name = (id: string) => people.find((p) => p.id === id)?.name;
	return (
		<div className="rounded-lg bg-wechatField p-3">
			<p>
				{t("proposal", {
					sender: name(invite.sender),
					recipient: name(invite.recipient),
					room: room?.name ?? "—",
					interpolation: { escapeValue: false },
				})}
			</p>
			<div className="flex justify-between text-[#576b95]">
				<button type="button" className="min-h-10" onClick={() => void decide(false)}>
					{t("dismiss")}
				</button>
				{room && (
					<button type="button" onClick={() => void decide(true)}>
						{t("approve")}
					</button>
				)}
			</div>
			{failed && <p role="alert">{t("invalid")}</p>}
		</div>
	);
}
