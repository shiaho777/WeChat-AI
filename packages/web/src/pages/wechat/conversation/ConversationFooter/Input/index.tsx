import { canBeDetected } from "@/components/NodeDetected";
import { conversationDraftAtom } from "@/stateV2/conversation";
import { EMetaDataType } from "@/stateV2/detectedNode";
import ChatTextEditor from "@/wechatComponents/Chat/ChatTextEditor";
import { hasMessageContent } from "@/wechatComponents/SlateText/utils";
import { useAtom } from "jotai";
import { RESET } from "jotai/utils";
import { memo, useRef } from "react";
import { isMobileOnly } from "react-device-detect";
import { useTranslation } from "react-i18next";
import { Slate } from "slate-react";
import { useConversationAPI } from "../../context";
import { continueTyping } from "../../roleplay";

type Props = {
	showEmojiPanel?: boolean;
	closePanel?: () => void;
};

const Input = ({ showEmojiPanel, closePanel }: Props) => {
	const {
		conversationId,
		setHasDraft,
		inputEditor: editor,
		sendTextMessage,

	} = useConversationAPI();
	const [draft, setDraft] = useAtom(conversationDraftAtom(conversationId));
	const previousValue = useRef(draft);
	const { t } = useTranslation();

	return (
		<canBeDetected.div
			className="min-w-0 flex-1"
			metaData={{
				treeItemDisplayName: (data) => `发送消息（发送人：${data.sendRole}）`,
				type: EMetaDataType.ConversationInput,
			}}
		>
			<Slate
				editor={editor}
				initialValue={draft}
				onChange={(value) => {
					if (value === previousValue.current) return;
					previousValue.current = value;
					if (hasMessageContent(value)) continueTyping(conversationId);
					setHasDraft(hasMessageContent(value));
					setDraft(hasMessageContent(value) ? value : RESET);
				}}
			>
				<ChatTextEditor
					id="conversation-input"
					aria-label={t("wechatPage.conversation.input")}
					placeholder={t("wechatPage.conversation.input")}
					onFocus={() => {
						if (isMobileOnly) {

							if (showEmojiPanel) {
								closePanel?.();
							}
						}
					}}
					send={sendTextMessage}
					inputMode={showEmojiPanel ? "none" : "text"}
				/>
			</Slate>
		</canBeDetected.div>
	);
};

export default memo(Input);
