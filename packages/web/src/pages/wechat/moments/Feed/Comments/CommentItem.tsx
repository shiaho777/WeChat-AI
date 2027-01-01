import { canBeDetected } from "@/components/NodeDetected";
import TopOperations from "@/components/TopOperations";
import useModeNavigate from "@/components/useModeNavigate";
import { EMetaDataType, type StaticMetaData } from "@/stateV2/detectedNode";
import { type IFeedComment, type IStateFeed, feedAtom } from "@/stateV2/moments";
import { type IStateProfile, profileAtom } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import SlateText from "@/wechatComponents/SlateText";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import UserName from "@/wechatComponents/User/UserName";
import { Modal } from "antd";
import dayjs from "dayjs";
import { useAtomValue, useSetAtom } from "jotai";
import { memo } from "react";
import { useTranslation } from "react-i18next";
import { twJoin } from "tailwind-merge";
import { focusComment } from "../../commentFocus";

const CommentUserText = ({
	fromUserId,
	replyUserId,
}: Pick<IFeedComment, "fromUserId" | "replyUserId">) => {
	const { nickname: fromNickname, remark: fromRemark } =
		useAtomValue(profileAtom(fromUserId)) ?? {};
	const { nickname: replyNickname, remark: replyRemark } =
		useAtomValue(profileAtom(replyUserId || "")) ?? {};
	const navigate = useModeNavigate({ silence: true });

	const { t } = useTranslation();
	const renderReplyText = () => {
		if (replyUserId) {
			return (
				<div className="inline">
					<span className="mx-[2px]">{t("detailUI.reply")}</span>
					<span
						className="cursor-pointer text-wechatLink-1"
						onClick={() => navigate(`/wechat/friend/${replyUserId}`)}
					>
						{replyRemark ?? replyNickname ?? replyUserId}
					</span>
				</div>
			);
		}
		return null;
	};

	return (
		<div className="relative z-10 float-left inline">
			<span
				className="cursor-pointer text-wechatLink-1"
				onClick={() => navigate(`/wechat/friend/${fromUserId}`)}
			>
				{fromRemark ?? fromNickname ?? fromUserId}
			</span>
			{renderReplyText()}
			<span className="mr-1 ml-[2px]">:</span>
		</div>
	);
};

const CommentItem = ({
	replySource,
	fromUserId,
	replyUserId,
	text,
	feedId,
	id,
	fromDetail,
	sendTimestamp,
	className,
	onReply,
}: IFeedComment & {
	feedId: IStateFeed["id"];
	fromDetail?: boolean;
	className?: string;
	onReply?: () => void;
	replySource?: IFeedComment;
}) => {
	const setFeed = useSetAtom(feedAtom(feedId));
	const navigate = useModeNavigate({ silence: true });

	const handleCommentItemDelete = () => {
		Modal.confirm({
			title: "是否删除该条评论",
			onOk: () => {
				setFeed((prev) => ({
					...prev,
					comments: prev.comments?.filter((v) => v.id !== id),
				}));
			},
		});
	};

	const metaData: StaticMetaData.InjectMetaData[] = [
		{
			type: EMetaDataType.FeedCommentsItem,
			index: [feedId, id],
			label: "评论",
			operations: [
				{
					onClick: handleCommentItemDelete,
					element: <TopOperations.OperaionDeleteBase tooltipProps={{ title: "删除该评论" }} />,
				},
				{
					onClick: TopOperations.OperationSelectParent.selectParentNode,
					element: <TopOperations.OperationNewBase tooltipProps={{ title: "新增评论" }} />,
				},
			],
		},
		{
			type: EMetaDataType.FirendProfile,
			index: fromUserId,
			label: "评论发送者",
			treeItemDisplayName: (data) => `${data.nickname}发出的评论`,
		},
	];
	if (replyUserId) {
		metaData.push({
			type: EMetaDataType.FirendProfile,
			index: replyUserId,
			label: "评论回复的人",
		});
	}

	const toUser = (id: IStateProfile["id"]) => {
		navigate(`/wechat/friend/${id}`);
	};

	const { t } = useTranslation();
	const sender = useAtomValue(profileAtom(fromUserId));
	const textNode = (
		<SlateText
			content={text}
			classNames={{
				base: "inline",
				emojiClassName: "h-5 w-5 text-sm origin-top-left scale-85 mx-[1px]",
				emojiInnerClassName: "mx-0",
			}}
		/>
	);
	const replyText = onReply ? (
		<span
			role="button"
			tabIndex={0}
			aria-label={t("circle.replyTo", { name: sender?.remark || sender?.nickname || fromUserId })}
			className="cursor-pointer active:bg-neutral-200"
			onClick={onReply}
			onKeyDown={(event) => {
				if (event.key === "Enter" || event.key === " ") {
					event.preventDefault();
					onReply();
				}
			}}
		>
			{textNode}
		</span>
	) : (
		textNode
	);

	if (fromDetail) {
		return (
			<canBeDetected.div
				id={`moment-comment-${id}`}
				className={twJoin(
					"wx-reaction relative flex border-black/5 border-b pb-2 last:border-none last:pb-0",
					className,
				)}
				metaData={metaData}
			>
				<UserAvatar
					id={fromUserId}
					onClick={() => toUser(fromUserId)}
					size="small"
					className="cursor-pointer rounded-[9px]"
				/>
				<div className="ml-2.5 flex min-w-0 flex-1 flex-col text-sm">
					<div className="flex items-center justify-between">
						<UserName
							id={fromUserId}
							onClick={() => toUser(fromUserId)}
							className="min-w-0 cursor-pointer self-start truncate font-medium"
						/>
						<div className="ml-2 shrink-0 text-neutral-400 text-xs">
							{dayjs(sendTimestamp).from(dayjs(worldNow()))}
						</div>
					</div>
					<div className="mt-0.5 block text-[15px] [overflow-wrap:anywhere]">
						{replyUserId && (
							<div className="relative z-10 float-left inline">
								{t("detailUI.reply")}
								<UserName
									id={replyUserId}
									onClick={() => toUser(replyUserId)}
									className="cursor-pointer"
								/>
								<span className="mr-1 ml-[2px]">:</span>
							</div>
						)}
						{replyText}
					</div>
					{replySource && (
						<button
							type="button"
							aria-label={t("detailUI.source")}
							className="wx-reply-source"
							onClick={() => focusComment(replySource.id)}
						>
							{getSlateText(replySource.text)}
						</button>
					)}
				</div>
			</canBeDetected.div>
		);
	}
	return (
		<canBeDetected.div className="block text-sm" metaData={metaData}>
			<CommentUserText fromUserId={fromUserId} replyUserId={replyUserId} />
			{replyText}
		</canBeDetected.div>
	);
};

export default memo(CommentItem);
