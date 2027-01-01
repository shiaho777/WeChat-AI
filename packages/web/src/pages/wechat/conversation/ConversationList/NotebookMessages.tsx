import useMessageActions from "@/wechatComponents/Chat/useMessageActions";
import { markNotebookRead } from "@/stateV2/notebookUnread";
import assistantAvatar from "@/assets/file-transfer.png";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import { MYSELF_ID } from "@/faker/wechat/user";
import { useAppSearchParams } from "@/router/navigation";
import { messageSticker } from "@/services/chatStickers";
import { EarlierMessagesButton } from "@/wechatComponents/Chat";
import HistoryPosition from "@/wechatComponents/Chat/HistoryPosition";
import { DeleteOutlined } from "@ant-design/icons";
import { Popconfirm } from "antd";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { twJoin } from "tailwind-merge";
import NotebookMessageContent from "../../index/NotebookMessageContent";
import { notebookConversationId } from "../../index/chatPreferences";
import {
	type NotebookMessage,
	readNotebookMessages,
	useNotebookMessageContext,
} from "../../index/notebookMessages";
import { removeNotebookItem } from "../../index/notebookStore";
import { useConversationAPI } from "../context";
import CommonBlock, { textBubbleClass } from "./ConversationItem/CommonBlock";
import ConversationViewport from "./ConversationViewport";

const pageSize = 40;

export default function NotebookMessages() {
	const [params, setParams] = useAppSearchParams();
	const target = params.get("message") || undefined;
	const at = params.has("at") ? Number(params.get("at")) : undefined;
	const cutoff = target && at !== undefined && Number.isSafeInteger(at) && at >= 0 ? at : undefined;
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "wechatPage.inbox" });
	const { t: base } = useTranslation();
	const context = useNotebookMessageContext();
	const [page, setPage] = useState({ target, limit: pageSize });
	const limit = page.target === target ? page.limit : pageSize;
	const [deleteFailed, setDeleteFailed] = useState(false);
	const { listRef: timeline } = useConversationAPI();
	const list = useRef<HTMLOListElement>(null);
	const atBottom = useRef(true);
	const preserveScroll = useRef<number>();
	const lastJump = useRef<string>();
	const cached = useRef<{
		target?: string;
		value: { messages: NotebookMessage[]; more: boolean };
	}>();
	const query = useCallback(async () => {
		const recent = await readNotebookMessages({ limit: limit + 1, to: cutoff }, context);
		const messages = recent.slice(0, limit);
		if (target && !messages.some(({ key }) => key === target)) {
			const [focused] = await readNotebookMessages(
				{ limit: 1, key: target, from: cutoff, to: cutoff },
				context,
			);
			if (focused) messages.push(focused);
		}
		return { messages: messages.reverse(), more: recent.length > limit };
	}, [limit, cutoff, context, target]);
	const result = useLiveQueryResult(query);
	const data =
		result?.value ?? (cached.current?.target === target ? cached.current?.value : undefined);

	const latest = result?.value?.messages.at(-1)?.at;
	const readVisible = useCallback(() => {
		if (
			!target &&
			latest !== undefined &&
			document.visibilityState === "visible" &&
			atBottom.current
		)
			void markNotebookRead(latest).catch(() => setDeleteFailed(true));
	}, [latest, target]);
	useEffect(() => {
		readVisible();
		document.addEventListener("visibilitychange", readVisible);
		return () => document.removeEventListener("visibilitychange", readVisible);
	}, [readVisible]);

	useLayoutEffect(() => {
		const element = timeline.current;
		if (!element || !result?.value) return;
		cached.current = { target, value: result.value };
		if (preserveScroll.current !== undefined) {
			element.scrollTop = preserveScroll.current;
			preserveScroll.current = undefined;
		} else if (target) {
			if (lastJump.current === target) return;
			const row = document.getElementById(`notebook-${target}`);
			if (row && element.contains(row)) {
				row.scrollIntoView({ block: "center" });
				lastJump.current = target;
			}
		} else if (atBottom.current) {
			element.scrollTop = 0;
		}
		if (!target) lastJump.current = undefined;
	}, [result?.value, target, timeline]);

	useEffect(() => {
		const element = timeline.current;
		const content = list.current;
		if (!element || !content || target) return;
		const observer = new ResizeObserver(() => {
			if (atBottom.current && preserveScroll.current === undefined) element.scrollTop = 0;
		});
		observer.observe(content);
		observer.observe(element);
		return () => observer.disconnect();
	}, [target, timeline]);

	const showLatest = () => {
		atBottom.current = true;
		preserveScroll.current = undefined;
		setPage({ target: undefined, limit: pageSize });
		setParams({}, { replace: true });
	};

	const actions = useMessageActions(
		"notebook",
		notebookConversationId,
		data?.messages.flatMap((m) => (m.kind === "item" ? [m.item] : [])) ?? [],
	);
	const time = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
		month: "short",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	});
	return (
		<>
			{actions.controls}
			{target && (
				<HistoryPosition
					missing={!!result?.value && !result.value.messages.some(({ key }) => key === target)}
					onReturn={showLatest}
				/>
			)}
			<ConversationViewport
				onScroll={(element) => {
					const wasAtBottom = atBottom.current;
					atBottom.current = Math.abs(element.scrollTop) < 40;
					if (!wasAtBottom && atBottom.current) readVisible();
				}}
			>
				<div className="mb-auto space-y-4">
					{result?.failed && (
						<p role="alert" className="py-3 text-center text-sm">
							{t("loadError")}
						</p>
					)}
					{result?.value?.messages.length === 0 && (
						<p className="mt-4 text-center text-neutral-600 text-sm">{t("emptyItems")}</p>
					)}
					{data?.more && (
						<EarlierMessagesButton
							disabled={!result?.value}
							onClick={() => {
								const element = timeline.current;
								if (element) preserveScroll.current = element.scrollTop;
								setPage({ target, limit: limit + pageSize });
							}}
						>
							{t("earlierMessages")}
						</EarlierMessagesButton>
					)}
					<ol ref={list} aria-label={t("allMessages")} className="space-y-4">
						{data?.messages.map((message, index, all) => {
							const sender =
								message.kind === "item"
									? message.item.senderId ?? MYSELF_ID
									: notebookConversationId;
							const mine = sender === MYSELF_ID;
							const previous = all[index - 1];
							const showTime =
								!!message.at && (!previous?.at || message.at - previous.at >= 5 * 60_000);
							return (
								<li
									key={message.key}
									{...(message.kind === "item" && actions.bind(message.item))}
									id={`notebook-${message.key}`}
									className={`group flex flex-col space-y-4 ${mine ? "mine" : "friend"}`}
								>
									{message.kind === "item" && actions.check(message.item)}
									<CommonBlock
										senderId={sender}
										avatar={
											message.kind === "item" ? undefined : (
												<img src={assistantAvatar} alt="" className="size-10 shrink-0 rounded" />
											)
										}
										upperText={showTime ? time.format(message.at) : undefined}
										innerBlockClassName={twJoin(
											message.kind === "item" &&
												!message.item.file &&
												messageSticker(message.item.content)
												? "!p-0"
												: textBubbleClass,
											message.key === target && "ring-2 ring-wechatBrand",
										)}
										extraElement={
											message.kind === "item" && (
												<Popconfirm
													title={t("deleteQuestion")}
													okText={base("base.delete")}
													cancelText={base("wechatPage.character.cancel")}
													onConfirm={async () => {
														setDeleteFailed(false);
														await removeNotebookItem(message.item.id).catch(() =>
															setDeleteFailed(true),
														);
													}}
												>
													<button
														type="button"
														className="grid size-8 shrink-0 place-items-center rounded text-neutral-500 hover:bg-black/5"
														aria-label={base("base.delete")}
													>
														<DeleteOutlined />
													</button>
												</Popconfirm>
											)
										}
									>
										<NotebookMessageContent message={message} />
									</CommonBlock>
								</li>
							);
						})}
					</ol>
				</div>
			</ConversationViewport>
			{deleteFailed && (
				<p role="alert" className="px-3 py-2 text-red-700 text-sm">
					{t("saveError")}
				</p>
			)}
		</>
	);
}
