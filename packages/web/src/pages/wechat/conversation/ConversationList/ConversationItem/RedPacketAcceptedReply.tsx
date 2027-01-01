import useModeNavigate from "@/components/useModeNavigate";
import { chatCardPath } from "@/router/paths";
import RedPacketCloseIMG from "@/assets/red-packet-close.png";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import {
	EConversationType,
	type IConversationTypeRedPacketAcceptedReply,
	readDirectMessage,
} from "@/stateV2/conversation";
import UserName from "@/wechatComponents/User/UserName";
import { memo, useCallback } from "react";
import { useConversationAPI } from "../../context";

type Props = {
	redPacketId: IConversationTypeRedPacketAcceptedReply["redPacketId"];
	upperText: IConversationTypeRedPacketAcceptedReply["upperText"];
	id: IConversationTypeRedPacketAcceptedReply["id"];
};

const RedPacketAcceptedReply = ({ redPacketId, upperText }: Props) => {
	const navigate = useModeNavigate({ silence: true });
	const { conversationId } = useConversationAPI();
	const read = useCallback(
		() => readDirectMessage(conversationId, redPacketId),
		[conversationId, redPacketId],
	);
	const redPacket = useLiveQueryResult(read)?.value;
	if (redPacket?.type !== EConversationType.redPacket) return null;

	const { originalSender } = redPacket;
	const left =
		originalSender === "friend" ? "你" : <UserName id={conversationId} className="text-black/50" />;
	const right =
		originalSender === "friend" ? <UserName id={conversationId} className="text-black/50" /> : "你";

	return (
		<>
			{upperText && <div className={"m-auto text-black/50 text-xs"}>{upperText}</div>}
			<button type="button" onClick={() => navigate(chatCardPath(conversationId, redPacketId))} className="m-auto flex items-center text-black/50 text-xs">
				<img src={RedPacketCloseIMG} className="w-4" />
				<div className="ml-2">
					{left}
					<span>领取了</span>
					{right}的<span className="text-wechatOrange-3">红包</span>
				</div>
			</button>
		</>
	);
};

export default memo(RedPacketAcceptedReply);
