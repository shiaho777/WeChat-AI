import useLiveQueryResult from "@/db/useLiveQueryResult";
import { MYSELF_ID } from "@/faker/wechat/user";
import { AppLink as Link } from "@/router/navigation";
import { factLabel, searchableOriginal } from "@/services/messageFacts";
import { lastingOriginals } from "@/services/sceneReports";
import { matchesContact, searchMatches } from "@/services/search";
import {
	type ContactMemoryRecord,
	type ContactMemoryRef,
	type ContactMemorySource,
	contactMemoryDirectoryPath,
	contactMemoryNotePath,
	contactMemoryPath,
	contactMemorySources,
	groupContactMemoryId,
	pinContactMemory,
	readContactMemory,
	readRunsForContact,
	setContactMemoryIgnored,
} from "@/stateV2/contactMemory";
import { layers } from "@/stateV2/memoryLayers";
import { allProfilesAtom, profileAtom } from "@/stateV2/profile";
import SearchField from "@/wechatComponents/Page/SearchField";
import SlateText from "@/wechatComponents/SlateText";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { useAtomValue } from "jotai";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useParams } from "react-router-dom";
import {
	groupMessagePath,
	readGroupMemoryRevision,
	readGroupTracesForContact,
} from "../group/groupState";
import { normalizeChatSearch } from "../index/chatPreferences";
import { ProfileRow, flatDividerClass } from "../my/profile-edit/ProfilePage";
import { settingsHistoryBackState } from "../my/settings/SettingsHeader";
import { SettingsGroup, SettingsList, SettingsRow } from "../my/settings/SettingsList";
import MemoryEditor from "./MemoryEditor";

export function ContactMemoryLinks({ refs }: { refs: ContactMemoryRef[] }) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "wechatPage.contactMemory" });
	if (!refs.length) return <p className="text-neutral-500 text-xs">{t("noReferences")}</p>;
	return (
		<ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-sm">
			{refs.map((ref) => (
				<li key={ref.id}>
					<Link
						to={ref.href}
						state={ref.source === "manual" ? settingsHistoryBackState : undefined}
						className="inline-flex min-h-9 items-center gap-1 text-[#435d80] underline-offset-2 hover:underline"
					>
						{t(ref.source)}
						{ref.reason && <span> · {i18n.t(`continuity.${ref.reason}`)}</span>}
						{ref.revision !== undefined && <span>{t("version", { count: ref.revision })}</span>}
					</Link>
				</li>
			))}
		</ul>
	);
}

export function ContactMemoryDirectory() {
	const profiles = useAtomValue(allProfilesAtom);
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.contactMemory" });
	const [query, setQuery] = useState("");
	const keyword = normalizeChatSearch(query.trim());
	const contacts = profiles.filter(
		(profile) => profile.id !== MYSELF_ID && matchesContact(profile, keyword),
	);
	return (
		<SettingsList title={t("title")} back="/wechat/my/settings" historyBack>
			<Search value={query} onChange={setQuery} label={t("findContact")} />
			<SettingsGroup>
				{contacts.map((profile) => (
					<ProfileRow
						key={profile.id}
						flat
						to={contactMemoryPath(profile.id)}
						state={settingsHistoryBackState}
						label={profile.remark || profile.nickname}
						icon={<UserAvatar id={profile.id} className="size-8 rounded" />}
					/>
				))}
				{!contacts.length && <SettingsRow label={t("emptyContacts")} />}
			</SettingsGroup>
		</SettingsList>
	);
}

function Search({
	value,
	onChange,
	label,
}: { value: string; onChange: (value: string) => void; label: string }) {
	return (
		<div className="px-3">
			<SearchField value={value} onChange={onChange} label={label} />
		</div>
	);
}

export default function ContactMemoryPage() {
	const { id = "" } = useParams();
	const profile = useAtomValue(profileAtom(id));
	const [memoryRevision, refreshMemory] = useState(0);
	const query = useCallback(() => readContactMemory(id), [id, memoryRevision]);
	const result = useLiveQueryResult(query);
	const durableQuery = useCallback(() => lastingOriginals(id), [id, memoryRevision]);
	const durable = useLiveQueryResult(durableQuery);
	const [lastingOnly, setLastingOnly] = useState(false);
	const activityQuery = useCallback(async () => {
		const [contactRuns, groupRuns] = await Promise.all([
			readRunsForContact(id),
			readGroupTracesForContact(id),
		]);
		const groups = await Promise.all(
			groupRuns.map(async (run) => {
				const refs = await Promise.all(
					run.memoryRevisions.map(async ({ id, revision }): Promise<ContactMemoryRef> => {
						const version = await readGroupMemoryRevision(run.roomId, id, revision);
						const seq = version?.sourceSeqs.at(-1);
						return {
							id: groupContactMemoryId(run.roomId, id),
							revision,
							source: "group",
							at: version?.updatedAt ?? run.at,
							href: seq
								? groupMessagePath(run.roomId, seq)
								: `/wechat/groups/${encodeURIComponent(run.roomId)}/settings`,
						};
					}),
				);
				return {
					id: run.id,
					at: run.at,
					scope: "group" as const,
					outputHref: run.outputSeq ? groupMessagePath(run.roomId, run.outputSeq) : undefined,
					result:
						run.result === "failed"
							? ("failed" as const)
							: run.result === "superseded"
								? ("discarded" as const)
								: ("completed" as const),
					refs: [...refs, ...(run.contactMemoryRefs ?? [])],
				};
			}),
		);
		return [...contactRuns, ...groups].sort((a, b) => b.at - a.at).slice(0, 12);
	}, [id]);
	const activity = useLiveQueryResult(activityQuery);
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "wechatPage.contactMemory" });
	const { t: group } = useTranslation(undefined, { keyPrefix: "wechatPage.group" });
	const [search, setSearch] = useState("");
	const [layer, setLayer] = useState("");
	const [source, setSource] = useState<ContactMemorySource>();
	const [limit, setLimit] = useState(20);
	const [saveFailed, setSaveFailed] = useState(false);
	if (!profile || id === MYSELF_ID) return <Navigate replace to={contactMemoryDirectoryPath} />;
	const keyword = normalizeChatSearch(search.trim());
	const kept = (r: ContactMemoryRecord) =>
		!r.ignored &&
		!r.expired &&
		!r.superseded &&
		(r.pinned || r.edits?.at(-1)?.importance === 2 || durable?.value?.has(r.id));
	const records = (result?.value ?? [])
		.filter(
			(record) =>
				(!lastingOnly || kept(record)) &&
				(!layer || record.layer === layer) &&
				(!source || record.source === source) &&
				(!keyword ||
					searchMatches(keyword, record.edits?.at(-1)?.correction ?? "") ||
					record.originals.some((original) =>
						searchMatches(keyword, searchableOriginal(original)),
					)),
		)
		.sort((a, b) => b.at - a.at);
	const date = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
		dateStyle: "medium",
		timeStyle: "short",
	});
	const runs = activity?.value ?? [];

	return (
		<SettingsList
			title={t("contactTitle", { name: profile.remark || profile.nickname })}
			back={contactMemoryDirectoryPath}
			historyBack
		>
			<SettingsGroup footer={<p>{t("help")}</p>}>
				<SettingsRow
					label={profile.remark || profile.nickname}
					icon={<UserAvatar id={id} className="size-9 rounded" />}
					control={
						<Link
							to={contactMemoryNotePath(id)}
							state={settingsHistoryBackState}
							className="min-h-9 py-2 text-[#435d80] text-sm"
						>
							{t("add")}
						</Link>
					}
				/>
			</SettingsGroup>
			<Search
				value={search}
				onChange={(value) => {
					setSearch(value);
					setLimit(20);
				}}
				label={t("search")}
			/>
			<div className="mx-3 flex items-center justify-between gap-2">
				<select
					aria-label={i18n.t("continuity.layer")}
					className="min-h-10 min-w-0 rounded bg-white px-3 text-sm"
					value={layer}
					onChange={(e) => {
						setLayer(e.target.value);
						setLimit(20);
					}}
				>
					<option value="">{i18n.t("continuity.layer")}</option>
					{layers.map((value) => (
						<option key={value} value={value}>
							{i18n.t(`continuity.${value}`)}
						</option>
					))}
				</select>
				<button
					type="button"
					aria-pressed={lastingOnly}
					onClick={() => {
						setLastingOnly(!lastingOnly);
						setLimit(20);
					}}
					className={`min-h-10 rounded px-3 text-sm ${lastingOnly ? "bg-[#dfe8f0] text-[#314f6d]" : "bg-white text-[#435d80]"}`}
				>
					{t("lastingOnly")}
				</button>
			</div>
			{lastingOnly && <p className="mx-4 text-neutral-500 text-xs leading-5">{t("lastingHelp")}</p>}
			<nav aria-label={t("sources")} className="flex flex-wrap gap-1 px-3">
				{([undefined, ...contactMemorySources] as const).map((entry) => (
					<button
						key={entry ?? "all"}
						type="button"
						aria-pressed={entry === source}
						className={`min-h-9 rounded-full px-3 text-sm ${entry === source ? "bg-[#dfe8f0] text-[#314f6d]" : "bg-white text-neutral-700"}`}
						onClick={() => {
							setSource(entry);
							setLimit(20);
						}}
					>
						{t(entry ?? "all")}
					</button>
				))}
			</nav>
			<SettingsGroup>
				{(result?.failed || saveFailed) && (
					<p role="alert" className="px-4 py-3 text-red-700 text-sm">
						{t("loadFailed")}
					</p>
				)}
				{result?.value && !records.length && <SettingsRow label={t("empty")} />}
				{records.slice(0, limit).map((record) => (
					<article key={record.id} className={`relative px-4 py-3 ${flatDividerClass}`}>
						<div className="flex flex-wrap items-center gap-x-2 text-neutral-600 text-xs">
							<span>{t(record.source)}</span>
							{kept(record) && <span className="text-[#196e51]">{t("lasting")}</span>}
							{record.room && <span>{record.room}</span>}
							<span>{t(`visibility_${record.visibility}`)}</span>
							{!!record.at && (
								<time dateTime={new Date(record.at).toISOString()}>{date.format(record.at)}</time>
							)}
							{record.revision && <span>{t("version", { count: record.revision })}</span>}
						</div>
						<MemoryEditor
							key={record.edits?.length}
							contact={id}
							record={record}
							records={result?.value ?? []}
						/>
						{record.event && (
							<p className="mt-1 break-words text-sm">
								{record.event.room} · {record.event.topic} · {group(record.event.status)}
								{record.event.scheduledFor && ` · ${record.event.scheduledFor}`}
							</p>
						)}
						{record.originals.map((original, index) => (
							<div key={original.seq ?? `${record.id}:${index}`} className="mt-2 text-sm">
								{original.author && (
									<div className="text-neutral-600 text-xs">
										{original.author}
										{(record.event || record.originals.length > 1) &&
											original.at !== undefined &&
											` · ${date.format(original.at)}`}
									</div>
								)}
								{original.fact && <p className="text-neutral-500">{factLabel(original.fact)}</p>}
								{original.document ? (
									<SlateText
										content={original.document}
										classNames={{ base: "whitespace-pre-wrap break-words" }}
									/>
								) : (
									<p className="whitespace-pre-wrap break-words">{original.text}</p>
								)}
							</div>
						))}
						{!record.originals.length && (
							<p className="mt-1 text-neutral-600 text-sm">{t("originalUnavailable")}</p>
						)}
						<div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-[#435d80] text-sm">
							<Link
								to={record.href}
								state={record.source === "manual" ? settingsHistoryBackState : undefined}
								className="inline-flex min-h-9 items-center"
							>
								{t("openSource")}
							</Link>
							<button
								type="button"
								aria-pressed={record.pinned}
								disabled={record.ignored}
								className="min-h-9 disabled:text-neutral-400"
								onClick={() =>
									void pinContactMemory(id, record.id, !record.pinned)
										.then(() => refreshMemory((version) => version + 1))
										.catch(() => setSaveFailed(true))
								}
							>
								{t(record.pinned ? "unpinOriginal" : "pinOriginal")}
							</button>
							<button
								type="button"
								className="min-h-9"
								onClick={() => {
									setSaveFailed(false);
									void setContactMemoryIgnored(id, record.id, !record.ignored)
										.then(() => refreshMemory((version) => version + 1))
										.catch(() => setSaveFailed(true));
								}}
							>
								{t(record.ignored ? "include" : "exclude")}
							</button>
						</div>
					</article>
				))}
				{records.length > limit && (
					<button
						type="button"
						className="min-h-11 w-full text-[#435d80] text-sm"
						onClick={() => setLimit(limit + 20)}
					>
						{t("more")}
					</button>
				)}
			</SettingsGroup>
			<SettingsGroup title={t("runs")}>
				{runs.map((run) => (
					<details key={run.id} className="border-black/5 border-b px-4 py-1 last:border-0">
						<summary className="text-sm">
							{t(`scope_${run.scope}`)} · {t(`result_${run.result}`)} · {date.format(run.at)}
						</summary>
						<ContactMemoryLinks refs={run.refs} />
						{"outputHref" in run && typeof run.outputHref === "string" && (
							<Link
								className="inline-flex min-h-9 items-center text-sm text-wechatLink-1"
								to={run.outputHref}
							>
								{t("openReply")}
							</Link>
						)}
					</details>
				))}
				{activity?.value && !runs.length && <SettingsRow label={t("emptyRuns")} />}
			</SettingsGroup>
		</SettingsList>
	);
}
