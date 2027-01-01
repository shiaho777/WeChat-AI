import { appDB as db } from "@/db/appDatabase";
import { directThread, messagesFor, visibleDirect } from "@/db/messageRepository";
import { MYSELF_ID } from "@/faker/wechat/user";
import { contactMemoryNotePath, conversationMessagePath, momentPath } from "@/router/paths";
import { stickerHistory } from "@/services/chatStickers";
import {
	type Concern,
	type LaterInteractions,
	laterInteractions,
} from "@/services/laterInteractions";
import { detailsForScene, similarity } from "@/services/memoryClues";
import {
	directOriginal,
	groupOriginal,
	momentOriginal,
	searchableOriginal,
} from "@/services/messageFacts";
import { worldNow } from "@/stateV2/world";
import { getSlateOriginal } from "@/wechatComponents/SlateText/utils";
import Dexie from "dexie";
import type { Descendant } from "slate";
import SparkMD5 from "spark-md5";
import {
	type RoleplayMemory,
	type RoleplayOriginal,
	roleplayMemoryLimit,
	roleplayMemorySources,
	roleplayTextLimit,
} from "../../../shared/roleplayContext";
import {
	type GroupEvent,
	groupMessagePath,
	readGroupMemoryForContact,
	readGroupRoom,
} from "../pages/wechat/group/groupState";
import { readAgentMemories } from "./agentMemories";
import {
	EConversationType,
	readConversationList,
	readDirectMatches,
	readDirectMessagesById,
} from "./conversation";
import { directCandidates } from "./directMemoryIndex";
import { accountKey, activeAccount, primaryAccount } from "./identity";
import {
	type Layer,
	type MemoryEdit,
	conceptTerms,
	factSlot,
	layerOf,
	memoryRules,
	relationshipSignal,
	sharedMilestone,
} from "./memoryLayers";
import { estimateTokens } from "./modelBudget";
import { readFeedList } from "./moments";
import { readProfiles } from "./profile";

export {
	contactMemoryPath,
	contactMemoryDirectoryPath,
	contactMemoryNotePath,
} from "@/router/paths";
export const contactMemorySources = roleplayMemorySources;
export type ContactMemorySource = (typeof contactMemorySources)[number];
type Scope = { kind: "private" } | { kind: "moments" } | { kind: "group"; roomId: string };
type Visibility = "private" | "group" | "public";
export type ContactMemoryRef = {
	layer?: Layer;
	reason?: "pinned" | "keyword" | "related" | "priority" | "context";
	id: string;
	source: ContactMemorySource;
	at: number;
	revision?: number;
	href: string;
};
export type ContactMemoryRecord = ContactMemoryRef &
	Omit<RoleplayMemory, "originals"> & {
		originals: (RoleplayOriginal & { document?: Descendant[] })[];
		visibility: Visibility;
		roomId?: string;
		replyTo?: string;
		ignored: boolean;
		pinned: boolean;
		merged?: { href: string; id: string; originals: RoleplayOriginal[] }[];
		edits?: MemoryEdit[];
		expired?: boolean;
		superseded?: string;
	};

export type ContactRecall = {
	contactId: string;
	scope: Scope;
	recent?: { ids: string[]; stamp: string; lastReplyAt?: number };
	revisited?: string[];
	dialogueIndex?: number;
	refs: { ref: ContactMemoryRef; stamp: string }[];
};
export type ContactMemoryRun = {
	owner?: string;
	outputHref?: string;
	id: string;
	contactId: string;
	at: number;
	scope: Scope["kind"];
	result: "completed" | "failed" | "discarded";
	refs: ContactMemoryRef[];
};
export const groupContactMemoryId = (roomId: string, id: string) => `group:${roomId}:${id}`;
export const groupLineMemoryId = (roomId: string, seq: number) => `group-line:${roomId}:${seq}`;
export const ignoredContactMemory = async (contactId: string) =>
	new Set(
		(await db.ignored.where("contactId").equals(accountKey(contactId)).toArray()).map(
			({ recordId }) => recordId,
		),
	);

const pinKey = (contactId: string) => accountKey(`memoryPins-${contactId}`);

export async function pinContactMemory(contactId: string, id: string, enabled: boolean) {
	const key = pinKey(contactId);
	await db.transaction("rw", db.state, async () => {
		const current = new Set((await db.state.get(key))?.value as string[] | undefined);
		if (enabled) current.add(id);
		else current.delete(id);
		await db.state.put({ key, value: [...current] });
	});
}

export async function setContactMemoryIgnored(
	contactId: string,
	recordId: string,
	ignored: boolean,
) {
	if (ignored) await db.ignored.put({ contactId: accountKey(contactId), recordId });
	else await db.ignored.delete([accountKey(contactId), recordId]);
}

export async function readContactMemory(
	contactId: string,
	scope?: Scope,
	source?: ContactMemorySource,
	selection?:
		| { ids: string[]; groupLines?: string[] }
		| {
				words: string[];
				later?: LaterInteractions;
				pairs?: boolean;
				omit?: ReadonlySet<string>;
				limit: number;
				focus?: string;
				related?: ReadonlySet<string>;
		  },
): Promise<ContactMemoryRecord[]> {
	const [rules, people, pins, ignored, groups] = await Promise.all([
		scope && scope.kind !== "private"
			? Promise.resolve({} as Awaited<ReturnType<typeof memoryRules>>)
			: memoryRules(contactId),
		readProfiles(),
		db.state.get(pinKey(contactId)),
		ignoredContactMemory(contactId),
		scope?.kind === "moments" || (source && source !== "group")
			? { events: [], lines: [], targets: new Map<string, GroupEvent>() }
			: readGroupMemoryForContact(
					contactId,
					scope?.kind === "group" ? scope.roomId : undefined,
					scope?.kind === "private" && selection
						? "ids" in selection
							? selection.groupLines
							: selection.focus
								? [selection.focus]
								: undefined
						: undefined,
				),
	]);
	const profiles = new Map(people.map((profile) => [profile.id, profile]));
	const findProfile = (id: string) => profiles.get(id);
	const profile = findProfile(contactId);
	if (!profile || contactId === MYSELF_ID) return [];
	const authorName = (id: string) => {
		const author = findProfile(id);
		return author?.remark || author?.nickname;
	};
	const contactName = profile.remark || profile.nickname;
	const speaker = (
		id: string,
		author = findProfile(id)?.nickname,
	): Pick<RoleplayOriginal, "author" | "role"> => ({
		author,
		role: id === activeAccount ? "user" : id === contactId ? "character" : undefined,
	});
	const usable = (key: string) => {
		const edit = rules[key]?.at(-1);
		return !ignored.has(key) && !edit?.mergedInto && !(edit?.expires && edit.expires <= worldNow());
	};
	const records: Omit<ContactMemoryRecord, "ignored" | "pinned">[] = [];

	if (scope?.kind !== "group" && (!source || source === "manual")) {
		const notes = (await readAgentMemories()).filter((note) =>
			note.characterIds.includes(contactId),
		);
		const sources = new Map(
			(notes.some((note) => note.sourceFeedId) ? await readFeedList([contactId]) : []).map(
				(post) => [post.id, post],
			),
		);
		for (const note of notes) {
			const origin = note.sourceFeedId ? sources.get(note.sourceFeedId) : undefined;
			if (
				!note.text.trim() ||
				(note.sourceFeedId && (!origin || ignored.has(`moment:${note.sourceFeedId}`)))
			)
				continue;
			records.push({
				id: `manual:${note.id}`,
				source: "manual",
				at: note.updatedAt ?? 0,
				revision: note.revision ?? 1,
				visibility: note.sharedInMoments && !origin?.audience ? "public" : "private",
				originals: [{ text: note.text, at: note.updatedAt }],
				href: note.sourceFeedId
					? `/wechat/moments/${encodeURIComponent(note.sourceFeedId)}`
					: contactMemoryNotePath(contactId, note.id),
			});
		}
	}
	if ((!scope || scope.kind === "private") && (!source || source === "direct")) {
		const ids =
			selection &&
			("ids" in selection
				? selection.ids
				: await directCandidates(
						contactId,
						selection.words,
						new Set(pins?.value as string[] | undefined),
						ignored,
						selection.omit,
						memoryTerms,
						selection.limit,
						rules,
						selection.pairs,
						selection.later,
					));
		const extraIds = selection
			? [
					...("words" in selection && selection.focus ? [selection.focus] : []),
					...("words" in selection && selection.related ? selection.related : []),
					...Object.keys(rules),
					...Object.values(rules).map((list) => list.at(-1)?.mergedInto ?? ""),
				]
					.filter((id) => id.startsWith("direct:"))
					.map((id) => id.slice(7))
			: [];
		const messages = ids
			? await readDirectMessagesById(contactId, [...new Set([...ids, ...extraIds])], true)
			: await readConversationList(contactId);
		const references = new Map(messages.map((m) => [m.id, m]));
		const missing = new Set(
			messages.flatMap((m) =>
				m.type === "text" && m.referenceId && !references.has(m.referenceId) ? [m.referenceId] : [],
			),
		);
		if (missing.size)
			for (const m of await readDirectMessagesById(contactId, [...missing]))
				references.set(m.id, m);
		for (const message of messages) {
			if (!message || (scope && !visibleDirect(message, contactId))) continue;
			const original = directOriginal(message);
			if (!original) continue;
			const ref =
				message.type === "text" && message.referenceId && references.get(message.referenceId);
			if (
				ref &&
				ref.id !== message.id &&
				visibleDirect(ref, contactId) &&
				usable(`direct:${ref.id}`) &&
				(ref.sendTimestamp ?? 0) <= (message.sendTimestamp ?? 0)
			)
				original.quotedRole = ref.role === "mine" ? "user" : "character";
			records.push({
				id: `direct:${message.id}`,
				replyTo:
					selection &&
					"words" in selection &&
					selection.pairs &&
					message.role === "friend" &&
					message.replyAnchor
						? `direct:${message.replyAnchor}`
						: undefined,
				source: "direct",
				visibility: "private",
				at: message.sendTimestamp ?? 0,
				originals: [
					{
						...original,
						author: message.role === "mine" ? authorName(MYSELF_ID) : contactName,
						role: message.role === "mine" ? "user" : "character",
						at: message.sendTimestamp,
						document:
							message.type === EConversationType.text && original.emoji
								? message.textContent
								: undefined,
					},
				],
				href: conversationMessagePath(contactId, message.id),
			});
		}
	}
	const groupReply = (line: GroupEvent) => {
		const seq = line.replyTo;
		if (!seq || seq >= line.seq || !usable(groupLineMemoryId(line.roomId, seq))) return;
		const parent = groups.targets.get(JSON.stringify([line.roomId, seq]));
		if (parent && parent.at <= line.at)
			return { ...speaker(parent.actorId, parent.actorName), seq };
	};
	for (const { memory, room, originals } of groups.events) {
		const { id, roomId, topic, status, scheduledFor, revision, updatedAt } = memory;
		const seq = originals.at(-1)?.seq;
		records.push({
			id: groupContactMemoryId(roomId, id),
			source: "group",
			visibility: "group",
			roomId,
			at: updatedAt,
			revision,
			event: { room, topic, revision, status, scheduledFor },
			originals: originals.map((line) => ({
				...groupOriginal(line),
				...speaker(line.actorId, line.actorName),
				replyTo: groupReply(line),
				seq: line.seq,
				at: line.at,
				sticker: stickerHistory(line.textContent),
				document: line.textContent,
			})),
			href: seq
				? groupMessagePath(roomId, seq)
				: `/wechat/groups/${encodeURIComponent(roomId)}/settings`,
		});
	}
	for (const { line, room } of groups.lines) {
		const original = groupOriginal(line);
		if (!original.text.trim() && !original.emoji?.length && !original.fact) continue;
		records.push({
			id: groupLineMemoryId(line.roomId, line.seq),
			source: "group",
			room,
			roomId: line.roomId,
			visibility: "group",
			at: line.at,
			originals: [
				{
					...original,
					...speaker(line.actorId, line.actorName),
					replyTo: groupReply(line),
					seq: line.seq,
					at: line.at,
					sticker: stickerHistory(line.textContent),
					document: original.emoji && line.textContent,
				},
			],
			href: groupMessagePath(line.roomId, line.seq),
		});
	}
	const contextLine = (key: string, original: RoleplayOriginal) => {
		const edit = rules[key]?.at(-1);
		if (!usable(key)) return [];
		return [
			edit?.correction.trim()
				? {
						...attribution(original),
						edited: true,
						at: edit.at,
						text: edit.correction.trim(),
					}
				: original,
		];
	};
	const privateView = !scope || scope.kind === "private";
	const now = worldNow();
	const authoredOnly = scope?.kind === "group";
	const wantsMoments = !source || source === "moments";
	const room = authoredOnly && wantsMoments ? await readGroupRoom(scope.roomId) : undefined;
	const viewers = authoredOnly ? room?.memberIds : [contactId];
	const feeds = wantsMoments && viewers?.includes(contactId) ? await readFeedList(viewers) : [];
	for (const feed of feeds) {
		if (feed.sendTimestamp > now) continue;
		const own = feed.userId === contactId;
		const mine = feed.userId === activeAccount;
		const comments = authoredOnly
			? []
			: (feed.comments ?? []).filter(
					(c) =>
						c.sendTimestamp <= now &&
						(c.fromUserId === contactId ||
							(privateView &&
								c.fromUserId === activeAccount &&
								(c.replyUserId === contactId || (own && !c.replyUserId)))),
				);
		if (!own && !(privateView && mine) && !comments.length) continue;
		const author = own ? profile : findProfile(feed.userId);
		if (!author) continue;
		const href = momentPath(feed.id);
		const original = momentOriginal(feed.content);
		const postId = `moment:${feed.id}`;
		const postOriginal: RoleplayOriginal = {
			...original,
			...speaker(feed.userId, author.nickname),
			post: true,
			at: feed.sendTimestamp,
		};
		if (
			(own || (privateView && mine)) &&
			(original.text.trim() || original.emoji?.length || original.fact)
		)
			records.push({
				id: postId,
				source: "moments",
				visibility: !own || feed.audience ? "private" : "public",
				at: feed.sendTimestamp,
				kind: "post",
				likedBy:
					privateView && feed.likeUserIds?.includes(own ? activeAccount : contactId)
						? own
							? "user"
							: "character"
						: undefined,
				originals: [
					{
						...postOriginal,
						document: original.emoji && feed.content.text,
					},
				],
				href,
			});
		const commentById = new Map(feed.comments?.map((c) => [c.id, c]));
		const parentOf = (c: (typeof comments)[number]) => {
			const p = c.replyCommentId && commentById.get(c.replyCommentId);
			return p &&
				p.id !== c.id &&
				p.sendTimestamp <= c.sendTimestamp &&
				c.replyUserId === p.fromUserId &&
				usable(`comment:${feed.id}:${p.id}`)
				? p
				: undefined;
		};
		const originOf = (c: (typeof comments)[number]) => {
			const to = c.replyCommentId
				? parentOf(c)?.fromUserId
				: (!c.replyUserId || c.replyUserId === feed.userId) && usable(postId)
					? feed.userId
					: undefined;
			return {
				...speaker(c.fromUserId),
				replyTo: to && findProfile(to) ? speaker(to) : undefined,
				at: c.sendTimestamp,
			};
		};
		for (const comment of comments) {
			const byUser = comment.fromUserId === activeAccount;
			const original = getSlateOriginal(comment.text);
			const context: RoleplayOriginal[] = [];
			const publicExchange = comment.generated && !comment.sceneReply && !byUser && !mine;
			if (
				privateView &&
				(mine || own || publicExchange) &&
				contextLine(postId, postOriginal).length
			) {
				context.push(...contextLine(postId, postOriginal));
				const parent = parentOf(comment);
				if (parent && comments.includes(parent))
					context.push(
						...contextLine(`comment:${feed.id}:${parent.id}`, {
							...getSlateOriginal(parent.text),
							...originOf(parent),
						}),
					);
				if (publicExchange) {
					const counterpart = feed.comments?.find(
						(c) =>
							c.generated &&
							!c.sceneReply &&
							c.fromUserId !== activeAccount &&
							c.fromUserId !== contactId &&
							c.sendTimestamp <= now &&
							(comment.replyCommentId
								? c.id === comment.replyCommentId && comment.replyUserId === c.fromUserId
								: c.fromUserId === feed.userId &&
									c.replyUserId === contactId &&
									c.replyCommentId === comment.id),
					);
					if (
						counterpart &&
						(comment.replyCommentId
							? parentOf(comment) === counterpart
							: parentOf(counterpart) === comment)
					)
						context.push(
							...contextLine(`comment:${feed.id}:${counterpart.id}`, {
								...getSlateOriginal(counterpart.text),
								...originOf(counterpart),
							}),
						);
				}
			}
			if (original.text.trim() || original.emoji?.length)
				records.push({
					id: `comment:${feed.id}:${comment.id}`,
					source: "moments",
					visibility: byUser || feed.audience ? "private" : "public",
					at: comment.sendTimestamp,
					kind: "comment",
					originals: [
						{
							...original,
							...originOf(comment),
							document: original.emoji && comment.text,
						},
						...context,
					],
					href: momentPath(feed.id, comment.id),
				});
		}
	}
	const pinned = new Set(pins?.value as string[] | undefined);
	const slots = new Map<string, string>();
	const ordered = [...records].sort((a, b) => a.at - b.at);
	const inForce = usable;
	const slotFor = (r: (typeof records)[number]) =>
		r.source === "direct" && r.originals[0]?.role === "user"
			? factSlot(rules[r.id]?.at(-1)?.correction.trim() || r.originals[0].text)
			: undefined;
	for (const r of ordered) {
		const slot = slotFor(r);
		if (slot && inForce(r.id)) slots.set(slot, r.id);
	}
	if (selection && "ids" in selection) {
		for (const slot of slots.keys()) {
			const [latest] = await readDirectMatches(
				contactId,
				(item) =>
					item.role === "mine" &&
					inForce(`direct:${item.id}`) &&
					factSlot(
						rules[`direct:${item.id}`]?.at(-1)?.correction.trim() ||
							directOriginal(item)?.text ||
							"",
					) === slot,
				1,
			);
			if (latest) slots.set(slot, `direct:${latest.id}`);
		}
	}
	const resolved: ContactMemoryRecord[] = records.map((record) => {
		const edits = rules[record.id] ?? [];
		const edit = edits.at(-1);
		const latest = slots.get(slotFor(record) ?? "");
		return {
			...record,
			edits,
			layer: edit?.layer ?? layerOf(record),
			expired: !!edit?.expires && edit.expires <= worldNow(),
			superseded: edit?.mergedInto ?? (latest && latest !== record.id ? latest : undefined),
			pinned: pinned.has(record.id),
			ignored: ignored.has(record.id),
		};
	});
	const byId = new Map(resolved.map((r) => [r.id, r]));
	for (const record of resolved) {
		const into = record.edits?.at(-1)?.mergedInto;
		if (!into || record.ignored || record.expired) continue;
		const target = byId.get(into);
		if (
			!target ||
			target.ignored ||
			target.expired ||
			target.superseded ||
			target.source !== "direct" ||
			record.source !== "direct"
		)
			continue;
		target.merged ??= [];
		target.merged.push({
			id: record.id,
			href: record.href,
			originals: effectiveOriginals(record),
		});
	}
	return resolved;
}

export async function thoughtFromHistory(contact: string, now: number, recalled: string[] = []) {
	const thread = directThread(contact);
	const [tail, pins, last] = await Promise.all([
		messagesFor(thread).reverse().limit(32).toArray(),
		db.state.get(pinKey(contact)),
		messagesFor(thread).last(),
	]);
	const end = (last?.position ?? 0) - 32;
	const start = Math.floor(Math.random() * Math.max(0, end - 16));
	const older =
		end >= 0 ? await messagesFor(thread, start, Math.min(end, start + 15)).toArray() : [];
	const past = new Set(older.map((row) => `direct:${row.id}`));
	const ids = [
		...older.map((row) => row.id),
		...tail.map((m) => m.id),
		...((pins?.value as string[] | undefined) ?? [])
			.filter((k) => k.startsWith("direct:"))
			.map((k) => k.slice(7)),
	];
	const records = await readContactMemory(contact, { kind: "private" }, "direct", { ids });
	const available = records
		.filter(
			(r) =>
				!recalled.includes(r.id) &&
				r.at <= now &&
				eligible(r, { kind: "private" }) &&
				effectiveOriginals(r).some((o) => o.role === "user" && o.text && !o.fact),
		)
		.sort(
			(a, b) =>
				Number(b.pinned) - Number(a.pinned) ||
				(b.edits?.at(-1)?.importance ?? 1) - (a.edits?.at(-1)?.importance ?? 1) ||
				Number(!!bondOf(b)) - Number(!!bondOf(a)) ||
				Number(past.has(b.id)) - Number(past.has(a.id)) ||
				b.at - a.at,
		);
	return { focus: available[0]?.id, more: available.length > 1 };
}

export async function thoughtTopic(contact: string, focus: string) {
	const source = focus.startsWith("direct:")
		? "direct"
		: focus.startsWith("group-line:")
			? "group"
			: focus.startsWith("manual:")
				? "manual"
				: "moments";
	const records = await readContactMemory(contact, { kind: "private" }, source, {
		ids: source === "direct" ? [focus.slice(7)] : [],
		groupLines: [focus],
	});
	const record = records.find((r) => r.id === focus && eligible(r, { kind: "private" }));
	return record
		? effectiveOriginals(record)
				.map((o) => o.text)
				.join(" ")
				.slice(0, 500)
		: "";
}

export async function priorityExperiences(contact: string) {
	const [pins, rules] = await Promise.all([db.state.get(pinKey(contact)), memoryRules(contact)]);
	const keys = new Set([
		...((pins?.value as string[] | undefined) ?? []),
		...Object.keys(rules).filter((id) => rules[id].at(-1)?.importance === 2),
	]);
	if (!keys.size) return [];
	const ids = [...keys].filter((id) => id.startsWith("direct:")).map((id) => id.slice(7));
	const source = ids.length === keys.size ? "direct" : undefined;
	const records = await readContactMemory(contact, { kind: "private" }, source, { ids });
	return records.flatMap((record) => {
		if (!keys.has(record.id) || !eligible(record, { kind: "private" })) return [];
		const edited = record.edits?.at(-1);
		const first = effectiveOriginals(record)[0];
		if (!first?.text || first.fact) return [];
		return [
			{ focus: record.id, at: edited?.correction.trim() ? edited.at : record.at, text: first.text },
		];
	});
}

const commonTerms =
	/^(我们|你们|他们|这个|那个|这件|那件|这里|那里|今天|昨天|明天|刚才|刚刚|怎么|什么|就是|真的|然后|一下|有点|现在|不是|知道|记得|想起|所以|那条|这条|时候|以前|当时|之前|你说|我说|你看|我想|还有|的话|的是|了吗|的事|可以|也是|觉得|可能|事情|但是|这样|一样|the|you|is|this|that|and|are|it|was)$/i;
export function memoryTerms(text: string) {
	const normalized = text.normalize("NFKC").toLowerCase();
	const tokens: string[] = normalized.match(/[a-z0-9]{2,}/g) ?? [];
	for (const phrase of normalized.match(/\p{Script=Han}+/gu) ?? []) {
		if (phrase.length === 1) tokens.push(phrase);
		for (let i = 0; i + 1 < phrase.length; i++) tokens.push(phrase.slice(i, i + 2));
	}
	return new Set([...tokens.filter((t) => !commonTerms.test(t)), ...conceptTerms(normalized)]);
}

function recallText(record: ContactMemoryRecord) {
	return effectiveOriginals(record).map(searchableOriginal).join("\n");
}
function matchesRecall(record: ContactMemoryRecord, words: string[]) {
	const index = memoryTerms(recallText(record));
	return words.some((word) => index.has(word));
}
function bondOf(record: ContactMemoryRecord) {
	if (record.source !== "direct" || record.originals[0]?.role !== "user") return;
	return relationshipSignal(effectiveOriginals(record)[0].text);
}
function rankContactMemory(
	records: ContactMemoryRecord[],
	words: string[],
	query: string,
	focus?: string,
	related?: ReadonlySet<string>,
) {
	const asksPost = /朋友圈|动态|動態|刚发的|剛發的|评论|評論|moments|post(ed)?\b|comment/i.test(
		query,
	);
	const now = worldNow();
	const hits = (value: string) => {
		const indexed = memoryTerms(value);
		return words.reduce((count, word) => count + Number(indexed.has(word)), 0);
	};
	return records
		.map((record) => {
			const value = recallText(record);
			const matches = hits(value);
			const bond = bondOf(record);
			const social = record.source === "moments";
			const hours = Math.max(0, now - record.at) / 3600000;
			const personal = record.originals[0]?.role === "user";
			const importance = record.edits?.at(-1)?.importance ?? 1;
			const stable =
				record.pinned ||
				record.id === focus ||
				related?.has(record.id) ||
				importance === 2 ||
				record.source === "manual" ||
				!!bond ||
				record.layer === "fact" ||
				record.layer === "preference" ||
				record.layer === "relationship" ||
				record.layer === "promise";
			const fading = stable ? 0 : Math.min(12, Math.log2(1 + hours / 24) * 1.6);
			const weak = !stable && !record.event && hours > 24 * 30 && matches < 2;
			const reason: ContactMemoryRef["reason"] = record.pinned
				? "pinned"
				: importance === 2
					? "priority"
					: words.some((w) => !w.startsWith("#") && value.toLowerCase().includes(w))
						? "keyword"
						: matches
							? "related"
							: "context";
			return {
				record: { ...record, reason },
				weak,
				score:
					-fading +
					Number(focus === record.id) * 100000 +
					(related?.has(record.id) ? 9 : 0) +
					Number(record.pinned) * 10000 +
					(bond === "avoidAddress" ? 14 : bond ? 8 : 0) +
					(social && asksPost ? 10 + Number(hours <= 24) * 3 : 0) +
					(matches && personal ? 2 : 0) +
					(matches && record.layer === "preference" ? 3 : 0) +
					(record.layer === "emotion" && personal ? 2 / (1 + hours / 24) : 0) +
					(record.layer === "relationship" && words.includes("#bond") ? 6 : 0) +
					5 * matches +
					(importance - 1) * 6 +
					(record.source === "manual" ? 4 : record.event ? 3 : 0),
			};
		})
		.filter((v) => !v.weak)
		.sort((a, b) => b.score - a.score || b.record.at - a.record.at)
		.map(({ record }) => record);
}

export const memoryRef = ({
	layer,
	reason,
	id,
	source,
	at,
	revision,
	href,
}: ContactMemoryRecord): ContactMemoryRef => ({ id, source, at, revision, href, layer, reason });

function eligible(record: ContactMemoryRecord, scope: Scope) {
	if (record.ignored || record.expired || record.superseded) return false;
	if (scope.kind === "private") return true;
	if (scope.kind === "moments") return record.visibility === "public";
	return (
		record.visibility === "public" ||
		(record.visibility === "group" && record.roomId === scope.roomId)
	);
}

function attribution({ author, role, replyTo, seq, post }: RoleplayOriginal) {
	return { author, role, replyTo, seq, post };
}

function effectiveOriginals(record: ContactMemoryRecord) {
	const edit = record.edits?.at(-1);
	const base: RoleplayOriginal[] = edit?.correction.trim()
		? [
				{
					text: edit.correction.trim(),
					edited: true,
					at: edit.at,
					...(record.originals.length === 1 || record.kind === "comment"
						? attribution(record.originals[0])
						: {}),
				},
			]
		: record.originals.map(({ document: _doc, ...original }) => original);
	return [...base, ...(record.merged ?? []).flatMap((r) => r.originals)];
}
const memoryPayload = (record: ContactMemoryRecord): RoleplayMemory => {
	const { source, room, kind, event, likedBy } = record;
	return {
		source,
		room,
		kind,
		likedBy,
		event,
		originals: effectiveOriginals(record).map((o) =>
			o.at ? { ...o, localTime: new Date(o.at).toLocaleString("sv-SE").slice(0, 16) } : o,
		),
	};
};
const stamp = (record: ContactMemoryRecord) =>
	SparkMD5.hash(
		JSON.stringify([
			record.at,
			record.revision,
			record.visibility,
			record.edits?.length,
			record.merged?.map((r) => r.id),
			memoryPayload(record),
		]),
	);

function laterDialogue(later: LaterInteractions, available: ContactMemoryRecord[], budget: number) {
	const byId = new Map(available.map((r) => [r.id, r]));
	const included = new Set<string>();
	let remaining = budget;
	for (const exchange of later.candidates()) {
		const records = exchange.ids.flatMap((id) => byId.get(id) ?? []);
		if (
			records.length !== exchange.ids.length ||
			included.size + records.length > 8 ||
			records.some((r) => included.has(r.id))
		)
			continue;
		if (
			records.some(
				(r) => r.merged?.length || r.edits?.at(-1)?.correction.trim() || r.originals.length !== 1,
			)
		)
			continue;
		if (records.length > 1 && records.slice(1).some((r) => r.replyTo !== records[0].id)) continue;
		const cost =
			estimateTokens(JSON.stringify(records.flatMap((r) => memoryPayload(r).originals))) + 4;
		if (cost > remaining) continue;
		for (const r of records) included.add(r.id);
		remaining -= cost;
	}
	return available.filter((r) => included.has(r.id));
}

export async function recallContactMemory(
	contactId: string,
	scope: Scope,
	query: string,
	options: {
		omit?: ReadonlySet<string>;
		source?: ContactMemorySource;
		limit?: number;
		tokens?: number;
		linked?: string;
		selective?: boolean;
		concerns?: Concern[];
		asOf?: number;
		focus?: string;
		related?: ReadonlySet<string>;
	} = {},
) {
	const words = [...memoryTerms(query)];
	const now = options.asOf ?? worldNow();
	const later =
		scope.kind === "private" && options.selective && options.concerns?.length
			? laterInteractions(options.concerns, now)
			: undefined;
	const records = await readContactMemory(contactId, scope, options.source, {
		words,
		later,
		pairs: scope.kind === "private" && options.selective,
		focus: options.focus,
		related: options.related,
		omit: options.omit,
		limit: options.limit ?? roleplayMemoryLimit,
	});
	const asksPost = /朋友圈|动态|動態|评论|評論|留言|moments?|post|comment/i.test(query);
	const comments =
		options.focus?.startsWith("moment:") &&
		/评论|評論|留言|底下|下面|回他|回她|回复|回覆/.test(query)
			? `comment:${options.focus.slice(7)}:`
			: undefined;
	const available = records.filter((record) => {
		if (!eligible(record, scope) || !record.originals.length || options.omit?.has(record.id))
			return false;
		if (
			options.asOf !== undefined &&
			(record.at > now || effectiveOriginals(record).some((o) => o.at && o.at > now))
		)
			return false;
		return true;
	});
	const social = later?.social(available);
	const grounded = options.concerns?.some((t) => t.history?.length)
		? detailsForScene(query, true)
		: undefined;
	const relevant = available.filter((record) => {
		if (
			record === social ||
			record.id === options.focus ||
			options.related?.has(record.id) ||
			record.pinned ||
			record.edits?.at(-1)?.importance === 2 ||
			bondOf(record) ||
			record.source === "manual"
		)
			return true;
		if (record.source === "direct") {
			if (
				!options.selective &&
				record.layer === "relationship" &&
				sharedMilestone(recallText(record))
			)
				return true;
		}
		if (record.source === "moments") {
			if (comments && record.id.startsWith(comments)) return true;
			if (
				!options.selective &&
				(record.originals[0]?.role !== "user" || now - record.at <= 24 * 3600000 || asksPost)
			)
				return true;
			if (options.selective && asksPost && !options.focus) return true;
		}
		if (
			record.source === "group" &&
			record.event &&
			(!options.selective ||
				(record.event.status === "active" && /约|计划|約|安排|明天|下周|周末/.test(query)))
		)
			return true;
		if (
			grounded &&
			record.source === "direct" &&
			grounded.terms.size &&
			!similarity(grounded, { text: recallText(record) })
		)
			return false;
		return matchesRecall(record, words);
	});
	const linkedHistory = social ? new Set([...(options.related ?? []), social.id]) : options.related;
	const ranked = rankContactMemory(relevant, words, query, options.focus, linkedHistory);
	const thread = comments ? ranked.find((r) => r.id.startsWith(comments)) : undefined;
	const focus = ranked.find((r) => r.id === options.focus);
	const linked = focus && ranked.find((r) => r.id === options.linked);
	const first = new Set([focus, linked, thread].filter((r): r is (typeof ranked)[number] => !!r));
	const ordered = [...first, ...ranked.filter((r) => !first.has(r))];
	if (social) {
		const index = ordered.findIndex((r) => r.id === social.id);
		const position = Math.max(first.size, 1);
		if (index > position) ordered.splice(position, 0, ...ordered.splice(index, 1));
	}
	if (scope.kind === "private" && options.selective && !options.linked) {
		const hit = ordered.find(
			(r) =>
				r.source === "direct" &&
				(r.id === options.focus || r.reason === "keyword" || r.reason === "related"),
		);
		const other =
			hit &&
			!hit.edits?.at(-1)?.correction.trim() &&
			available.find(
				(r) =>
					(hit.replyTo === r.id || r.replyTo === hit.id) && !r.edits?.at(-1)?.correction.trim(),
			);
		if (other && hit) {
			const previous = ordered.findIndex((r) => r.id === other.id);
			const index = ordered.indexOf(hit);
			if (previous > index || previous === -1) {
				if (previous !== -1) ordered.splice(previous, 1);
				ordered.splice(index + 1, 0, { ...other, reason: "context" });
			}
		}
	}
	let remaining = options.tokens ?? 2200;
	const selected: ContactMemoryRecord[] = [];
	const memories: RoleplayMemory[] = [];
	const extra: ContactMemoryRecord[] = [];
	let dialogueIndex: number | undefined;
	const limit = options.limit ?? roleplayMemoryLimit;
	const dialogue = later ? laterDialogue(later, available, Math.min(1100, remaining * 0.65)) : [];
	const queue: ((typeof ordered)[number] | "dialogue")[] = [...ordered];
	if (dialogue.length) {
		const insertion = ordered.findIndex((r) => !first.has(r) && !r.pinned);
		queue.splice(insertion < 0 ? queue.length : insertion, 0, "dialogue");
	}
	for (const record of queue) {
		if (record === "dialogue") {
			if (selected.some((r) => dialogue.some((d) => r.id === d.id))) continue;
			const memory: RoleplayMemory = {
				source: "direct",
				originals: dialogue.flatMap((r) => memoryPayload(r).originals),
			};
			const cost = estimateTokens(JSON.stringify(memory)) + 4;
			if (cost > remaining) continue;
			dialogueIndex = memories.length;
			selected.push({ ...dialogue[0], reason: "context" });
			extra.push(...dialogue.slice(1).map((r) => ({ ...r, reason: "context" as const })));
			memories.push(memory);
			remaining -= cost;
			if (memories.length >= limit) break;
			continue;
		}
		if (selected.some((r) => r.id === record.id) || extra.some((r) => r.id === record.id)) continue;
		if (record.id === options.linked && !selected.some((r) => r.id === options.focus)) continue;
		if (
			options.selective &&
			!record.pinned &&
			record.id !== options.focus &&
			record.id !== options.linked &&
			selected.some(
				(r) =>
					r.source === record.source &&
					recallText(r) === recallText(record) &&
					r.originals[0]?.role === record.originals[0]?.role &&
					!record.originals[0]?.fact &&
					!record.event,
			)
		)
			continue;
		if (
			effectiveOriginals(record).length > 8 ||
			record.originals.some(({ text }) => text.length > roleplayTextLimit)
		)
			continue;
		if (
			!record.pinned &&
			record.id !== options.focus &&
			record !== thread &&
			record.source === "moments" &&
			selected.some(
				(other) =>
					other.source === "moments" && other.href.split("?")[0] === record.href.split("?")[0],
			)
		)
			continue;
		const memory = memoryPayload(record);
		const cost = estimateTokens(JSON.stringify(memory)) + 4;
		if (cost > remaining) continue;
		selected.push(record);
		memories.push(memory);
		remaining -= cost;
		if (selected.length >= limit) break;
	}
	const recall: ContactRecall = {
		contactId,
		scope,
		dialogueIndex,
		revisited: later?.revisited(new Set([...selected, ...extra].map((r) => r.id))),
		refs: [...selected, ...extra].map((record) => ({
			ref: memoryRef(record),
			stamp: stamp(record),
		})),
	};
	return { memories, recall };
}

export async function recentMemoryState(id: string, ids: string[]) {
	const [rules, ignored] = await Promise.all([memoryRules(id), ignoredContactMemory(id)]);
	const values = ids.map((key) => {
		const edit = rules[`direct:${key}`]?.at(-1);
		return {
			key,
			edit,
			hidden: ignored.has(`direct:${key}`) || (!!edit?.expires && edit.expires <= worldNow()),
		};
	});
	return { values, check: { ids, stamp: SparkMD5.hash(JSON.stringify(values)) } };
}
export async function contactRecallIsCurrent(recall?: ContactRecall) {
	if (
		recall?.recent &&
		(await recentMemoryState(recall.contactId, recall.recent.ids)).check.stamp !==
			recall.recent.stamp
	)
		return false;
	if (!recall?.refs.length) return true;
	const refs = recall.refs.map(({ ref }) => ref);
	const source = refs.every((ref) => ref.source === refs[0].source) ? refs[0].source : undefined;
	const ids = refs.filter((ref) => ref.source === "direct").map((ref) => ref.id.slice(7));
	const current = new Map(
		(
			await readContactMemory(recall.contactId, recall.scope, source, {
				ids,
				groupLines: refs.filter((r) => r.source === "group").map((r) => r.id),
			})
		)
			.filter((record) => eligible(record, recall.scope))
			.map((record) => [record.id, record]),
	);
	return recall.refs.every(({ ref, stamp: previous }) => {
		const record = current.get(ref.id);
		return !!record && stamp(record) === previous;
	});
}

export const recordContactMemoryRun = (run: ContactMemoryRun) =>
	db.runs.put({ ...run, owner: activeAccount });
export const readContactMemoryRuns = (
	limit: number,
	from: number,
	to: number,
	matches: (run: ContactMemoryRun) => boolean,
) =>
	db.runs
		.where("at")
		.between(from, to, true, true)
		.reverse()
		.filter((run) => (run.owner ?? primaryAccount) === activeAccount && matches(run))
		.limit(limit)
		.toArray();
export const readRunsForContact = (id: string, limit = 12) =>
	db.runs
		.where("[contactId+at]")
		.between([id, Dexie.minKey], [id, Dexie.maxKey], true, true)
		.filter((run) => (run.owner ?? primaryAccount) === activeAccount)
		.reverse()
		.limit(limit)
		.toArray();
