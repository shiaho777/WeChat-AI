import { canBeDetected } from "@/components/NodeDetected";
import TopOperations from "@/components/TopOperations";
import useMode from "@/components/useMode";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import { useAppSearchParams } from "@/router/navigation";
import { acceptChatPaymentExample } from "@/services/chat";

import { markMissedCallsRead, pastCalls, readCalls } from "@/services/virtualCalls";
import {
	ConversationTypeLabel,
	EConversationType,
	type TConversationItem,
	conversationListAtom,
	readDirectWindow,
} from "@/stateV2/conversation";
import { EMetaDataType, type StaticMetaData, allNodesTreeAtom } from "@/stateV2/detectedNode";
import { markDialogueRead } from "@/stateV2/dialogueList";

import { worldNow } from "@/stateV2/world";
import { EarlierMessagesButton } from "@/wechatComponents/Chat";
import HistoryPosition from "@/wechatComponents/Chat/HistoryPosition";
import useMessageActions from "@/wechatComponents/Chat/useMessageActions";
import { SubnodeOutlined } from "@ant-design/icons";
import { Modal, Tooltip } from "antd";
import dayjs from "dayjs";
import { atom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ReactSortable } from "react-sortablejs";
import { twJoin } from "tailwind-merge";

import { inboxTime } from "../../index/inboxTime";
import { useConversationAPI } from "../context";
import { useReadingPosition } from "../readingPosition";
import { CallDetails, mergeCalls } from "./ChatCalls";
import ConversationItem from "./ConversationItem";
import ConversationViewport from "./ConversationViewport";

const pageSize = 50;
const emptyConversation = atom<TConversationItem[]>([]);

const ConversationList = () => {
	const { setQuote, editInput, listRef, conversationId, scrollConversationListToBtm } =
		useConversationAPI();
	const { isEdit } = useMode();
	const state = conversationListAtom(conversationId);
	const editable = useAtomValue(isEdit ? state : emptyConversation);
	const setConversationList = useSetAtom(state);
	const { t, i18n } = useTranslation();
	const [params, setParams] = useAppSearchParams();
	const target = params.get("message");
	const [limit, setLimit] = useState(pageSize);
	const query = useCallback(
		() => readDirectWindow(conversationId, limit, target),
		[conversationId, limit, target],
	);
	const result = useLiveQueryResult(query);
	const cached = useRef<{ target: string | null; value: NonNullable<typeof result>["value"] }>();
	useLayoutEffect(() => {
		if (result?.value) cached.current = { target, value: result.value };
	}, [result?.value, target]);
	const window =
		result?.value ?? (cached.current?.target === target ? cached.current.value : undefined);
	const [selectedCall, selectCall] = useState<string>();
	const queryCalls = useCallback(
		async () => (isEdit || target ? [] : pastCalls(await readCalls(), worldNow(), conversationId)),
		[isEdit, target, conversationId],
	);
	const callResult = useLiveQueryResult(queryCalls);
	const since = window?.more ? window.items[0]?.sendTimestamp : undefined;
	const calls = useMemo(
		() => callResult?.value?.filter((call) => since === undefined || call.at >= since) ?? [],
		[since, callResult?.value],
	);
	const shown = calls.slice(0, limit);
	const selected = shown.find((c) => c.id === selectedCall);
	const missed = useMemo(
		() =>
			new Set(
				calls
					.slice(0, limit)
					.filter((c) => c.state === "missed" && !c.dismissed)
					.map((c) => c.id),
			),
		[calls, limit],
	);
	const latest = result?.value?.items.at(-1)?.id;
	useEffect(() => {
		if (target || isEdit || !result?.value) return;
		const list = listRef.current;
		const markRead = () => {
			if (document.visibilityState === "visible" && list && Math.abs(list.scrollTop) < 8) {
				markDialogueRead(conversationId);
				if (missed.size) void markMissedCallsRead(conversationId, missed).catch(() => undefined);
			}
		};
		markRead();
		list?.addEventListener("scroll", markRead);
		document.addEventListener("visibilitychange", markRead);
		return () => {
			list?.removeEventListener("scroll", markRead);
			document.removeEventListener("visibilitychange", markRead);
		};
	}, [conversationId, listRef, target, isEdit, latest, result?.value, missed]);
	const visible = isEdit ? editable : window?.items ?? editable;
	const reading=useReadingPosition(listRef,visible.map(m=>m.id),!!target||isEdit);
 const actions = useMessageActions(
		"direct",
		conversationId,
		visible,
		(item) => {
			setQuote(item.id);
			editInput.current?.();
		},
		target ? undefined : latest,
	);
	const missing = isEdit ? !editable.some(({ id }) => id === target) : !!window && !window.found;
	const focusedTarget = useRef<string>();
	useLayoutEffect(() => {
		if (!target) {
			focusedTarget.current = undefined;
			return;
		}
		if (focusedTarget.current === target) return;
		const row = listRef.current?.querySelector(`[data-conversation-id="${CSS.escape(target)}"]`);
		if (!row) return;
		row.scrollIntoView({ block: "center" });
		focusedTarget.current = target;
	}, [listRef, target, visible]);
	const rebuildTree = useSetAtom(allNodesTreeAtom);

	const mappedSortableListData = useMemo(() => {
		return visible.map((item) => ({
			id: item.id,
		}));
	}, [visible]);

	const handleOperationDelete = (id: TConversationItem["id"]) => {
		Modal.confirm({
			title: "是否删除该聊天记录？",
			onOk: () => {
				setConversationList((prev) => prev.filter((v) => v.id !== id));
			},
		});
	};

	const acceptPayment = (id: string) => {
		void acceptChatPaymentExample(conversationId, id).catch(() => {
			Modal.error({ title: t("base.storageWriteError") });
		});
	};

	const today = new Date(worldNow());
	const rows = visible.map((item) => {
		const timestamp = item.sendTimestamp;
		const dated =
			!isEdit &&
			timestamp &&
			item.upperText &&
			new Date(timestamp).toDateString() !== today.toDateString() &&
			item.upperText === dayjs(timestamp).format("HH:mm")
				? {
						...item,
						upperText: `${inboxTime(timestamp, i18n.resolvedLanguage, today)} ${item.upperText}`,
					}
				: item;
		const funded = "walletPayment" in item && item.walletPayment;
		const pending =
			(item.type === EConversationType.transfer && item.transferStatus === "awaiting") ||
			(item.type === EConversationType.redPacket && item.redPacketStatus === "awaiting");
		const operations: StaticMetaData.InjectMetaData["operations"] = [
			...(!funded || !pending
				? [
						{
							onClick: handleOperationDelete.bind(null, item.id),
							element: <TopOperations.OperaionDeleteBase />,
						},
					]
				: []),
			{
				onClick: TopOperations.OperationSelectParent.selectParentNode,
				element: <TopOperations.OperationNewBase />,
			},
		];
		if (!funded && item.type === EConversationType.transfer && pending) {
			operations.push({
				key: "transferReply",
				onClick: () => acceptPayment(item.id),
				element: (
					<Tooltip title="回应转账消息">
						<SubnodeOutlined />
					</Tooltip>
				),
			});
		}
		if (!funded && item.type === EConversationType.redPacket && pending) {
			operations.push({
				key: "RedPacketAcceptedReply",
				onClick: () => acceptPayment(item.id),
				element: (
					<Tooltip title="回应红包消息">
						<SubnodeOutlined />
					</Tooltip>
				),
			});
		}
		return (
			<canBeDetected.div
				className={twJoin(
					"group flex flex-col space-y-4",
					item.role,
					isEdit && "cursor-grab",
					item.id === target && "rounded-md ring-2 ring-wechatBrand",
				)}
				key={item.id}
				metaData={[
					{
						type: EMetaDataType.ConversationItem,
						index: [conversationId, item.id],
						treeItemDisplayName: (data) =>
							`消息（${ConversationTypeLabel[data.type]}${data.role ? `-${data.role}` : ""}）`,
						operations,
						label: "单个消息",
					},
					{
						type: EMetaDataType.FirendProfile,
						index: conversationId,
						label: "好友个人信息",
					},
					{
						type: EMetaDataType.MyProfile,
						label: "个人信息",
					},
				]}
				nodeTreeSort
				data-conversation-id={item.id}
			>
				<div {...(!isEdit && actions.bind(item))}>
					{actions.check(item)}
					<ConversationItem data={dated} />
				</div>
			</canBeDetected.div>
		);
	});
	return (
		<>
			{selected && (
				<CallDetails key={selected.id} call={selected} close={() => selectCall(undefined)} />
			)}
			{!isEdit && actions.controls}
			{target && (
				<HistoryPosition
					missing={missing}
					onReturn={() => {
						setLimit(pageSize);
						setParams({}, { replace: true });
						scrollConversationListToBtm();
					}}
				/>
			)}
			<ConversationViewport
				metaData={{
					type: EMetaDataType.ConversationList,
					index: conversationId,
					treeItemDisplayName: "聊天记录",
				}}
			>
				{(isEdit || (window && callResult)) && !shown.length && visible.length === 0 && (
					<p className="mb-auto py-4 text-center text-gray-500 text-sm">
						{t("wechatPage.conversation.empty")}
					</p>
				)}
				{isEdit ? (
					<ReactSortable
						list={mappedSortableListData}
						animation={400}
						setList={(v, sortable) => {
							if (isEdit && sortable) {
								const needUpdate = v.some((_, i) => v[i].id !== editable[i]?.id);
								if (needUpdate) {
									setConversationList(v.map((i) => editable.find((d) => d.id === i.id)!));
								}
							}
						}}
						className="mb-auto space-y-4"
						onSort={() => {
							rebuildTree();
						}}
					>
						{rows}
					</ReactSortable>
				) : (
					<div data-chat-messages="" className="mb-auto space-y-4">
						{mergeCalls(visible, rows, shown, selectCall)}
					</div>
				)}
				{!isEdit && (window?.more || calls.length > limit) && (
					<EarlierMessagesButton onClick={() => setLimit((size) => size + pageSize)}>
						{t("wechatPage.inbox.earlierMessages")}
					</EarlierMessagesButton>
				)}
			</ConversationViewport>
 {reading.count>0&&!target&&<button type="button" className="bg-white text-wechatLink-3 min-h-11 shrink-0" onClick={reading.returnToLatest} aria-live="polite">{reading.count} 条新消息 · 回到最新</button>}
		</>
	);
};

export default ConversationList;
