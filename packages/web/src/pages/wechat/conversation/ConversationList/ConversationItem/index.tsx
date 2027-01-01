import useModeNavigate from "@/components/useModeNavigate";
import { MYSELF_ID } from "@/faker/wechat/user";
import { chatCardPath } from "@/router/paths";
import { EConversationType, type TConversationItem } from "@/stateV2/conversation";
import CharacterSpeech from "@/wechatComponents/Chat/CharacterSpeech";
import { getSlateOriginal } from "@/wechatComponents/SlateText/utils";
import { memo } from "react";
import { useParams } from "react-router-dom";
import CenterText from "./CenterText";
import CommonBlock, { textBubbleClass } from "./CommonBlock";
import Image from "./Image";
import PersonalCard from "./PersonalCard";
import RedPacket from "./RedPacket";
import RedPacketAcceptedReply from "./RedPacketAcceptedReply";
import Text from "./Text";
import Transfer from "./Transfer";
import Voice from "./Voice";

type Props = {
	data: TConversationItem;
};

const ConversationItem = ({ data }: Props) => {
	const { type, role, upperText, id: conversationItemId } = data;
	const { id } = useParams<{ id: string }>();
	const navigate = useModeNavigate({ silence: true });
	const openCard = () => navigate(chatCardPath(id!, data.id));
	const senderId = role === "friend" ? id! : MYSELF_ID;

	switch (type) {
		case EConversationType.text:
			return (
				<Text
					conversationItemId={conversationItemId}
					upperText={upperText}
					senderId={senderId}
					textContent={data.textContent}
					favoriteAttachment={data.favoriteAttachment}
					referenceId={data.referenceId}
					momentId={data.momentId}
					readAloud={
						!data.favoriteAttachment && (
							<CharacterSpeech
								compact
								actor={senderId}
								target={{ kind: "direct", peer: id!, id: data.id }}
								text={getSlateOriginal(data.textContent).text}
								cached={!!data.narration}
							/>
						)
					}
				/>
			);
		case EConversationType.centerText:
			return (
				<CenterText
					upperText={upperText}
					simpleContent={data.simpleContent}
					extraClassName={data.extraClassName}
				/>
			);
		case EConversationType.transfer:
			return (
				<Transfer
					onOpen={openCard}
					role={role}
					upperText={upperText}
					senderId={senderId}
					amount={data.amount}
					note={data.note}
					transferStatus={data.transferStatus}
					originalSender={data.originalSender}
				/>
			);
		case EConversationType.redPacket:
			return (
				<RedPacket
					onOpen={openCard}
					role={role}
					upperText={upperText}
					senderId={senderId}
					amount={data.amount}
					note={data.note}
					redPacketStatus={data.redPacketStatus}
					originalSender={data.originalSender}
				/>
			);
		case EConversationType.image:
			return (
				<Image role={role} imageInfo={data.imageInfo} upperText={upperText} senderId={senderId} />
			);
		case EConversationType.video:
			return (
				<Image
					role={role}
					imageInfo={data.videoInfo}
					upperText={upperText}
					senderId={senderId}
					isVideo
				/>
			);
		case EConversationType.voice:
			if (data.synthesized)
				return (
					<CommonBlock
						upperText={upperText}
						senderId={senderId}
						innerBlockClassName={textBubbleClass}
					>
						<CharacterSpeech
							actor={senderId}
							text={data.stt ?? ""}
							target={{ kind: "direct", peer: id!, id: data.id }}
							seconds={data.duration}
							showText={data.showStt}
							unread={role === "friend" && !data.isRead}
						/>
					</CommonBlock>
				);
			return (
				<Voice
					audioInfo={data.audioInfo}
					messageId={data.id}
					contactId={id!}
					senderId={senderId}
					upperText={upperText}
					duration={data.duration}
					isRead={data.isRead}
					role={role}
					showStt={data.showStt}
					stt={data.stt}
				/>
			);
		case EConversationType.redPacketAcceptedReply:
			return (
				<RedPacketAcceptedReply id={data.id} redPacketId={data.redPacketId} upperText={upperText} />
			);
		case EConversationType.personalCard:
			return (
				<PersonalCard
					onOpen={openCard}
					avatarInfo={data.avatarInfo}
					nickname={data.nickname}
					senderId={senderId}
					upperText={upperText}
				/>
			);
		default:
			return null;
	}
};

export default memo(ConversationItem);
