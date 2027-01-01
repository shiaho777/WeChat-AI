import MUTED_SVG from "@/assets/muted.svg";
import Badge from "@/components/Badge";
import { canBeDetected } from "@/components/NodeDetected";
import TopOperations from "@/components/TopOperations";
import useModeNavigate from "@/components/useModeNavigate";
import { conversationMessagePath, conversationPath } from "@/router/paths";
import { conversationDraftAtom, conversationListAtom } from "@/stateV2/conversation";
import { EMetaDataType } from "@/stateV2/detectedNode";
import { type IDialogueItem, dialogueItemAtom, dialogueListAtom } from "@/stateV2/dialogueList";
import { profileAtom } from "@/stateV2/profile";
import { getSlateText, hasMessageContent } from "@/wechatComponents/SlateText/utils";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { Modal } from "antd";
import dayjs from "dayjs";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { RESET } from "jotai/utils";
import { memo } from "react";
import { useTranslation } from "react-i18next";
import { twMerge } from "tailwind-merge";
import { type Missed, MissedLabel } from "./MissedCalls";
import { inboxTime } from "./inboxTime";

type Props = {
	itemId: IDialogueItem["id"];
	className?: string;
	identityLabel?: string;
	preview?: string;
	previewAt?: number;
	missed?: Missed;
	messageId?: string;
	showDraft?: boolean;
	onOpen?: () => void;
};

const DialogueItem = ({
	itemId,
	className,
	identityLabel,
	preview,
	previewAt,
	missed,
	messageId,
	showDraft,
	onOpen,
}: Props) => {
	const {
		friendId,
		id,
		isPinned,
		unreadDisplayType,
		unreadMarkNumber,
		isMuted,
		badgeHide,
		lastMessage,
		lastMessageTime,
		lastMessageTimestamp,
	} = useAtomValue(dialogueItemAtom(itemId))!;
	const friendProfile = useAtomValue(profileAtom(friendId))!;
	const [draft, setDraft] = useAtom(conversationDraftAtom(friendId));
	const hasDraft = showDraft && hasMessageContent(draft);
	const { t, i18n } = useTranslation();
	const showAlertOnly = missed && previewAt === missed.latest.at && !hasDraft && !unreadMarkNumber;
	const time = previewAt
		? inboxTime(previewAt, i18n.resolvedLanguage)
		: lastMessageTimestamp && lastMessageTime === dayjs(lastMessageTimestamp).format("HH:mm")
			? inboxTime(lastMessageTimestamp, i18n.resolvedLanguage)
			: lastMessageTime;
	const setConversationList = useSetAtom(conversationListAtom(friendId));
	const setDialogueList = useSetAtom(dialogueListAtom);
	const navigate = useModeNavigate({ silence: true });
	const openConversation = () => {
		onOpen?.();
		navigate(messageId ? conversationMessagePath(friendId, messageId) : conversationPath(friendId));
	};

	const { nickname, remark } = friendProfile;

	const handleOperationDelete = () => {
		Modal.confirm({
			title: "是否删除该对话项？",
			content: "这将删除与该对话的聊天记录",
			onOk: () => {
				setDialogueList((prev) => prev.filter((v) => v.id !== id));
				setConversationList(RESET);
				setDraft(RESET);
			},
		});
	};

	return (
		<canBeDetected.div
			className={twMerge("wx-chat-row cursor-pointer", isPinned && "bg-[#ededed]", className)}
			metaData={[
				{
					type: EMetaDataType.DialogueItem,
					index: id,
					operations: [
						{ onClick: handleOperationDelete, element: <TopOperations.OperaionDeleteBase /> },
						{
							onClick: TopOperations.OperationSelectParent.selectParentNode,
							element: <TopOperations.OperationNewBase />,
						},
					],
					label: "对话项目",
				},
				{
					type: EMetaDataType.FirendProfile,
					index: friendId,
					label: "好友个人信息",
					treeItemDisplayName: (data) => `对话项目（${data.nickname}）`,
				},
			]}
			role="button"
			tabIndex={0}
			onClick={openConversation}
			onKeyDown={(event) => {
				if (event.key === "Enter" || event.key === " ") {
					event.preventDefault();
					openConversation();
				}
			}}
			nodeTreeSort
		>
			<Badge
				type={isMuted ? "dot" : unreadDisplayType}
				text={unreadMarkNumber}
				hidden={badgeHide || (isMuted && !unreadMarkNumber && unreadDisplayType !== "dot")}
			>
				<UserAvatar
					id={friendId}
					size="middle"
					className="rounded-[5px] bg-neutral-200 text-neutral-700"
				/>
			</Badge>
			<div className="flex min-w-0 flex-1 flex-col gap-0.5 overflow-hidden">
				<div className="flex min-w-0 items-center justify-between gap-2">
					<span className="truncate font-normal text-[17px]">
						{remark || nickname}
						{identityLabel && (
							<span className="ml-2 text-neutral-500 text-xs">{identityLabel}</span>
						)}
					</span>
					<span className="shrink-0 text-[#888] text-xs">{time}</span>
				</div>
				<div className="flex items-center">
					<span className="min-w-0 flex-1 truncate text-[#888] text-sm">
						{!showAlertOnly && (
							<>
								{hasDraft ? (
									<>
										<span className="mr-1 text-red-600">{t("wechatPage.main.draftLabel")}</span>
										{getSlateText(draft) || t("wechatPage.conversation.emojiPreview")}
									</>
								) : missed && previewAt === missed.latest.at ? (
									lastMessage
								) : (
									preview ?? lastMessage
								)}
							</>
						)}
						{missed && <MissedLabel missed={missed} />}
					</span>
					{isMuted && <img className="w-4 shrink-0" src={MUTED_SVG} alt="" />}
				</div>
			</div>
		</canBeDetected.div>
	);
};

export default memo(DialogueItem);
