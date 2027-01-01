import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink as Link } from "@/router/navigation";
import { groupHistoryPath } from "@/router/paths";
import { activeAccount } from "@/stateV2/identity";
import ChatPreferenceRows from "@/wechatComponents/Chat/ChatPreferenceRows";
import { Switch } from "antd";
import { useAtom, useAtomValue } from "jotai";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import ChatHistoryLinks from "../conversation/ChatHistoryLinks";
import { chatPinsAtom, setChatPin } from "../index/chatPreferences";
import { ProfileRow } from "../my/profile-edit/ProfilePage";
import { SettingsGroup, SettingsList, SettingsRow } from "../my/settings/SettingsList";
import GroupMembers from "./GroupMembers";
import GroupMessageText from "./GroupMessageText";
import {
	type GroupMemory,
	canManageRoom,
	groupMessagePath,
	groupNameLimit,
	groupPath,
	readGroupEvents,
	readGroupMemories,
	readGroupMemoryRevisions,
	readGroupRoom,
	renameGroupRoom,
	setGroupMuted,
	updateGroupRoom,
} from "./groupState";
import { hiddenGroupNames } from "./hiddenNames";

function MemoryEvidence({ memory }: { memory: GroupMemory }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.group" });
	const query = useCallback(async () => {
		const events = await Promise.all(
			memory.sourceSeqs.map((seq) => readGroupEvents(memory.roomId, seq, seq).first()),
		);
		return events.filter((event): event is NonNullable<typeof event> => event !== undefined);
	}, [memory]);
	const historyQuery = useCallback(
		() => readGroupMemoryRevisions(memory.roomId, memory.id, memory.revision),
		[memory],
	);
	const evidence = useLiveQueryResult(query);
	const history = useLiveQueryResult(historyQuery);
	return (
		<div className="mt-2 space-y-2">
			<ul className="space-y-2">
				{evidence?.value?.map((event) => (
					<li key={event.id} className="rounded bg-[#f1f3f1] p-2">
						<span className="mr-2 font-medium">{event.actorName}</span>
						<GroupMessageText event={event} />
						<Link
							to={groupMessagePath(memory.roomId, event.seq)}
							className="mt-1 block text-[#326e46] text-xs"
						>
							{t("agenda.jumpToMessage")}
						</Link>
					</li>
				))}
			</ul>
			{!!history?.value?.length && (
				<div className="space-y-1 text-gray-600 text-xs">
					<p className="font-medium">{t("previousVersions")}</p>
					<ul className="space-y-1">
						{history.value.map((revision) => (
							<li key={revision.revision}>{revision.detail}</li>
						))}
					</ul>
				</div>
			)}
		</div>
	);
}

export default function GroupSettings() {
	const { id = "" } = useParams();
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "wechatPage.group" });
	const roomQuery = useCallback(() => readGroupRoom(id), [id]);
	const memoryQuery = useCallback(() => readGroupMemories(id), [id]);
	const result = useLiveQueryResult(roomQuery);
	const memories = useLiveQueryResult(memoryQuery);
	const [hidden, setHidden] = useAtom(hiddenGroupNames);
	const pins = useAtomValue(chatPinsAtom);

	const [error, setError] = useState(false);
	const [nameDraft, setNameDraft] = useState<string>();
	const [renaming, setRenaming] = useState(false);
	const [evidenceId, setEvidenceId] = useState<string>();
	const room = result?.value;
	const save = (settings: Parameters<typeof updateGroupRoom>[1]) => {
		setError(false);
		void updateGroupRoom(id, settings).catch(() => setError(true));
	};
	const rename = async (name: string) => {
		if (!name.trim() || renaming) return;
		setRenaming(true);
		setError(false);
		try {
			if (await renameGroupRoom(id, name)) setNameDraft(undefined);
			else setError(true);
		} catch {
			setError(true);
		} finally {
			setRenaming(false);
		}
	};
	const formatDate = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
		month: "short",
		day: "numeric",
	});

	return (
		<SettingsList title={t("details")} back={room ? `${groupPath}/${id}` : groupPath}>
			{result?.failed && (
				<p role="alert" className="px-4 py-6 text-red-700 text-sm">
					{t("loadError")}
				</p>
			)}
			{result && !result.failed && !room && (
				<p className="px-4 py-6 text-gray-600 text-sm">{t("notFound")}</p>
			)}
			{room && (
				<>
					<GroupMembers
						room={room}
						nameRow={
							nameDraft === undefined ? (
								<ProfileRow
									flat
									label={t("name")}
									value={room.name}
									disabled={!canManageRoom(room)}
									onClick={() => setNameDraft(room.name)}
								/>
							) : (
								<form
									className="flex min-h-14 flex-wrap items-center gap-2 border-wechatDivider border-b px-4 py-2"
									onSubmit={(event) => {
										event.preventDefault();
										void rename(nameDraft);
									}}
								>
									<input
										aria-label={t("name")}
										maxLength={groupNameLimit}
										value={nameDraft}
										onChange={(event) => setNameDraft(event.target.value)}
										className="min-h-9 min-w-0 flex-1 rounded-md bg-wechatField px-2 text-sm"
									/>
									<button
										type="button"
										disabled={renaming}
										onClick={() => setNameDraft(undefined)}
										className="min-h-9 bg-transparent px-1 text-neutral-600 text-sm"
									>
										{i18n.t("wechatPage.character.cancel")}
									</button>
									<button
										type="submit"
										disabled={renaming || !nameDraft.trim()}
										className="min-h-9 rounded-md bg-wechatBrand px-3 text-sm text-white disabled:opacity-50"
									>
										{i18n.t("base.save")}
									</button>
								</form>
							)
						}
					>
						<ChatHistoryLinks history={groupHistoryPath(id)} />
						<SettingsGroup>
							<SettingsRow
								label={i18n.t("socialUI.hideNames")}
								control={
									<Switch
										aria-label={i18n.t("socialUI.hideNames")}
										checked={!hidden.includes(id)}
										onChange={(show) =>
											setHidden((current) =>
												show ? current.filter((v) => v !== id) : [...new Set([...current, id])],
											)
										}
									/>
								}
							/>
							<ChatPreferenceRows
								pinned={pins.includes(`group:${id}`)}
								muted={!!room.mutedByAccount?.[activeAccount]}
								pin={(value) => void setChatPin(`group:${id}`, value).catch(() => setError(true))}
								mute={(value) =>
									void setGroupMuted(id, value)
										.then((ok) => setError(!ok))
										.catch(() => setError(true))
								}
							/>
						</SettingsGroup>
						<SettingsGroup footer={t("help")}>
							<SettingsRow
								label={t("automation")}
								control={
									<Switch
										disabled={!canManageRoom(room) || !room.memberIds.length}
										checked={room.enabled}
										aria-label={t("automation")}
										onChange={(enabled) => save({ enabled })}
									/>
								}
							/>
							{error && (
								<p role="alert" className="text-red-700 text-sm">
									{t("saveError")}
								</p>
							)}
						</SettingsGroup>
					</GroupMembers>
					<SettingsGroup title={t("memories")}>
						{room.enabled && room.index.through < room.head && (
							<p className="bg-white px-4 py-2 text-gray-600 text-sm">
								{t(room.index.failures ? "indexRetry" : "indexPending")}
							</p>
						)}
						{memories?.failed && (
							<p role="alert" className="bg-white px-4 py-2 text-red-700 text-sm">
								{t("loadError")}
							</p>
						)}
						{memories?.value?.length === 0 && (
							<p className="bg-white px-4 py-3 text-gray-600 text-sm">{t("noMemories")}</p>
						)}
						<ul className="divide-y divide-black/5 bg-white">
							{[...(memories?.value ?? [])]
								.sort((a, b) => b.updatedAt - a.updatedAt)
								.map((memory) => (
									<li className="space-y-1.5 px-4 py-3 text-sm" key={memory.id}>
										<div className="flex items-start justify-between gap-3">
											<h3 className="break-words font-medium">{memory.topic}</h3>
											<span className="shrink-0 text-gray-600 text-xs">
												{t(memory.status)} · {formatDate.format(memory.updatedAt)}
											</span>
										</div>
										<p className="break-words">{memory.detail}</p>
										<button
											type="button"
											aria-expanded={evidenceId === memory.id}
											className="min-h-8 text-[#326e46]"
											onClick={() =>
												setEvidenceId((previous) =>
													previous === memory.id ? undefined : memory.id,
												)
											}
										>
											{t("source")}
										</button>
										{evidenceId === memory.id && <MemoryEvidence memory={memory} />}
									</li>
								))}
						</ul>
					</SettingsGroup>
				</>
			)}
		</SettingsList>
	);
}
