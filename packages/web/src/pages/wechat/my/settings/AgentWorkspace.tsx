import { allProfilesAtom } from "@/stateV2/profile";
import { bubbleSeparator } from "../../../../../../shared/characterVoice";
import PhoneSelect from "@/wechatComponents/PhoneSelect";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { Button } from "antd";
import { useAtom, useAtomValue } from "jotai";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import ChatSticker from "@/wechatComponents/Chat/ChatSticker";
import { resolveSticker } from "@/wechatComponents/SlateText/stickerCatalog";
import { AppLink as Link } from "@/router/navigation";
import {
	type AgentAction,
	type AgentDraft,
	agentDestination,
	agentDraftsAtom,
	agentLimits,
	agentWorkspaceAtom,
	canRunAgent,
	createAgentDraft,
	publishAgentDraft,
} from "../../characters/agentWorkspace";
import { ProfileRow, flatDividerClass } from "../profile-edit/ProfilePage";
import { SettingsGroup, SettingsList, SettingsRow, settingsEditorClass } from "./SettingsList";

export default function AgentWorkspace() {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.agent" });
	const { t: base } = useTranslation();
	const [workspace, setWorkspace] = useAtom(agentWorkspaceAtom);
	const [drafts, setDrafts] = useAtom(agentDraftsAtom);
	const profiles = useAtomValue(allProfilesAtom);
	const available = profiles.filter(canRunAgent);
	const selected = available.filter((profile) => workspace.characterIds.includes(profile.id));
	const [running, setRunning] = useState(false);
	const [feedback, setFeedback] = useState<{ text: string; to?: string }>();
	const [errors, setErrors] = useState<string[]>([]);
	const request = useRef<AbortController | null>(null);
	const fieldId = useId();
	const characterName = (id: string) => {
		const profile = profiles.find((item) => item.id === id);
		return profile?.remark || profile?.nickname || t("unavailable");
	};

	useEffect(
		() => () => {
			request.current?.abort();
			request.current = null;
		},
		[],
	);

	const generate = async () => {
		if (request.current || !selected.length) return;
		const controller = new AbortController();
		request.current = controller;
		setRunning(true);
		setErrors([]);
		setFeedback(undefined);
		const timeout = window.setTimeout(() => controller.abort("timeout"), 45_000);
		const batch = selected.slice(0, agentLimits.characters);
		try {
			const results = await Promise.allSettled(
				batch.map(({ id }) =>
					createAgentDraft(id, workspace.scene, workspace.action, controller.signal),
				),
			);
			if (request.current !== controller) return;
			const completed = results.flatMap((result) =>
				result.status === "fulfilled" ? [result.value] : [],
			);
			if (completed.length) {
				setDrafts((current) => [...completed, ...current]);
				setFeedback({ text: t("draftsReady", { count: completed.length }) });
			}
			setErrors(
				results.flatMap((result, index) => {
					if (result.status !== "rejected") return [];
					const error =
						controller.signal.reason === "timeout"
							? t("timeout")
							: result.reason instanceof Error && !(result.reason instanceof TypeError)
								? result.reason.message
								: t("generateFailed");
					return [`${characterName(batch[index].id)} · ${error}`];
				}),
			);
		} finally {
			window.clearTimeout(timeout);
			if (request.current === controller) {
				request.current = null;
				setRunning(false);
			}
		}
	};

	const stop = () => {
		request.current?.abort();
		request.current = null;
		setRunning(false);
		setFeedback({ text: t("cancelled") });
	};

	const toggle = (id: string) => {
		const alreadySelected = selected.some((profile) => profile.id === id);
		const eligibleIds = selected.map((profile) => profile.id);
		const characterIds = alreadySelected
			? eligibleIds.filter((item) => item !== id)
			: [...eligibleIds, id];
		setWorkspace((current) => ({
			...current,
			characterIds: characterIds.slice(0, agentLimits.characters),
		}));
	};

	const remove = (id: string) => setDrafts((current) => current.filter((draft) => draft.id !== id));
	const publish = async (draft: AgentDraft) => {
		if (!(await publishAgentDraft(draft).catch(() => false))) {
			setErrors([t("publishFailed")]);
			return;
		}
		remove(draft.id);
		setErrors([]);
		setFeedback({
			text: t(draft.action === "initiative" ? "sent" : "posted"),
			to: agentDestination(draft),
		});
	};

	return (
		<SettingsList title={t("title")} back="/wechat/my/settings/agents">
			<fieldset disabled={running} className="min-w-0 space-y-2.5">
				<SettingsGroup
					footer={<p>{t(workspace.action === "moment" ? "momentContext" : "initiativeContext")}</p>}
				>
					<SettingsRow label={t("scene")} htmlFor={`${fieldId}-scene`} divider={false} />
					<div className={`relative px-4 pb-3 after:left-4 ${flatDividerClass}`}>
						<textarea
							id={`${fieldId}-scene`}
							value={workspace.scene}
							maxLength={agentLimits.scene}
							rows={3}
							placeholder={t("sceneExample")}
							onChange={(event) => {
								const scene = event.target.value;
								setWorkspace((current) => ({ ...current, scene }));
							}}
							className={settingsEditorClass}
						/>
					</div>
					<SettingsRow
						label={t("channel")}
						htmlFor={`${fieldId}-action`}
						control={
							<PhoneSelect<AgentAction>
								id={`${fieldId}-action`}
								aria-label={t("channel")}
								disabled={running}
								className="w-36"
								value={workspace.action}
								onChange={(action) => setWorkspace((current) => ({ ...current, action }))}
								options={[
									{ value: "initiative", label: t("initiative") },
									{ value: "moment", label: t("moment") },
								]}
							/>
						}
					/>
				</SettingsGroup>

				<SettingsGroup title={t("participants", { max: agentLimits.characters })}>
					{available.length ? (
						available.map((profile) => {
							const checked = selected.some(({ id }) => id === profile.id);
							const inputId = `${fieldId}-role-${profile.id}`;
							return (
								<SettingsRow
									key={profile.id}
									label={characterName(profile.id)}
									htmlFor={inputId}
									icon={<UserAvatar id={profile.id} size="small" className="size-8" />}
									control={
										<input
											id={inputId}
											type="checkbox"
											checked={checked}
											disabled={!checked && selected.length >= agentLimits.characters}
											onChange={() => toggle(profile.id)}
										/>
									}
								/>
							);
						})
					) : (
						<ProfileRow flat to="/wechat/contacts" label={t("emptyCharacters")} />
					)}
				</SettingsGroup>
			</fieldset>

			<SettingsGroup
				footer={
					errors.length ? (
						<ul role="alert" className="space-y-1 break-words text-red-700">
							{errors.map((error, index) => (
								<li key={`${index}-${error}`}>{error}</li>
							))}
						</ul>
					) : undefined
				}
			>
				<SettingsRow
					label={
						running ? (
							<span role="status" className="text-neutral-600 text-sm">
								{t("generating")}
							</span>
						) : feedback ? (
							<span role="status" className="text-neutral-600 text-sm">
								{feedback.text}
								{feedback.to && (
									<Link className="ml-2 text-[#326e46] underline" to={feedback.to}>
										{t("view")}
									</Link>
								)}
							</span>
						) : null
					}
					control={
						running ? (
							<Button onClick={stop}>{t("cancelRun")}</Button>
						) : (
							<Button type="primary" disabled={!selected.length} onClick={() => void generate()}>
								{t("generate")}
							</Button>
						)
					}
				/>
			</SettingsGroup>

			{drafts.length > 0 && (
				<SettingsGroup title={t("drafts")}>
					{drafts.map((draft) => {
						const sticker = draft.sticker && resolveSticker(draft.sticker);
						const parts =
							draft.action === "initiative" ? draft.text.split(bubbleSeparator) : [draft.text];
						return (
							<article key={draft.id} className={`relative after:left-4 ${flatDividerClass}`}>
								<SettingsRow
									label={characterName(draft.characterId)}
									htmlFor={draft.id}
									divider={false}
									icon={<UserAvatar id={draft.characterId} size="small" className="size-8" />}
									control={
										<span className="text-right text-neutral-600 text-xs">{t(draft.action)}</span>
									}
								/>
								<div className="px-4">
									{parts.map((part, index) => (
										<textarea
											key={index}
											id={index ? draft.id + "-" + index : draft.id}
											aria-label={`${characterName(draft.characterId)} · ${t(draft.action)}${parts.length > 1 ? " " + (index + 1) : ""}`}
											value={part}
											maxLength={Math.max(0, agentLimits.text - draft.text.length + part.length)}
											rows={parts.length > 1 ? 2 : 3}
											onChange={(event) => {
												const text = event.target.value;
												setDrafts((current) =>
													current.map((item) => {
														if (item.id !== draft.id) return item;
														const next =
															item.action === "initiative"
																? item.text.split(bubbleSeparator)
																: [item.text];
														next[index] = text;
														return { ...item, text: next.join(bubbleSeparator) };
													}),
												);
											}}
											className={settingsEditorClass}
										/>
									))}
									{sticker && (
										<div className="mt-2 flex items-center gap-2">
											<ChatSticker sticker={sticker} small />
											<Button
												onClick={() =>
													setDrafts((current) =>
														current.map((item) =>
															item.id === draft.id ? { ...item, sticker: undefined } : item,
														),
													)
												}
											>
												{base("wechatPage.conversation.removeSticker")}
											</Button>
										</div>
									)}
								</div>
								<div className="flex min-h-14 flex-wrap items-center justify-end gap-2 px-4 py-2">
									<Button onClick={() => remove(draft.id)}>{t("discard")}</Button>
									<Button
										type="primary"
										disabled={
											(!parts.some((part) => part.trim()) && !sticker) ||
											!available.some(({ id }) => id === draft.characterId)
										}
										onClick={() => publish(draft)}
									>
										{t(draft.action === "initiative" ? "send" : "post")}
									</Button>
								</div>
							</article>
						);
					})}
				</SettingsGroup>
			)}
		</SettingsList>
	);
}
