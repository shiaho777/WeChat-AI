import MoreFilledSVG from "@/assets/more-filled.svg?react";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import { MYSELF_ID } from "@/faker/wechat/user";
import { AppLink as Link, useAppSearchParams } from "@/router/navigation";
import { groupCardPath, groupChatPath, groupHistoryPath } from "@/router/paths";
import { sendChatMessage } from "@/services/chat";
import { chatFileLimit } from "@/services/chatAttachments";
import { messageSticker } from "@/services/chatStickers";
import { groupDraftAtom, rememberRecentEmojis } from "@/stateV2/conversation";
import { allProfilesAtom, myProfileAtom } from "@/stateV2/profile";
import { EarlierMessagesButton } from "@/wechatComponents/Chat";
import CharacterSpeech from "@/wechatComponents/Chat/CharacterSpeech";
import { ContactCardBody, GiftCardBody } from "@/wechatComponents/Chat/ChatCardBody";
import ChatComposer from "@/wechatComponents/Chat/ChatComposer";
import ChatHistoryLink from "@/wechatComponents/Chat/ChatHistoryLink";
import ChatTextEditor from "@/wechatComponents/Chat/ChatTextEditor";
import HistoryPosition from "@/wechatComponents/Chat/HistoryPosition";
import MessageAttachment from "@/wechatComponents/Chat/MessageAttachment";
import useMessageActions from "@/wechatComponents/Chat/useMessageActions";
import {
	clearSlateMessage,
	getSlateOriginal,
	insertSlateEmoji,
	withInlines,
} from "@/wechatComponents/SlateText/utils";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { CalendarOutlined, CloseOutlined, RollbackOutlined } from "@ant-design/icons";
import { useCreation } from "ahooks";
import { useAtom, useAtomValue } from "jotai";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate as InviteRedirect } from "react-router-dom";
import { useParams } from "react-router-dom";
import { type Descendant, Editor, createEditor } from "slate";
import { withHistory } from "slate-history";
import { Slate, withReact } from "slate-react";
import { twJoin } from "tailwind-merge";
import CardActions from "../conversation/ConversationFooter/CardActions";
import SettingsHeader from "../my/settings/SettingsHeader";
import GroupAvatarButton from "./GroupAvatarButton";
import GroupMessageText from "./GroupMessageText";
import {
	type GroupEvent,
	type GroupRoom,
	groupMessageLimit,
	groupMessagePath,
	groupPath,
	markGroupRead,
	readGroupEvents,
	readGroupEventsAt,
	readGroupMemories,
	readGroupRoom,
} from "./groupState";
import { hiddenGroupNames } from "./hiddenNames";
import useGroupToday from "./useGroupToday";

const pageSize = 50;

function Conversation({ room }: { room: GroupRoom }) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "wechatPage.group" });
	const profiles = useAtomValue(allProfilesAtom);
	const myProfile = useAtomValue(myProfileAtom);
	const { t: inbox } = useTranslation(undefined, { keyPrefix: "wechatPage.inbox" });
	const [params, setParams] = useAppSearchParams();
	const requested = Number(params.get("message"));
	const focusedSeq =
		Number.isSafeInteger(requested) && requested > 0 && requested <= room.head
			? requested
			: undefined;
	const [limit, setLimit] = useState(pageSize);
	const [savedDraft, saveDraft] = useAtom(groupDraftAtom(room.id));
	const [draft, setDraft] = useState(savedDraft);
	const [quote, setQuote] = useState<GroupEvent>();
	const [error, setError] = useState<"save" | "size">();
	const [attachment, setAttachment] = useState<File>();
	const [sending, setSending] = useState(false);
	const sendingRef = useRef(false);
	const editInput = useRef<() => void>(null);
	const timeline = useRef<HTMLDivElement>(null);
	const messageList = useRef<HTMLOListElement>(null);
	const composer = useCreation(() => withInlines(withHistory(withReact(createEditor()))), []);
	const atBottom = useRef(true);
	const [away, setAway] = useState(false);
	const namesVisible = !useAtomValue(hiddenGroupNames).includes(room.id);
	const mention = (value: string) => {
		editInput.current?.();
		Editor.insertText(composer, `@${value} `);
	};
	const preserveHeight = useRef(0);
	const lastJump = useRef<number>();
	const original = getSlateOriginal(draft);
	const hasDraft = !!original.text.trim() || !!original.emoji?.length;
	const overLimit = original.text.length + (original.emoji?.length ?? 0) > groupMessageLimit;
	const canSend = !sending && (hasDraft || !!attachment) && !overLimit;
	const joined = room.joinedAfter?.[MYSELF_ID] ?? 0;
	const query = useCallback(async () => {
		const messages = focusedSeq
			? await readGroupEvents(
					room.id,
					Math.max(joined + 1, focusedSeq - 20),
					Math.max(joined + 1, focusedSeq + 25),
				).toArray()
			: (
					await readGroupEvents(room.id, joined + 1)
						.reverse()
						.limit(limit)
						.toArray()
				).reverse();
		const shown = new Map(messages.map((event) => [event.seq, event]));
		const references = [
			...new Set(
				messages.flatMap(({ replyTo }) => (replyTo && !shown.has(replyTo) ? [replyTo] : [])),
			),
		];
		for (const event of references.length ? await readGroupEventsAt(room.id, references) : []) {
			if (event && event.seq > joined) shown.set(event.seq, event);
		}
		return { messages, shown };
	}, [room.id, focusedSeq, limit, joined]);
	const events = useLiveQueryResult(query);
	const memoryQuery = useCallback(() => readGroupMemories(room.id), [room.id]);
	const memories = useLiveQueryResult(memoryQuery);
	const today = useGroupToday();
	const next = (memories?.value ?? [])
		.filter(
			(memory) => memory.status === "active" && memory.scheduledFor && memory.scheduledFor >= today,
		)
		.sort((a, b) => (a.scheduledFor ?? "").localeCompare(b.scheduledFor ?? ""))[0];
	const visibleHead = events?.value?.messages.at(-1)?.seq;
	useEffect(() => {
		if (away || focusedSeq || visibleHead === undefined || !room.unread) return;
		const mark = () => {
			if (atBottom.current && document.visibilityState === "visible")
				void markGroupRead(room.id, visibleHead).catch(() => {});
		};
		mark();
		document.addEventListener("visibilitychange", mark);
		return () => document.removeEventListener("visibilitychange", mark);
	}, [room.id, room.unread, visibleHead, focusedSeq, away]);
	const time = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
		month: "short",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	});
	useLayoutEffect(() => {
		const element = timeline.current;
		if (!element || !events?.value) return;
		if (focusedSeq) {
			if (lastJump.current === focusedSeq) return;
			const target = element.querySelector(`#group-message-${focusedSeq}`);
			if (target) {
				target.scrollIntoView({ block: "center" });
				lastJump.current = focusedSeq;
			}
		} else if (preserveHeight.current) {
			element.scrollTop += element.scrollHeight - preserveHeight.current;
			preserveHeight.current = 0;
		} else if (atBottom.current) {
			element.scrollTop = element.scrollHeight;
		}
		if (!focusedSeq) lastJump.current = undefined;
	}, [events?.value, focusedSeq]);
	useEffect(() => {
		const viewport = timeline.current;
		const list = messageList.current;
		if (focusedSeq || !viewport || !list) return;
		const observer = new ResizeObserver(() => {
			if (atBottom.current && !preserveHeight.current) viewport.scrollTop = viewport.scrollHeight;
		});
		observer.observe(viewport);
		observer.observe(list);
		return () => observer.disconnect();
	}, [focusedSeq]);
	const returnToLatest = () => {
		atBottom.current = true;
		setAway(false);
		preserveHeight.current = 0;
		setParams({}, { replace: true });
	};
	const actions = useMessageActions<GroupEvent>(
		"group",
		room.id,
		events?.value?.messages ?? [],
		(event) => {
			setQuote(event);
			editInput.current?.();
		},
	);
	const selectAttachment = (file?: File) => {
		if (file && file.size > chatFileLimit) {
			setError("size");
			return;
		}
		setAttachment(file);
		setError(undefined);
	};

	const publish = async (content: Descendant[], file?: File) => {
		if (sendingRef.current) return false;
		sendingRef.current = true;
		setSending(true);
		setError(undefined);
		try {
			atBottom.current = true;
			setAway(false);
			const sent = await sendChatMessage(
				{ kind: "group", id: room.id },
				{
					content,
					file,
					sender: myProfile?.nickname || t("me"),
					replyTo: quote?.seq,
					emojiPreview: "",
				},
			);
			if (!sent) {
				setError("save");
				return false;
			}
			setQuote((current) => (current?.id === quote?.id ? undefined : current));
			if (focusedSeq) returnToLatest();
			return true;
		} catch {
			setError("save");
			return false;
		} finally {
			sendingRef.current = false;
			setSending(false);
		}
	};

	const send = () => {
		if (!canSend) return;
		const value = composer.children;
		const { emoji } = getSlateOriginal(value);
		void publish(value, attachment).then((saved) => {
			if (!saved) return;
			if (composer.children === value) clearSlateMessage(composer);
			if (attachment) setAttachment((current) => (current === attachment ? undefined : current));
			rememberRecentEmojis((emoji ?? []).map(({ symbol }) => symbol));
		});
	};

	return (
		<>
			<SettingsHeader
				title={`${room.name} (${room.memberIds.length + 1})`}
				back={groupPath}
				right={
					<div className="wx-chat-actions wx-glass flex justify-end rounded-full px-1">
						<ChatHistoryLink to={groupHistoryPath(room.id)} />
						<Link
							to={`${groupChatPath(room.id)}/settings`}
							aria-label={t("details")}
							title={t("details")}
							className="grid h-10 w-8 place-items-center rounded-md"
						>
							<MoreFilledSVG fill="currentColor" className="size-5" aria-hidden="true" />
						</Link>
					</div>
				}
			/>
			<Link
				to={`${groupPath}/${room.id}/agenda`}
				className="wx-group-agenda flex min-h-10 shrink-0 items-center gap-2 px-3 text-sm"
			>
				<CalendarOutlined aria-hidden="true" className="text-[#576b95]" />
				<span className="shrink-0 font-medium">{t("agenda.title")}</span>
				{next && (
					<span className="min-w-0 truncate text-neutral-600 text-xs">
						{next.scheduledFor} · {next.topic}
					</span>
				)}
			</Link>
			{room.announcement && (
				<details className="max-h-32 shrink-0 overflow-auto break-words bg-white px-3 py-2 text-sm">
					<summary className="cursor-pointer truncate text-[#576b95]">
						{i18n.t("chatTools.announcement")} · {room.announcement}
					</summary>
					<p className="whitespace-pre-wrap">{room.announcement}</p>
				</details>
			)}
			{actions.controls}
			{focusedSeq && (
				<HistoryPosition label={t("agenda.viewingHistory")} onReturn={returnToLatest} />
			)}
			{room.turnFailures > 0 && (
				<p
					role="status"
					className="border-black/5 border-b bg-white px-3 py-2 text-gray-600 text-xs"
				>
					{t("turnRetry")}
				</p>
			)}
			<div
				data-chat-timeline=""
				data-group-timeline=""
				ref={timeline}
				style={{ backgroundColor: room.backgrounds?.[MYSELF_ID] }}
				className="min-h-0 flex-1 overflow-y-auto bg-wechatSurface px-3 py-3"
				onScroll={() => {
					const element = timeline.current;
					if (element)
						atBottom.current = element.scrollHeight - element.clientHeight - element.scrollTop < 72;
					setAway(!atBottom.current);
				}}
			>
				{events?.failed && (
					<p role="alert" className="text-red-700 text-sm">
						{t("loadError")}
					</p>
				)}
				{room.head === 0 && (
					<p className="mx-auto mt-6 max-w-72 text-center text-gray-600 text-sm">
						{t(room.enabled ? "opening" : "noMessages")}
					</p>
				)}
				{!focusedSeq && room.head > limit && (
					<EarlierMessagesButton
						onClick={() => {
							preserveHeight.current = timeline.current?.scrollHeight ?? 0;
							setLimit((current) => current + pageSize);
						}}
					>
						{t("older")}
					</EarlierMessagesButton>
				)}
				<ol
					data-chat-messages=""
					ref={messageList}
					aria-label={t("messages")}
					className="space-y-4"
				>
					{events?.value?.messages.map((event, index, all) => {
						const mine = event.actorId === MYSELF_ID;
						const previous = all[index - 1];
						const showTime = !previous || event.at - previous.at >= 5 * 60_000;
						const reference =
							event.replyTo && (mine || previous?.seq !== event.replyTo)
								? events.value?.shown.get(event.replyTo)
								: undefined;
						const sticker = messageSticker(event.textContent);
						return (
							<li key={event.id} id={`group-message-${event.seq}`} {...actions.bind(event)}>
								{actions.check(event)}
								{showTime && (
									<time
										dateTime={new Date(event.at).toISOString()}
										className="mb-3 block text-center text-neutral-500 text-xs"
									>
										{time.format(event.at)}
									</time>
								)}
								<div
									className={`group flex items-start gap-3 ${mine ? "mine flex-row-reverse" : "friend"}`}
								>
									{actions.multiple ? (
										<UserAvatar id={event.actorId} className="size-10 shrink-0" />
									) : (
										<GroupAvatarButton
											id={event.actorId}
											name={event.actorName}
											mention={
												mine || !room.memberIds.includes(event.actorId)
													? undefined
													: () => {
															const person = profiles.find((p) => p.id === event.actorId);
															mention(
																room.aliases?.[event.actorId] ||
																	person?.remark ||
																	person?.nickname ||
																	event.actorName,
															);
														}
											}
										/>
									)}
									<div
										className={`relative min-w-0 max-w-[calc(85%-52px)] ${mine ? "text-right" : ""}`}
									>
										<div className="text-neutral-500 text-xs">
											{!mine && namesVisible && (
												<span className="mb-1 block truncate">
													{room.aliases?.[event.actorId] ||
														profiles.find((p) => p.id === event.actorId)?.remark ||
														event.actorName}
												</span>
											)}
											<button
												type="button"
												aria-label={t("agenda.quoteActor", {
													name: event.actorName,
													interpolation: { escapeValue: false },
												})}
												className={`wx-swipe-quote -translate-y-1/2 absolute top-1/2 grid size-8 place-items-center rounded-md text-neutral-500 active:bg-wechatPressed ${mine ? "right-full mr-1" : "left-full ml-1"}`}
												onClick={() => {
													setQuote(event);
													editInput.current?.();
												}}
											>
												<RollbackOutlined aria-hidden="true" />
											</button>
										</div>
										<div
											className={twJoin(
												"relative min-w-0 text-left text-base leading-6",
												(!sticker || reference) && !event.card && "wx-message-bubble",
												focusedSeq === event.seq && "ring-1 ring-wechatBrand",
											)}
										>
											{reference && (
												<Link
													to={groupMessagePath(room.id, reference.seq)}
													className="mb-1 flex items-center gap-1 border-black/20 border-l-2 pl-2 text-neutral-600 text-xs"
												>
													<span className="max-w-[45%] shrink-0 truncate">
														{reference.actorName} ·
													</span>
													<GroupMessageText event={reference} compact />
												</Link>
											)}
											{event.card ? (
												<Link
													to={groupCardPath(room.id, event.seq)}
													className={twJoin(
														"block w-52 max-w-full rounded px-3 py-2",
														event.card.kind === "personalCard" ? "bg-white" : "bg-wechatOrange-3",
													)}
												>
													{event.card.kind === "personalCard" ? (
														<ContactCardBody {...event.card} />
													) : (
														<GiftCardBody
															opened={event.card.claims.some((claim) => claim.user === MYSELF_ID)}
															note={event.text}
														/>
													)}
												</Link>
											) : event.speech ? (
												<CharacterSpeech
													actor={event.actorId}
													target={{ kind: "group", room: room.id, seq: event.seq }}
													text={event.text}
													seconds={event.speech.seconds}
												/>
											) : (
												<GroupMessageText event={event} />
											)}
											{!event.speech && !event.card && !event.attachment && !sticker && (
												<CharacterSpeech
													compact
													actor={event.actorId}
													target={{ kind: "group", room: room.id, seq: event.seq }}
													text={event.text}
													cached={!!event.narration}
												/>
											)}
											{event.attachment && !event.speech && (
												<MessageAttachment reference={event.attachment} />
											)}
										</div>
									</div>
								</div>
							</li>
						);
					})}
				</ol>
			</div>

			{away && !focusedSeq && (
				<div className="wx-jump-row">
					<button
						type="button"
						onClick={() => {
							const node = timeline.current;
							if (node)
								node.scrollTo({
									top: node.scrollHeight,
									behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
										? "instant"
										: "smooth",
								});
						}}
					>
						↓{" "}
						{room.unread ? i18n.t("socialUI.next", { count: room.unread }) : inbox("returnLatest")}
					</button>
				</div>
			)}
			{quote && (
				<div className="wx-quote-strip flex shrink-0 items-center gap-2 px-3 text-neutral-600 text-sm">
					<span className="max-w-[35%] shrink-0 truncate">{quote.actorName} ·</span>
					<GroupMessageText event={quote} compact />
					<button
						type="button"
						className="grid size-10 shrink-0 place-items-center"
						aria-label={t("agenda.cancelQuote")}
						onClick={() => setQuote(undefined)}
					>
						<CloseOutlined aria-hidden="true" />
					</button>
				</div>
			)}
			<ChatComposer
				moreActions={
					<>
						<CardActions id={room.id} group />
						<label className="relative flex flex-col items-center gap-2 text-neutral-600 text-xs">
							<span className="grid size-14 place-items-center rounded-xl bg-white text-2xl">
								@
							</span>
							{i18n.t("chatTools.mention")}
							<select
								className="absolute inset-0 size-full opacity-0"
								aria-label={i18n.t("chatTools.mention")}
								value=""
								onChange={(e) => {
									const value = e.target.value;
									if (!value) return;
									mention(value);
								}}
							>
								<option value="">{i18n.t("chatTools.mention")}</option>
								{["all", ...room.memberIds].map((id) => {
									const p = profiles.find((p) => p.id === id);
									const name =
										id === "all"
											? i18n.t("chatTools.everyone")
											: room.aliases?.[id] || p?.remark || p?.nickname;
									return (
										name && (
											<option key={id} value={name}>
												{name}
											</option>
										)
									);
								})}
							</select>
						</label>
					</>
				}
				editor={composer}
				hasDraft={hasDraft}
				canSend={canSend}
				canDelete={hasDraft}
				sending={sending}
				attachment={attachment}
				selectAttachment={selectAttachment}
				sendError={
					overLimit
						? t("messageLimit", { count: groupMessageLimit })
						: error === "size"
							? inbox("size")
							: error && t("saveError")
				}
				sendTextMessage={send}
				sendContent={publish}
				insertEmojiNode={(symbol) => insertSlateEmoji(composer, symbol)}
				removeLastNode={() => Editor.deleteBackward(composer, { unit: "character" })}
				dictationLimit={groupMessageLimit}
				editInput={editInput}
				renderInput={(showEmoji) => (
					<Slate
						editor={composer}
						initialValue={draft}
						onChange={(value) => {
							if (value !== draft) {
								setDraft(value);
								saveDraft(value);
							}
						}}
					>
						<ChatTextEditor
							aria-label={t("write")}
							placeholder={t("write")}
							inputMode={showEmoji ? "none" : "text"}
							send={send}
						/>
					</Slate>
				)}
			/>
		</>
	);
}

export default function GroupChat() {
	const { id } = useParams();
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.group" });
	const query = useCallback(() => readGroupRoom(id ?? ""), [id]);
	const result = useLiveQueryResult(query);
	if (result?.value) return <Conversation room={result.value} key={result.value.id} />;
	if (result && !result.failed && new URLSearchParams(location.search).has("invite"))
		return (
			<InviteRedirect
				replace
				to="/wechat/my/profile-edit/qr/scan"
				state={{ invite: location.pathname + location.search }}
			/>
		);
	return (
		<>
			<SettingsHeader title={t("title")} back={groupPath} />
			{result && (
				<p className="px-4 py-8 text-center text-gray-600 text-sm">
					{t(result.failed ? "loadError" : "notFound")}
				</p>
			)}
		</>
	);
}
