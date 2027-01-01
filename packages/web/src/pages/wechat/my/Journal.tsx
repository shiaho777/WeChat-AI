import { factLabel } from "@/services/messageFacts";
import { canSaveVoiceOriginal } from "@/services/journal";
import {
	generateJournal,
	journalSources,
	saveVoiceOriginal,
	journalToday,
	readJournal,
	saveJournal,
	type JournalEntry,
	type JournalSource,
} from "@/services/journal";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink } from "@/router/navigation";
import { myProfileAtom } from "@/stateV2/profile";
import { useAtomValue } from "jotai";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingsGroup, SettingsList } from "./settings/SettingsList";
import { ProfileRow } from "./profile-edit/ProfilePage";

function JournalEditor({
	day,
	entry,
	close,
}: { day: string; entry?: JournalEntry; close: () => void }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.life" });
	const [text, setText] = useState(entry?.text ?? "");
	const [sources, setSources] = useState<JournalSource[]>(entry?.sources ?? []);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [removing, setRemoving] = useState(false);
	const [expected] = useState(entry?.revision);
	const controller = useRef<AbortController>();
	useEffect(() => () => controller.current?.abort(), []);
	const generate = async () => {
		if (controller.current) return;
		const abort = new AbortController();
		controller.current = abort;
		const timer = window.setTimeout(() => abort.abort("timeout"), 45000);
		setBusy(true);
		setError("");
		try {
			const draft = await generateJournal(day, abort.signal);
			if (abort.signal.aborted) return;
			if (!draft) setError(t("noSources"));
			else {
				setText(draft.text);
				setSources(draft.sources);
			}
		} catch {
			if (!abort.signal.aborted || abort.signal.reason === "timeout") setError(t("generateFailed"));
		} finally {
			clearTimeout(timer);
			controller.current = undefined;
			setBusy(false);
		}
	};
	const save = async (value: string) => {
		try {
			if (await saveJournal(day, value, sources, expected)) close();
			else setError(t("journalChanged"));
		} catch {
			setError(t("saveFailed"));
		}
	};
	return (
		<SettingsGroup>
			<div className="space-y-3 px-4 py-4">
				<div className="flex items-center justify-between">
					<strong>{day}</strong>
					<button className="text-wechatLink-1" onClick={close}>
						{t("close")}
					</button>
				</div>
				<textarea
					aria-label={t("journal")}
					maxLength={3000}
					rows={7}
					disabled={busy}
					className="w-full resize-y bg-white leading-7"
					value={text}
					placeholder={t("writeHint")}
					onChange={(event) => setText(event.target.value)}
				/>
				{!!sources.length && (
					<details>
						<summary className="text-sm text-neutral-500">
							{t("sources", { count: sources.length })}
						</summary>
						{sources.map((source) => (
							<AppLink
								className="block border-b border-black/5 py-2 text-sm text-wechatLink-1"
								key={source.href + source.at + source.text}
								to={source.href}
							>
								{source.place} · {source.author}
								<span className="block whitespace-pre-wrap text-neutral-700">{[factLabel(source.fact), source.text, source.sticker?.label ?? source.emoji?.map(({ symbol }) => symbol).join(" ")].filter(Boolean).join("\n")}</span>
							</AppLink>
						))}
					</details>
				)}
				{error && (
					<p role="alert" className="text-sm text-red-700">
						{error}
					</p>
				)}
				<div className="flex flex-wrap items-center gap-4">
					<button
						disabled={busy || !text.trim()}
						className="rounded bg-wechatBrand px-4 py-2 text-white disabled:bg-neutral-300"
						onClick={() => void save(text)}
					>
						{t("save")}
					</button>
					<button
						disabled={busy || !!text.trim()}
						className="text-wechatLink-1 disabled:text-neutral-400"
						onClick={() => void generate()}
					>
						{t(busy ? "writing" : "fromDay")}
					</button>
					{entry && (
						<button
							className="text-red-700"
							onClick={() => (removing ? void save("") : setRemoving(true))}
						>
							{t(removing ? "confirmRemove" : "remove")}
						</button>
					)}
				</div>
			</div>
		</SettingsGroup>
	);
}

export default function Journal() {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.life" });
	const entries = useLiveQueryResult(readJournal);
	const [day, setDay] = useState(journalToday);
	const [sourceLimit, setSourceLimit] = useState(30);
	const query = useCallback(() => journalSources(day), [day]);
	const originals = useLiveQueryResult(query);
	const profile = useAtomValue(myProfileAtom);
	const [hint, setHint] = useState("");
	const [editing, edit] = useState(false);
	return (
		<SettingsList back="/wechat/my" title={t("journal")}>
			<SettingsGroup>
				<div className="flex min-h-14 items-center justify-between gap-3 px-4">
					<input
						type="date"
						aria-label={t("day")}
						max={journalToday()}
						value={day}
						onChange={(event) => {
							if (event.target.value) {
								setDay(event.target.value);
								setSourceLimit(30);
								edit(false);
							}
						}}
					/>
					<button
						className="text-wechatLink-1"
						disabled={!entries?.value || editing}
						onClick={() => edit(true)}
					>
						{t("write")}
					</button>
				</div>
			</SettingsGroup>
			{editing && (
				<JournalEditor
					key={day}
					day={day}
					entry={entries?.value?.find((item) => item.day === day)}
					close={() => edit(false)}
				/>
			)}
			{entries?.failed && (
				<p role="alert" className="px-4 text-red-700">
					{t("saveFailed")}
				</p>
			)}
			{!!originals?.value?.length && !editing && (
				<SettingsGroup>
					<details className="px-4 py-3">
						<summary>{t("dayOriginals", { count: originals.value.length })}</summary>
						<p className="py-2 text-xs text-neutral-500">{t("phrasesHelp")}</p>
						{originals.value.slice(0, sourceLimit).map((source) => (
							<div
								key={source.href + source.at + source.text}
								className="border-t border-black/5 py-3"
							>
								<AppLink className="block text-sm" to={source.href}>
									<span className="text-xs text-neutral-500">
										{source.place} · {source.author}
									</span>
									<span className="block whitespace-pre-wrap">{[factLabel(source.fact), source.text, source.sticker?.label ?? source.emoji?.map(({ symbol }) => symbol).join(" ")].filter(Boolean).join("\n")}</span>
								</AppLink>
								{canSaveVoiceOriginal(source) && (
									<button
										className="mt-2 text-sm text-wechatLink-1 disabled:text-neutral-400"
										disabled={profile?.roleplay?.voiceOriginals?.includes(source.text)}
										onClick={async () => {
											try {
												setHint((await saveVoiceOriginal(source)) ? "" : t("phraseLimit"));
											} catch {
												setHint(t("saveFailed"));
											}
										}}
									>
										{t(
											profile?.roleplay?.voiceOriginals?.includes(source.text)
												? "phraseSaved"
												: "usePhrase",
										)}
									</button>
								)}
							</div>
						))}
						{originals.value.length > sourceLimit && (
							<button
								className="min-h-11 text-sm text-wechatLink-1"
								onClick={() => setSourceLimit(sourceLimit + 30)}
							>
								{t("wechatPage.contactMemory.more", { keyPrefix: "" })}
							</button>
						)}
						{hint && <p role="status">{hint}</p>}
					</details>
				</SettingsGroup>
			)}
			{!!entries?.value?.length && (
				<SettingsGroup>
					{entries.value.map((entry) => (
						<ProfileRow
							key={entry.day}
							flat
							label={entry.day}
							description={entry.text}
							truncateDescription
							onClick={() => {
								setDay(entry.day);
								edit(true);
							}}
						/>
					))}
				</SettingsGroup>
			)}
			{!editing && entries?.value?.length === 0 && (
				<p className="px-4 py-4 text-sm text-neutral-500">{t("journalEmpty")}</p>
			)}
		</SettingsList>
	);
}
