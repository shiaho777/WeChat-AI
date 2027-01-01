import assistantAvatar from "@/assets/file-transfer.png";
import type { AssetReference, ThreadRef } from "@/db/appDatabase";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import { MYSELF_ID } from "@/faker/wechat/user";
import { AppLink as Link } from "@/router/navigation";
import { groupChatPath, groupMessagePath, groupPath } from "@/router/paths";
import {
	historyCategories,
	matchesChatHistory,
	parseHistoryCategory,
} from "@/services/chatHistory";
import { messageSticker } from "@/services/chatStickers";
import { favoriteKind } from "@/services/favorites";
import { mediaAttachment } from "@/services/media";
import { factLabel, groupOriginal } from "@/services/messageFacts";
import { normalizeSearch } from "@/services/search";
import { EConversationType, readDirectMatches } from "@/stateV2/conversation";
import { activeAccount } from "@/stateV2/identity";
import type { FavoriteAttachment } from "@/stateV2/myLibrary";
import { myProfileAtom, profileAtom } from "@/stateV2/profile";
import ChatSticker from "@/wechatComponents/Chat/ChatSticker";
import FavoriteMessageButton from "@/wechatComponents/Chat/FavoriteMessageButton";
import MessageAttachment from "@/wechatComponents/Chat/MessageAttachment";
import SearchField from "@/wechatComponents/Page/SearchField";
import type { Sticker } from "@/wechatComponents/SlateText/stickerCatalog";
import { getSlateOriginal } from "@/wechatComponents/SlateText/utils";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { CloseCircleOutlined } from "@ant-design/icons";
import { DatePicker } from "antd";
import dayjs from "dayjs";
import { useAtomValue } from "jotai";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useLocation, useParams, useSearchParams } from "react-router-dom";
import GroupMessageText from "../group/GroupMessageText";
import { type GroupEvent, readGroupEvents, readGroupRoom } from "../group/groupState";
import { NotebookItemText, NotebookText } from "../index/NotebookMessageContent";
import {
	conversationMessagePath,
	conversationPath,
	notebookMessagePath,
	notebookPath,
} from "../index/chatPreferences";
import {
	notebookMessageSummary,
	readNotebookMessages,
	useNotebookMessageContext,
} from "../index/notebookMessages";
import type { NotebookItem } from "../index/notebookStore";
import SettingsHeader from "../my/settings/SettingsHeader";
import { conversationHistoryContent } from "./conversationHistoryItems";

const pageSize = 40;

type HistoryItem = {
	key: string;
	senderId?: string;
	senderName?: string;
	at: number;
	text: string;
	href: string;
	asset?: FavoriteAttachment;
	reference?: AssetReference;
	note?: NotebookItem;
	event?: GroupEvent;
	noteAsset?: FavoriteAttachment;
	contactId?: string;
	sticker?: Sticker;
};

export default function ConversationHistory({ kind = "direct" }: { kind?: ThreadRef["kind"] }) {
	const { id } = useParams();
	const direct = kind === "direct";
	const notebook = kind === "notebook";
	const contact = useAtomValue(profileAtom(direct ? id ?? "" : ""));
	const { t: library } = useTranslation(undefined, { keyPrefix: "wechatPage.my.favoritePage" });
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "wechatPage.inbox" });
	const [params, setParams] = useSearchParams();
	const location = useLocation();
	const context = useNotebookMessageContext();
	const profile = useAtomValue(myProfileAtom);
	const [limit, setLimit] = useState(pageSize);
	const results = useRef<HTMLDivElement>(null);
	const keyword = params.get("q") ?? "";
	const normalized = normalizeSearch(keyword);
	const categories = notebook
		? historyCategories
		: historyCategories.filter((entry) => entry !== "memory" && entry !== "runs");
	const chosen = parseHistoryCategory(params.get("category"));
	const category = categories.includes(chosen) ? chosen : "allMessages";
	const date = params.get("date");
	const value = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? dayjs(date) : null;
	const day = value?.isValid() && value.format("YYYY-MM-DD") === date ? value : null;
	const from = day?.startOf("day").valueOf();
	const to = day?.endOf("day").valueOf();
	const query = useCallback(async (): Promise<HistoryItem[] | null> => {
		if (direct) {
			if (!id) return [];
			const messages = await readDirectMatches(
				id,
				(item) => {
					const { text, asset, sticker } = conversationHistoryContent(item);
					const attachment = asset
						? { name: "name" in asset ? asset.name ?? "" : "", type: asset.mime ?? "" }
						: undefined;
					return matchesChatHistory(
						{
							text: text || library(`messages.${item.type}`),
							attachment,
							at: item.sendTimestamp,
							voice: item.type === EConversationType.voice,
							sticker: !!sticker,
						},
						{ keyword: normalized, category, from, to },
					);
				},
				limit + 1,
			);
			return messages.map((item) => {
				const { text, asset, sticker } = conversationHistoryContent(item);
				const original =
					item.type === EConversationType.text ? getSlateOriginal(item.textContent).text : text;
				return {
					key: item.id,
					contactId: id,
					senderId: item.role === "mine" ? MYSELF_ID : id,
					senderName: item.role === "mine" ? undefined : contact?.remark || contact?.nickname,
					at: item.sendTimestamp || 0,
					text: original || sticker?.label || (!asset ? library(`messages.${item.type}`) : ""),
					asset,
					sticker,
					href: conversationMessagePath(id, item.id),
				};
			});
		}
		if (notebook) {
			const messages = await readNotebookMessages(
				{ limit: limit + 1, category, keyword, from, to },
				context,
			);
			return messages.map((message) => ({
				key: message.key,
				senderId: message.kind === "item" ? message.item.senderId ?? MYSELF_ID : undefined,
				at: message.at,
				text: message.kind === "item" ? "" : notebookMessageSummary(message),
				note: message.kind === "item" ? message.item : undefined,
				noteAsset:
					message.kind === "item" && message.item.asset
						? mediaAttachment(message.item.asset)
						: undefined,
				href: notebookMessagePath(message.key, message.at),
				senderName:
					message.kind === "manual"
						? t("memory")
						: message.kind !== "item"
							? message.room
							: message.item.senderId && context.contactName(message.item.senderId),
			}));
		}
		const group = id && (await readGroupRoom(id));
		if (!group || !id) return null;
		const events = await readGroupEvents(id, (group.joinedAfter?.[activeAccount] ?? 0) + 1)
			.reverse()
			.filter((event) => {
				const sticker = messageSticker(event.textContent);
				return matchesChatHistory(
					{
						text: [
							(event.card || event.speech) && factLabel(groupOriginal(event).fact),
							event.text || sticker?.label,
						]
							.filter(Boolean)
							.join(" · "),
						attachment: event.attachment,
						voice: !!event.speech,
						at: event.at,
						sender: event.actorName,
						sticker: !!sticker,
					},
					{ keyword: normalized, category, from, to },
				);
			})
			.limit(limit + 1)
			.toArray();
		return events.map((event) => ({
			key: event.id,
			senderId: event.actorId,
			senderName: event.actorName,
			at: event.at,
			text: [
				(event.card || event.speech) && factLabel(groupOriginal(event).fact),
				event.text || messageSticker(event.textContent)?.label,
			]
				.filter(Boolean)
				.join(" · "),
			event,
			reference: event.attachment,
			href: groupMessagePath(id, event.seq),
		}));
	}, [
		limit,
		category,
		keyword,
		from,
		to,
		context,
		notebook,
		direct,
		id,
		normalized,
		t,
		contact,
		library,
	]);
	const result = useLiveQueryResult(query);
	const cached = useRef<{ filter: string; items: HistoryItem[] }>();
	const filter = `${kind}:${id ?? ""}:${params}`;
	useEffect(() => {
		if (result?.value) cached.current = { filter, items: result.value };
	}, [filter, result?.value]);
	const items =
		result?.value ?? (cached.current?.filter === filter ? cached.current?.items : undefined);
	const format = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
		dateStyle: "medium",
		timeStyle: "short",
	});

	const update = (key: string, value?: string) => {
		const next = new URLSearchParams(params);
		if (value) next.set(key, value);
		else next.delete(key);
		setLimit(pageSize);
		if (results.current) results.current.scrollTop = 0;
		setParams(next, { replace: true, state: location.state });
	};

	if (direct && (!id || !contact)) return <Navigate to="/wechat" replace />;
	if (kind === "group" && result?.value === null) return <Navigate to={groupPath} replace />;
	const chatPath = notebook
		? notebookPath
		: direct
			? conversationPath(id ?? "")
			: groupChatPath(id ?? "");
	const chatSearch = location.state?.chatSearch;
	const back =
		typeof chatSearch === "string" && chatSearch.startsWith("?") ? chatPath + chatSearch : chatPath;
	return (
		<section className="flex h-full min-h-0 flex-col bg-[#f4f4f4] text-[#202020]">
			<SettingsHeader title={t("chatHistory")} back={back} />
			<div className="shrink-0 space-y-2 border-black/5 border-b bg-white px-3 pt-3 pb-2">
				<SearchField
					label={t("historySearch")}
					value={keyword}
					maxLength={120}
					onChange={(value) => update("q", value)}
					trailing={
						keyword && (
							<button
								type="button"
								className="grid size-8 place-items-center text-neutral-500"
								aria-label={t("clearNotebookSearch")}
								onClick={() => update("q")}
							>
								<CloseCircleOutlined aria-hidden="true" />
							</button>
						)
					}
				/>
				<nav aria-label={t("historyCategories")} className="flex flex-wrap items-center gap-1">
					{categories.map((entry) => (
						<button
							key={entry}
							type="button"
							aria-pressed={entry === category}
							className={`min-h-8 shrink-0 whitespace-nowrap rounded-full px-2.5 text-sm ${entry === category ? "bg-[#dfe8f0] font-medium text-[#314f6d]" : "text-neutral-600 hover:bg-[#f1f1f1]"}`}
							onClick={() => update("category", entry === "allMessages" ? undefined : entry)}
						>
							{t(entry)}
						</button>
					))}
					<DatePicker
						size="small"
						value={day}
						placement="bottomRight"
						placeholder={t("historyDate")}
						aria-label={t("historyDate")}
						format="YYYY-MM-DD"
						inputReadOnly
						getPopupContainer={(trigger) =>
							trigger.closest<HTMLElement>("#screen") ?? document.body
						}
						popupClassName="[&_.ant-picker-content]:w-full [&_.ant-picker-panel>div]:w-[min(285px,calc(100vw_-_24px))]"
						onChange={(selected) => update("date", selected?.format("YYYY-MM-DD"))}
						className={day ? "ml-auto w-28 shrink-0" : "ml-auto w-[4.5rem] shrink-0"}
					/>
				</nav>
			</div>
			<div ref={results} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
				{result?.failed && (
					<p role="alert" className="p-6 text-center text-neutral-600 text-sm">
						{t("loadError")}
					</p>
				)}
				{items?.length === 0 && (
					<p className="p-8 text-center text-neutral-600 text-sm">{t("noHistoryResults")}</p>
				)}
				<ul className="divide-y divide-black/5 bg-white">
					{items?.slice(0, limit).map((message) => {
						const { note, senderId } = message;
						const stored = message.reference ? mediaAttachment(message.reference) : message.asset;
						const attachment = stored ?? message.noteAsset;
						const author =
							message.senderName ||
							(senderId === MYSELF_ID ? profile?.nickname || t("selfSender") : t("notebook"));
						const text = note?.content
							? getSlateOriginal(note.content).text
							: note?.text ?? message.text;
						const id = direct
							? `chat:${message.contactId}:${message.key}`
							: `source:${message.href}`;
						return (
							<li key={message.key} className="flex items-start gap-3 px-3 py-3">
								{senderId ? (
									<UserAvatar id={senderId} className="size-9 shrink-0" />
								) : (
									<img src={assistantAvatar} alt="" className="size-9 shrink-0 rounded" />
								)}
								<div className="min-w-0 flex-1">
									<div className="flex flex-wrap items-baseline justify-between gap-x-3 text-neutral-600 text-xs">
										<span>
											{message.senderName ||
												(senderId === MYSELF_ID
													? profile?.nickname || t("selfSender")
													: t("notebook"))}
										</span>
										{!!message.at && (
											<time dateTime={new Date(message.at).toISOString()}>
												{format.format(message.at)}
											</time>
										)}
									</div>
									{(note
										? note.text || note.content
										: message.text || message.event?.textContent) && (
										<div className="mt-1 line-clamp-3 text-sm">
											{note ? (
												<NotebookItemText item={note} />
											) : message.sticker ? (
												<ChatSticker sticker={message.sticker} small />
											) : message.event?.textContent ? (
												<GroupMessageText event={message.event} />
											) : (
												<NotebookText text={message.text} />
											)}
										</div>
									)}
									{note?.file && (
										<div className="mt-2">
											<MessageAttachment file={note.file} compact />
										</div>
									)}
									{(message.asset || message.reference) && (
										<div className="mt-2 max-w-48">
											<MessageAttachment
												asset={message.asset}
												reference={message.reference}
												compact
											/>
										</div>
									)}
									<Link
										to={message.href}
										className="mt-1 inline-flex min-h-8 items-center text-[#435d80] text-xs"
									>
										{t("locateNotebook")}
									</Link>
								</div>

								<FavoriteMessageButton
									item={{
										id,
										title: attachment?.name || author,
										detail: text,
										source: author,
										reference: message.href,
										kind: favoriteKind(attachment),
										attachment,
									}}
								/>
							</li>
						);
					})}
				</ul>
				{items && items.length > limit && (
					<button
						type="button"
						disabled={!direct && !result?.value}
						onClick={() => setLimit((count) => count + pageSize)}
						className="mx-auto block min-h-11 text-[#435d80] text-sm"
					>
						{t("earlierMessages")}
					</button>
				)}
			</div>
		</section>
	);
}
