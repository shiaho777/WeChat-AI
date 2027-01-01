import LikeOutlinedSVG from "@/assets/like-outlined.svg?react";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { canBeDetected } from "@/components/NodeDetected";
import TopOperations from "@/components/TopOperations";
import useModeNavigate from "@/components/useModeNavigate";
import { MYSELF_ID } from "@/faker/wechat/user";
import { EMetaDataType } from "@/stateV2/detectedNode";
import { type IStateFeed, feedAtom } from "@/stateV2/moments";
import { type IStateProfile, profileAtom } from "@/stateV2/profile";
import { EditOutlined } from "@ant-design/icons";
import { Tooltip } from "antd";
import { useAtomValue } from "jotai";
import { isEmpty } from "lodash-es";
import { memo } from "react";
import { twJoin, twMerge } from "tailwind-merge";

type LikeItemProps = {
	userId: IStateProfile["id"];
	displayType: "avatar" | "name";
};

const LikeItem = ({ userId, displayType }: LikeItemProps) => {
	const profile = useAtomValue(profileAtom(userId));
	const navigate = useModeNavigate({ silence: true });

	const showName = displayType === "name";
	const showAvatar = displayType === "avatar";
	const operations = [
		{
			onClick: TopOperations.OperationSelectParent.selectParentNode,
			element: (
				<Tooltip title="编辑点赞列表">
					<EditOutlined />
				</Tooltip>
			),
		},
	];

	if (!profile) return null;
	const usedName = profile.remark || profile.nickname;

	return (
		<canBeDetected.div
			metaData={
				userId === MYSELF_ID
					? {
							type: EMetaDataType.MyProfile,
							treeItemDisplayName: (data) => `点赞（${data.nickname}）`,
							operations,
						}
					: {
							type: EMetaDataType.FirendProfile,
							index: userId,
							treeItemDisplayName: (data) => `点赞（${data.nickname}）`,
							operations,
						}
			}
			className={twJoin(
				"cursor-pointer",
				showName &&
					`text-sm text-wechatLink-1 after:mr-2 after:ml-[2px] after:text-black after:content-[','] last:after:hidden`,
			)}
			onClick={() => navigate(`/wechat/friend/${userId}`)}
		>
			{showName && usedName}
			{showAvatar && (
				<UserAvatar id={userId} size="small" />
			)}
		</canBeDetected.div>
	);
};

type LikeListProps = {
	id: IStateFeed["id"];
	fromDetail?: boolean;
};

const LikeList = ({ id, fromDetail }: LikeListProps) => {
	const likeUserIds = useAtomValue(feedAtom(id))?.likeUserIds;
	if (isEmpty(likeUserIds)) return null;
	return (
		<canBeDetected.div
			className={twMerge("flex p-1", fromDetail && "p-2")}
			metaData={{
				type: EMetaDataType.FeedLikes,
				index: id,
				treeItemDisplayName: (data) => `${data.length}人点赞`,
				operations: [
					{
						onClick: TopOperations.OperationSelectParent.selectParentNode,
						element: <TopOperations.OperationSelectParent />,
					},
				],
			}}
		>
			<LikeOutlinedSVG
				fill="#465677"
				className={twMerge("mr-1 h-5 w-5 flex-shrink-0", fromDetail && "mt-2 mr-2")}
			/>
			<div className={twJoin("flex flex-wrap", fromDetail && "gap-1")}>
				{likeUserIds!.map((v) => (
					<LikeItem key={v} userId={v} displayType={fromDetail ? "avatar" : "name"} />
				))}
			</div>
		</canBeDetected.div>
	);
};

export default memo(LikeList);
