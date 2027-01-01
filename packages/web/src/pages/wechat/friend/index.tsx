import FemaleIMG from "@/assets/female.png";
import MaleIMG from "@/assets/male.png";
import MoreFilledSVG from "@/assets/more-filled.svg?react";
import WechatSVG from "@/assets/wechat.svg?react";
import { canBeDetected } from "@/components/NodeDetected";
import { useMemoScrollPos } from "@/components/useMemoScrollPos";
import useMode from "@/components/useMode";
import useModeNavigate from "@/components/useModeNavigate";
import { MYSELF_ID } from "@/faker/wechat/user";
import { callLogPath, conversationPath, friendPath, togetherPath } from "@/router/paths";
import { updateContact } from "@/services/contacts";
import { useMediaSource } from "@/services/media";
import { portraitAvatar, portraitFromAvatar } from "@/services/portraits";
import { startCall } from "@/services/virtualCalls";
import { allProfilesAtom } from "@/stateV2/profile";
import { canTalk } from "@/stateV2/profile/access";
import { worldNow } from "@/stateV2/world";
import ChatImage from "@/wechatComponents/Chat/ChatImage";
import { showToast } from "@/wechatComponents/Toast";
import { PhoneOutlined, StarFilled, StarOutlined, VideoCameraOutlined } from "@ant-design/icons";
import CopyHandle from "../my/profile-edit/CopyHandle";
import ContactNotes from "./ContactNotes";
import FriendLinks from "./FriendLinks";
import FriendMoments from "./FriendMoments";

import { contactMemoryPath } from "@/stateV2/contactMemory";
import { EMetaDataType, type StaticMetaData } from "@/stateV2/detectedNode";
import { dialogueListAtom, withDialogueMessage } from "@/stateV2/dialogueList";
import { primaryAccount } from "@/stateV2/identity";
import {
	type IStateProfile,
	PRIVACY_TEXT_MAP,
	momentAudienceAtom,
	profileAtom,
} from "@/stateV2/profile";
import { PageBack } from "@/wechatComponents/Page";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { useAtomValue, useSetAtom } from "jotai";
import { isEmpty, isString } from "lodash-es";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useParams } from "react-router-dom";

import { removeCharacter } from "../characters/manage";
import RoleplaySettings from "../conversation/RoleplaySettings";
import { ProfileRow } from "../my/profile-edit/ProfilePage";
import { useSwitchAccount } from "../my/settings/Accounts";
import { settingsHistoryBackState } from "../my/settings/SettingsHeader";

const GENDER_IMAGES = {
	male: MaleIMG,
	female: FemaleIMG,
};

const Friend = () => {
	const { id: userId } = useParams<{ id: string }>();
	const setDialogueList = useSetAtom(dialogueListAtom);
	const profile = useAtomValue(profileAtom(userId ?? ""));
	const navigate = useModeNavigate();
	const { isPreview } = useMode();
	const { t } = useTranslation();
	const { enter, pending } = useSwitchAccount();
	const preset = portraitFromAvatar(profile?.avatarInfo);
	const { url } = useMediaSource(preset ? portraitAvatar(preset) : profile?.avatarInfo);
	const [starring, star] = useState(false);
	const { scrollRef } = useMemoScrollPos(`friend-card-${userId}`);
	const [notes, setNotes] = useState(false);
	const [managing, setManaging] = useState(false);

	const audience = useAtomValue(momentAudienceAtom);
	const available = canTalk(useAtomValue(allProfilesAtom), userId ?? "");
	const isMyself = userId === MYSELF_ID;

	if (!profile) return <Navigate to="/wechat/contacts" replace />;

	const {
		gender,
		nickname,
		wechat,
		hideGender,
		remark,
		area,
		phone,
		tags,
		privacy,
		signature,
		status,
		hideThumbnail,
		description,
	} = profile;

	const getMetaData = (): StaticMetaData.InjectMetaData => {
		const treeItemDisplayName = (data: IStateProfile) => `信息编辑（${data.nickname}）`;

		if (isMyself) {
			return {
				type: EMetaDataType.MyProfile,
				treeItemDisplayName,
			};
		}
		return {
			type: EMetaDataType.FirendProfile,
			index: userId!,
			treeItemDisplayName,
		};
	};

	const getPrivacyText = () => {
		if (privacy === undefined) return null;
		const handle = PRIVACY_TEXT_MAP[privacy];
		if (isString(handle)) {
			return t(handle);
		}
		return handle(gender!, t);
	};

	return (
		<canBeDetected.div className="flex flex-1 flex-col overflow-hidden" metaData={getMetaData()}>
			<div className="wx-friend-head">
				<PageBack to="/wechat/contacts" protectEdit />
				{!isMyself && (
					<div className="wx-glass flex rounded-full">
						<button
							type="button"
							aria-label={t(profile.isStarred ? "detailUI.unstar" : "detailUI.star")}
							aria-pressed={!!profile.isStarred}
							disabled={!isPreview || starring}
							onClick={async () => {
								star(true);
								try {
									if (
										!(await updateContact(profile.id, (current) => ({
											isStarred: !current.isStarred,
										})))
									)
										throw new Error();
								} catch {
									showToast({ type: "error", content: t("base.storageWriteError") });
								} finally {
									star(false);
								}
							}}
						>
							{profile.isStarred ? <StarFilled className="text-amber-500" /> : <StarOutlined />}
						</button>
						<button
							type="button"
							className="grid w-10 place-items-center bg-transparent"
							aria-label={t("wechatPage.character.manage")}
							onClick={() => setManaging(true)}
						>
							<MoreFilledSVG fill="black" className="h-5 w-5" aria-hidden="true" />
						</button>
					</div>
				)}
			</div>
			<div ref={scrollRef} className="wx-friend-card min-h-0 flex-1 overflow-auto">
				<div className="wx-friend-info">
					{url ? (
						<div className="wx-contact-portrait">
							<ChatImage src={url} alt={nickname} className="object-cover" />
						</div>
					) : (
						<UserAvatar id={profile.id} size="large" className="size-[76px] rounded-[17px]" />
					)}
					<div className="ml-4 flex min-w-0 flex-1 flex-col space-y-[2px] [overflow-wrap:anywhere]">
						<div className="flex items-center space-x-2">
							<div className="font-semibold text-[22px]">{isEmpty(remark) ? nickname : remark}</div>
							{gender && !hideGender && (
								<img alt="" src={GENDER_IMAGES[gender]} className="h-[14px] w-[14px]" />
							)}
						</div>
						{remark && (
							<div className="space-x-2 text-black/60 text-sm">
								<span>{t("wechatPage.friend.nickname")}</span>
								<span>{nickname}</span>
							</div>
						)}
						{wechat && (
							<div className="flex items-center text-neutral-500 text-sm">
								<span>
									{t("wechatPage.friend.wid")} {wechat}
								</span>
								<CopyHandle value={wechat} />
							</div>
						)}
						{(status || signature) && (
							<p className="whitespace-pre-wrap text-neutral-600 text-sm">
								{[status, signature].filter(Boolean).join(" · ")}
							</p>
						)}
						{area && (
							<div className="space-x-2 text-black/60 text-sm">
								<span>{t("wechatPage.friend.region")}</span>
								<span>{area}</span>
							</div>
						)}
					</div>
				</div>

				{available && (
					<div className="wx-friend-actions grid auto-cols-fr grid-flow-col text-wechatLink-1">
						<button
							type="button"
							className="flex min-h-11 flex-col items-center justify-center gap-1 text-sm"
							onClick={() => {
								setDialogueList((prev) =>
									prev.some((d) => d.friendId === profile.id)
										? prev
										: withDialogueMessage(prev, profile.id, "", worldNow()),
								);
								navigate(conversationPath(profile.id));
							}}
						>
							<WechatSVG stroke="#465677" className="size-5" aria-hidden="true" />
							{t("wechatPage.friend.sendMessage")}
						</button>
						{!isMyself &&
							[false, true].map((video) => (
								<button
									type="button"
									key={String(video)}
									disabled={!isPreview}
									className="flex min-h-11 flex-col items-center justify-center gap-1 text-sm"
									onClick={async () => {
										if (
											!(await startCall(profile.id, undefined, undefined, video).catch(() => false))
										)
											showToast({ type: "error", content: t("world.failed") });
									}}
								>
									{video ? (
										<VideoCameraOutlined aria-hidden="true" className="text-xl" />
									) : (
										<PhoneOutlined aria-hidden="true" className="text-xl" />
									)}
									{t(video ? "world.videoCall" : "world.call")}
								</button>
							))}
					</div>
				)}
				{!isMyself && isPreview && <FriendLinks profile={profile} />}
				{!isMyself && isPreview && (
					<div className="mt-2">
						<ProfileRow
							label={t("detailUI.notes")}
							value={tags?.join("、")}
							onClick={() => setNotes(true)}
						/>
					</div>
				)}
				{isPreview && available && (
					<div className="mt-2">
						<ProfileRow label={t("cardUI.recommend")} to={`${friendPath(profile.id)}/share`} />
					</div>
				)}
				{!hideThumbnail && audience(MYSELF_ID, profile.id) && <FriendMoments profile={profile} />}
				{!isMyself && (
					<>
						<div className="mt-2">
							<ProfileRow
								flat
								label={t("together.title")}
								to={togetherPath(profile.id)}
								state={settingsHistoryBackState}
							/>
							<ProfileRow
								flat
								label={t("wechatPage.story.title")}
								to={`/wechat/friend/${encodeURIComponent(profile.id)}/stories`}
							/>
							<ProfileRow
								flat
								label={t("wechatPage.contactMemory.title")}
								to={contactMemoryPath(profile.id)}
								state={settingsHistoryBackState}
							/>
						</div>
						<div className="mt-2">
							<ProfileRow
								flat
								label={t("wechatPage.character.edit")}
								onClick={() => setManaging(true)}
							/>
							<ProfileRow
								flat
								label={t("speech.roles")}
								to={`/wechat/my/settings/speech?character=${encodeURIComponent(profile.id)}`}
								state={settingsHistoryBackState}
							/>
							<ProfileRow
								flat
								label={t("daily.callSettings")}
								to={callLogPath(profile.id)}
								state={settingsHistoryBackState}
							/>
							<ProfileRow
								flat
								label={t("wechatPage.life.enter")}
								disabled={pending}
								onClick={() => void enter(profile.id)}
							/>
						</div>
					</>
				)}
				<div className="wx-friend-more">
					<div className="bg-white">
						{!isMyself && (
							<ProfileRow
								flat
								label={t("wechatPage.friend.privacy")}
								value={getPrivacyText()}
								to={`/wechat/friend/${encodeURIComponent(profile.id)}/privacy`}
							/>
						)}
						<details className="bg-white">
							<summary className="min-h-14 cursor-pointer px-4 py-3 active:bg-wechatPressed">
								{t("wechatPage.friend.more")}
							</summary>
							<dl className="space-y-3 border-black/5 border-t px-4 py-3 text-[15px]">
								{[
									[t("wechatPage.friend.nickname"), nickname],
									[t("wechatPage.friend.mobile"), phone?.join("、")],
									[t("wechatPage.friend.tags"), tags?.join("、")],
									[t("wechatPage.friend.desc"), description],
									[t("wechatPage.friend.privacy"), getPrivacyText()],
								].map(
									([label, value]) =>
										value && (
											<div key={label} className="flex gap-3">
												<dt className="shrink-0 text-neutral-500">{label}</dt>
												<dd className="min-w-0 [overflow-wrap:anywhere]">{value}</dd>
											</div>
										),
								)}
							</dl>
						</details>
					</div>
				</div>
			</div>
			{notes && !isMyself && (
				<ContactNotes profile={profile} key={profile.id} close={() => setNotes(false)} />
			)}
			{managing && !isMyself && (
				<RoleplaySettings
					id={profile.id}
					close={() => setManaging(false)}
					onDelete={
						profile.id === primaryAccount
							? undefined
							: async () => {
									if (!(await removeCharacter(profile.id))) return false;
									navigate("/wechat/contacts", { replace: true });
									return true;
								}
					}
				/>
			)}
		</canBeDetected.div>
	);
};

export default Friend;
