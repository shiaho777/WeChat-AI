import { selectChatStickers, stickerHistory } from "@/services/chatStickers";
import { groupOriginal } from "@/services/messageFacts";
import { sharedStarterTies } from "@/services/starterTies";
import { memoryTerms } from "@/stateV2/contactMemory";
import { estimateTokens, roleplayMemoryBudget } from "@/stateV2/modelBudget";
import type { RoleplayRequest } from "@/stateV2/modelRequest";
import type { IStateProfile } from "@/stateV2/profile";
import { getMyProfileValueSnapshot, getProfileValueSnapshot } from "@/stateV2/profile";
import type { RoleplayModel } from "@/stateV2/roleplayModel";
import { getSlateOriginal } from "@/wechatComponents/SlateText/utils";
import { z } from "zod";
import { pledgeIn } from "../../../../../shared/speechAttribution";
import { characterContext } from "../characters/card";
import {
	type GroupEvent,
	type GroupMemory,
	type GroupMemorySources,
	type GroupRoom,
	groupDateKey,
	groupMessageLimit,
	participants,
} from "./groupState";

export const groupPromptVersion = 13;
export const indexBatchSize = 6;

const memoryDraft = z.object({
	topic: z.string().trim().min(2).max(80),
	detail: z.string().trim().min(2).max(300),
	status: z.enum(["active", "resolved", "cancelled"]),
	scheduledFor: z
		.string()
		.regex(/^\d{4}-\d{2}-\d{2}$/)
		.refine((value) => {
			const timestamp = Date.parse(value);
			return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
		})
		.nullable()
		.optional(),
	evidence: z
		.array(z.object({ seq: z.number().int().positive(), quote: z.string().trim().min(2).max(180) }))
		.min(1)
		.max(8),
	updatesId: z.string().optional(),
});

const memoryResult = z.object({ events: z.array(memoryDraft).max(6) });
const turnResult = z.discriminatedUnion("action", [
	z.object({
		action: z.literal("speak"),
		claimGift: z.boolean().optional(),
		text: z
			.string()
			.max(groupMessageLimit)
			.refine((text) => !!text.trim()),
	}),
	z.object({ action: z.literal("pass"), claimGift: z.boolean().optional() }),
	z.object({
		action: z.literal("private"),
		recipientId: z.string().min(1),
		text: z.string().trim().min(1).max(groupMessageLimit),
	}),
]);

export function decodeGroupTurn(text: string) {
	return turnResult.parse(decodeJSON(text));
}

function decodeJSON(text: string): unknown {
	return JSON.parse(text.replace(/^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/i, "$1"));
}

export function groupProfileName(profile: IStateProfile) {
	return (profile.remark?.trim() || profile.nickname.trim() || "角色").slice(0, 36);
}

const normalizeTopic = (text: string) =>
	text
		.normalize("NFKC")
		.toLowerCase()
		.replace(/[\p{P}\s]/gu, "");

function rankGroupMemories(
	memories: GroupMemory[],
	query: string,
	originalText?: (memory: GroupMemory) => string,
) {
	const queryTerms = memoryTerms(query);
	return memories
		.map((memory) => {
			const keywords = originalText ? new Set<string>() : memoryTerms(memory.topic);
			const detail = memoryTerms(originalText ? originalText(memory) : memory.detail);
			let score = memory.status === "active" ? 1 : 0;
			for (const term of queryTerms) {
				if (keywords.has(term)) score += 4;
				else if (detail.has(term)) score++;
			}
			return { memory, score };
		})
		.sort((a, b) => b.score - a.score || b.memory.updatedAt - a.memory.updatedAt)
		.map(({ memory }) => memory);
}

export function selectGroupSpeaker(
	room: GroupRoom,
	recent: GroupEvent[],
	profiles: IStateProfile[],
	relatedSpeaker?: string,
) {
	const last = recent[recent.length - 1];
	const candidates = profiles.filter(
		({ id }) =>
			(room.plan.kind === "opening" || id !== last?.actorId) && !room.plan.spokenIds.includes(id),
	);
	const mention = candidates
		.flatMap((profile) =>
			[room.aliases?.[profile.id] || "", groupProfileName(profile), profile.nickname.trim()]
				.filter(Boolean)
				.map((name) => ({ profile, name })),
		)
		.filter(({ name }) => last?.text.includes(`@${name}`))
		.sort((a, b) => b.name.length - a.name.length)[0];
	if (mention && room.plan.kind !== "opening") return mention.profile;
	const available = candidates.filter(({ id }) => (room.behaviors?.[id]?.minutes ?? 0) >= 0);
	const related = available.find(({ id }) => id === relatedSpeaker);
	if (related) return related;
	const lastSpoken = new Map(recent.map((event) => [event.actorId, event.seq]));
 const query=(last?.text??'').normalize('NFKC').toLowerCase();
 const terms=new Set(query.match(/[a-z]{3,}|[\p{Script=Han}](?=[\p{Script=Han}])/gu)?.filter(t=>t.length>1));
 for(const m of query.matchAll(/(?=([\p{Script=Han}]{2}))/gu))if(!/^(什么|我们|这个|那个|怎么|知道|一下|有人)$/.test(m[1]))terms.add(m[1]);
 const score=(p:IStateProfile)=>{
  const skills=p.roleplay?.persona.toLowerCase()??'';
  return [...terms].reduce((n,t)=>n+Number(skills.includes(t)),0);
 };
 const first=available.sort((a,b)=>score(b)-score(a)||(lastSpoken.get(a.id)??0)-(lastSpoken.get(b.id)??0))[0];
 if(room.plan.kind==='user'&&!room.plan.chosen&&!room.plan.responding&&room.plan.spokenIds.length&&(room.plan.spokenIds.length>=2||!first||!score(first)))return;
 return first;
}

function takeWithinBudget<T>(entries: T[], tokenLimit: number, characterLimit: number) {
	const selected: T[] = [];
	let remaining = tokenLimit;
	let remainingCharacters = characterLimit;
	for (const entry of entries) {
		const encoded = JSON.stringify(entry);
		const cost = estimateTokens(encoded) + 2;
		if (cost <= remaining && encoded.length + 2 <= remainingCharacters) {
			remaining -= cost;
			remainingCharacters -= encoded.length + 2;
			selected.push(entry);
		}
	}
	return selected;
}

export function eventRenderer(room: GroupRoom, visible: GroupEvent[]) {
	const members = participants(room);
	const lookup = new Map(visible.filter((e) => e.roomId === room.id).map((e) => [e.seq, e]));
	const member = (id: string) => members.indexOf(id) + 1 || undefined;
	const names = new Map<string, Set<string>>();
	const addName = (name: string | undefined, id: string) => {
		if (!name) return;
		const ids = names.get(name) ?? new Set<string>();
		ids.add(id);
		names.set(name, ids);
	};
	for (const id of members) {
		addName(room.aliases?.[id], id);
		addName(getProfileValueSnapshot(id)?.nickname, id);
	}
	for (const line of lookup.values()) addName(line.actorName, line.actorId);
	return (event: GroupEvent) => {
		const parent =
			event.replyTo && event.replyTo < event.seq ? lookup.get(event.replyTo) : undefined;
		const promise = event.card ? undefined : pledgeIn(event.text);
		const targets = promise?.possibleName ? names.get(promise.possibleName) : undefined;
		const to =
			targets?.size === 1 && !targets.has(event.actorId) ? member([...targets][0]) : undefined;
		return eventData(
			event,
			promise
				? { speaker: event.actorName, member: member(event.actorId), toMember: to }
				: undefined,
			member(event.actorId),
			parent && parent.at <= event.at
				? { speaker: parent.actorName, member: member(parent.actorId) }
				: undefined,
		);
	};
}
function eventData(
	event: GroupEvent,
	promisor?: { speaker: string; member?: number; toMember?: number },
	member?: number,
	replyingTo?: { speaker: string; member?: number },
) {
	return {
		seq: event.seq,
		speaker: event.actorName,
		member,
		promisor,
		replyingTo,
		at: new Date(event.at).toISOString(),
		localTime: new Date(event.at).toLocaleString("sv-SE"),
		text: event.text,
		attachmentName: event.speech ? undefined : event.attachment?.name,
		fact: (event.card || event.speech) && groupOriginal(event).fact,
		emoji: event.textContent ? getSlateOriginal(event.textContent).emoji : undefined,
		sticker: stickerHistory(event.textContent),
		replyTo: event.replyTo,
	};
}

function indexMemoryData(memory: GroupMemory) {
	return {
		id: memory.id,
		revision: memory.revision,
		topic: memory.topic,
		detail: memory.detail,
		status: memory.status,
		scheduledFor: memory.scheduledFor,
		sourceSeqs: memory.sourceSeqs,
	};
}

function turnMemoryData(
	{ memory, originals }: GroupMemorySources,
	limit: number,
	render: ReturnType<typeof eventRenderer>,
) {
	const { id, revision, topic, status, scheduledFor } = memory;
	const evidence = takeWithinBudget(originals.map(render).reverse(), limit, limit).reverse();
	if (!evidence.length) return;
	return { id, revision, topic, status, scheduledFor, originals: evidence };
}

const reasons = {
	opening:
		"想想现在有什么真想和这群人说的。可以接着之前的事聊，也可以聊自己的近况。群里安静很自然，没话想说就 pass，不用找话题。",
	reply: "承接最新的群消息，补充这个角色自己的反应或信息。群里无需人人表态。",
	user: "优先回应用户最近发在群里的消息。先弄清用户在问什么，再用角色自己的语气说话。",
};

export function groupTurnContext(
	room: GroupRoom,
	profile: IStateProfile,
	recent: GroupEvent[],
	memories: GroupMemorySources[],
	now: number,
	{
		quoted,
		tone,
		followUp,
		privateContacts,
		visualObservation,
		claimableGift,
		model,
	}: {
		quoted?: GroupEvent;
		tone?: string;
		followUp?: GroupMemory;
		model?: RoleplayModel | null;
		privateContacts?: { id: string; name: string }[];
		visualObservation?: { seq: number; description: string };
		claimableGift?: { seq: number; sender: string; note: string };
	} = {},
) {
	const query = recent
		.slice(room.plan.kind === "opening" ? -2 : -5)
		.map((event) => event.text)
		.concat(quoted?.text ?? "")
		.join("\n");
	const last = recent[recent.length - 1];
	const render = eventRenderer(room, [
		...memories.flatMap((m) => m.originals),
		...recent,
		...(quoted ? [quoted] : []),
	]);
	const required = {
		yourMember: participants(room).indexOf(profile.id) + 1 || undefined,
		group: room.name,
		claimableGift,
		visualObservation,
		privateContacts: privateContacts?.length ? privateContacts : undefined,
		speaker: room.aliases?.[profile.id] || groupProfileName(profile),
		announcement: room.announcement || undefined,
		relationships: room.behaviors?.[profile.id]?.relationship || undefined,
		tone,
		sharedHistory: sharedStarterTies(
			profile,
			participants(room),
			getProfileValueSnapshot,
			room.aliases,
		),
		reason: quoted
			? "用户引用了一条群消息。结合 quoted 和用户新写的内容回答，区分引用原文和现在的问题。"
			: reasons[room.plan.kind],
		now: new Date(now).toISOString(),
		localDate: new Date(now).toLocaleString(),
		today: groupDateKey(now),
		anchor: room.plan.anchor,
		quoted: quoted && render(quoted),
		history: last ? [render(last)] : [],
	};
	const requiredText = JSON.stringify(required);
	const request: RoleplayRequest = {
		name: required.speaker,
		...characterContext(
			profile.roleplay ?? { enabled: true, persona: "群聊成员" },
			required.speaker,
			getMyProfileValueSnapshot()?.nickname ?? "我",
			recent.map((event) => event.text),
		),
		purpose: "group-turn",
		status:
			profile.roleplay?.autoStatus === false ? undefined : (profile.status ?? "").slice(0, 120),
		outputLimit: 1536,
		messages: [{ role: "user", content: requiredText }],
	};
	const availableForStickers = roleplayMemoryBudget(request, model);
	if (profile.roleplay?.stickersEnabled !== false && availableForStickers >= 480) {
		request.stickers = selectChatStickers(
			query || room.name,
			recent.slice(-8).flatMap(({ textContent }) => stickerHistory(textContent)?.id ?? []),
			`${profile.id}:${room.head}`,
			Math.min(12, Math.floor((availableForStickers - 350) / 30)),
		);
	}
	const available = Math.min(3900 - requiredText.length, roleplayMemoryBudget(request, model));
	const followUpSource = memories.find(({ memory }) => memory.id === followUp?.id);
	const focus =
		followUpSource && turnMemoryData(followUpSource, Math.min(1450, available - 250), render);
	const base = focus
		? {
				...required,
				reason:
					"临近一个已经确认的群内约定。用角色自己的语气问进展或确认细节。以 followUp 中的当前约定原文和日期为依据。不确认计划已经发生，不编造新的安排。",
				followUp: focus,
			}
		: required;
	const spare = Math.max(0, available - (JSON.stringify(base).length - requiredText.length) - 40);
	const byId = new Map(memories.map((entry) => [entry.memory.id, entry]));
	const memoryBudget = Math.min(1450, spare);
	const ranked = rankGroupMemories(
		memories.map(({ memory }) => memory),
		query,
		({ id }) =>
			byId
				.get(id)
				?.originals.map(({ text }) => text)
				.join("\n") ?? "",
	)
		.filter(({ id }) => id !== focus?.id)
		.slice(0, 5)
		.flatMap((memory) => {
			const source = byId.get(memory.id);
			const data = source && turnMemoryData(source, Math.max(0, memoryBudget - 160), render);
			return data ? [data] : [];
		});
	const contextMemories = takeWithinBudget(ranked, 1150, memoryBudget);
	const older = takeWithinBudget(
		recent
			.slice(0, -1)
			.filter(({ seq }) => seq !== quoted?.seq)
			.reverse()
			.map(render),
		1260,
		Math.min(1300, Math.max(0, spare - JSON.stringify(contextMemories).length - 20)),
	).reverse();
	const history = [...older, ...base.history];
	const memoryRevisions = focus ? [focus, ...contextMemories] : contextMemories;
	request.messages[0].content = JSON.stringify({ ...base, history, memories: contextMemories });
	return {
		request,
		sourceSeqs: [
			...new Set([
				...(quoted ? [quoted.seq] : []),
				...history.map(({ seq }) => seq),
				...memoryRevisions.flatMap(({ originals }) => originals.map(({ seq }) => seq)),
			]),
		],
		memoryRevisions,
		followUp: focus,
	};
}

export function groupIndexContext(room: GroupRoom, batch: GroupEvent[], memories: GroupMemory[]) {
	const render = eventRenderer(room, batch);
	const newFrom = room.index.through + 1;
	const events: ReturnType<typeof eventData>[] = [];
	let chars = 0;
	for (const event of batch.filter(({ seq }) => seq >= newFrom)) {
		const data = render(event);
		const cost = JSON.stringify(data).length + 2;
		if (events.length && chars + cost > 2500) break;
		events.push(data);
		chars += cost;
	}
	const through = events[events.length - 1]?.seq ?? room.index.through;
	const previous = takeWithinBudget(
		batch.filter(({ seq }) => seq < newFrom).map(render),
		390,
		Math.max(0, 2750 - chars),
	);
	const visibleEvents = [...previous, ...events];
	const query = visibleEvents.map(({ text }) => text).join("\n");
	const contextMemories = takeWithinBudget(
		rankGroupMemories(memories, query).slice(0, 7).map(indexMemoryData),
		650,
		750,
	);
	const request: RoleplayRequest = {
		name: "群聊事件记录员",
		persona: "忠实记录这个群聊里的可验证事实。",
		purpose: "group-memory",
		outputLimit: 2200,
		messages: [
			{
				role: "user",
				content: JSON.stringify({
					group: room.name,
					newFrom,
					events: visibleEvents,
					memories: contextMemories,
				}),
			},
		],
	};
	return { request, through, visibleEvents, memoryRevisions: contextMemories };
}

export function projectGroupMemories(
	room: GroupRoom,
	batch: ReturnType<typeof eventData>[],
	existing: GroupMemory[],
	visibleMemoryIds: Set<string>,
	text: string,
) {
	const draft = memoryResult.parse(decodeJSON(text));
	const bySeq = new Map(batch.map((event) => [event.seq, event]));
	const projected = new Map(existing.map((memory) => [memory.id, memory]));
	const changed = new Map<string, GroupMemory>();
	for (const [index, entry] of draft.events.entries()) {
		if (entry.evidence.some(({ seq, quote }) => !bySeq.get(seq)?.text.includes(quote))) continue;
		const seqs = [...new Set(entry.evidence.map(({ seq }) => seq))].sort((a, b) => a - b);
		const newest = bySeq.get(seqs[seqs.length - 1]);
		if (!newest || newest.seq <= room.index.through) continue;
		let previous = [...projected.values()].find(
			(memory) => normalizeTopic(memory.topic) === normalizeTopic(entry.topic),
		);
		if (entry.updatesId) {
			if (!visibleMemoryIds.has(entry.updatesId)) continue;
			previous = projected.get(entry.updatesId);
		}
		const scheduledFor =
			entry.scheduledFor === undefined ? previous?.scheduledFor : entry.scheduledFor ?? undefined;
		if (
			previous &&
			(newest.seq < Math.max(...previous.sourceSeqs) ||
				(previous.detail === entry.detail &&
					previous.status === entry.status &&
					previous.scheduledFor === scheduledFor))
		)
			continue;
		const id = previous?.id ?? `event-${newest.seq}-${index}`;
		const revision = changed.get(id)?.revision ?? (previous?.revision ?? 0) + 1;
		const memory: GroupMemory = {
			roomId: room.id,
			id,
			revision,
			topic: previous?.topic ?? entry.topic,
			detail: entry.detail,
			status: entry.status,
			scheduledFor,
			sourceSeqs: seqs,
			updatedAt: Date.parse(newest.at),
		};
		projected.set(id, memory);
		changed.set(id, memory);
	}
	return [...changed.values()];
}
