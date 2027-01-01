import "./composer.css";
import PlusCircleSVG from "@/assets/plus-circle.svg?react";
import { plainChatContent, stickerChatContent } from "@/services/chatStickers";
import { rememberRecentEmojis } from "@/stateV2/conversation";
import ChatEmojiPanel from "@/wechatComponents/ChatEmojiPanel";
import ChatEmojiToggle from "@/wechatComponents/ChatEmojiPanel/Toggle";
import { resolveSticker } from "@/wechatComponents/SlateText/stickerCatalog";
import { ArrowsAltOutlined, CameraOutlined, ShrinkOutlined } from "@ant-design/icons";
import { FileOutlined, PictureOutlined } from "@ant-design/icons";
import { useEffect, useRef } from "react";
import { type ReactNode, type Ref, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Descendant } from "slate";
import { ReactEditor } from "slate-react";
import BottomPopup from "../ChatEmojiPanel/BottomPopup";
import AttachmentDraft from "./AttachmentDraft";

import { ChatComposerSurface, ChatSendButton } from ".";
import DictationInput from "./DictationInput";

const attachmentOptions = [
	{ key: "composerGallery", Icon: PictureOutlined, accept: "image/*,video/*" },
	{ key: "camera", Icon: CameraOutlined, accept: "image/*" },
	{ key: "attach", Icon: FileOutlined, accept: undefined },
] as const;

type Props = {
	moreActions?: ReactNode | ((close: () => void) => ReactNode);
	editor: ReactEditor;
	hasDraft: boolean;
	canSend: boolean;
	sending: boolean;
	attachment?: File;
	selectAttachment: (file?: File) => void;
	sendError?: string;
	sendTextMessage: () => void;
	sendContent: (content: Descendant[], file?: File) => Promise<boolean>;
	insertEmojiNode: (emoji: string) => void;
	removeLastNode: () => void;
	onOpenEmoji?: () => void;
	renderInput: (showEmoji: boolean, closePanels: () => void) => ReactNode;
	canDelete?: boolean;
	dictationLimit?: number;
	editInput?: Ref<() => void>;
	textMode?: boolean;
};

export default function ChatComposer({
	moreActions,
	editor,
	hasDraft,
	canSend,
	sending,
	attachment,
	selectAttachment,
	sendError,
	sendTextMessage,
	sendContent,
	insertEmojiNode,
	removeLastNode,
	onOpenEmoji,
	renderInput,
	canDelete,
	dictationLimit,
	editInput,
	textMode,
}: Props) {
	const [panel, setPanel] = useState<"emoji" | "attachment">();
	const showEmojiPanel = panel === "emoji";
	const { t } = useTranslation();
	const { t: inbox } = useTranslation(undefined, { keyPrefix: "wechatPage.inbox" });
	const closePanels = () => setPanel(undefined);
	const root = useRef<HTMLDivElement>(null);
	const keyboard = useRef<() => void>(null);
	const [expanded, expand] = useState(false);
	const [long, setLong] = useState(false);
	const [invalid, fail] = useState(false);
	const select = (files: FileList | null) => {
		if (!files?.length) return;
		if (files.length !== 1) {
			fail(true);
			return;
		}
		fail(false);
		selectAttachment(files[0]);
		closePanels();
	};
	const open = (kind: "emoji" | "attachment") => {
		expand(false);
		if (panel === kind) {
			if (kind === "emoji") keyboard.current?.();
			else closePanels();
			return;
		}
		ReactEditor.blur(editor);
		if (kind === "emoji") onOpenEmoji?.();
		setPanel(kind);
	};
	useEffect(() => {
		const el = root.current?.querySelector<HTMLElement>("[data-slate-editor]");
		if (!el) return;
		const observer = new ResizeObserver(() => setLong(el.offsetHeight > 85));
		observer.observe(el);
		return () => observer.disconnect();
	}, []);
	useEffect(() => {
		if (!hasDraft) expand(false);
	}, [hasDraft]);
	useEffect(() => {
		if (!panel && !expanded) return;
		const away = (event: PointerEvent) => {
			if (event.target instanceof Element && event.target.closest("[data-chat-timeline]")) {
				closePanels();
				expand(false);
			}
		};
		const dismissOnEscape = (e: KeyboardEvent) => {
			if (e.key === "Escape" && !document.querySelector("dialog[open],.ant-image-preview-wrap")) {
				closePanels();
				expand(false);
			}
		};
		document.addEventListener("pointerdown", away);
		document.addEventListener("keydown", dismissOnEscape);
		return () => {
			document.removeEventListener("pointerdown", away);
			document.removeEventListener("keydown", dismissOnEscape);
		};
	}, [panel, expanded]);
	const selectEmoji = (symbol: string) => {
		if (!resolveSticker(symbol)) {
			insertEmojiNode(symbol);
			return;
		}
		if (!sending)
			void sendContent(stickerChatContent(symbol)).then((saved) => {
				if (saved) rememberRecentEmojis([symbol]);
			});
	};
	return (
		<div
			ref={root}
			className="wx-composer flex shrink-0 flex-col"
			data-expanded={expanded}
			data-long={long}
			data-panel={panel}
			onPasteCapture={(event) => {
				if (event.clipboardData.files.length) {
					event.preventDefault();
					event.stopPropagation();
					select(event.clipboardData.files);
				}
			}}
			onDragOver={(e) => {
				if (e.dataTransfer.types.includes("Files")) e.preventDefault();
			}}
			onDropCapture={(e) => {
				if (e.dataTransfer.files.length) {
					e.preventDefault();
					e.stopPropagation();
					select(e.dataTransfer.files);
				}
			}}
			onPointerDownCapture={(e) => {
				if (panel && (e.target as Element).closest("[data-slate-editor]")) keyboard.current?.();
			}}
			onKeyDown={(event) => {
				if (
					event.key === "Escape" &&
					panel &&
					!document.querySelector("dialog[open],.ant-image-preview-wrap")
				) {
					event.stopPropagation();
					closePanels();
				}
			}}
		>
			<ChatComposerSurface>
				{attachment && <AttachmentDraft file={attachment} remove={() => selectAttachment()} />}
				{invalid && (
					<button className="text-red-600 text-xs" type="button" onClick={() => fail(false)}>
						{t("chatUI.select")} ×
					</button>
				)}
				{(expanded || long) && !panel && (
					<button
						className="wx-expand-input"
						type="button"
						aria-label={t(expanded ? "chatUI.shrink" : "chatUI.edit")}
						onMouseDown={(e) => e.preventDefault()}
						onClick={() => {
							expand(!expanded);
							keyboard.current?.();
						}}
					>
						{expanded ? <ShrinkOutlined /> : <ArrowsAltOutlined />}
					</button>
				)}
				{sendError && (
					<p role="alert" className="text-red-700 text-xs">
						{sendError}
					</p>
				)}
				<div className="wx-input-row flex w-full items-end gap-0.5">
					<DictationInput
						keyboard={keyboard}
						hasDraft={hasDraft}
						showEmojiPanel={showEmojiPanel}
						closePanels={closePanels}
						editor={editor}
						sending={sending}
						sendVoice={(text, file) => sendContent(plainChatContent(text), file)}
						sendDictatedText={(text) => sendContent(plainChatContent(text))}
						renderInput={() => renderInput(showEmojiPanel, closePanels)}
						limit={dictationLimit}
						textMode={textMode}
						editInput={editInput}
					/>
					<ChatEmojiToggle open={showEmojiPanel} onToggle={() => open("emoji")} />
					<button
						type="button"
						className="grid size-10 flex-none place-items-center rounded-md bg-transparent text-black"
						aria-label={inbox("composerAttachments")}
						aria-expanded={panel === "attachment"}
						onClick={() => open("attachment")}
					>
						<PlusCircleSVG fill="currentColor" className="size-[27px]" aria-hidden="true" />
					</button>
					{!showEmojiPanel && canSend && (
						<ChatSendButton
							onMouseDown={(event) => event.preventDefault()}
							onClick={sendTextMessage}
						>
							{t("wechatPage.conversation.send")}
						</ChatSendButton>
					)}
				</div>
			</ChatComposerSurface>
			<BottomPopup panel={panel} close={closePanels}>
				{showEmojiPanel && (
					<ChatEmojiPanel
						canSend={canSend}
						canDelete={canDelete}
						onSelect={selectEmoji}
						onDelete={removeLastNode}
						onSend={sendTextMessage}
					/>
				)}
				{panel === "attachment" && (
					<div
						aria-label={t("chatUI.tools")}
						className="wx-tools grid grid-cols-4 gap-2 px-4 pt-5 pb-6"
					>
						{attachmentOptions.map(({ key, Icon, accept }) => (
							<label
								key={key}
								className="relative flex min-w-0 cursor-pointer flex-col items-center gap-2 text-center text-neutral-600 text-xs focus-within:outline"
							>
								<span className="grid size-14 place-items-center rounded-xl bg-white text-[25px] text-neutral-700">
									<Icon aria-hidden="true" />
								</span>
								{key === "camera" ? t("chatUI.camera") : inbox(key)}
								<input
									type="file"
									accept={accept}
									capture={key === "camera" ? "environment" : undefined}
									aria-label={key === "camera" ? t("chatUI.camera") : inbox(key)}
									className="absolute inset-0 size-full cursor-pointer opacity-0"
									onChange={({ currentTarget }) => {
										const file = currentTarget.files?.[0];
										currentTarget.value = "";
										if (!file) return;
										fail(false);
										selectAttachment(file);
										closePanels();
									}}
								/>
							</label>
						))}
						{typeof moreActions === "function" ? moreActions(closePanels) : moreActions}
					</div>
				)}
			</BottomPopup>
		</div>
	);
}
