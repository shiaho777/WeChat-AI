import type { IConversationTypeRedPacket } from "@/stateV2/conversation";
import type { IStateProfile } from "@/stateV2/profile";
import { GiftCardBody } from "@/wechatComponents/Chat/ChatCardBody";
import { memo } from "react";
import { useTranslation } from "react-i18next";
import { twJoin } from "tailwind-merge";
import { giftLabel } from "../consts";
import CommonBlock from "./CommonBlock";

type Props = {
	onOpen: () => void;
	role: IConversationTypeRedPacket["role"];
	upperText: IConversationTypeRedPacket["upperText"];
	senderId: IStateProfile["id"];
	redPacketStatus: IConversationTypeRedPacket["redPacketStatus"];
	amount: IConversationTypeRedPacket["amount"];
	note: IConversationTypeRedPacket["note"];
	originalSender: IConversationTypeRedPacket["originalSender"];
};

const RedPacket = ({
	onOpen,
	role,
	upperText,
	senderId,
	redPacketStatus,
	note,
	originalSender,
}: Props) => {
	const { t } = useTranslation();
	const label = giftLabel(redPacketStatus, originalSender === "mine" && role === "mine");
	const tips = label ? t(label) : "";

	return (
		<CommonBlock
			innerBlockComponent="button"
			innerBlockProps={{ type: "button", onClick: onOpen }}
			upperText={upperText}
			senderId={senderId}
			blockClassName="w-4/5"
			innerBlockClassName={twJoin(
				"w-full text-left pb-1",
				redPacketStatus === "awaiting" && "bg-wechatOrange-3 before:bg-wechatOrange-3",
				(redPacketStatus === "accepted" || redPacketStatus === "expired") &&
					"bg-wechatOrange-5 before:bg-wechatOrange-5",
			)}
		>
			<GiftCardBody opened={redPacketStatus === "accepted"} note={note} tips={tips} />
		</CommonBlock>
	);
};

export default memo(RedPacket);
