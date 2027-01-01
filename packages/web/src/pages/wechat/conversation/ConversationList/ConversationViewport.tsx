import { type InjectProps, canBeDetected } from "@/components/NodeDetected";
import type { PropsWithChildren } from "react";
import { useAtomValue } from "jotai";
import { companionAtom } from "@/services/companion";
import { useConversationAPI } from "../context";

export default function ConversationViewport({
	children,
	metaData,
	onScroll,
}: PropsWithChildren<{
	metaData?: InjectProps["metaData"];
	onScroll?: (list: HTMLDivElement) => void;
}>) {
	const { listRef,conversationId } = useConversationAPI();
 const {theme}=useAtomValue(companionAtom(conversationId));
	return (
		<canBeDetected.div
			className="flex min-h-0 flex-1 flex-col-reverse overflow-auto overscroll-contain bg-wechatSurface p-3"
			metaData={metaData}
			data-chat-timeline="" data-peer={conversationId} data-chat-theme={theme}
			innerRef={listRef}
			id="conversation-list"
			onScroll={
				onScroll
					? () => {
							if (listRef.current) onScroll(listRef.current);
						}
					: undefined
			}
		>
			{children}
		</canBeDetected.div>
	);
}
