import { memo } from "react";

import { canBeDetected } from "@/components/NodeDetected";
import useModeNavigate from "@/components/useModeNavigate";
import UserAvatar from "@/wechatComponents/User/UserAvatar";

import { usePartMetaData, useProfile } from "./hook";

const TopAvatar = () => {
	const { nickname, remark, id } = useProfile();
	const metaDataPart = usePartMetaData();
	const navigate = useModeNavigate({ silence: true });
	const name = remark?.trim() || nickname;

	return (
		<canBeDetected.div
			className="-top-[50px] absolute right-4 flex flex-col items-end"
			metaData={{
				treeItemDisplayName: "昵称 + 头像",
				...metaDataPart,
			}}
		>
			<button
				type="button"
				className="flex cursor-pointer"
				onClick={() => navigate(`/wechat/friend/${id}`)}
			>
				<div className="mt-2 mr-3 max-w-[55vw] truncate font-semibold text-lg text-white [text-shadow:0_1px_3px_#333]">
					{name}
				</div>
				<UserAvatar id={id} size="large" className="size-[70px] rounded-[10px] shadow-sm" />
			</button>
		</canBeDetected.div>
	);
};

export default memo(TopAvatar);
