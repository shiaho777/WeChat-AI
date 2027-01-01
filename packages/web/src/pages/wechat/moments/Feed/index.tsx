import { canBeDetected } from "@/components/NodeDetected";
import TopOperations from "@/components/TopOperations";
import useModeNavigate from "@/components/useModeNavigate";
import { generateInitFeedComment } from "@/faker/wechat/moments";
import { MYSELF_ID } from "@/faker/wechat/user";
import i18n from "@/i18n";
import { useAppNavigate as useNavigate } from "@/router/navigation";
import { postMomentComment, removeMoment } from "@/services/moments";
import { EMetaDataType } from "@/stateV2/detectedNode";
import type { IFeedComment, IStateFeed } from "@/stateV2/moments";
import { profileAtom } from "@/stateV2/profile";
import { showToast } from "@/wechatComponents/Toast";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { CommentOutlined, SelectOutlined, UserOutlined } from "@ant-design/icons";
import { Modal, Tooltip } from "antd";
import { useAtomValue } from "jotai";
import { memo, useCallback, useState } from "react";
import { twMerge } from "tailwind-merge";
import CommentComposer from "../CommentComposer";
import Comments from "./Comments";
import FeedContent from "./Content";
import LikeList from "./Likes";

type Props = {
	classNames?: Partial<{
		container: string;
		avatar: string;
		likeAndComments: string;
	}>;
	fromDetail?: boolean;
	onCompose?: (parent?: IFeedComment) => void;
};

const Feed = ({
	id,
	userId,
	classNames,
	fromDetail,
	onCompose,
}: Omit<IStateFeed, "sendTimestamp" | "content"> & Props) => {
	const { nickname, remark } = useAtomValue(profileAtom(userId))!;
	const name = remark?.trim() || nickname;
	const originalNavigate = useNavigate();
	const navigate = useModeNavigate({ silence: true });

	const [compose, setCompose] = useState<IFeedComment | true>();
	const openComposer = (parent?: IFeedComment) => {
		if (onCompose) onCompose(parent);
		else setCompose(parent ?? true);
	};
	const likeAndCommentsContent = (
		<div
			className={twMerge("mt-2 flex flex-col rounded bg-wechatBG-3", classNames?.likeAndComments)}
		>
			<LikeList id={id} fromDetail={fromDetail} />
			<Comments id={id} fromDetail={fromDetail} onReply={openComposer} />
		</div>
	);

	const handleOperationDelete = () => {
		Modal.confirm({
			title: "是否删除该条朋友圈？",
			onOk: () => removeMoment(id),
		});
	};

	const toFriendPage = useCallback(() => {
		navigate(`/wechat/friend/${userId}`);
	}, [userId]);

	let operations = [
		{
			key: "delete",
			onClick: handleOperationDelete,
			element: <TopOperations.OperaionDeleteBase />,
		},
		{
			key: "new",
			onClick: TopOperations.OperationSelectParent.selectParentNode,
			element: <TopOperations.OperationNewBase tooltipProps={{ title: "新增朋友圈" }} />,
		},
		{
			onClick: () =>
				void postMomentComment(id, generateInitFeedComment()).catch(() =>
					showToast({ type: "error", content: i18n.t("base.storageWriteError") }),
				),
			element: (
				<Tooltip title="新增评论">
					<CommentOutlined />
				</Tooltip>
			),
		},
		{
			onClick: () => {
				originalNavigate(`/wechat/moments/user/${userId}`);
			},
			element: (
				<Tooltip title="进入到该用户的单独朋友圈页面">
					<UserOutlined />
				</Tooltip>
			),
		},
		{
			key: "detail",
			onClick: () => {
				originalNavigate(`/wechat/moments/${id}`);
			},
			element: (
				<Tooltip title="进入到单条朋友圈的详情页">
					<SelectOutlined />
				</Tooltip>
			),
		},
	];

	if (fromDetail) {
		operations = operations.filter((v) => !["new", "delete", "detail"].includes(v.key ?? ""));
	}

	return (
		<canBeDetected.div
			className={twMerge("flex flex-col border-black/5 border-b px-5 py-3", classNames?.container)}
			metaData={[
				{
					type: EMetaDataType.MomentsFeed,
					index: id,
					operations,
					label: "朋友圈",
				},
				userId === MYSELF_ID
					? {
							type: EMetaDataType.MyProfile,
							treeItemDisplayName: (data) => `${data.nickname}的朋友圈`,
							label: "用户信息",
						}
					: {
							type: EMetaDataType.FirendProfile,
							index: userId,
							treeItemDisplayName: (data) => `${data.nickname}的朋友圈`,
							label: "用户信息",
						},
			]}
			nodeTreeSort
		>
			<div className="flex">
				<button
					type="button"
					className={twMerge(
						"relative grid h-12 w-12 flex-none place-items-center overflow-hidden rounded bg-slate-100 font-medium text-slate-600",
						classNames?.avatar,
					)}
					aria-label={name}
					onClick={toFriendPage}
				>
					<span aria-hidden="true">{Array.from(name)[0]}</span>
					<UserAvatar
						id={userId}
						size="middle"
						alt=""
						className="absolute inset-0 h-full w-full"
						onError={(event) => {
							event.currentTarget.style.visibility = "hidden";
						}}
					/>
				</button>
				<div className="ml-3 flex flex-1 flex-col overflow-hidden">
					<span className="cursor-pointer self-start text-wechatLink-1" onClick={toFriendPage}>
						{name}
					</span>
					<FeedContent id={id} fromDetail={fromDetail} onComment={() => openComposer()} />
					{!fromDetail && likeAndCommentsContent}
					{compose && (
						<CommentComposer
							id={id}
							parent={compose === true ? undefined : compose}
							autoFocus
							onClose={() => setCompose(undefined)}
						/>
					)}
				</div>
			</div>
			{fromDetail && likeAndCommentsContent}
		</canBeDetected.div>
	);
};

export default memo(Feed);
