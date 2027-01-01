import { type HistoryCategory, matchesHistoryCategory } from "@/services/chatHistory";
import { messageSticker } from "@/services/chatStickers";
import { normalizeSearch, searchMatches } from "@/services/search";
import { type AgentMemory, agentMemoriesAtom } from "@/stateV2/agentMemories";
import { type ContactMemoryRun, readContactMemoryRuns } from "@/stateV2/contactMemory";
import { allProfilesAtom } from "@/stateV2/profile";
import { useAtomValue } from "jotai";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
	type GroupMemory,
	type GroupTrace,
	readGroupMemoryMessages,
	readGroupRooms,
	visibleGroupRecord,
	readRecentGroupTraces,
} from "../group/groupState";
import { type NotebookItem, readNotebookItems } from "./notebookStore";

type MessageMeta = { key: string; at: number };
export type NotebookMessage = MessageMeta &
	(
		| { kind: "item"; item: NotebookItem }
		| { kind: "memory"; memory: GroupMemory; room?: string }
		| { kind: "manual"; memory: AgentMemory }
		| { kind: "run"; trace: GroupTrace; room?: string; summary: string }
		| { kind: "contactRun"; run: ContactMemoryRun; room?: string; summary: string }
	);

function itemMatchesCategory({ file, text, content }: NotebookItem, category: HistoryCategory) {
	return matchesHistoryCategory(text, file, category, false, !!messageSticker(content));
}

export function notebookMessageSummary(message: NotebookMessage) {
	switch (message.kind) {
		case "item":
			return [message.item.text, message.item.file?.name, messageSticker(message.item.content)?.label].filter(Boolean).join("\n");
		case "memory":
			return `${message.memory.topic}\n${message.memory.detail}`;
		case "manual":
			return message.memory.text;
		case "run":
		case "contactRun":
			return message.summary;
	}
}

export function useNotebookMessageContext() {
	const manual = useAtomValue(agentMemoriesAtom);
	const profiles = useAtomValue(allProfilesAtom);
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.inbox" });
	const { t: memory } = useTranslation(undefined, { keyPrefix: "wechatPage.contactMemory" });
	return useMemo(() => {
		const names = new Map(profiles.map(({ id, remark, nickname }) => [id, remark || nickname]));
		return {
			manual,
			contactName: (id: string) => names.get(id),
			describeContactRun: (run: ContactMemoryRun) =>
				[names.get(run.contactId), memory(`scope_${run.scope}`), memory(`result_${run.result}`)]
					.filter(Boolean)
					.join(" · "),
			describeTrace: (trace: GroupTrace) =>
				[
					trace.actorId && names.get(trace.actorId),
					t(`run_${trace.kind}`),
					t(`result_${trace.result}`),
					trace.followUp && t("run_followUp"),
				]
					.filter(Boolean)
					.join(" · "),
		};
	}, [manual, profiles, t, memory]);
}

export async function readNotebookMessages(
	{
		limit,
		category = "allMessages",
		keyword = "",
		from = 0,
		to = Number.MAX_SAFE_INTEGER,
		key,
	}: {
		limit: number;
		category?: HistoryCategory;
		keyword?: string;
		from?: number;
		to?: number;
		key?: string;
	},
	{
		manual,
		describeTrace,
		describeContactRun,
		contactName,
	}: ReturnType<typeof useNotebookMessageContext>,
) {
	const search = normalizeSearch(keyword);
	const matches = (values: (string | undefined)[]) => searchMatches(search, ...values);
	const showItems = category !== "memory" && category !== "runs";
	const showMemories = category === "allMessages" || category === "memory";
	const showRuns = category === "allMessages" || category === "runs";
	const visible = new Map((showMemories || showRuns ? await readGroupRooms() : []).map(r => [r.id, r]));
	const rooms = new Map([...visible].map(([id, room]) => [id, room.name]));
	const itemKey = (item: NotebookItem) => `item:${item.id}`;
	const memoryKey = (memory: GroupMemory) =>
		`memory:${memory.roomId}:${memory.id}:${memory.revision}`;
	const runKey = (trace: GroupTrace) => `run:${trace.id}`;
	const contactRunKey = (run: ContactMemoryRun) => `contact-run:${run.id}`;
	const [items, revisions, traces, contactRuns] = await Promise.all([
		showItems && (!key || key.startsWith("item:"))
			? readNotebookItems(
					limit,
					from,
					to,
					(item) =>
						(!key || key === itemKey(item)) &&
						itemMatchesCategory(item, category) &&
						matches([item.text, item.file?.name, messageSticker(item.content)?.label, item.senderId && contactName(item.senderId), item.recipientId && contactName(item.recipientId)]),
				)
			: [],
		showMemories && (!key || key.startsWith("memory:"))
			? readGroupMemoryMessages(
					limit,
					from,
					to,
					(memory) =>
						visibleGroupRecord(visible.get(memory.roomId), memory) && (!key || key === memoryKey(memory)) &&
						matches([memory.topic, memory.detail, memory.scheduledFor, rooms.get(memory.roomId)]),
				)
			: [],
		showRuns && (!key || key.startsWith("run:"))
			? readRecentGroupTraces(
					limit,
					from,
					to,
					(trace) =>
						visibleGroupRecord(visible.get(trace.roomId), trace) && (!key || key === runKey(trace)) &&
						matches([describeTrace(trace), trace.model, rooms.get(trace.roomId)]),
				)
			: [],
		showRuns && (!key || key.startsWith("contact-run:"))
			? readContactMemoryRuns(
					limit,
					from,
					to,
					(run) => (!key || key === contactRunKey(run)) && matches([describeContactRun(run)]),
				)
			: [],
	]);
	const messages: NotebookMessage[] = [
		...items.map((item) => ({ kind: "item" as const, key: itemKey(item), at: item.at, item })),
		...revisions.map((memory) => ({
			kind: "memory" as const,
			key: memoryKey(memory),
			at: memory.updatedAt,
			memory,
			room: rooms.get(memory.roomId),
		})),
		...traces.map((trace) => ({
			kind: "run" as const,
			key: runKey(trace),
			at: trace.at,
			trace,
			room: rooms.get(trace.roomId),
			summary: describeTrace(trace),
		})),
		...contactRuns.map((run) => ({
			kind: "contactRun" as const,
			at: run.at,
			key: contactRunKey(run),
			run,
			room: contactName(run.contactId),
			summary: describeContactRun(run),
		})),
	];
	if (showMemories) {
		for (const memory of manual) {
			const at = memory.updatedAt ?? 0;
			const id = `manual:${memory.id}`;
			if (at >= from && at <= to && (!key || key === id) && matches([memory.text]))
				messages.push({ kind: "manual", key: id, at, memory });
		}
	}
	return messages.sort((a, b) => b.at - a.at).slice(0, limit);
}
