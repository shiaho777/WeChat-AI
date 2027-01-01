import fileTransfer from "@/assets/file-transfer.png";
import mutedIcon from "@/assets/muted.svg";
import Badge from "@/components/Badge";
import { canBeDetected } from "@/components/NodeDetected";
import useMode from "@/components/useMode";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink as Link } from "@/router/navigation";
import { conversationPath, groupMessagePath } from "@/router/paths";
import { factLabel, groupOriginal, searchableOriginal } from "@/services/messageFacts";
import { searchMatches } from "@/services/search";
import { type Call, readCalls } from "@/services/virtualCalls";
import { readDirectMatches } from "@/stateV2/conversation";
import { EMetaDataType, allNodesTreeAtom } from "@/stateV2/detectedNode";
import {
	type IDialogueItem,
	compareDialogueActivity,
	dialogueListAtom,
	hasUnreadMessage,
} from "@/stateV2/dialogueList";
import { activeAccount } from "@/stateV2/identity";
import { notebookUnreadAtom } from "@/stateV2/notebookUnread";
import { friendsAtom } from "@/stateV2/profile";
import { showToast } from "@/wechatComponents/Toast";
import GroupAvatar from "@/wechatComponents/User/GroupAvatar";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import {
	DownOutlined,
	OrderedListOutlined,
	PushpinFilled,
	PushpinOutlined,
	UpOutlined,
} from "@ant-design/icons";
import { useDebounce } from "ahooks";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { type ReactNode, useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { ReactSortable } from "react-sortablejs";
import { sceneLabel } from "../characters/starters";
import { conversationHistoryContent } from "../conversation/conversationHistoryItems";
import { groupPath, readGroupEvents, readGroupRooms } from "../group/groupState";
import { callSummary } from "../world/callSummary";
import DialogueItem from "./DialogueItem";
import InboxSlide from "./InboxSlide";
import { MissedActions, MissedLabel, callsByContact } from "./MissedCalls";
import {
	chatPinsAtom,
	normalizeChatSearch,
	notebookHistoryPath,
	notebookPath,
	pinnedChatsCollapsedAtom,
	setChatPin,
	setDirectPreference,
} from "./chatPreferences";
import { findContactMatches } from "./contactSearch";
import { inboxTime } from "./inboxTime";
import {
	notebookMessageSummary,
	readNotebookMessages,
	useNotebookMessageContext,
} from "./notebookMessages";

type MessageMatch = { id: string; preview: string };
type SearchRow = { item: IDialogueItem; match?: MessageMatch };
type InboxRow = {
	key: string;
	title: string;
	pinned: boolean;
	at: number;
	content: ReactNode;
	missed?: Call;
	direct?: IDialogueItem;
	unread?: boolean;
	togglePin: () => void;
};

async function findMessageMatch(
	friendId: string,
	keyword: string,
): Promise<MessageMatch | undefined> {
	const [message] = await readDirectMatches(
		friendId,
		(item) => {
			const { text, asset } = conversationHistoryContent(item);
			return searchMatches(keyword, text, asset?.name);
		},
		1,
	);
	if (!message) return;
	const { text, asset } = conversationHistoryContent(message);
	return { id: message.id, preview: text || asset?.name || "" };
}

function ConversationLink({
	to,
	title,
	preview,
	at,
	icon,
	onOpen,
	muted,
}: {
	muted?: boolean;
	to: string;
	title: string;
	preview?: ReactNode;
	at?: number;
	icon: ReactNode;
	onOpen?: () => void;
}) {
	const { i18n } = useTranslation();
	return (
		<Link to={to} onClick={onOpen} className="wx-chat-row">
			{icon}
			<div className="flex min-w-0 flex-1 flex-col gap-0.5">
				<div className="flex items-baseline justify-between gap-2">
					<span className="truncate text-[17px]">{title}</span>
					{!!at && (
						<time className="shrink-0 text-[#888] text-xs" dateTime={new Date(at).toISOString()}>
							{inboxTime(at, i18n.resolvedLanguage)}
						</time>
					)}
				</div>
				<div className="flex items-center gap-2">
					<p className="min-w-0 flex-1 truncate text-[#888] text-sm">{preview}</p>
					{muted && (
						<img src={mutedIcon} className="size-4" alt={i18n.t("wechatPage.collections.mute")} />
					)}
				</div>
			</div>
		</Link>
	);
}

const DialogueList = ({
	query,
	managing,
	onResultOpen,
	hideEmpty,
}: { query: string; managing: boolean; onResultOpen?: () => void; hideEmpty?: boolean }) => {
	const { isEdit, isPreview } = useMode();
	const [dialogueList, setDialogueList] = useAtom(dialogueListAtom);
	const rebuildTree = useSetAtom(allNodesTreeAtom);
	const profiles = useAtomValue(friendsAtom);
	const notebookContext = useNotebookMessageContext();
	const pins = useAtomValue(chatPinsAtom);
	const unreadFiles = useAtomValue(notebookUnreadAtom);
	const [collapsed, setCollapsed] = useAtom(pinnedChatsCollapsedAtom);
	const { t } = useTranslation();
	const keyword = useDebounce(normalizeChatSearch(query.trim()), { wait: 150 });
	const matches = useCallback(
		(value: string) => normalizeChatSearch(value).includes(keyword),
		[keyword],
	);
	const search = useCallback(async () => {
		const [rooms, [notebookMessage], direct] = await Promise.all([
			readGroupRooms(),
			readNotebookMessages({ limit: 1, keyword }, notebookContext).catch(() => []),
			keyword
				? Promise.all(
						dialogueList.map(
							async ({ friendId }) =>
								[friendId, await findMessageMatch(friendId, keyword)] as const,
						),
					)
				: [],
		]);
		const groups = await Promise.all(
			rooms.map(async (room) => {
				if (!keyword || matches(room.name)) return { room, preview: room.lastText, seq: undefined };
				const event = await readGroupEvents(room.id, (room.joinedAfter?.[activeAccount] ?? 0) + 1)
					.reverse()
					.filter((event) =>
						searchMatches(keyword, event.actorName, searchableOriginal(groupOriginal(event))),
					)
					.first();
				if (event) {
					const original = groupOriginal(event);
					return {
						room,
						preview: original.text || original.sticker?.label || factLabel(original.fact),
						seq: event.seq,
					};
				}
				return matches(room.lastText ?? "")
					? { room, preview: room.lastText, seq: undefined }
					: undefined;
			}),
		);
		return { groups, notebookMessage, direct: new Map(direct) };
	}, [keyword, matches, notebookContext, dialogueList]);
	const extra = useLiveQueryResult(search);
	const book = useLiveQueryResult(readCalls)?.value;
	const calls = useMemo(
		() =>
			isPreview && !query && !keyword && book && !onResultOpen
				? callsByContact(book, !managing)
				: undefined,
		[isPreview, query, keyword, book, onResultOpen, managing],
	);

	const results = useMemo<SearchRow[]>(() => {
		const knownProfiles = new Map(profiles.map((profile) => [profile.id, profile]));
		const contactMatches = new Set(findContactMatches(profiles, keyword).map(({ id }) => id));
		const dialogues = isPreview ? [...dialogueList].sort(compareDialogueActivity) : dialogueList;
		return dialogues.flatMap((item): SearchRow[] => {
			const profile = knownProfiles.get(item.friendId);
			if (!profile) return [];
			if (!keyword || contactMatches.has(profile.id)) return [{ item }];
			const match = extra?.value?.direct.get(item.friendId);
			return match
				? [{ item, match }]
				: extra?.value && matches(item.lastMessage)
					? [{ item }]
					: [];
		});
	}, [dialogueList, profiles, matches, keyword, isPreview, extra?.value]);

	const extraPin = (key: string) => () =>
		void setChatPin(key, !pins.includes(key)).catch(() =>
			showToast({ type: "error", content: t("base.storageWriteError") }),
		);
	const rows: InboxRow[] = results.map(({ item, match }) => {
		const profile = profiles.find(({ id }) => id === item.friendId);
		const starter = profile?.roleplay?.starterId;
		const duplicate =
			starter && profiles.some((p) => p.id !== item.friendId && p.roleplay?.starterId === starter);
		const { latest: last, missed } = calls?.get(item.friendId) ?? {};
		const call = last && last.at > (item.lastMessageTimestamp ?? 0) ? last : undefined;
		return {
			key: `direct:${item.id}`,
			title: profile?.remark || profile?.nickname || "",
			pinned: !!item.isPinned,
			direct: item,
			unread: !item.badgeHide && !item.isMuted && hasUnreadMessage(item),
			missed: missed?.latest,
			at: call?.at ?? item.lastMessageTimestamp ?? 0,
			content: (
				<DialogueItem
					itemId={item.id}
					identityLabel={duplicate ? sceneLabel(profile?.roleplay, true) : undefined}
					preview={call ? callSummary(call, t) : match?.preview}
					previewAt={call?.at}
					missed={missed}
					messageId={match?.id}
					showDraft={!keyword}
					onOpen={onResultOpen}
					className={managing ? "pr-12" : ""}
				/>
			),
			togglePin: () =>
				void setDirectPreference(item.friendId, "isPinned", !item.isPinned).catch(() =>
					showToast({ type: "error", content: t("base.storageWriteError") }),
				),
		};
	});
	if (isPreview) {
		if (calls?.size) {
			const known = new Set(dialogueList.map((item) => item.friendId));
			for (const [peer, { latest, missed }] of calls) {
				if (known.has(peer) || peer === activeAccount) continue;
				const person = profiles.find((p) => p.id === peer);
				if (!person) continue;
				const title = person.remark || person.nickname;
				rows.push({
					key: `call:${peer}`,
					title,
					pinned: false,
					at: latest.at,
					missed: missed?.latest,
					content: (
						<ConversationLink
							to={conversationPath(peer)}
							title={title}
							at={latest.at}
							preview={missed ? <MissedLabel missed={missed} /> : callSummary(latest, t)}
							icon={<UserAvatar id={peer} size="middle" className="rounded-[5px]" />}
						/>
					),
					togglePin: () =>
						void setDirectPreference(peer, "isPinned", true).catch(() =>
							showToast({ type: "error", content: t("base.storageWriteError") }),
						),
				});
			}
		}
		for (const group of extra?.value?.groups ?? []) {
			if (!group) continue;
			const { room, preview, seq } = group;
			const mentioned = !keyword && room.mentionByAccount?.[activeAccount];
			const key = `group:${room.id}`;
			rows.push({
				key,
				title: room.name,
				unread: !!room.unread && !room.mutedByAccount?.[activeAccount],
				pinned: pins.includes(key),
				at: room.lastAt,
				togglePin: extraPin(key),
				content: (
					<ConversationLink
						onOpen={onResultOpen}
						to={seq ? groupMessagePath(room.id, seq) : `${groupPath}/${room.id}`}
						title={room.name}
						muted={room.mutedByAccount?.[activeAccount]}
						preview={mentioned ? `[${t("chatTools.mentioned")}] ${preview ?? ""}` : preview}
						at={room.lastAt}
						icon={
							<Badge
								type={room.mutedByAccount?.[activeAccount] ? "dot" : "number"}
								text={Math.min(room.unread ?? 0, 99)}
							>
								<GroupAvatar memberIds={room.memberIds} className="size-12" />
							</Badge>
						}
					/>
				),
			});
		}
		const label = t("wechatPage.inbox.notebook");
		const message = extra?.value?.notebookMessage;
		if (!keyword || matches(label) || matches(t("wechatPage.inbox.memoryBook")) || message) {
			const preview = message ? notebookMessageSummary(message).replace(/\n/g, " · ") : undefined;
			const history = new URLSearchParams({ q: query.trim() });
			rows.push({
				key: "notebook",
				unread: Object.keys(unreadFiles).length > 0,
				title: label,
				pinned: pins.includes("notebook"),
				at: message?.at ?? 0,
				togglePin: extraPin("notebook"),
				content: (
					<ConversationLink
						onOpen={onResultOpen}
						to={keyword && message ? `${notebookHistoryPath}?${history}` : notebookPath}
						title={label}
						preview={preview || t("start.files")}
						at={message?.at ?? 0}
						icon={
							<Badge text={Math.min(99, Object.keys(unreadFiles).length)}>
								<img src={fileTransfer} alt="" className="size-12 shrink-0 rounded-[5px]" />
							</Badge>
						}
					/>
				),
			});
		}
		rows.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.at - a.at);
	}

	const renderRow = ({
		key,
		title,
		pinned,
		content,
		missed,
		togglePin,
		direct,
		unread,
	}: InboxRow) => (
		<InboxSlide
			key={key}
			enabled={isPreview && !keyword && !onResultOpen && !managing}
			togglePin={togglePin}
			pinned={pinned}
			direct={direct}
			unread={unread || missed ? key : undefined}
		>
			{missed ? (
				<div className="flex items-stretch after:absolute after:inset-x-0 after:bottom-0 after:left-[76px] after:h-px after:scale-y-50 after:bg-black/15">
					<div className="min-w-0 flex-1 [&_.wx-chat-row]:after:hidden">{content}</div>
					<div className="wx-missed-actions flex">
						<MissedActions call={missed} />
					</div>
				</div>
			) : (
				<div className={managing && !key.startsWith("direct:") ? "mr-10" : undefined}>
					{content}
				</div>
			)}
			{managing && (
				<button
					type="button"
					aria-pressed={pinned}
					aria-label={t(pinned ? "wechatPage.inbox.unpin" : "wechatPage.inbox.pin", {
						name: title,
						interpolation: { escapeValue: false },
					})}
					onClick={togglePin}
					className="-translate-y-1/2 absolute top-1/2 right-2 grid size-9 place-items-center rounded-full bg-white text-neutral-600 aria-pressed:text-wechatBrand"
				>
					{pinned ? <PushpinFilled /> : <PushpinOutlined />}
				</button>
			)}
		</InboxSlide>
	);
	const pinned = rows.filter((item) => item.pinned);
	const ordinary = rows.filter((item) => !item.pinned);
	const folded = pinned.filter(
		(row, i) => row.missed || row.unread || (pinned.length > 2 && i < 2),
	);
	const canFold = isPreview && !keyword && !managing && pinned.length > folded.length;
	const visiblePinned = canFold && collapsed ? folded : pinned;

	return (
		<canBeDetected.section
			metaData={{
				type: EMetaDataType.DialogueList,
				treeItemDisplayName: "对话列表",
				label: "从好友列表快速新建对话项",
			}}
			className="flex-1"
		>
			{isEdit ? (
				<ReactSortable
					disabled={!!keyword}
					list={results.map(({ item }) => ({ id: item.id }))}
					animation={400}
					setList={(value, sortable) => {
						if (
							sortable &&
							!keyword &&
							value.length === dialogueList.length &&
							value.some(({ id }, index) => id !== dialogueList[index]?.id)
						) {
							const byId = new Map(dialogueList.map((item) => [item.id, item]));
							setDialogueList(value.flatMap(({ id }) => (byId.has(id) ? [byId.get(id)!] : [])));
						}
					}}
					onSort={() => {
						rebuildTree();
					}}
				>
					{results.map(({ item, match }) => (
						<DialogueItem
							key={item.id}
							itemId={item.id}
							preview={match?.preview}
							messageId={match?.id}
							showDraft={!keyword}
							onOpen={onResultOpen}
							className={!keyword ? "cursor-grab" : ""}
						/>
					))}
				</ReactSortable>
			) : (
				<>
					{visiblePinned.map(renderRow)}
					{canFold && (
						<button
							type="button"
							aria-expanded={!collapsed}
							onClick={() => setCollapsed((value) => !value)}
							className="flex min-h-12 w-full items-center gap-3 border-[#d9d9d9] border-b bg-[#ededed] px-4 text-left text-[#666] text-sm"
						>
							<span className="grid w-12 place-items-center text-lg">
								<OrderedListOutlined />
							</span>
							<span className="flex-1">
								{collapsed
									? t("wechatPage.inbox.folded", { count: pinned.length - visiblePinned.length })
									: t("wechatPage.inbox.collapsePinned")}
							</span>
							{collapsed ? <DownOutlined /> : <UpOutlined />}
						</button>
					)}
					{ordinary.map(renderRow)}
				</>
			)}
			{!hideEmpty && rows.length === 0 && (!keyword || extra) && (
				<p role="status" className="px-4 py-8 text-center text-neutral-500 text-sm">
					{t(keyword ? "wechatPage.main.noSearchResults" : "wechatPage.main.noConversations")}
				</p>
			)}
		</canBeDetected.section>
	);
};

export default DialogueList;
