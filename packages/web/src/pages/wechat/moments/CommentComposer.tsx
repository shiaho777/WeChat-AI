import { randomFeedCommentId } from "@/faker/wechat/moments";
import { MYSELF_ID } from "@/faker/wechat/user";
import { postMomentComment } from "@/services/moments";
import type { IFeedComment } from "@/stateV2/moments";
import { profileAtom } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import { CloseOutlined, SmileOutlined } from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { focusComment } from "./commentFocus";

type Props = {
	id: string;
	parent?: IFeedComment;
	autoFocus?: boolean;
	onClose?: () => void;
	onSent?: (id: string) => void;
};

const CommentComposer = ({ id, parent, autoFocus, onClose, onSent }: Props) => {
	const [drafts, setDrafts] = useState<Record<string, string>>({});
	const key = parent ? `reply:${parent.id}` : "post";
	const text = drafts[key] ?? "";
	const setText = (value: string) => setDrafts((current) => ({ ...current, [key]: value }));
	const [emoji, showEmoji] = useState(false);
	const [saving, setSaving] = useState(false);
	const [failed, setFailed] = useState(false);
	const { t } = useTranslation();
	const sender = useAtomValue(profileAtom(parent?.fromUserId ?? ""));
	const label = parent
		? t("circle.replyTo", { name: sender?.remark || sender?.nickname || parent.fromUserId })
		: t("wechatPage.moments.writeComment");
	const draft = text.trim();
	const inputRef = useRef<HTMLTextAreaElement>(null);
	useLayoutEffect(() => {
		const input = inputRef.current;
		if (!input) return;
		input.style.height = "auto";
		input.style.height = `${input.scrollHeight}px`;
	}, [text]);
	useEffect(() => {
		setFailed(false);
		showEmoji(false);
	}, [key]);
	useEffect(() => {
		if (autoFocus || parent) inputRef.current?.focus();
	}, [autoFocus, parent?.id]);

	const submit = async () => {
		if (!draft || saving) return;
		setSaving(true);
		setFailed(false);
		const comment: IFeedComment = {
			id: randomFeedCommentId(),
			fromUserId: MYSELF_ID,
			replyUserId: parent?.fromUserId,
			replyCommentId: parent?.id,
			sendTimestamp: worldNow(),
			text: [{ type: "paragraph", children: [{ text }] }],
		};
		try {
			if (!(await postMomentComment(id, comment))) return setFailed(true);
			setText("");
			showEmoji(false);
			onSent?.(comment.id);
			onClose?.();
		} catch {
			setFailed(true);
		} finally {
			setSaving(false);
		}
	};

	const insert = (symbol: string) => {
		const input = inputRef.current!;
		const start = input.selectionStart;
		setText(text.slice(0, start) + symbol + text.slice(input.selectionEnd));
		requestAnimationFrame(() =>
			input.setSelectionRange(start + symbol.length, start + symbol.length),
		);
	};
	return (
		<form
			className="wx-comment-form"
			onSubmit={(e) => {
				e.preventDefault();
				void submit();
			}}
		>
			{parent && (
				<div className="wx-quoted-comment">
					<button
						type="button"
						className="min-w-0 flex-1 truncate text-left"
						aria-label={t("detailUI.source")}
						onClick={() => focusComment(parent.id)}
					>
						<strong className="mr-2 font-medium">{label}</strong>
						{getSlateText(parent.text)}
					</button>
					{onClose && (
						<button
							type="button"
							disabled={saving}
							className="size-9"
							aria-label={t("wechatPage.moments.cancelDraft")}
							onClick={onClose}
						>
							<CloseOutlined />
						</button>
					)}
				</div>
			)}
			<div className="wx-comment-line">
				<textarea
					ref={inputRef}
					rows={1}
					id={`moment-draft-${id}`}
					aria-label={label}
					placeholder={label}
					value={text}
					disabled={saving}
					onChange={(e) => setText(e.target.value)}
					onKeyDown={(e) => {
						if (e.nativeEvent.isComposing || e.keyCode === 229) return;
						if (e.key === "Enter" && !e.shiftKey) {
							e.preventDefault();
							void submit();
						}
						if (e.key === "Escape") {
							e.stopPropagation();
							if (emoji) showEmoji(false);
							else onClose?.();
						}
					}}
				/>
				<button
					type="button"
					disabled={saving}
					className="size-9 shrink-0 text-[23px]"
					aria-label={t("detailUI.emoji")}
					aria-expanded={emoji}
					onClick={() => showEmoji(!emoji)}
				>
					<SmileOutlined aria-hidden="true" />
				</button>
				{!parent && onClose && (
					<button
						type="button"
						disabled={saving}
						className="text-neutral-500 text-sm"
						onClick={onClose}
					>
						{t("wechatPage.moments.cancelDraft")}
					</button>
				)}
				<button type="submit" disabled={!draft || saving}>
					{t("wechatPage.moments.sendComment")}
				</button>
			</div>
			{emoji && (
				<div className="wx-comment-emoji">
					{[
						"😊",
						"😂",
						"🥹",
						"😳",
						"😌",
						"🤔",
						"😅",
						"😴",
						"😭",
						"🥺",
						"🤍",
						"❤️",
						"👍",
						"👏",
						"🌙",
						"✨",
					].map((symbol) => (
						<button key={symbol} type="button" disabled={saving} onClick={() => insert(symbol)}>
							{symbol}
						</button>
					))}
				</div>
			)}
			{failed && (
				<p role="alert" className="text-red-700 text-xs">
					{t("wechatPage.moments.publishError")}
				</p>
			)}
		</form>
	);
};

export default CommentComposer;
