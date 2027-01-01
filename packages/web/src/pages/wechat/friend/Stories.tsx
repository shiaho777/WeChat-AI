import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink, useAppSearchParams } from "@/router/navigation";
import { friendPath } from "@/router/paths";
import {
	continueStory,
	forkStory,
	readStories,
	removeStory,
	startStory,
	writeStoryLine,
} from "@/services/stories";
import { activeAccount } from "@/stateV2/identity";
import { myProfileAtom, profileAtom } from "@/stateV2/profile";
import { useAtomValue } from "jotai";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useParams } from "react-router-dom";
import { SettingsGroup, SettingsList, settingsEditorClass } from "../my/settings/SettingsList";

export default function Stories() {
	const { id = "" } = useParams();
	const [params, setParams] = useAppSearchParams();
	const selected = params.get("story");
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.story" });
	const self = useAtomValue(myProfileAtom);
	const peer = useAtomValue(profileAtom(id));
	const query = useCallback(() => readStories(id), [id]);
	const data = useLiveQueryResult(query);
	const stories = data?.value ?? [];
	const story = stories.find((item) => item.id === selected);
	const [opening, setOpening] = useState(false);
	const [title, setTitle] = useState("");
	const [text, setText] = useState("");
	const [fork, setFork] = useState("");
	const [remove, setRemove] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const controller = useRef<AbortController>();
	const writing = useRef(false);
	useEffect(() => {
		setText("");
		setTitle("");
		setFork("");
		setRemove(false);
		setError("");
		setOpening(false);
		return () => controller.current?.abort();
	}, [id, selected]);
	const select = (id?: string) => {
		const next = new URLSearchParams(params);
		if (id) next.set("story", id);
		else next.delete("story");
		setParams(next);
	};
	const run = async (work: () => Promise<void>) => {
		if (writing.current) return;
		writing.current = true;
		setBusy(true);
		setError("");
		try {
			await work();
		} catch {
			setError(t("failed"));
		} finally {
			writing.current = false;
			setBusy(false);
		}
	};
	const generate = async (storyId: string) => {
		const abort = new AbortController();
		controller.current = abort;
		const timer = window.setTimeout(() => abort.abort("timeout"), 45000);
		try {
			if (!(await continueStory(id, storyId, abort.signal)) && !abort.signal.aborted)
				setError(t("changed"));
		} catch {
			if (!abort.signal.aborted || abort.signal.reason === "timeout") setError(t("failed"));
		} finally {
			clearTimeout(timer);
			controller.current = undefined;
		}
	};
	if (!peer || peer.id === activeAccount) return <Navigate to="/wechat/contacts" replace />;
	const link = "min-h-10 text-sm text-wechatLink-1 disabled:text-neutral-400";
	return (
		<SettingsList
			title={story?.title ?? t("title")}
			back={selected ? friendPath(id) + "/stories" : friendPath(id)}
		>
			{(error || data?.failed) && (
				<p role="alert" className="px-4 py-2 text-sm text-red-700">
					{error || t("failed")}
				</p>
			)}
			{selected && !story && data?.value && (
				<SettingsGroup>
					<button className={link + " px-4"} onClick={() => select()}>
						{t("list")}
					</button>
				</SettingsGroup>
			)}
			{!selected && (
				<>
					<SettingsGroup footer={<p>{t("scope")}</p>}>
						<button
							className="min-h-14 w-full px-4 text-left text-wechatLink-1"
							onClick={() => setOpening(!opening)}
						>
							{t("new")}
						</button>
						{opening && (
							<div className="space-y-3 border-t border-black/5 px-4 py-3">
								<input
									aria-label={t("name")}
									placeholder={t("name")}
									className={settingsEditorClass}
									maxLength={80}
									value={title}
									onChange={(e) => setTitle(e.target.value)}
								/>
								<textarea
									aria-label={t("opening")}
									placeholder={t("opening")}
									rows={4}
									className={settingsEditorClass}
									maxLength={2000}
									value={text}
									onChange={(e) => setText(e.target.value)}
								/>
								<button
									className={link}
									disabled={busy || !title.trim() || !text.trim()}
									onClick={() =>
										void run(async () => {
											const created = await startStory(id, title, text);
											if (created) select(created.id);
										})
									}
								>
									{t("begin")}
								</button>
							</div>
						)}
					</SettingsGroup>
					{stories.length > 0 && (
						<SettingsGroup>
							{stories.map((item) => (
								<button
									key={item.id}
									className="flex min-h-14 w-full items-center justify-between gap-3 border-b border-black/5 px-4 text-left"
									onClick={() => select(item.id)}
								>
									{item.title}
									<span className="shrink-0 text-sm text-neutral-500">
										{t("paragraphs", { count: item.lines.length })}
									</span>
								</button>
							))}
						</SettingsGroup>
					)}
				</>
			)}
			{story && (
				<>
					<SettingsGroup>
						<div className="flex items-center justify-between px-4">
							<button className={link} onClick={() => select()}>
								{t("list")}
							</button>
							{story.parent && stories.some((item) => item.id === story.parent) && (
								<AppLink
									className={link + " inline-flex items-center"}
									to={friendPath(id) + "/stories?story=" + encodeURIComponent(story.parent)}
								>
									{t("parent")}
								</AppLink>
							)}
							<button
								className="min-h-10 text-sm text-neutral-500"
								disabled={busy}
								onClick={() =>
									remove
										? void run(async () => {
												if (await removeStory(id, story)) select();
												else setError(t("changed"));
											})
										: setRemove(true)
								}
							>
								{t(remove ? "confirmDelete" : "delete")}
							</button>
						</div>
					</SettingsGroup>
					<SettingsGroup>
						{story.lines.map((line) => (
							<article className="border-b border-black/5 px-4 py-3" key={line.id}>
								<div className="flex items-center justify-between">
									<span className="text-sm text-neutral-500">
										{line.authorId === id ? peer.nickname : self?.nickname}
									</span>
									<button
										className={link}
										disabled={busy}
										onClick={() => {
											setFork(fork === line.id ? "" : line.id);
											setTitle(t("branchTitle", { title: story.title }).slice(0, 80));
										}}
									>
										{t("fork")}
									</button>
								</div>
								<p className="whitespace-pre-wrap break-words leading-7">{line.text}</p>
								{fork === line.id && (
									<div className="mt-3 flex items-center gap-2">
										<input
											aria-label={t("name")}
											className={settingsEditorClass}
											maxLength={80}
											value={title}
											onChange={(e) => setTitle(e.target.value)}
										/>
										<button
											className={link + " shrink-0"}
											disabled={busy || !title.trim()}
											onClick={() =>
												void run(async () => {
													const branch = await forkStory(id, story.id, line.id, title);
													if (branch) select(branch);
													else setError(t("changed"));
												})
											}
										>
											{t("createBranch")}
										</button>
									</div>
								)}
							</article>
						))}
					</SettingsGroup>
					<SettingsGroup>
						<div className="space-y-2 px-4 py-3">
							<textarea
								aria-label={t("next")}
								placeholder={t("next")}
								rows={3}
								className={settingsEditorClass}
								maxLength={2000}
								value={text}
								onChange={(e) => setText(e.target.value)}
							/>
							<div className="flex items-center justify-between gap-2">
								<button
									className={link}
									disabled={busy || !text.trim()}
									onClick={() =>
										void run(async () => {
											if (!(await writeStoryLine(id, story, text))) {
												setError(t("changed"));
												return;
											}
											setText("");
											await generate(story.id);
										})
									}
								>
									{t("write")}
								</button>
								{busy ? (
									<button className={link} onClick={() => controller.current?.abort()}>
										{t("stop")}
									</button>
								) : (
									<button
										className={link}
										disabled={!!text.trim()}
										onClick={() => void run(() => generate(story.id))}
									>
										{t("ask", { name: peer.nickname })}
									</button>
								)}
							</div>
						</div>
					</SettingsGroup>
				</>
			)}
		</SettingsList>
	);
}
