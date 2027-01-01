import { ENV_API_BASE_URL } from "@/consts";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink } from "@/router/navigation";
import { togetherPath } from "@/router/paths";
import { findContactByHandle, updateContact } from "@/services/contacts";
import { type WorldChanges, validWorld } from "@/services/worldBonds";
import { readDirectMatches } from "@/stateV2/conversation";
import { dialogueListAtom } from "@/stateV2/dialogueList";
import { activeAccount } from "@/stateV2/identity";
import { type IRoleplaySettings, allProfilesAtom, profileAtom } from "@/stateV2/profile";
import { apiSettingsAtom, bindCharacterModel, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import ChatPreferenceRows from "@/wechatComponents/Chat/ChatPreferenceRows";
import { showToast } from "@/wechatComponents/Toast";
import { RightOutlined } from "@ant-design/icons";
import { Button, Drawer, Input, Modal } from "antd";
import { dequal } from "dequal/lite";
import { saveAs } from "file-saver";
import { useAtom, useAtomValue } from "jotai";
import { useCallback, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import AddCharacter from "../characters/AddCharacter";
import AvatarPicker from "../characters/AvatarPicker";
import CharacterFields from "../characters/CharacterFields";
import { AnimeAvatars } from "../characters/PortraitGallery";
import WorldFields from "../characters/WorldFields";
import { characterLimits, exportCharacterCard, isWorldBookComplete } from "../characters/card";
import { deletionPreview } from "../characters/manage";
import { sceneLabel, sceneMode, starters } from "../characters/starters";
import { setDirectPreference } from "../index/chatPreferences";
import ModelBindingSelect from "../my/settings/ModelBindingSelect";
import { settingsHistoryBackState } from "../my/settings/SettingsHeader";
import {
	getLastRoleplayTurn,
	requestRoleplayReply,
	roleplayStatusAtom,
	stopRoleplayReply,
} from "./roleplay";

export function DirectPreferences({ id }: { id: string }) {
	const dialogues = useAtomValue(dialogueListAtom);
	const { t } = useTranslation();

	const row = dialogues.find((item) => item.friendId === id);
	const set = (field: "isMuted" | "isPinned", value: boolean) =>
		void setDirectPreference(id, field, value).catch(() =>
			showToast({ type: "error", content: t("base.storageWriteError") }),
		);
	return (
		<ChatPreferenceRows
			pinned={!!row?.isPinned}
			muted={!!row?.isMuted}
			pin={(value) => set("isPinned", value)}
			mute={(value) => set("isMuted", value)}
		/>
	);
}

const RoleplaySettings = ({
	id,
	close,
	onDelete,
}: { id: string; close: () => void; onDelete?: () => Promise<boolean> }) => {
	const profile = useAtomValue(profileAtom(id));
	const profiles = useAtomValue(allProfilesAtom);
	const messages = useLiveQueryResult(
		useCallback(
			() => readDirectMatches(id, (message) => !!getLastRoleplayTurn([message]), 1),
			[id],
		),
	);
	const status = useAtomValue(roleplayStatusAtom)[id];
	const [original] = useState<IRoleplaySettings>(
		profile?.roleplay ?? { enabled: false, persona: "" },
	);
	const [world, setWorld] = useState<WorldChanges>({});
	const [roleplay, setRoleplay] = useState(original);
	const [changing, setChanging] = useState(false);
	const starter = starters.find((item) => item.key === original.starterId);
	const mode = sceneMode(original);
	const [avatar, setAvatar] = useState<string>();
	const [uploading, setUploading] = useState(false);
	const [identity, setIdentity] = useState({
		nickname: profile?.nickname ?? "",
		remark: profile?.remark ?? "",
		wechat: profile?.wechat ?? "",
		tags: profile?.tags?.join("，") ?? "",
	});
	const [apiSettings, updateApiSettings] = useAtom(apiSettingsAtom);
	const [modelId, setModelId] = useState(apiSettings.characterBindings[id] ?? "");
	const [confirming, setConfirming] = useState(false);
	const [deleting, setDeleting] = useState(false);
	const impact = useLiveQueryResult(
		useCallback(async () => (confirming ? deletionPreview(id) : undefined), [id, confirming]),
	);
	const wechatFieldId = useId();
	const { t } = useTranslation();
	const title = t(
		onDelete ? "wechatPage.character.manage" : "wechatPage.conversation.roleplayTitle",
	);
	const bindingChanged = modelId !== (apiSettings.characterBindings[id] ?? "");
	const hasPendingTurn = messages?.value?.[0]?.role === "mine";

	const wechat = identity.wechat.trim();
	const duplicateWechat =
		!!onDelete &&
		!!wechat &&
		wechat !== profile?.wechat &&
		!!findContactByHandle(
			profiles.filter((other) => other.id !== id),
			wechat,
		);
	const canSave =
		!uploading &&
		(!onDelete || (!!identity.nickname.trim() && !duplicateWechat)) &&
		(!roleplay.enabled || !!roleplay.persona.trim()) &&
		isWorldBookComplete(roleplay.worldBook) &&
		validWorld(roleplay, world);
	const save = async () => {
		if (!profile || !canSave) return;
		const updated = { ...roleplay, persona: roleplay.persona.trim() };
		const names = onDelete
			? {
					nickname: identity.nickname.trim(),
					remark: identity.remark.trim() || undefined,
					wechat,
					tags: [
						...new Set(
							identity.tags
								.split(/[,，、]/)
								.map((tag) => tag.trim())
								.filter(Boolean),
						),
					].slice(0, 32),
				}
			: undefined;
		try {
			if (
				!(await updateContact(
					id,
					(current) => {
						const changed = Object.fromEntries(
							Object.entries(updated).filter(
								([key, value]) =>
									key !== "relationships" &&
									!dequal(original[key as keyof IRoleplaySettings], value),
							),
						);
						const relationships = { ...current.roleplay?.relationships };
						const before = original.relationships?.[activeAccount];
						const after = updated.relationships?.[activeAccount]?.trim();
						if (before !== after) {
							if (after) relationships[activeAccount] = after;
							else delete relationships[activeAccount];
						}
						return {
							...names,
							...(avatar !== undefined && { avatarInfo: avatar }),
							roleplay: { ...original, ...current.roleplay, ...changed, relationships },
						};
					},
					world,
				))
			)
				throw new Error("Contact update rejected");
		} catch {
			showToast({ type: "error", content: t("base.storageWriteError") });
			return;
		}
		if (bindingChanged) updateApiSettings((current) => bindCharacterModel(current, id, modelId));
		if (!updated.enabled) stopRoleplayReply(id, false);
		else if (
			(status?.state === "waiting" || status?.state === "collecting") &&
			(bindingChanged ||
				!dequal(updated, profile.roleplay) ||
				(names && (names.nickname !== profile.nickname || names.remark !== profile.remark)))
		)
			stopRoleplayReply(id);
		close();
	};

	if (changing && starter) {
		return (
			<AddCharacter
				initial={starter}
				startAs={mode === "self" ? "canon" : "self"}
				onClose={() => setChanging(false)}
			/>
		);
	}

	return (
		<>
			<Drawer
				title={title}
				aria-label={title}
				placement="bottom"
				height="min(600px, 94dvh)"
				getContainer={false}
				rootStyle={{ position: "absolute" }}
				open
				onClose={close}
				footer={
					<div className="flex justify-between gap-2">
						<Button type="primary" disabled={!canSave} onClick={save}>
							{t("base.save")}
						</Button>
						{onDelete && (
							<Button danger onClick={() => setConfirming(true)}>
								{t("wechatPage.character.delete")}
							</Button>
						)}
					</div>
				}
			>
				<div className="space-y-3">
					{!onDelete && !bindingChanged && dequal(original, roleplay) && (
						<>
							{starter && (
								<div className="space-y-1 border-black/5 border-b pb-3">
									{mode && <p className="text-neutral-600 text-sm">{sceneLabel(original)}</p>}
									<button
										type="button"
										className="flex min-h-10 w-full items-center justify-between text-base text-wechatLink-1"
										onClick={() => setChanging(true)}
									>
										{t("start.identity.switch")}
										<RightOutlined aria-hidden="true" className="text-neutral-400 text-xs" />
									</button>
									<p className="text-neutral-500 text-xs">{t("daily.separateHint")}</p>
								</div>
							)}
							<AppLink
								to={togetherPath(id)}
								state={settingsHistoryBackState}
								className="flex min-h-12 items-center justify-between border-black/5 border-b text-base text-wechatLink-1"
							>
								<span>{t("together.title")}</span>
								<RightOutlined className="text-neutral-400 text-xs" />
							</AppLink>
							<AppLink
								to={`/wechat/my/settings/worlds?tab=calls&peer=${encodeURIComponent(id)}`}
								state={settingsHistoryBackState}
								className="flex min-h-12 items-center justify-between border-black/5 border-b text-base text-wechatLink-1"
							>
								<span>{t("notifications.log")}</span>
								<RightOutlined className="text-neutral-400 text-xs" />
							</AppLink>
						</>
					)}
					{!onDelete && <DirectPreferences id={id} />}
					{onDelete && (
						<div className="grid grid-cols-2 gap-3">
							<div className="col-span-2 flex items-center gap-4">
								<AvatarPicker
									name={identity.nickname}
									value={avatar ?? profile?.avatarInfo ?? ""}
									change={setAvatar}
									busy={setUploading}
								/>
								<span className="text-neutral-500 text-sm">{t("start.avatar")}</span>
							</div>
							<div className="col-span-2">
								<AnimeAvatars
									value={avatar ?? profile?.avatarInfo}
									busy={uploading}
									change={setAvatar}
								/>
							</div>
							<label className="block space-y-1">
								<span>{t("wechatPage.character.name")}</span>
								<Input
									value={identity.nickname}
									maxLength={characterLimits.name}
									onChange={(event) => setIdentity({ ...identity, nickname: event.target.value })}
								/>
							</label>
							<label className="block space-y-1">
								<span>{t("wechatPage.character.remark")}</span>
								<Input
									value={identity.remark}
									maxLength={characterLimits.name}
									onChange={(event) => setIdentity({ ...identity, remark: event.target.value })}
								/>
							</label>
							<div className="col-span-2 space-y-1">
								<label htmlFor={wechatFieldId} className="block">
									{t("wechatPage.character.wechatId")}
								</label>
								<Input
									id={wechatFieldId}
									value={identity.wechat}
									maxLength={80}
									status={duplicateWechat ? "error" : undefined}
									aria-describedby={duplicateWechat ? `${wechatFieldId}-error` : undefined}
									onChange={(event) => setIdentity({ ...identity, wechat: event.target.value })}
								/>
								{duplicateWechat && (
									<span
										id={`${wechatFieldId}-error`}
										role="alert"
										className="block text-red-700 text-xs"
									>
										{t("wechatPage.character.duplicateWechat")}
									</span>
								)}
							</div>
							<label className="col-span-2 block space-y-1">
								<span>{t("wechatPage.friend.tags")}</span>
								<Input
									value={identity.tags}
									maxLength={400}
									placeholder={t("wechatPage.character.tagsHint")}
									onChange={(event) => setIdentity({ ...identity, tags: event.target.value })}
								/>
							</label>
						</div>
					)}
					<ModelBindingSelect
						label={t("wechatPage.model.roleModel")}
						configs={apiSettings.configs}
						value={modelId}
						onChange={setModelId}
						fallback={t("wechatPage.model.inheritGlobal", {
							name:
								resolveRoleplayModel(apiSettings)?.name ??
								t(ENV_API_BASE_URL ? "wechatPage.model.serverDefault" : "storage.noModel"),
						})}
					/>
					<WorldFields
						id={id}
						name={identity.nickname}
						role={roleplay}
						changes={world}
						edit={setWorld}
						choose={(sceneIdentity) => setRoleplay({ ...roleplay, sceneIdentity })}
					/>
					<CharacterFields
						id={id}
						name={identity.nickname}
						modelId={modelId}
						status={profile?.status}
						value={roleplay}
						onChange={setRoleplay}
					/>
					{profile && (
						<div className="border-black/5 border-t py-3">
							<button
								type="button"
								className="min-h-11 text-wechatLink-1"
								disabled={!roleplay.persona.trim()}
								onClick={() => {
									const name = identity.nickname.trim() || profile.nickname;
									const card = new Blob(
										[JSON.stringify(exportCharacterCard(name, roleplay), null, 2)],
										{ type: "application/json" },
									);
									saveAs(card, `${name.replace(/[^\p{L}\p{N} _-]/gu, "_")}.json`);
								}}
							>
								{t("wechatPage.life.exportCard")}
							</button>
							<p className="text-neutral-500 text-xs">{t("wechatPage.life.cardContents")}</p>
						</div>
					)}
					{!onDelete &&
						!status &&
						profile?.roleplay?.enabled &&
						hasPendingTurn &&
						!bindingChanged &&
						dequal(roleplay, profile.roleplay) && (
							<Button
								onClick={() => {
									close();
									void requestRoleplayReply(id);
								}}
							>
								{t("wechatPage.conversation.retryReply")}
							</Button>
						)}
				</div>
			</Drawer>
			{onDelete && (
				<Modal
					open={confirming}
					title={t("wechatPage.character.confirmDelete")}
					centered
					okText={t("base.delete")}
					okButtonProps={{ danger: true, disabled: !impact?.value || impact.value.blocked }}
					confirmLoading={deleting}
					cancelText={t("wechatPage.character.cancel")}
					onCancel={() => setConfirming(false)}
					onOk={async () => {
						setDeleting(true);
						try {
							if (!(await onDelete())) showToast({ type: "error", content: t("storage.blocked") });
						} catch {
							showToast({ type: "error", content: t("base.storageWriteError") });
						} finally {
							setDeleting(false);
						}
					}}
				>
					<p>
						{t("wechatPage.character.deleteDetails", {
							name: profile?.remark || profile?.nickname,
						})}
					</p>
					{impact?.value && <p className="mt-2">{t("storage.impact", impact.value)}</p>}
					{impact?.value?.blocked && <p className="mt-2 text-red-700">{t("storage.blocked")}</p>}
					{impact?.failed && <p role="alert">{t("base.storageWriteError")}</p>}
				</Modal>
			)}
		</>
	);
};

export default RoleplaySettings;
