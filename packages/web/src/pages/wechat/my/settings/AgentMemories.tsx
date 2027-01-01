import { MYSELF_ID } from "@/faker/wechat/user";
import { AppLink as Link } from "@/router/navigation";
import { type AgentMemory, agentMemoriesAtom, agentMemoryLength } from "@/stateV2/agentMemories";
import { contactMemoryPath } from "@/stateV2/contactMemory";
import { canReadMoment, feedListAtom } from "@/stateV2/moments";
import { allProfilesAtom, momentAudienceAtom } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import { getSlateOriginal } from "@/wechatComponents/SlateText/utils";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { Popconfirm, Switch } from "antd";
import { useAtom, useAtomValue } from "jotai";
import { nanoid } from "nanoid";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import { flatDividerClass } from "../profile-edit/ProfilePage";
import { SettingsGroup, SettingsList, SettingsRow, settingsEditorClass } from "./SettingsList";

const emptyMemory = { id: "", text: "", characterIds: [], sharedInMoments: false };
const automationPath = "/wechat/my/settings/agents";
const recordAction =
	"inline-flex min-h-9 items-center whitespace-nowrap rounded px-1 text-xs hover:bg-black/5";

export default function AgentMemories() {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.agent" });
	const { t: base } = useTranslation();
	const { state, search } = useLocation();
	const params = new URLSearchParams(search);
	const contactId = params.get("contact") ?? "";
	const noteId = params.get("note");
	const sourceId = typeof state?.sourceFeedId === "string" ? state.sourceFeedId : "";
	const feeds = useAtomValue(feedListAtom);
	const sources = new Map(feeds.map((feed) => [feed.id, feed]));
	const source = sources.get(sourceId);
	const audience = useAtomValue(momentAudienceAtom);
	const profiles = useAtomValue(allProfilesAtom).filter(({ id }) => id !== MYSELF_ID);
	const [memories, setMemories] = useAtom(agentMemoriesAtom);
	const shownMemories = contactId
		? memories.filter(({ characterIds }) => characterIds.includes(contactId))
		: memories;
	const editor = useRef<HTMLTextAreaElement>(null);
	const formId = useId();
	const editorId = `${formId}-event`;
	const [draft, setDraft] = useState<AgentMemory>(() =>
		source
			? {
					...emptyMemory,
					text: getSlateOriginal(source.content.text ?? []).text,
					characterIds: source.userId === MYSELF_ID ? [] : [source.userId],
					sourceFeedId: source.id,
				}
			: { ...emptyMemory, characterIds: contactId ? [contactId] : [] },
	);
	const origin = draft.sourceFeedId && sources.get(draft.sourceFeedId);
	const canShare = !draft.sourceFeedId || (!!origin && !origin.audience);
	const allowedProfiles = draft.sourceFeedId
		? profiles.filter((profile) => origin && canReadMoment(origin, profile.id, audience))
		: profiles;
	const selectedIds = allowedProfiles
		.filter(({ id }) => draft.characterIds.includes(id))
		.map(({ id }) => id);
	useEffect(() => {
		if (noteId)
			document.getElementById(`agent-memory-${noteId}`)?.scrollIntoView({ block: "nearest" });
	}, [noteId]);
	const valid =
		!!draft.text.trim() && draft.text.length <= agentMemoryLength && selectedIds.length > 0;
	const reset = () => setDraft({ ...emptyMemory, characterIds: contactId ? [contactId] : [] });
	const save = () => {
		if (!valid) return;
		const memory = {
			...draft,
			id: draft.id || nanoid(),
			characterIds: selectedIds,
			sharedInMoments: canShare && draft.sharedInMoments,
			updatedAt: worldNow(),
			revision: draft.id ? (draft.revision ?? 1) + 1 : 1,
		};
		setMemories((previous) => [memory, ...previous.filter(({ id }) => id !== memory.id)]);
		reset();
	};
	const sourcePath = (id: string) => `/wechat/moments/${encodeURIComponent(id)}`;

	return (
		<SettingsList
			title={t("memories")}
			historyBack={!!contactId}
			back={
				contactId ? contactMemoryPath(contactId) : source ? sourcePath(source.id) : automationPath
			}
			action={
				<button
					type="submit"
					form={formId}
					disabled={!valid}
					className="mr-4 min-h-11 justify-self-end font-medium text-sm text-wechatBrand disabled:text-neutral-400"
				>
					{t("saveMemory")}
				</button>
			}
		>
			<form
				id={formId}
				className="space-y-2.5"
				onSubmit={(event) => {
					event.preventDefault();
					save();
				}}
			>
				<SettingsGroup
					title={t(draft.id ? "editMemory" : "newMemory")}
					footer={<p>{t("memoryHelp")}</p>}
				>
					<SettingsRow
						label={t("memoryEvent")}
						htmlFor={editorId}
						divider={false}
						control={
							(draft.id || draft.sourceFeedId) && (
								<button
									type="button"
									className={`${recordAction} text-neutral-600`}
									onClick={reset}
								>
									{base("wechatPage.character.cancel")}
								</button>
							)
						}
					/>
					<div className="px-4 pb-3">
						<textarea
							id={editorId}
							ref={editor}
							className={settingsEditorClass}
							rows={3}
							placeholder={t("memoryPlaceholder")}
							maxLength={agentMemoryLength}
							value={draft.text}
							onChange={(event) => setDraft({ ...draft, text: event.target.value })}
						/>
					</div>
				</SettingsGroup>

				<SettingsGroup title={t("memoryWho")}>
					{allowedProfiles.length ? (
						allowedProfiles.map(({ id, remark, nickname }) => {
							const name = remark || nickname;
							const inputId = `${formId}-role-${id}`;
							return (
								<SettingsRow
									key={id}
									label={name}
									htmlFor={inputId}
									icon={<UserAvatar id={id} size="small" className="size-8" />}
									control={
										<input
											id={inputId}
											type="checkbox"
											checked={selectedIds.includes(id)}
											onChange={(event) => {
												const checked = event.currentTarget.checked;
												setDraft((current) => ({
													...current,
													characterIds: checked
														? [...current.characterIds, id]
														: current.characterIds.filter((characterId) => characterId !== id),
												}));
											}}
										/>
									}
								/>
							);
						})
					) : (
						<SettingsRow
							label={
								<span className="text-neutral-600 text-sm">
									{origin ? base("circle.noAudience") : t("emptyCharacters")}
								</span>
							}
						/>
					)}
				</SettingsGroup>

				<SettingsGroup
					footer={<p>{canShare ? t("memoryPublicHelp") : base("circle.limitedMemory")}</p>}
				>
					<SettingsRow
						label={t("memoryPublic")}
						control={
							<Switch
								aria-label={t("memoryPublic")}
								checked={canShare && draft.sharedInMoments}
								disabled={!canShare}
								onChange={(sharedInMoments) =>
									setDraft((current) => ({ ...current, sharedInMoments }))
								}
							/>
						}
					/>
				</SettingsGroup>
			</form>

			<SettingsGroup title={t("savedMemories")}>
				{shownMemories.length ? (
					shownMemories.map((memory) => {
						const names = profiles
							.filter(({ id }) => memory.characterIds.includes(id))
							.map(({ remark, nickname }) => remark || nickname);
						const origin = memory.sourceFeedId && sources.get(memory.sourceFeedId);
						const publicNote =
							memory.sharedInMoments && (!memory.sourceFeedId || (!!origin && !origin.audience));
						const edit = () => {
							setDraft(memory);
							editor.current?.focus();
						};
						return (
							<article
								id={`agent-memory-${memory.id}`}
								key={memory.id}
								className={`relative after:left-4 ${flatDividerClass}`}
							>
								<p className="whitespace-pre-wrap break-words px-4 pt-3 text-sm">{memory.text}</p>
								<SettingsRow
									label={
										<span className="block text-neutral-600 text-xs">
											{names.join(" · ") || t("memoryNoRoles")} ·{" "}
											{t(publicNote ? "memoryPublicTag" : "memoryPrivateTag")}
										</span>
									}
									controlClassName="flex-wrap gap-x-1 gap-y-0"
									control={
										<>
											{memory.sourceFeedId && (
												<Link
													className={`${recordAction} text-neutral-600`}
													to={sourcePath(memory.sourceFeedId)}
												>
													{t("memorySource")}
												</Link>
											)}
											<button
												type="button"
												className={`${recordAction} text-[#326e46]`}
												onClick={edit}
											>
												{t("editMemory")}
											</button>
											<Popconfirm
												title={t("deleteMemoryConfirm")}
												okText={base("base.delete")}
												cancelText={base("wechatPage.character.cancel")}
												onConfirm={() => {
													setMemories((previous) => previous.filter(({ id }) => id !== memory.id));
													if (draft.id === memory.id) reset();
												}}
											>
												<button type="button" className={`${recordAction} text-red-700`}>
													{base("base.delete")}
												</button>
											</Popconfirm>
										</>
									}
								/>
							</article>
						);
					})
				) : (
					<SettingsRow
						label={<span className="text-neutral-600 text-sm">{t("emptyMemories")}</span>}
					/>
				)}
			</SettingsGroup>
		</SettingsList>
	);
}
