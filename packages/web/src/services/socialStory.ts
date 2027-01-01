import { canShareDetail as detailAllowed } from "../../../shared/offlineLife";
export { detailAllowed };
import { worldNow } from "@/stateV2/world";
import { messageBubbles } from "../../../shared/characterVoice";
import { decodeChatSticker } from "./chatStickers";
import { socialFeeling } from "./emotionalContinuity";
import { localTime } from "./privateFollowUp";
import { recentSpan } from "./sceneMemory";

export const feelings = [
	"calm",
	"curious",
	"delighted",
	"grateful",
	"worried",
	"awkward",
	"hurt",
	"annoyed",
	"relieved",
	"tired",
] as const;
export const shifts = ["trust", "disagree", "distance", "repair", "support"] as const;
const moves = ["propose", "accept", "advance", "finish", "cancel"] as const;
export type Feeling = (typeof feelings)[number];
export type Sharing = "off" | "chat" | "both";
export type StoryDetail = {
	start: number;
	length: number;
	scope: "chat" | "both";
	told?: { via: "chat" | "moment"; id: string; at: number };
};
export type StoryMark = {
	lasting?: true;
	shareTogether?: true;
	detail?: StoryDetail;
	id: string;
	actor: string;
	target?: string;
	at: number;
	feeling?: Feeling;
	shift?: (typeof shifts)[number];
	move?: (typeof moves)[number];
	root?: string;
	after?: string;
	due?: number;
};
export type StoryLine = { id: string; actor: string; at: number; text: string };
export type Circle = {
	sharing?: Sharing;
	feedback?: boolean;
	owner: string;
	premise: string;
	publicTopic: string;
	sideChats: boolean;
	next: number;
	remaining: number;
	preferred?: string;
	excluded?: string[];
	marks: StoryMark[];
};

function validDetail(d: StoryDetail) {
	return (
		!!d &&
		Number.isInteger(d.start) &&
		d.start >= 0 &&
		Number.isInteger(d.length) &&
		d.length >= 2 &&
		d.length <= 24 &&
		d.start + d.length <= 500 &&
		(d.scope === "chat" || d.scope === "both") &&
		(d.told === undefined ||
			(!!d.told &&
				["chat", "moment"].includes(d.told.via) &&
				typeof d.told.id === "string" &&
				Number.isFinite(d.told.at)))
	);
}
export function validMarks(value: unknown): value is StoryMark[] {
	return (
		Array.isArray(value) &&
		value.filter((m) => !m?.lasting).length <= 64 &&
		value.every(
			(m) =>
				m &&
				typeof m.id === "string" &&
				(m.detail === undefined || validDetail(m.detail)) &&
				(m.shareTogether === undefined ||
					(m.shareTogether === true && !!m.move && !!m.target && !!m.root)) &&
				typeof m.actor === "string" &&
				Number.isFinite(m.at) &&
				(m.target === undefined || typeof m.target === "string") &&
				(m.root === undefined || typeof m.root === "string") &&
				(m.after === undefined ||
					(typeof m.after === "string" && m.move === "propose" && m.after !== m.id)) &&
				(m.move === undefined || moves.includes(m.move)) &&
				(m.shift === undefined || shifts.includes(m.shift)) &&
				(m.lasting === undefined ||
					(m.lasting === true && !!m.shift && !!m.target && m.target !== m.actor)) &&
				(m.feeling === undefined || feelings.includes(m.feeling)) &&
				(m.due === undefined || Number.isFinite(m.due)),
		)
	);
}
export function validCircle(c: Circle) {
	return (
		!!c &&
		typeof c.owner === "string" &&
		(c.sharing === undefined || ["off", "chat", "both"].includes(c.sharing)) &&
		typeof c.premise === "string" &&
		c.premise.length <= 500 &&
		typeof c.publicTopic === "string" &&
		c.publicTopic.length <= 100 &&
		typeof c.sideChats === "boolean" &&
		(c.feedback === undefined || typeof c.feedback === "boolean") &&
		Number.isFinite(c.next) &&
		Number.isInteger(c.remaining) &&
		c.remaining >= 0 &&
		c.remaining <= 3 &&
		(c.preferred === undefined || typeof c.preferred === "string") &&
		(c.excluded === undefined ||
			(Array.isArray(c.excluded) && c.excluded.every((id) => typeof id === "string"))) &&
		validMarks(c.marks)
	);
}

export const feelingNames: Record<Feeling, string> = {
	calm: "平静",
	curious: "好奇",
	delighted: "开心",
	grateful: "感激",
	worried: "担心",
	awkward: "尴尬",
	hurt: "委屈",
	annoyed: "恼火",
	relieved: "释然",
	tired: "疲惫",
};
export const shiftNames = {
	trust: "交心",
	disagree: "分歧",
	distance: "拉开距离",
	repair: "尝试和好",
	support: "支持",
};
export const moveNames = {
	propose: "提议",
	accept: "接受",
	advance: "进展",
	finish: "办完",
	cancel: "作罢",
};
export function relationshipChanges(marks: StoryMark[], now: number, limit: number) {
	const changes = marks.filter(
		(m) => m.shift && m.at <= now && (m.lasting || now - m.at < recentSpan),
	);
	const selected = new Set(changes.slice(-Math.max(1, limit - 2)));
	for (const item of changes.filter((m) => m.lasting).slice(-2)) selected.add(item);
	for (const item of changes.slice(-limit).reverse()) {
		if (selected.size >= limit) break;
		selected.add(item);
	}
	return [...selected].sort((a, b) => a.at - b.at);
}

export function storyContext(
	marks: StoryMark[],
	sources: StoryLine[],
	sender: string,
	names: Map<string, string>,
	now = worldNow(),
) {
	const originals = new Map(sources.map((s) => [s.id, s]));
	const valid = marks.filter(
		(m) =>
			m.at <= now && originals.get(m.id)?.actor === m.actor && (!m.root || originals.has(m.root)),
	);
	const threads = new Map<string, StoryMark>();
	for (const m of valid) if (m.root && m.move) threads.set(m.root, m);
	const open = [...threads.values()]
		.filter((m) => m.move !== "finish" && m.move !== "cancel")
		.sort(
			(a, b) =>
				(a.due ?? Number.POSITIVE_INFINITY) - (b.due ?? Number.POSITIVE_INFINITY) || b.at - a.at,
		)
		.slice(0, 4);
	const quote = (id: string) => originals.get(id)?.text.slice(0, 160);
	const latest = valid.slice().reverse();
	const lastMood = latest.find((m) => m.actor === sender && m.feeling);
	const mood = lastMood && socialFeeling(lastMood, now) ? lastMood : undefined;
	const changes = relationshipChanges(
		valid.filter((m) => m.actor === sender || m.target === sender),
		now,
		6,
	);
	const outcomes = latest
		.filter((m) => (m.move === "finish" || m.move === "cancel") && now - m.at < recentSpan)
		.slice(0, 3);
	const context = {
		此刻: localTime(now),
		长期影响:
			"只有这次相处让你对某位同伴的信任、距离或做法发生长久改变，才在 JSON 里填上对方的编号 to 和关系变化 shift，并把 lasting 设为 true。旧事会影响以后的相处，不必重提。尊重后来的变化，不揣测别人的内心。",
		上次自己的心情: mood?.feeling ? [localTime(mood.at), feelingNames[mood.feeling]] : undefined,
		相处片段: changes.map((m) => ({
			当时: localTime(m.at),
			谁: names.get(m.actor),
			对谁: m.target && names.get(m.target),
			变化: m.shift && shiftNames[m.shift],
			原话: quote(m.id),
		})),
		还没说完: open.map((m, i) => ({
			编号: i + 1,
			提议: quote(m.root!),
			缘由: quote(valid.find((item) => item.id === m.root)?.after ?? ""),
			提出者: names.get(originals.get(m.root!)!.actor),
			进度: m.move && moveNames[m.move],
			最近原话: quote(m.id),
			约在: m.due ? localTime(m.due) : undefined,
		})),
		已有结果: outcomes.map((m, i) => ({
			编号: i + 1,
			当时: localTime(m.at),
			结果: m.move && moveNames[m.move],
			起因: m.root && quote(m.root),
			原话: quote(m.id),
		})),
	};
	return { context, open, outcomes };
}

export function proposedDetail(
	text: string,
	detail: unknown,
	scope: unknown,
	mode?: Sharing,
): StoryDetail | undefined {
	if (
		!mode ||
		mode === "off" ||
		typeof detail !== "string" ||
		!detailAllowed(text, detail) ||
		(scope !== "chat" && scope !== "both")
	)
		return;
	return {
		start: text.indexOf(detail),
		length: detail.length,
		scope: mode === "chat" ? "chat" : scope,
	};
}

export function socialObject(raw: string): Record<string, unknown> | undefined {
	try {
		const obj = JSON.parse(
			raw
				.trim()
				.replace(/^```(?:json)?\s*/i, "")
				.replace(/\s*```$/, ""),
		);
		return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : undefined;
	} catch {
		return;
	}
}
export function decodeSocialTurn(
	raw: string,
	actor: string,
	people: string[],
	open: StoryMark[],
	now = worldNow(),
) {
	const body = raw
		.trim()
		.replace(/^```(?:json)?\s*/i, "")
		.replace(/\s*```$/, "");
	if (!body || body.includes("[[SKIP]]")) return;
	if (people.length > 1 && !body.startsWith("{")) return;
	if (body.startsWith("[") && !body.startsWith("[邀群")) return;
	const result: Record<string, unknown> | undefined = body.startsWith("{")
		? socialObject(body)
		: { text: body };
	if (
		!result ||
		(people.length > 1 && !result.action) ||
		(result.action !== undefined && result.action !== "speak" && result.action !== "private") ||
		typeof result.text !== "string"
	)
		return;
	const text = messageBubbles(
		decodeChatSticker(result.text.replace(/\[邀群[:：][^\]]*\]/g, "")).text,
	).join("\n");
	if (
		!text ||
		text.length > 500 ||
		text.startsWith("{") ||
		/[【［\[]\s*(?:心情|心情变化|心情變化|释怀|釋懷|分寸|铭记|銘記|印象|转告|轉告)\s*[:：]/.test(
			text,
		)
	)
		return;
	const to =
		typeof result.to === "number" && Number.isInteger(result.to)
			? people[result.to - 1]
			: undefined;
	const target = people.length === 1 ? people[0] : to !== actor ? to : undefined;
	const whisper = result.action === "private";
	if (whisper && !target) return;
	const feeling = feelings.find((v) => v === result.feeling);
	const shift = target ? shifts.find((v) => v === result.shift) : undefined;
	const parent = typeof result.thread === "number" ? open[result.thread - 1] : undefined;
	let move = moves.find((v) => v === result.move);
	if (move !== "propose" && (!parent || whisper || (move === "accept" && parent.actor === actor)))
		move = undefined;
	const time = typeof result.when === "string" ? result.when : "";
	const at = new Date(time).getTime();
	const due =
		move && move !== "cancel" && move !== "finish"
			? at > now && at - now <= 90 * 86400000 && localTime(at) === time
				? at
				: move !== "propose"
					? parent?.due
					: undefined
			: undefined;
	const mark = (id: string, independent = true): StoryMark => ({
		lasting: independent && shift && target !== actor && result.lasting === true ? true : undefined,
		id,
		actor,
		target,
		at: now,
		feeling,
		shift,
		move,
		root: move === "propose" ? id : move ? parent?.root : undefined,
		due,
	});
	return {
		text,
		target,
		whisper,
		mark,
		after:
			!whisper &&
			move === "propose" &&
			typeof result.after === "number" &&
			Number.isInteger(result.after)
				? result.after
				: 0,
		shareTogether: !whisper && shift !== "distance" && result.share === "both",
		detail: (mode?: Sharing) =>
			whisper || shift === "distance"
				? undefined
				: proposedDetail(text, result.detail, result.share, mode),
		invite:
			typeof result.invite === "number"
				? result.invite
				: Number(body.match(/\[邀群[:：](\d+)\]/)?.[1]),
	};
}

export function remember(marks: StoryMark[] | undefined, mark: StoryMark) {
	const all = [...(marks ?? []), mark];
	if (all.length <= 64) return all;
	const keep = new Set(all.slice(-40));
	const pending = new Map<string, StoryMark>();
	for (const m of all) if (m.root) pending.set(m.root, m);
	for (const m of [...pending.values()]
		.filter((m) => m.move !== "finish" && m.move !== "cancel")
		.slice(-8)) {
		keep.add(m);
		const root = all.find((item) => item.id === m.root);
		if (root) keep.add(root);
	}
	for (const m of all.filter((m) => m.shift).slice(-4)) keep.add(m);
	for (const m of all
		.filter((m) => m.detail?.told || m.move === "finish" || m.move === "cancel")
		.slice(-4))
		keep.add(m);
	return all.flatMap((m): StoryMark[] => {
		if (keep.has(m) && (!m.root || !pending.has(m.root) || keep.has(pending.get(m.root)!)))
			return [m];
		if (!m.lasting) return [];
		const { id, actor, target, at, shift, detail } = m;
		return [
			{
				id,
				actor,
				target,
				at,
				shift,
				lasting: true,
				detail:
					!m.move || m.move === "finish" || m.move === "cancel" || detail?.told
						? detail
						: undefined,
			},
		];
	});
}

export const socialIdle = Number.MAX_SAFE_INTEGER;

export function nextPeerTime(
	marks: StoryMark[],
	_minutes: number,
	responding: boolean,
	now = worldNow(),
) {
	return nextStoryTime(
		marks,
		responding && marks.at(-1)?.shift !== "distance" ? now : socialIdle,
		now,
	);
}
export function nextStoryTime(marks: StoryMark[], fallback: number, now = worldNow()) {
	const current = new Map<string, StoryMark>();
	for (const m of marks) if (m.root) current.set(m.root, m);
	return Math.min(
		fallback,
		...[...current.values()].flatMap((m) => (m.due && m.due > now ? [m.due] : [])),
	);
}
