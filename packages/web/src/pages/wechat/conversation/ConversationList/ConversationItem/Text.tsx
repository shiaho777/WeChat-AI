import { messageSticker } from "@/services/chatStickers";
import type { IConversationTypeText } from "@/stateV2/conversation";
import type { IStateProfile } from "@/stateV2/profile";
import ChatSticker from "@/wechatComponents/Chat/ChatSticker";
import MessageAttachment from "@/wechatComponents/Chat/MessageAttachment";
import SlateText from "@/wechatComponents/SlateText";
import { hasMessageContent } from "@/wechatComponents/SlateText/utils";
import { type ReactNode, memo } from "react";
import MomentQuote from "../../MomentQuote";
import CommonBlock, { textBubbleClass } from "./CommonBlock";
import TextReference from "./TextReference";

type Props = {
	readAloud?: ReactNode;
	conversationItemId: IConversationTypeText["id"];
	upperText: IConversationTypeText["upperText"];
	senderId: IStateProfile["id"];
	textContent: IConversationTypeText["textContent"];
	favoriteAttachment?: IConversationTypeText["favoriteAttachment"];
	momentId?: string;
	referenceId: IConversationTypeText["referenceId"];
};

const Text = ({
	readAloud,
	upperText,
	senderId,
	textContent,
	favoriteAttachment,
	momentId,
	referenceId,
	conversationItemId,
}: Props) => {
	const sticker = !favoriteAttachment && messageSticker(textContent);
	return (
		<>
			<CommonBlock
				upperText={upperText}
				senderId={senderId}
				innerBlockClassName={sticker ? "p-0" : textBubbleClass}
			>
				{sticker ? (
					<ChatSticker sticker={sticker} />
				) : (
					(!favoriteAttachment || hasMessageContent(textContent)) && (
						<SlateText content={textContent} />
					)
				)}
				{!sticker && readAloud}
				{favoriteAttachment && (
					<MessageAttachment key={favoriteAttachment.source} asset={favoriteAttachment} />
				)}
			</CommonBlock>
			{momentId && <MomentQuote id={momentId} />}
			{referenceId && (
				<TextReference referenceId={referenceId} conversationItemId={conversationItemId} />
			)}
		</>
	);
};

export default memo(Text);
