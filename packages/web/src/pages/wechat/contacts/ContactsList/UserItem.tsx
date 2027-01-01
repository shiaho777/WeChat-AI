import TopOperations from "@/components/TopOperations";
import useModeNavigate from "@/components/useModeNavigate";
import { MYSELF_ID } from "@/faker/wechat/user";
import { EMetaDataType } from "@/stateV2/detectedNode";
import List from "@/wechatComponents/List";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { Modal } from "antd";
import { memo } from "react";
import { twJoin } from "tailwind-merge";
import { removeCharacter } from "../../characters/manage";
import type { TRenderUser } from "../utils";

const UserItem = ({ id, name, description, _isLastInAnchorGroup, _key }: TRenderUser) => {
	const navigate = useModeNavigate();
	const withDescription = !!description;

	const handleOperationDelete = () => {
		Modal.confirm({
			title: "是否删除该好友",
			content: "删除好友会同时删除与该好友的对话、该好友的朋友圈",
			onOk: () => removeCharacter(id),
		});
	};

	return (
		<List.CanBeDetectedItem
			textPrev={<UserAvatar id={id} size="small" className="mr-3 size-10 rounded-[10px]" />}
			metaData={
				id === MYSELF_ID
					? { type: EMetaDataType.MyProfile, treeItemDisplayName: "我自己" }
					: {
							type: EMetaDataType.FirendProfile,
							index: id,
							treeItemDisplayName: () => `好友（${name}）`,
							operations: [
								{
									element: <TopOperations.OperaionDeleteBase />,
									onClick: handleOperationDelete,
								},
								{
									element: <TopOperations.OperationNewBase />,
									onClick: TopOperations.OperationSelectParent.selectParentNode,
								},
							],
						}
			}
			textPrevClassName="ml-0"
			key={_key}
			onClick={() => navigate(`/wechat/friend/${encodeURIComponent(id)}`)}
			className={twJoin("ml-4", _isLastInAnchorGroup && "border-black/5 border-b")}
			rightClassName={twJoin(
				"min-h-14 min-w-0 pr-8",
				withDescription && "py-1",
				_isLastInAnchorGroup && "border-none",
			)}
		>
			<div className="flex flex-col">
				<span className="truncate text-[17px]">{name}</span>
				{description && <span className="truncate text-black/50 text-sm">{description}</span>}
			</div>
		</List.CanBeDetectedItem>
	);
};

export default memo(UserItem);
