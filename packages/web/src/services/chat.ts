import { type ThreadRef, appDB, messageKey } from "@/db/appDatabase";
import {
	assetReference,
	directMessageRows,
	directThread,
	messagesFor,
	orientDirectMessage,
	replaceDirectRows,
	storeAttachment,
	visibleDirect,
} from "@/db/messageRepository";
import i18n from "@/i18n";
import { sendGroupMessage } from "@/pages/wechat/group/groupState";
import { saveNotebookItem } from "@/pages/wechat/index/notebookStore";
import { conversationMessagePath } from "@/router/paths";
import {
	EConversationType,
	type TConversationRole,
	demoHistory,
	fromLastGenerateUpperText,
	readDirectMatches,
	readDirectMessage,
} from "@/stateV2/conversation";
import { flushDatabaseWrites, publishDurableSnapshot } from "@/stateV2/databaseAtom";
import {
	type IDialogueItem,
	getDialogueListValueSnapshot,
	withDialogueMessage,
} from "@/stateV2/dialogueList";
import { dialogueListKey, initialDialogues } from "@/stateV2/dialogueList";
import { accountKey, activeAccount, directMarker } from "@/stateV2/identity";
import { storedMoment } from "@/stateV2/moments";
import type { FavoriteAttachment } from "@/stateV2/myLibrary";
import { boundary, canTalk } from "@/stateV2/profile/access";
import { characterVoiceContent } from "@/stateV2/speechModel";
import { worldNow } from "@/stateV2/world";
import {
	getSlateOriginal,
	getSlateText,
	hasMessageContent,
} from "@/wechatComponents/SlateText/utils";
import { type StoryTicket, commitStory } from "./circleStories";
import { recordContactExchange } from "./contactWatch";
import { editDirectMessages } from "./editDirectMessages";
import { directOriginal, lastDirectTurn } from "./messageFacts";
import { type MomentChange, stageMomentChange } from "./momentActions";
import { type FollowUpChange, changeFollowUp } from "./privateFollowUp";
import { type RoleAction, stageAction } from "./roleActions";
export { acceptChatPaymentExample } from "./chatCards";
import type { IStateProfile } from "@/stateV2/profile";
import { nanoid } from "nanoid";
import type { Descendant } from "slate";
import { saveCharacterStatus } from "./characterStatus";
import { attachmentPreview, chatFileLimit } from "./chatAttachments";
import { messageSticker } from "./chatStickers";
import { mediaAttachment } from "./media";
import { type ReportDraft, commitReport, holdReports } from "./sceneReports";

type MessageDraft = {
	operation?: RoleAction;
	momentChange?: MomentChange;
	report?: ReportDraft;
	story?: StoryTicket;
	momentId?: string;
	referenceId?: string;
	replaceReply?: string[];
	replyAnchor?: string;
	id?: string;
	content: Descendant[];
	file?: File;
	attachment?: FavoriteAttachment;
	sender?: string;
	role?: TConversationRole;
	replyTo?: number;
	unread?: boolean;
	recallRunId?: string;
	statusChange?: { value: string; previous?: string };
	expectedLastId?: string;
	followUp?: FollowUpChange;
	expectedTailId?: string | null;
	emojiPreview: string;
};

const validDraft = ({ content, file, attachment }: MessageDraft) =>
	(hasMessageContent(content) || !!file || !!attachment) && (!file || file.size <= chatFileLimit);

export async function sendChatMessage(thread: ThreadRef, draft: MessageDraft) {
	if (thread.kind === "direct") return sendDirectMessages(thread.id, [draft]);
	if (draft.attachment || !validDraft(draft)) return false;
	const { content, file } = draft;
	if (thread.kind === "notebook")
		return saveNotebookItem(
			getSlateText(content),
			file,
			hasMessageContent(content) ? content : undefined,
			draft.id,
		);
	return sendGroupMessage(
		thread.id,
		draft.sender ?? "",
		content,
		draft.id ?? nanoid(),
		draft.replyTo,
		file,
	);
}

export async function sendDirectMessages(
	contactId: string,
	drafts: MessageDraft[],
	occurredAt?: number,
) {
	if (!drafts.length || !drafts.every(validDraft)) return false;
	await flushDatabaseWrites();
	const prepared = await Promise.all(
		drafts.map(async ({ file, ...draft }) => {
			const reference = file && (await assetReference(file));
			return {
				...draft,
				file,
				reference,
				attachment: reference ? mediaAttachment(reference) : draft.attachment,
			};
		}),
	);
	const marker = directMarker(contactId);
	const dialogue = getDialogueListValueSnapshot();
	const timestamp = occurredAt ?? worldNow();
	if (occurredAt !== undefined && (!Number.isFinite(occurredAt) || occurredAt > worldNow()))
		return false;
	const result = await appDB.transaction(
		"rw",
		[
			appDB.messages,
			appDB.state,
			appDB.assets,
			appDB.runs,
			appDB.ignored,
			...(prepared.some((d) => d.story || d.operation) ? [appDB.rooms] : []),
		],
		async () => {
			for (const d of prepared) {
				if (!d.momentId) continue;
				const post = await storedMoment(d.momentId, contactId);
				if (
					d.role !== "mine" ||
					!post ||
					post.userId !== contactId ||
					post.sendTimestamp > timestamp
				)
					return false;
			}
			const thread = directThread(contactId);
			const replace = prepared[0].replaceReply;
			let tail = await messagesFor(thread).last();
			if (occurredAt !== undefined && (tail?.at ?? 0) > occurredAt) return false;
			let replaced: string[] = [];
			if (replace?.length) {
				const rows = await messagesFor(thread)
					.reverse()
					.limit(replace.length + 2)
					.toArray();
				const status = rows[replace.length];
				const count =
					replace.length +
					Number(
						status?.kind === "direct" &&
							status.message.type === "centerText" &&
							status.id === `${replace.at(-1)}:status`,
					);
				if (
					rows.length < count + 1 ||
					replace.some((id, i) => {
						const row = rows[i];
						return (
							row.kind !== "direct" ||
							row.id !== id ||
							orientDirectMessage(contactId, row.message).role !== "friend" ||
							!visibleDirect(row.message) ||
							!["text", "voice"].includes(row.message.type)
						);
					}) ||
					rows[count]?.id !== prepared[0].expectedLastId
				)
					return false;
				replaced = rows.slice(0, count).map((row) => row.key);
				tail = rows[count];
			}

			const current =
				tail?.kind === "direct"
					? [orientDirectMessage(contactId, tail.message)]
					: (await appDB.state.get(marker))
						? []
						: demoHistory(contactId);
			const profiles = (await appDB.state.get("allProfiles"))?.value as IStateProfile[] | undefined;
			if (
				profiles &&
				(!profiles.some((person) => person.id === contactId) ||
					!profiles.some((person) => person.id === activeAccount))
			)
				return false;
			if (
				profiles &&
				(!canTalk(profiles, contactId) ||
					(occurredAt !== undefined &&
						[boundary(profiles, contactId), boundary(profiles, activeAccount, contactId)].some(
							(edge) => edge && edge.at > timestamp,
						)))
			)
				return false;
			const persisted = await appDB.state.get(dialogueListKey);
			let list = (persisted?.value as IDialogueItem[] | undefined) ?? dialogue;
			const peerKey = accountKey("dialogueList", contactId);
			const peerState = await appDB.state.get(peerKey);
			let peerList =
				(peerState?.value as IDialogueItem[] | undefined) ?? initialDialogues(contactId);
			let updatedProfiles: Awaited<ReturnType<typeof saveCharacterStatus>>;
			const next = [...current];
			const assets: typeof prepared = [];
			for (const draft of prepared) {
				const id = draft.id ?? nanoid(8);
				if (draft.referenceId && !(await readDirectMessage(contactId, draft.referenceId)))
					return false;
				if (
					next.some((message) => message.id === id) ||
					(tail && (await appDB.messages.get(messageKey(thread, id))))
				)
					continue;
				if (
					draft.expectedLastId &&
					(
						lastDirectTurn(next.filter((m) => visibleDirect(m))) ??
						(await readDirectMatches(contactId, (item) => !!directOriginal(item), 1))[0]
					)?.id !== draft.expectedLastId
				)
					return false;
				if (
					draft.expectedTailId !== undefined &&
					((next.at(-1) && !visibleDirect(next.at(-1)!)
						? (await readDirectMatches(contactId, () => true, 1))[0]?.id
						: next.at(-1)?.id) ?? null) !== draft.expectedTailId
				)
					return false;

				if (draft.followUp) {
					for (const part of [draft.followUp, ...(draft.followUp.more ?? [])]) {
						const source =
							part.fromSource ??
							(part.next && {
								id: part.next.sourceId,
								quote: part.next.quote,
							});
						if (source) {
							const item =
								current.find((item) => item.id === source.id && visibleDirect(item)) ??
								(await readDirectMessage(contactId, source.id));
							if (
								!item ||
								item.role !== "mine" ||
								!directOriginal(item)?.text.includes(source.quote) ||
								(await appDB.ignored.get([accountKey(contactId), `direct:${source.id}`]))
							)
								return false;
						}
					}
					if (!(await changeFollowUp(contactId, draft.followUp))) return false;
				}
				if (draft.statusChange) {
					updatedProfiles = await saveCharacterStatus(contactId, draft.statusChange);
					const actor = updatedProfiles?.find((profile) => profile.id === contactId);
					if (actor)
						next.push({
							type: EConversationType.centerText,
							id: `${id}:status`,
							role: "friend",
							sendTimestamp: timestamp,
							simpleContent: i18n.t("wechatPage.life.statusChanged", {
								name: actor.nickname,
								status: actor.status,
							}),
						});
				}
				const original = getSlateOriginal(draft.content);
				if (draft.role !== "friend") await holdReports(contactId, original.text, timestamp);
				const sticker = messageSticker(draft.content);
				const spoken =
					draft.role === "friend" && !draft.attachment && !sticker && !original.emoji?.length
						? characterVoiceContent(contactId, original.text)
						: undefined;
				next.push({
					...(spoken ?? {
						type: EConversationType.text,
						referenceId: draft.referenceId,
						momentId: draft.momentId,
						textContent: draft.content,
						favoriteAttachment: draft.attachment,
					}),
					id,
					role: draft.role ?? "mine",
					replyAnchor: draft.replyAnchor,
					managedMomentId: draft.momentChange?.target.id,
					sendTimestamp: timestamp,
					upperText: fromLastGenerateUpperText(next, timestamp),
				});
				const preview = spoken
					? i18n.t("speech.inboxPreview")
					: original.text.trim() ||
						attachmentPreview(draft.attachment) ||
						sticker?.label ||
						draft.emojiPreview;
				list = withDialogueMessage(list, contactId, preview, timestamp, draft.unread);
				peerList = withDialogueMessage(
					peerList,
					activeAccount,
					preview,
					timestamp,
					draft.role !== "friend",
				);
				if (draft.recallRunId)
					await appDB.runs.update(draft.recallRunId, {
						outputHref: conversationMessagePath(contactId, id),
					});
				assets.push(draft);
			}
			if (next.length === current.length) return;
			await recordContactExchange(
				contactId,
				timestamp,
				assets.some((d) => d.role !== "friend"),
				profiles?.find((p) => p.id === contactId)?.roleplay,
			);
			for (const draft of assets)
				if (
					draft.story &&
					(draft.story.via !== "chat" ||
						draft.story.actor !== contactId ||
						!draft.id ||
						!(await commitStory(draft.story, draft.id, getSlateText(draft.content), timestamp)))
				)
					throw new Error("Story is no longer available");

			for (const { reference, file } of assets)
				if (reference && file) await storeAttachment(reference, file);
			const op = assets[0]?.operation;
			if (op) {
				const source = assets[0];
				if (
					source.role !== "friend" ||
					!source.id ||
					replace?.length ||
					source.momentChange ||
					(occurredAt !== undefined &&
						(!source.id.startsWith("agent-auto-") || op.op === "connect" || op.group))
				)
					throw Error("Invalid operation");
				const effect = await stageAction(op, contactId, `${source.id}:wechat`, timestamp);
				if (effect.profiles) updatedProfiles = effect.profiles;
				if (effect.card) {
					next.push(effect.card);
					const preview = i18n.t(
						`wechatPage.messageActions.${op.op === "card" ? "contactCard" : op.op}`,
					);
					list = list.map((d) => (d.friendId === contactId ? { ...d, lastMessage: preview } : d));
					peerList = peerList.map((d) =>
						d.friendId === activeAccount ? { ...d, lastMessage: preview } : d,
					);
				}
			}
			if (!tail && current.length) await replaceDirectRows(contactId, next);
			else {
				if (replaced.length) await appDB.messages.bulkDelete(replaced);
				const adds = directMessageRows(contactId, next.slice(current.length));
				await appDB.messages.bulkAdd(
					adds.map((row, index) => ({ ...row, position: (tail?.position ?? -1) + 1 + index })),
				);
			}
			const first = assets[0];
			if (
				first?.role === "friend" &&
				first.id &&
				first.report &&
				first.report.source === first.replyAnchor &&
				profiles
			)
				await commitReport(contactId, first.report, first.id, timestamp, profiles);
			const change = first?.momentChange;
			if (
				change &&
				(first.role !== "friend" ||
					change.target.person !== activeAccount ||
					!first.expectedLastId ||
					first.replyAnchor !== first.expectedLastId ||
					replace?.length ||
					current.at(-1)?.role !== "mine")
			)
				throw Error("Invalid moment request");
			const feeds = change && (await stageMomentChange(contactId, change, timestamp));
			await appDB.state.bulkPut([
				...(feeds ? [{ key: "feedList", value: feeds }] : []),
				{ key: marker, value: true },
				{ key: dialogueListKey, value: list },
				...(peerKey === dialogueListKey ? [] : [{ key: peerKey, value: peerList }]),
			]);
			return { list, updatedProfiles, feeds };
		},
	);
	if (result === false) return false;
	if (result) {
		if (result.feeds) publishDurableSnapshot("feedList", result.feeds);
		if (result.updatedProfiles) publishDurableSnapshot("allProfiles", result.updatedProfiles);
		publishDurableSnapshot(dialogueListKey, result.list);
		if (occurredAt === undefined) window.dispatchEvent(new Event("life-change"));
		const incoming = prepared.find(
			(d) => d.role === "friend" && d.unread && d.id && !d.replaceReply,
		);
		const row = result.list.find((d) => d.friendId === contactId);
		if (incoming && occurredAt === undefined && !row?.isMuted && row?.lastMessage)
			window.dispatchEvent(
				new CustomEvent("character-message", {
					detail: { actor: contactId, message: incoming.id, body: row.lastMessage },
				}),
			);
	}
	return true;
}

export function appendTickle(contactId: string, text: string, self: boolean) {
	return editDirectMessages(
		contactId,
		(items, people) =>
			!canTalk(people, contactId)
				? undefined
				: [
						...items,
						{
							type: EConversationType.centerText,
							id: nanoid(8),
							sendTimestamp: worldNow(),
							role: "mine",
							simpleContent: text,
							upperText: fromLastGenerateUpperText(items),
							extraClassName: self ? "text-black/70 font-bold" : "",
						},
					],
		text,
	);
}

export function markVoicePlayed(contactId: string, messageId: string) {
	return editDirectMessages(contactId, (items) => {
		const index = items.findIndex((item) => item.id === messageId);
		const voice = items[index];
		if (voice?.type !== EConversationType.voice || voice.role !== "friend" || voice.isRead) return;
		const next = [...items];
		next[index] = { ...voice, isRead: true };
		return next;
	});
}
