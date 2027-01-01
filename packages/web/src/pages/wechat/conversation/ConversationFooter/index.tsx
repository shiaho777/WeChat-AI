import useLiveQueryResult from "@/db/useLiveQueryResult";
import { useAppSearchParams } from "@/router/navigation";
import { notebookConversationId } from "@/router/paths";
import { snapshot } from "@/services/messageActions";
import { readDirectMessage } from "@/stateV2/conversation";
import ChatComposer from "@/wechatComponents/Chat/ChatComposer";
import { useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import MomentQuote from "../MomentQuote";
import { useConversationAPI } from "../context";
import CardActions from "./CardActions";
import Input from "./Input";

export default function ConversationFooter() {
	const {
		conversationId,
		hasDraft,
		quote,
		setQuote,
		editInput,
		inputEditor,
		sendTextMessage,
		sendContent,
		attachment,
		selectAttachment,
		sendError,
		sending,
		insertEmojiNode,
		removeLastNode,
		scrollConversationListToBtm,
	} = useConversationAPI();
	const original = useLiveQueryResult(
		useCallback(
			async () => (quote ? readDirectMessage(conversationId, quote) : undefined),
			[quote, conversationId],
		),
	);
	const { i18n } = useTranslation();
	const [params, setParams] = useAppSearchParams();
	const post = params.get("moment");
	const replyFromNotice = !!useLocation().state?.replyFromNotice;
	useEffect(() => {
		if (!post || conversationId === notebookConversationId) return;
		const frame = window.requestAnimationFrame(() => editInput.current?.());
		return () => window.cancelAnimationFrame(frame);
	}, [post, conversationId, editInput]);
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.inbox" });
	return (
		<>
			{!quote && post && conversationId !== notebookConversationId && (
				<MomentQuote id={post} dismiss={() => setParams({}, { replace: true })} />
			)}
			{quote && (
				<div className="wx-quote-strip flex shrink-0 items-center gap-2 px-3 text-neutral-600 text-sm">
					<span className="flex-1 truncate">
						{original?.value
							? snapshot(conversationId, original.value).detail
							: i18n.t("storage.noOriginal")}
					</span>
					<button
						type="button"
						className="size-10"
						aria-label={i18n.t("wechatPage.group.agenda.cancelQuote")}
						onClick={() => setQuote(undefined)}
					>
						×
					</button>
				</div>
			)}
			<ChatComposer
				textMode={replyFromNotice}
				editInput={editInput}
				moreActions={(close) =>
					conversationId !== notebookConversationId && (
						<CardActions id={conversationId} onCall={close} />
					)
				}
				editor={inputEditor}
				hasDraft={hasDraft}
				canDelete={hasDraft}
				canSend={!sending && (hasDraft || !!attachment)}
				sending={sending}
				attachment={attachment}
				selectAttachment={selectAttachment}
				sendError={sendError && t(sendError)}
				sendTextMessage={sendTextMessage}
				sendContent={sendContent}
				insertEmojiNode={insertEmojiNode}
				removeLastNode={removeLastNode}
				onOpenEmoji={scrollConversationListToBtm}
				renderInput={(showEmojiPanel, closePanels) => (
					<Input showEmojiPanel={showEmojiPanel} closePanel={closePanels} />
				)}
			/>
		</>
	);
}
