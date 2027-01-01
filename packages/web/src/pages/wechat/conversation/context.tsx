import { MYSELF_ID } from "@/faker/wechat/user";
import { useAppSearchParams } from "@/router/navigation";
import { appendTickle, sendChatMessage } from "@/services/chat";
import { chatFileLimit } from "@/services/chatAttachments";
import { conversationDraftAtom } from "@/stateV2/conversation";
import { getInputterConfigValueSnapshot, rememberRecentEmojis } from "@/stateV2/conversation";
import { getModeValueSnapshot } from "@/stateV2/mode";
import {
	type IStateProfile,
	getMyProfileValueSnapshot,
	getProfileValueSnapshot,
} from "@/stateV2/profile";
import { mainStore } from "@/stateV2/store";
import { animateElement } from "@/utils";
import {
	clearSlateMessage,
	getSlateOriginal,
	getSlateText,
	hasMessageContent,
	insertSlateEmoji,
	withInlines,
} from "@/wechatComponents/SlateText/utils";
import { useCreation } from "ahooks";
import { throttle } from "lodash-es";
import {
	type Dispatch,
	type MutableRefObject,
	type PropsWithChildren,
	type RefObject,
	type SetStateAction,
	createContext,
	useCallback,
	useContext,
	useMemo,
	useRef,
	useState,
} from "react";
import { useTranslation } from "react-i18next";
import { type BaseEditor, type Descendant, Editor, createEditor } from "slate";
import { withHistory } from "slate-history";
import { type ReactEditor, withReact } from "slate-react";
import { notebookConversationId } from "../index/chatPreferences";
import { notebookTextLimit } from "../index/notebookStore";
import { queueRoleplayReply } from "./roleplay";

interface IConversationAPIContext {
	hasDraft: boolean;
	setHasDraft: (value: boolean) => void;
	quote?: string;
	setQuote: Dispatch<SetStateAction<string | undefined>>;
	editInput: MutableRefObject<(() => void) | null>;
	conversationId: IStateProfile["id"];
	listRef: RefObject<HTMLDivElement>;
	scrollConversationListToBtm: () => void;
	attachment?: File;
	selectAttachment: (file?: File) => void;
	sending: boolean;
	sendError?: "size" | "messageTooLong" | "saveError";
	sendContent: (content: Descendant[], file?: File) => Promise<boolean>;
	inputEditor: BaseEditor & ReactEditor;
	insertEmojiNode: (emojiSymbol: string) => void;
	sendTextMessage: () => void;
	sendTickleText: (friendId: IStateProfile["id"]) => void;
	removeLastNode: () => void;
}

const ConversationAPIContext = createContext<IConversationAPIContext | null>(null);

export const ConversationAPIProvider = ({
	children,
	conversationId,
}: PropsWithChildren<{ conversationId: string }>) => {
	const listRef = useRef<HTMLDivElement>(null);
	const inputEditor = useCreation(() => withInlines(withHistory(withReact(createEditor()))), []);
	const notebook = conversationId === notebookConversationId;
	const [params, setParams] = useAppSearchParams();
	const locatingMessage = params.has("message");
	const momentId = notebook ? undefined : params.get("moment") || undefined;
	const [hasDraft, setHasDraft] = useState(() =>
		hasMessageContent(mainStore.get(conversationDraftAtom(conversationId))),
	);
	const [quote, setQuote] = useState<string>();
	const editInput = useRef<(() => void) | null>(null);
	const [attachment, setAttachment] = useState<File>();
	const [sending, setSending] = useState(false);
	const [sendError, setSendError] = useState<IConversationAPIContext["sendError"]>();
	const sendingRef = useRef(false);
	const { t } = useTranslation();

	const scrollConversationListToBtm = useCallback(() => {
		setTimeout(() => {
			if (listRef.current) {
				listRef.current.scrollTop = 0;
			}
		});
	}, []);

	const insertEmojiNode = useCallback(
		(emojiSymbol: string) => {
			insertSlateEmoji(inputEditor, emojiSymbol);
		},
		[inputEditor],
	);

	const selectAttachment = useCallback((file?: File) => {
		if (file && file.size > chatFileLimit) {
			setSendError("size");
			return;
		}
		setAttachment(file);
		setSendError(undefined);
	}, []);

	const publish = useCallback(
		async (value: Descendant[], file?: File) => {
			const text = getSlateText(value);
			const hasContent = hasMessageContent(value);
			if (sendingRef.current || (!hasContent && !file)) return false;
			if (notebook && text.length > notebookTextLimit) {
				setSendError("messageTooLong");
				return false;
			}
			sendingRef.current = true;
			setSending(true);
			setSendError(undefined);
			try {
				const role = getInputterConfigValueSnapshot().sendRole;
				const sent = await sendChatMessage(
					{ kind: notebook ? "notebook" : "direct", id: conversationId },
					{
						content: value,
						file,
						role,
						referenceId: quote,
						momentId: !quote && role === "mine" ? momentId : undefined,
						emojiPreview: t("wechatPage.conversation.emojiPreview"),
					},
				);
				if (!sent) {
					setSendError("saveError");
					return false;
				}
				setQuote((current) => (current === quote ? undefined : current));
				if (!notebook && role === "mine" && getModeValueSnapshot() === "preview")
					void queueRoleplayReply(conversationId);
				if (locatingMessage || momentId) setParams({}, { replace: true });
				scrollConversationListToBtm();
				return true;
			} catch {
				setSendError("saveError");
				return false;
			} finally {
				sendingRef.current = false;
				setSending(false);
			}
		},
		[
			quote,
			momentId,
			conversationId,
			locatingMessage,
			notebook,
			scrollConversationListToBtm,
			setParams,
			t,
		],
	);

	const sendTextMessage = useCallback(() => {
		const value = inputEditor.children;
		const emojis = getSlateOriginal(value).emoji ?? [];
		void publish(value, attachment).then((saved) => {
			if (!saved) return;
			rememberRecentEmojis(emojis.map(({ symbol }) => symbol));
			if (attachment) setAttachment((file) => (file === attachment ? undefined : file));
			if (inputEditor.children === value) {
				clearSlateMessage(inputEditor);
			}
		});
	}, [attachment, inputEditor, publish]);

	const sendTickleText = useCallback(
		throttle(
			(friendId: IStateProfile["id"]) => {
				if (notebook) return;
				const friendProfile = getProfileValueSnapshot(friendId)!;
				const myProfile = getMyProfileValueSnapshot()!;
				let finalTickleText = "";
				if (friendId === MYSELF_ID) {
					finalTickleText = `我拍了拍自己${myProfile.tickleText ?? ""}`;
				} else {
					finalTickleText = `我拍了拍 "${friendProfile.nickname}" ${
						friendProfile.tickleText ?? ""
					}`;
				}
				void appendTickle(conversationId, finalTickleText, friendId === MYSELF_ID)
					.then((saved) => {
						if (!saved) return;
						animateElement("#screen", "headShake");
						scrollConversationListToBtm();
					})
					.catch(() => setSendError("saveError"));
			},
			1000,
			{ trailing: false },
		),
		[conversationId, notebook, scrollConversationListToBtm],
	);

	const removeLastNode = useCallback(async () => {
		Editor.deleteBackward(inputEditor, { unit: "character" });
	}, []);

	const value: IConversationAPIContext = useMemo(() => {
		return {
			hasDraft,
			setHasDraft,
			quote,
			setQuote,
			editInput,
			conversationId,
			listRef,
			scrollConversationListToBtm,
			attachment,
			selectAttachment,
			sending,
			sendError,
			sendContent: publish,
			inputEditor,
			insertEmojiNode,
			sendTextMessage,
			removeLastNode,
			sendTickleText,
		};
	}, [
		hasDraft,
		quote,
		attachment,
		conversationId,
		inputEditor,
		insertEmojiNode,
		removeLastNode,
		scrollConversationListToBtm,
		selectAttachment,
		publish,
		sendError,
		sending,

		sendTextMessage,
		sendTickleText,
	]);

	return (
		<ConversationAPIContext.Provider value={value}>{children}</ConversationAPIContext.Provider>
	);
};

export const useConversationAPI = () => useContext(ConversationAPIContext)!;
