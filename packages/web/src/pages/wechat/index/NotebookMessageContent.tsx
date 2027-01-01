import {useAtomValue} from "jotai";
import { activeAccount } from "@/stateV2/identity";
import { profileAtom } from "@/stateV2/profile";
import { AppLink as Link } from "@/router/navigation";
import { chatLinks } from "@/services/chatHistory";
import { messageSticker } from "@/services/chatStickers";
import { contactMemoryPath } from "@/stateV2/contactMemory";
import MessageAttachment from "@/wechatComponents/Chat/MessageAttachment";
import ChatSticker from "@/wechatComponents/Chat/ChatSticker";
import SlateText from "@/wechatComponents/SlateText";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Element, Node } from "slate";
import { ContactMemoryLinks } from "../friend/ContactMemory";
import GroupMessageText from "../group/GroupMessageText";
import {
	type GroupMemory,
	type GroupTrace,
	groupMessagePath,
	groupPath,
	readGroupEventsAt,
	readGroupMemoryRevision,
} from "../group/groupState";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import { settingsHistoryBackState } from "../my/settings/SettingsHeader";
import type { NotebookMessage } from "./notebookMessages";

const mutedLink = "inline-flex min-h-9 items-center text-neutral-700 underline underline-offset-4";

function Evidence({ roomId, seqs }: { roomId: string; seqs: number[] }) {
	const query = useCallback(() => readGroupEventsAt(roomId, seqs), [roomId, seqs]);
	const rows = useLiveQueryResult(query);
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.inbox" });
	return (
		<div className="space-y-2 py-1">
			{rows?.failed && <p role="alert">{t("loadError")}</p>}
			{rows?.value?.map(
				(event) =>
					event && (
						<blockquote
							key={event.id}
							className="break-words rounded-md border-[#bcbcbc] border-l-2 bg-[#f4f4f4] p-2 text-sm"
						>
							<span className="font-medium">
								#{event.seq} · {event.actorName}
							</span>
							<GroupMessageText event={event} />
							<Link to={groupMessagePath(roomId, event.seq)} className={mutedLink}>
								{t("jumpToMessage")}
							</Link>
						</blockquote>
					),
			)}
		</div>
	);
}

function MemoryEntry({ memory, roomName }: { memory: GroupMemory; roomName?: string }) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "wechatPage.inbox" });
	const { t: group } = useTranslation(undefined, { keyPrefix: "wechatPage.group" });
	const [expanded, setExpanded] = useState(false);
	return (
		<div className="space-y-1">
			<p className="text-neutral-600 text-xs">
				{roomName} ·{" "}
				{new Intl.DateTimeFormat(i18n.resolvedLanguage, { month: "short", day: "numeric" }).format(
					memory.updatedAt,
				)}
			</p>
			<h3 className="break-words font-medium">{memory.topic}</h3>
			<p className="whitespace-pre-wrap break-words">{memory.detail}</p>
			<div className="flex flex-wrap items-center gap-x-4">
				<button
					type="button"
					className={mutedLink}
					aria-expanded={expanded}
					onClick={() => setExpanded((old) => !old)}
				>
					{t("source")}
				</button>
				<Link className={mutedLink} to={`${groupPath}/${memory.roomId}/settings`}>
					{t("revision", { count: memory.revision })}
				</Link>
				{memory.scheduledFor && (
					<Link className={mutedLink} to={`${groupPath}/${memory.roomId}/agenda`}>
						{group("agenda.title")} · {memory.scheduledFor}
					</Link>
				)}
			</div>
			{expanded && <Evidence roomId={memory.roomId} seqs={memory.sourceSeqs} />}
		</div>
	);
}

function RunDetail({ trace }: { trace: GroupTrace }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.inbox" });
	const { t: memory } = useTranslation(undefined, { keyPrefix: "wechatPage.contactMemory" });
	const query = useCallback(
		async () =>
			(
				await Promise.all(
					trace.memoryRevisions.map(({ id, revision }) =>
						readGroupMemoryRevision(trace.roomId, id, revision),
					),
				)
			).filter((memory) => memory !== undefined),
		[trace],
	);
	const memories = useLiveQueryResult(query);
	return (
		<div className="space-y-2">
			<p className="text-neutral-600 text-xs">
				{t("promptVersion", { version: trace.promptVersion })}
				{trace.model && ` · ${trace.model}`}
			</p>
			{(typeof trace.usage?.input === "number" || typeof trace.usage?.output === "number") && (
				<p className="text-neutral-600 text-xs">
					{t("tokens", { input: trace.usage.input ?? "—", output: trace.usage.output ?? "—" })}
				</p>
			)}
			<h3 className="font-medium text-sm">{t("recalled")}</h3>
			{memories?.failed && <p role="alert">{t("loadError")}</p>}
			{memories?.value?.length === 0 && <p className="text-neutral-600 text-xs">{t("noRecall")}</p>}
			<ul className="space-y-1">
				{memories?.value?.map(
					(memory) =>
						memory && (
							<li
								key={`${memory.id}:${memory.revision}`}
								className="break-words rounded bg-[#f2f2f2] p-2 text-sm"
							>
								<span className="font-medium">
									{memory.topic} · {t("revision", { count: memory.revision })}
								</span>
								<p>{memory.detail}</p>
							</li>
						),
				)}
			</ul>
			{trace.contactMemoryRefs?.length ? (
				<ContactMemoryLinks refs={trace.contactMemoryRefs} />
			) : null}
			{trace.outputSeq !== undefined && (
				<Link className={mutedLink} to={groupMessagePath(trace.roomId, trace.outputSeq)}>
					{memory("openReply")}
				</Link>
			)}
			{trace.sourceSeqs.length > 0 && (
				<>
					<h3 className="font-medium text-sm">{t("inputMessages")}</h3>
					<Evidence roomId={trace.roomId} seqs={trace.sourceSeqs} />
				</>
			)}
		</div>
	);
}

export function NotebookText({ text }: { text: string }) {
	let end = 0;
	const parts = Array.from(text.matchAll(chatLinks), (match) => {
		const start = match.index ?? 0;
		const preceding = text.slice(end, start);
		const link = match[0].replace(/[),.;!?]+$/, "");
		end = start + link.length;
		return (
			<span key={start}>
				{preceding}
				<a
					href={link}
					target="_blank"
					rel="noopener noreferrer"
					className="text-[#435d80] underline underline-offset-2"
				>
					{link}
				</a>
			</span>
		);
	});
	return (
		<p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
			{parts}
			{text.slice(end)}
		</p>
	);
}

function RunMessage({ message }: { message: Extract<NotebookMessage, { kind: "run" }> }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.inbox" });
	const [open, setOpen] = useState(false);
	return (
		<details onToggle={(event) => setOpen(event.currentTarget.open)}>
			<summary className="font-medium">{message.summary}</summary>
			<p className="mt-1 mb-2 text-neutral-600 text-xs">
				{[message.room, t("elapsed", { ms: Math.max(0, message.trace.elapsed) })]
					.filter(Boolean)
					.join(" · ")}
			</p>
			{open && <RunDetail trace={message.trace} />}
		</details>
	);
}

export function NotebookItemText({
	item,
}: { item: Extract<NotebookMessage, { kind: "item" }>["item"] }) {
	const content = item.content;
	const sticker = messageSticker(content);
	if (sticker) return <ChatSticker sticker={sticker} />;
	const hasEmoji = content?.some((paragraph) =>
		Array.from(Node.nodes(paragraph)).some(
			([node]) => Element.isElement(node) && node.type === "emoji",
		),
	);
	if (content && hasEmoji) return <SlateText content={content} />;
	return item.text ? <NotebookText text={item.text} /> : null;
}

function DeliveryParties({sender, recipient}: {sender:string; recipient:string}) {
	const {t} = useTranslation();
	const mine = sender === activeAccount;
	const profile = useAtomValue(profileAtom(mine ? recipient : sender));
	return <p className="text-xs text-neutral-600">{t(mine ? "wechatPage.exchange.fileTo" : "wechatPage.exchange.fileFrom",{name:profile?.remark || profile?.nickname || t("wechatPage.exchange.contact")})}</p>;
}

export default function NotebookMessageContent({ message }: { message: NotebookMessage }) {
	const { t } = useTranslation();
	switch (message.kind) {
		case "item":
			return (
				<div className="space-y-2">
					{message.item.senderId && message.item.recipientId && <DeliveryParties sender={message.item.senderId} recipient={message.item.recipientId}/>}
					<NotebookItemText item={message.item} />
					{message.item.file && <MessageAttachment file={message.item.file} />}
				</div>
			);
		case "memory":
			return <MemoryEntry memory={message.memory} roomName={message.room} />;
		case "manual":
			return (
				<div className="space-y-1">
					<p className="text-neutral-600 text-xs">
						{t(
							message.memory.sharedInMoments
								? "wechatPage.agent.memoryPublicTag"
								: "wechatPage.agent.memoryPrivateTag",
						)}
					</p>
					<NotebookText text={message.memory.text} />
					<Link to="/wechat/my/settings/agents/memories" className={mutedLink}>
						{t("wechatPage.agent.memories")}
					</Link>
				</div>
			);
		case "run":
			return <RunMessage message={message} />;
		case "contactRun":
			return (
				<details>
					<summary className="font-medium">{message.summary}</summary>
					<ContactMemoryLinks refs={message.run.refs} />
					{message.run.outputHref && (
						<Link to={message.run.outputHref} className={mutedLink + " mr-4"}>
							{t("wechatPage.contactMemory.openReply")}
						</Link>
					)}
					<Link
						to={contactMemoryPath(message.run.contactId)}
						state={settingsHistoryBackState}
						className={mutedLink}
					>
						{t("wechatPage.contactMemory.title")}
					</Link>
				</details>
			);
	}
}
