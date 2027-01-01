import type { IConversationTypePersonalCard } from "@/stateV2/conversation";
import type { IStateProfile } from "@/stateV2/profile";
import { ContactCardBody } from "@/wechatComponents/Chat/ChatCardBody";
import { memo } from "react";
import CommonBlock from "./CommonBlock";

type Props = {
	onOpen: () => void;
	upperText: IConversationTypePersonalCard["upperText"];
	avatarInfo: IConversationTypePersonalCard["avatarInfo"];
	nickname: IConversationTypePersonalCard["nickname"];
	senderId: IStateProfile["id"];
};

const PersonalCard = ({ onOpen, upperText, senderId, avatarInfo, nickname }: Props) => {
	return (
		<CommonBlock
			innerBlockComponent="button"
			innerBlockProps={{ type: "button", onClick: onOpen }}
			upperText={upperText}
			senderId={senderId}
			blockClassName="w-4/5"
			innerBlockClassName="w-full text-left pb-1 bg-white before:bg-white"
		>
			<ContactCardBody nickname={nickname} avatarInfo={avatarInfo} />
		</CommonBlock>
	);
};

export default memo(PersonalCard);
