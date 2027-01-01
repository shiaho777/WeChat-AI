import KeyboardOutlinedSVG from "@/assets/keyboard-outlined.svg?react";
import VoiceOutlinedSVG from "@/assets/voice-outlined.svg?react";
import useMode from "@/components/useMode";
import type { InboxTranslationKey } from "@/i18n";
import { hasMessageContent } from "@/wechatComponents/SlateText/utils";
import {
	type PointerEvent,
	type ReactNode,
	type Ref,
	useEffect,
	useImperativeHandle,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { Editor, Transforms } from "slate";
import { ReactEditor } from "slate-react";
import { twJoin } from "tailwind-merge";
import DictationOverlay from "./DictationOverlay";
import VoiceRecorder from "./VoiceRecorder";
import useDictation, { type DictationAction } from "./useDictation";

const holdDelay = 360;

type Press = { pointer: number; x: number; y: number; timer?: number; held: boolean };

function dictationAction(x: number, y: number): DictationAction {
	const target = document.elementFromPoint(x, y);
	if (!target?.closest("#screen")) return "cancel";
	const action = target.closest("[data-dictation-action]")?.getAttribute("data-dictation-action");
	return action === "cancel" || action === "edit" ? action : "send";
}

export default function DictationInput({
	hasDraft,
	showEmojiPanel,
	closePanels,
	editor: inputEditor,
	sending,
	sendVoice,
	sendDictatedText,
	renderInput,
	limit,
	editInput,
	keyboard,
	textMode,
}: {
	hasDraft: boolean;
	showEmojiPanel: boolean;
	closePanels: () => void;
	editor: ReactEditor;
	sending: boolean;
	sendVoice: (text: string, file: File) => Promise<boolean>;
	sendDictatedText: (text: string) => Promise<boolean>;
	renderInput: () => ReactNode;
	limit?: number;
	editInput?: Ref<() => void>;
	keyboard: Ref<() => void>;
	textMode?: boolean;
}) {
	const { t: translate, i18n } = useTranslation(undefined, { keyPrefix: "wechatPage.inbox" });
	const t: (key: InboxTranslationKey) => string = translate;
	const { isEdit } = useMode();
	const [raw, setRaw] = useState(true);
	const [voiceMode, setVoiceMode] = useState(false);
	const [typing, setTyping] = useState(false);
	const [action, setAction] = useState<DictationAction>("send");
	const press = useRef<Press>();
	const keyboardHold = useRef(false);
	const mounted = useRef(true);
	const editing = isEdit || showEmojiPanel || (!voiceMode && (textMode || typing || hasDraft));

	const editText = () => {
		closePanels();
		flushSync(() => {
			setVoiceMode(false);
			setTyping(true);
		});
		ReactEditor.focus(inputEditor);
	};

	useImperativeHandle(editInput, () => editText);
	useImperativeHandle(keyboard, () => editText);

	const appendDictation = (text: string) => {
		editText();
		const end = Editor.end(inputEditor, []);
		Transforms.select(inputEditor, end);
		if (hasMessageContent(inputEditor.children)) Editor.insertBreak(inputEditor);
		text.split("\n").forEach((line, index) => {
			if (index) Editor.insertBreak(inputEditor);
			Transforms.insertText(inputEditor, line);
		});
	};

	const dictation = useDictation(
		i18n.resolvedLanguage ?? "zh-CN",
		(text, intent) => {
			if (intent === "edit") appendDictation(text);
			else
				void sendDictatedText(text).then((sent) => {
					if (!sent && mounted.current) appendDictation(text);
				});
		},
		limit,
	);
	const { preview, cancel } = dictation;
	const isDictating = !!preview;

	const startDictation = () => {
		if (sending) return false;
		closePanels();
		setAction("send");
		return dictation.start();
	};

	useEffect(() => {
		const abort = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || (!isDictating && !press.current)) return;
			window.clearTimeout(press.current?.timer);
			press.current = undefined;
			keyboardHold.current = false;
			cancel();
		};
		const resetPress = () => {
			if (!document.hidden) return;
			window.clearTimeout(press.current?.timer);
			press.current = undefined;
			keyboardHold.current = false;
		};
		document.addEventListener("keydown", abort);
		document.addEventListener("visibilitychange", resetPress);
		return () => {
			document.removeEventListener("keydown", abort);
			document.removeEventListener("visibilitychange", resetPress);
		};
	}, [isDictating, cancel]);

	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			window.clearTimeout(press.current?.timer);
		};
	}, []);

	const beginPress = (event: PointerEvent<HTMLButtonElement>) => {
		if (event.button !== 0 || !event.isPrimary || press.current || preview) return;
		event.currentTarget.setPointerCapture(event.pointerId);
		const pending: Press = {
			pointer: event.pointerId,
			x: event.clientX,
			y: event.clientY,
			held: voiceMode,
		};
		press.current = pending;
		if (pending.held) startDictation();
		else {
			pending.timer = window.setTimeout(() => {
				pending.held = true;
				startDictation();
			}, holdDelay);
		}
	};

	const movePress = (event: PointerEvent<HTMLButtonElement>) => {
		const pending = press.current;
		if (pending?.pointer !== event.pointerId) return;
		if (pending.held) setAction(dictationAction(event.clientX, event.clientY));
		else if (Math.hypot(pending.x - event.clientX, pending.y - event.clientY) > 20) {
			window.clearTimeout(pending.timer);
			press.current = undefined;
		}
	};

	const releasePress = (event: PointerEvent<HTMLButtonElement>, canceled = false) => {
		const pending = press.current;
		if (pending?.pointer !== event.pointerId) return;
		press.current = undefined;
		window.clearTimeout(pending.timer);
		if (canceled) cancel();
		else if (pending.held) dictation.finish(dictationAction(event.clientX, event.clientY));
		else editText();
	};

	return (
		<>
			{!isEdit && (
				<button
					type="button"
					aria-label={t(voiceMode ? "dictationKeyboard" : "dictationVoice")}
					className="grid size-10 flex-none place-items-center rounded-md text-black hover:bg-black/5"
					onClick={() => {
						dictation.clearError();
						if (voiceMode) editText();
						else {
							ReactEditor.blur(inputEditor);
							closePanels();
							setVoiceMode(true);
						}
					}}
				>
					{voiceMode ? (
						<KeyboardOutlinedSVG className="size-7" fill="currentColor" aria-hidden="true" />
					) : (
						<VoiceOutlinedSVG className="size-7" fill="currentColor" aria-hidden="true" />
					)}
				</button>
			)}
			<div className="min-w-0 flex-1">
				{dictation.error && (
					<p role="alert" className="mb-1 break-words text-red-700 text-xs">
						{t(dictation.error)}
					</p>
				)}
				<div
					className={editing ? undefined : "hidden"}
					onFocusCapture={() => {
						setTyping(true);
						dictation.clearError();
					}}
					onBlurCapture={(event) => {
						if (!event.currentTarget.contains(event.relatedTarget)) setTyping(false);
					}}
				>
					{renderInput()}
				</div>
				{voiceMode && !editing && (
					<div className="wx-voice-modes mb-1 flex text-xs">
						{(["raw", "dictate"] as const).map((mode) => (
							<button
								key={mode}
								type="button"
								className="flex-1 rounded py-1 aria-pressed:bg-white aria-pressed:text-green-700"
								aria-pressed={raw === (mode === "raw")}
								onClick={() => setRaw(mode === "raw")}
							>
								{i18n.t(`chatTools.${mode}`)}
							</button>
						))}
					</div>
				)}
				<div hidden={editing || !voiceMode || !raw}>
					<VoiceRecorder
						visible={!editing && voiceMode && raw}
						send={sendVoice}
						sending={sending}
						limit={limit}
					/>
				</div>
				{!editing && (!voiceMode || !raw) && (
					<button
						type="button"
						className={twJoin(
							"min-h-10 w-full min-w-0 touch-none select-none rounded-md bg-white px-1.5 text-sm [-webkit-touch-callout:none] active:bg-wechatPressed",
							voiceMode ? "font-medium text-[#191919]" : "text-[#777]",
						)}
						onPointerDown={beginPress}
						onPointerMove={movePress}
						onPointerUp={(event) => releasePress(event)}
						onPointerCancel={(event) => releasePress(event, true)}
						onLostPointerCapture={(event) => releasePress(event, true)}
						onContextMenu={(event) => event.preventDefault()}
						onClick={(event) => {
							if (event.detail !== 0) return;
							if (voiceMode) startDictation();
							else editText();
						}}
						onKeyDown={(event) => {
							if (!voiceMode || (event.key !== " " && event.key !== "Enter")) return;
							event.preventDefault();
							if (!event.repeat && !preview) keyboardHold.current = startDictation();
						}}
						onKeyUp={(event) => {
							if (event.key !== " " && event.key !== "Enter") return;
							if (!keyboardHold.current) return;
							event.preventDefault();
							keyboardHold.current = false;
							dictation.finish("send");
						}}
						onBlur={() => {
							if (!keyboardHold.current) return;
							keyboardHold.current = false;
							cancel();
						}}
					>
						{t(voiceMode ? "dictationHold" : "dictationHint")}
					</button>
				)}
			</div>
			{preview && (
				<DictationOverlay preview={preview} action={action} onFinish={dictation.finish} />
			)}
		</>
	);
}
