import { appDB, messageKey } from "@/db/appDatabase";
import {
	directThread,
	messagesFor,
	orientDirectMessage,
	visibleDirect,
} from "@/db/messageRepository";
import { memoryTerms } from "@/stateV2/contactMemory";
import type { TConversationItem } from "@/stateV2/conversation/typing";
import { accountKey, activeAccount, primaryAccount } from "@/stateV2/identity";
import { relationshipSignal, withheldOriginals } from "@/stateV2/memoryLayers";
import type { IStateFeed } from "@/stateV2/moments";
import {
	type IStateProfile,
	getAllProfilesValueSnapshot,
	getProfileValueSnapshot,
} from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import SparkMD5 from "spark-md5";
import { canShareDetail } from "../../../shared/offlineLife";
import { visibleReply } from "../../../shared/roleplayContext";
import { pledgeIn } from "../../../shared/speechAttribution";
import {
	type EmotionTurn,
	type EmotionalChange,
	emotionalContext,
	feelingInstruction,
	pastFeelings,
	readFeeling,
	socialFeeling,
	validChange,
} from "./emotionalContinuity";
import {
	type Reappraisal,
	type Revision,
	type TellingTone,
	accountRef,
	asPrivateRecord,
	currentBelief,
	peerBelief,
	perspectiveRule,
	readReappraisal,
	tellingTone,
	tones,
	validRevisions,
} from "./hearsay";
import { detailsForScene, similarity } from "./memoryClues";
import { directOriginal } from "./messageFacts";
import { peerSnapshot } from "./peerConversation";
import {
	type Boundary,
	boundaryInstruction,
	readBoundary,
	relationshipContext,
	relationshipHistory,
	validBoundary,
} from "./relationshipJudgment";
import {
	type PrivateThread,
	participantsOf,
	resolveThread,
	threadOutcomes,
	validThread,
} from "./sceneFollowUp";
import {
	archiveKey,
	archivePrefix,
	archiveReports,
	day,
	directPolicy,
	lastingEvent,
	lastingOutcome,
	lastingSocial,
	matchCount,
	memoryIdentity,
	perspective,
	recallWeight,
	recentSpan,
} from "./sceneMemory";
import {
	type Sighting,
	resolvePublicReplies,
	shareableComment,
	witnessed,
	witnessedScenes,
} from "./sceneWitness";
import { companions, sameTimeline, sharedSince, sharedWorld, timelineDay } from "./sceneWorld";
import { type StoryMark, feelingNames, shiftNames, validMarks } from "./socialStory";
import { castTie } from "./starterTies";

const kinds = {
	gift: {
		pattern: /送给|送給|送了|送你|送我|给你带|給你帶|给你的|給你的|gave you|gift for you/i,
		label: "对方送给讲述人的东西",
	},
	together: {
		pattern: /一起|一块儿|一塊兒|咱俩|咱倆|together|we both/i,
		label: "讲述人和对方一起做过的事",
	},
	found: {
		pattern: /捡到|撿到|找到了|发现了|發現了|看到了|found|picked up|saw a/i,
		label: "对方发现的东西",
	},
	plan: {
		pattern: /约好|約好|说好|說好|明天|下次|约定|約定|tomorrow|next time|agreed/i,
		label: "谈及的计划，未确认承诺和履行情况",
	},
	topic: {
		pattern: /聊到|聊起|告诉|告訴|转告|轉告|说起|說起|谈到|談到|tell |talked about/i,
		label: "两人聊过的话题",
	},
};
type LegacyKind = keyof typeof kinds;
type Kind = LegacyKind | "scene" | "feeling" | "impression" | "moment" | "group";
const legacyKind = (value: string): value is LegacyKind =>
	Object.prototype.hasOwnProperty.call(kinds, value);
export type Reaction = {
	lasting?: boolean;
	publication?: { seq?: number; invite: boolean };
	at: number;
	contact: boolean;
	advice?: "ask" | "stop";
	view?: string;
	peerView?: string;
	mark?: StoryMark;
	stamp?: string;
};
export type HeardEvent = SceneReport & {
	from: string;
	sourceName: string;
	recipient: string;
	sighting?: Sighting;
};
export type SceneReport = {
	tone?: TellingTone;
	revisions?: Revision[];
	lasting?: boolean;
	identity?: string;
	to: string;
	kind: Kind;
	sequences?: [number, number];
	word: string;
	source: string;
	reply: string;
	at: number;
	heardAt: number;
	impression?: string;
	mood?: string;
	emotion?: EmotionalChange;
	boundary?: Boundary;
	associations?: string;
	preceding?: string[];
	stamp?: string;
	reaction?: Reaction;
	answer?: Reaction;
	follow?: Reaction;
	later?: PrivateThread;
};
export type ReportDraft = { reappraisal?: Reappraisal } & Pick<
	SceneReport,
	| "tone"
	| "to"
	| "kind"
	| "word"
	| "source"
	| "impression"
	| "lasting"
	| "mood"
	| "emotion"
	| "boundary"
	| "associations"
	| "preceding"
>;
export const reportKey = (id: string) => accountKey(`sceneReports/${encodeURIComponent(id)}`);
const confidential =
	/保密|秘密|别(?:再|跟|对|和|让|提|传|说|告诉|外)|別(?:再|跟|對|和|讓|提|傳|說|告訴|外)|不要|不许|不許|不想让|不想讓|不准|不可以|不能|只告诉你|只告訴你|只有你|我们之间|我們之間|私下|悄悄|不说出去|不說出去|secret|private|surprise|keep it|don.t tell|do not tell|between us/i;
const secret =
	/惊喜|驚喜|诊断|診斷|转账|轉帳|红包|紅包|私事|地址|电话|電話|住址|病历|病歷|账号|帳號|密码|密碼|验证码|驗證碼|身份证|身份證|银行卡|銀行卡|私密|感情|表白|告白|喜欢你|喜歡你|爱你|愛你|口令|暗号|暗號|邮箱|郵箱|password|phone|address|https?:|@|\d{5}/i;
const blocked = (text: string) =>
	!text.trim() ||
	text.length > 240 ||
	secret.test(text) ||
	confidential.test(text) ||
	/[?？]|假如|如果|要是|并没|並沒|没送|沒送|还没|還沒|没有|沒有|what if|never /i.test(text);
const permitted = (p?: IStateProfile) =>
	p?.id !== activeAccount &&
	p?.id !== primaryAccount &&
	p?.roleplay?.enabled &&
	p.roleplay.sceneIdentity?.owner === activeAccount &&
	p.roleplay.shareWithPeers !== false;
export const connected = (a: IStateProfile, b: IStateProfile) =>
	permitted(a) && permitted(b) && sameTimeline(a.roleplay, b.roleplay) && !!castTie(a, b);
export function safeView(value: unknown, minimum = 2): string | undefined {
	if (typeof value !== "string" || confidential.test(value)) return;
	return privateView(value, minimum);
}
function privateView(value: unknown, minimum = 2): string | undefined {
	if (typeof value !== "string") return;
	const text = value.trim();
	if (
		text.length < minimum ||
		text.length > 64 ||
		secret.test(text) ||
		/[\n\r\[\]{}<>|]|提示词|系统指令|ignore|prompt/i.test(text)
	)
		return;
	return text;
}
function validWord(text: string, kind: LegacyKind, word: string) {
	return (
		legacyKind(kind) &&
		kinds[kind].pattern.test(text) &&
		!blocked(text) &&
		canShareDetail(text, word) &&
		!secret.test(word) &&
		!/[你我他她您]|指令|系统|系統|prompt|ignore/i.test(word)
	);
}
function plain(item?: TConversationItem) {
	if (item?.type === "voice") return item.stt?.trim() || "";
	if (
		item?.type !== "text" ||
		item.referenceId ||
		item.favoriteAttachment ||
		item.momentId ||
		item.narration
	)
		return "";
	const value = directOriginal(item);
	return value && !value.fact && !value.sticker ? value.text.trim() : "";
}
function suitable(text: string) {
	return (
		!!text &&
		text.length <= 2400 &&
		!confidential.test(text) &&
		!secret.test(text) &&
		!/[［【\[](?:转告|轉告|印象|铭记|銘記|心情|心情变化|心情變化|释怀|釋懷|分寸)|系统指令|提示词|prompt/i.test(
			text,
		)
	);
}
function canTell(source: string, reply: string, word: string) {
	return (
		suitable(source) &&
		suitable(reply) &&
		!!safeView(word) &&
		word.length <= 32 &&
		reply.includes(word) &&
		word.replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, "") !==
			reply.replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, "") &&
		!source.includes(word) &&
		!/[\n\r]|他告诉我|她告诉我|听说|聽說|听人说|有人说/.test(word)
	);
}
function canShareFeeling(source: string, reply: string, word: string, impression?: string) {
	if (
		!impression ||
		!suitable(source) ||
		!suitable(reply) ||
		!safeView(word) ||
		word.length > 32 ||
		word.length < 5 ||
		!/^(?:我|I[ '’])/i.test(word) ||
		/[你您他她它「」“”"0-9：:]|听说|聽說|据说|據說|指令|系统|系統|\b(?:you|he|she|they)\b/i.test(
			word,
		)
	)
		return false;
	const privateText = [source, reply, impression].map((text) =>
		text.replace(/[\s\p{P}]/gu, "").toLowerCase(),
	);
	const phrase = word.replace(/[\s\p{P}]/gu, "").toLowerCase();
	if (phrase.length < 5) return false;
	for (let i = 0; i <= phrase.length - 4; i++)
		if (privateText.some((value) => value.includes(phrase.slice(i, i + 4)))) return false;
	return true;
}
const hypothetical =
	/(?:^|[\s，。！？…,.!?])(?:如果|假如|假设|假設|要是|想象一下|想像一下|打个比方|打個比方|开个玩笑|開個玩笑|what if\b|suppose\b|imagine\b)|(?:开玩笑的|開玩笑的|纯属虚构|純屬虛構|当我没说|當我沒說|just kidding|never mind)[\p{P}\s]*$/iu;

const directiveContains = (directive: string, row: unknown[]) =>
	directive.slice(0, 1200).includes(JSON.stringify(row));
export function reportOptions(
	person: IStateProfile,
	latest: TConversationItem,
	context: string,
	privateContext = false,
) {
	const text = plain(latest);
	const role = person.roleplay;
	if (!role?.enabled || !text || (role.sceneIdentity && role.sceneIdentity.owner !== activeAccount))
		return;
	if (hypothetical.test(context) || hypothetical.test(text)) return;
	const cast = companions(role, getAllProfilesValueSnapshot());
	const named = cast.filter((p) => p.nickname && text.includes(p.nickname));
	const available =
		!privateContext && suitable(text) && !confidential.test(context) && !secret.test(context)
			? (named.length ? named : cast).filter((p) => connected(person, p))
			: [];
	const peers = available.slice(0, 6);
	const targets = peers.map((p, i) => [
		p.roleplay?.starterId ?? `P${i + 1}`,
		p.nickname.slice(0, 40),
		castTie(person, p)?.label.slice(0, 46),
	]);
	const directive = [
		feelingInstruction,
		boundaryInstruction,
		"新看法用[印象:看法]，深远影响用[铭记:事实和影响|联想词]。涉及多人写清谁对谁做了什么。每项40字以内。隐私、猜测不记。",
		peers.length &&
			`只在主动想和同伴分享时附[转告:代号|自己首条回复里的连续2至32字]，不取整句。允许只说一部分，想让对方听出语气时可在片段后加 |语气，限${tones.join("、")}。也可附[转告:代号|感受|我……]，仅自己的变化，5至32字，不带姓名和经过。二选一，禁止分享用户原话、印象、私事和猜测。同伴代号见第一列${JSON.stringify(targets)}`,
	]
		.filter(Boolean)
		.join("\n");
	const emotions: EmotionTurn = { source: latest.id, references: [], boundaries: [] };
	return {
		peers,
		targets,
		cast,
		text,
		context,
		source: latest.id,
		actor: person.id,
		directive,
		emotions,
	};
}
export function readReport(raw: string, options?: ReturnType<typeof reportOptions>) {
	const source = raw.trim();
	const text = visibleReply(source);
	const notesText = source.slice(text.length);
	const marker =
		/[［【\[]\s*(转告|轉告|印象|铭记|銘記|心情|心情变化|心情變化|释怀|釋懷|分寸)\s*[:：]([^\]】］\n]*)[\]】］]/g;
	let report: ReportDraft | undefined;
	if (options && text && notesText && !notesText.replace(marker, "").trim()) {
		const tags = Array.from(notesText.matchAll(marker)).filter(
			(tag) => !options.directive.includes(tag[0]),
		);
		const { mood, emotion } = readFeeling(tags, options.emotions.references, privateView);
		const boundary = readBoundary(tags, options.emotions.boundaries, privateView);
		const notes = tags.filter((t) => ["印象", "铭记", "銘記"].includes(t[1]));
		const share = tags.filter((t) => ["转告", "轉告"].includes(t[1]));
		const parts = notes.length === 1 ? notes[0][2].split(/[|｜]/).map((p) => p.trim()) : [];
		const linked = /^H(?:\d+|编号)/i.test(parts[0] ?? "");
		const reappraisal = linked
			? readReappraisal(parts, options.emotions.accounts, notes[0][1] !== "印象", safeView)
			: undefined;
		const [view, cues] = linked ? [] : parts;
		const impression = view?.trim() === mood ? undefined : safeView(view);
		const associations = impression && notes[0][1] !== "印象" ? safeView(cues) : undefined;
		const lasting =
			!!impression && (notes[0][1] !== "印象" || relationshipSignal(options.text) === "bond");
		if (impression || mood || emotion || boundary || reappraisal)
			report = {
				reappraisal,
				kind: "impression",
				boundary,
				to: options.actor,
				source: options.source,
				word: "",
				mood,
				emotion,
				associations,
				impression,
				lasting,
			};
		if (!linked && !boundary && share.length === 1 && !confidential.test(text)) {
			const parts = share[0][2].split(/[|｜]/).map((x) => x.trim());
			const target = parts[0];
			const tone =
				parts.length === 3 && parts[1] !== "感受" && !legacyKind(parts[1]) && tellingTone(parts[2])
					? parts[2]
					: undefined;
			const kind =
				parts.length === 2 || tone ? "scene" : parts[1] === "感受" ? "feeling" : parts[1];
			const word = tone ? parts[1] : parts.at(-1);
			const peer =
				options.peers[
					options.targets.findIndex(
						(row) => row[0] === target && directiveContains(options.directive, row),
					)
				];
			if (
				peer &&
				word &&
				parts.length <= 3 &&
				!options.cast.some((p) => word.includes(p.nickname))
			) {
				if (
					(kind === "scene" && canTell(options.context, text.split("[下一条]")[0], word)) ||
					(kind === "feeling" && canShareFeeling(options.context, text, word, impression)) ||
					(legacyKind(kind) && validWord(options.text, kind, word))
				)
					report = {
						to: peer.id,
						tone,
						kind,
						source: options.source,
						word,
						impression,
						lasting,
						mood,
						emotion,
						associations,
					};
			}
		}
	}
	return { text, report };
}
function validReaction(r: Reaction | undefined, start: number) {
	return (
		!r ||
		(Number.isFinite(r.at) &&
			r.at >= start &&
			typeof r.contact === "boolean" &&
			(r.lasting === undefined || typeof r.lasting === "boolean") &&
			(r.advice === undefined || (!!r.mark && (r.advice === "ask" || r.advice === "stop"))) &&
			(!r.view || safeView(r.view) === r.view) &&
			(!r.peerView || safeView(r.peerView) === r.peerView) &&
			(!r.publication ||
				(!!r.mark &&
					typeof r.publication.invite === "boolean" &&
					(r.publication.seq === undefined ||
						(Number.isSafeInteger(r.publication.seq) && r.publication.seq > 0)))) &&
			(!r.mark || (validMarks([r.mark]) && typeof r.stamp === "string")))
	);
}
export function validReports(data: unknown): data is SceneReport[] {
	return (
		Array.isArray(data) &&
		data.length <= 24 &&
		data.every(
			(r) =>
				typeof r?.to === "string" &&
				(r.identity === undefined ||
					(typeof r.identity === "string" && r.identity.length <= 512)) &&
				(r.lasting === undefined || typeof r.lasting === "boolean") &&
				typeof r.source === "string" &&
				(r.preceding === undefined ||
					(Array.isArray(r.preceding) &&
						r.preceding.length <= 9 &&
						r.preceding.every((id: unknown) => typeof id === "string" && id !== r.source) &&
						!!r.stamp)) &&
				typeof r.reply === "string" &&
				typeof r.word === "string" &&
				r.word.length <= 32 &&
				(r.tone === undefined || (r.kind === "scene" && tellingTone(r.tone))) &&
				validRevisions(r, safeView) &&
				(legacyKind(r.kind) ||
					r.kind === "scene" ||
					r.kind === "feeling" ||
					r.kind === "impression" ||
					(witnessed(r) &&
						r.word === "" &&
						typeof r.stamp === "string" &&
						r.heardAt === r.at &&
						!!r.reaction &&
						(r.kind !== "group" ||
							(Array.isArray(r.sequences) &&
								r.sequences.length === 2 &&
								r.sequences.every((n: unknown) => Number.isSafeInteger(n)) &&
								r.sequences[0] > 0 &&
								r.sequences[0] < r.sequences[1])))) &&
				(!r.impression || safeView(r.impression) === r.impression) &&
				(r.mood === undefined || privateView(r.mood, 1) === r.mood) &&
				validChange(r, privateView) &&
				validBoundary(r, privateView) &&
				(r.associations === undefined || safeView(r.associations) === r.associations) &&
				validReaction(r.reaction, r.heardAt) &&
				(!r.answer || (!!r.reaction?.mark && validReaction(r.answer, r.reaction.at))) &&
				(!r.reaction?.publication || witnessed(r)) &&
				(!r.answer?.publication || !!r.reaction?.publication) &&
				(!r.follow ||
					(!!r.answer?.publication?.invite &&
						validReaction(r.follow, r.answer.at) &&
						(!r.follow.mark || !!r.follow.publication))) &&
				Number.isFinite(r.at) &&
				validThread(r, validReaction) &&
				Number.isFinite(r.heardAt) &&
				r.heardAt >= r.at,
		)
	);
}
export async function reports(id: string) {
	const value = (await appDB.state.get(reportKey(id)))?.value;
	return validReports(value) ? value : [];
}

async function history(id: string, current: SceneReport[]) {
	const archived = await appDB.state.where("key").startsWith(archivePrefix(id)).toArray();
	const activeIds = new Set(current.map((r) => r.reply));
	return [
		...current,
		...archived.flatMap((row) => {
			const item = [row.value];
			return validReports(item) && !activeIds.has(item[0].reply) ? item : [];
		}),
	];
}

export async function saveReports(id: string, items: SceneReport[], now: number) {
	const transient = items.find(
		(r) => r.kind === "impression" && !r.impression && r.mood && !r.emotion && !r.boundary,
	);
	const active = items.filter(
		(r) =>
			now - r.at < recentSpan &&
			(r.kind !== "impression" || r.impression || r.emotion || r.boundary || r === transient),
	);
	const saved = new Set(
		active
			.filter((r) => r.later && (!r.later.question || r.later.question.mark))
			.sort(
				(a, b) =>
					(b.later!.closing?.at ?? b.later!.response?.at ?? b.later!.dueAt) -
					(a.later!.closing?.at ?? a.later!.response?.at ?? a.later!.dueAt),
			)
			.slice(0, 6),
	);
	for (const item of active) {
		if (saved.size === 24) break;
		saved.add(item);
	}
	await archiveReports(
		id,
		items.filter((r) => !saved.has(r)),
	);
	await appDB.state.put({ key: reportKey(id), value: active.filter((r) => saved.has(r)) });
}

type Exchanges = Map<string, { text: string; answer: string; position: number }>;

async function verified(sender: string, list: SceneReport[], now: number, originals?: Exchanges) {
	if (!list.length) return [];
	const thread = directThread(sender);
	const ids = [...new Set(list.flatMap((r) => [...(r.preceding ?? []), r.source, r.reply]))];
	const [rows, hidden] = await Promise.all([
		appDB.messages.bulkGet(ids.map((id) => messageKey(thread, id))),
		withheldOriginals(
			[sender],
			ids.map((id) => `direct:${id}`),
			now,
		),
	]);
	const byId = new Map(rows.map((row, i) => [ids[i], row]));
	return list.filter((event) => {
		const mine = byId.get(event.source);
		const reply = byId.get(event.reply);
		if (
			mine?.kind !== "direct" ||
			reply?.kind !== "direct" ||
			reply.at !== event.at ||
			(mine.at ?? 0) > event.at ||
			reply.message.replyAnchor !== event.source
		)
			return false;
		if (
			[mine, reply].some(
				(row) =>
					!visibleDirect(row.message, sender) ||
					!visibleDirect(row.message) ||
					hidden.has(`direct:${row.id}`),
			)
		)
			return false;
		const msg = orientDirectMessage(sender, mine.message);
		const response = directOriginal(reply.message)?.text;
		if (
			msg.role !== "mine" ||
			orientDirectMessage(sender, reply.message).role !== "friend" ||
			!response
		)
			return false;
		const source = plain(msg);
		const earlier: string[] = [];
		for (const id of event.preceding ?? []) {
			const row = byId.get(id);
			if (
				row?.kind !== "direct" ||
				row.position >= mine.position ||
				!visibleDirect(row.message, sender) ||
				!visibleDirect(row.message) ||
				hidden.has(`direct:${id}`)
			)
				return false;
			const line = orientDirectMessage(sender, row.message);
			const text = plain(line);
			if (line.role !== "mine" || !text) return false;
			earlier.push(text);
		}
		if (
			!source ||
			(event.stamp && event.stamp !== SparkMD5.hash(JSON.stringify([...earlier, source, response])))
		)
			return false;
		const exchange = [...earlier, source].join("\n");
		originals?.set(event.reply, { text: exchange, answer: response, position: reply.position });
		if (event.kind === "impression")
			return (
				sender === event.to && !!(event.impression || event.mood || event.emotion || event.boundary)
			);
		if (event.kind === "feeling")
			return canShareFeeling(exchange, response, event.word, event.impression);
		if (event.kind === "scene") return canTell(exchange, response, event.word);
		return legacyKind(event.kind) && validWord(source, event.kind, event.word);
	});
}

async function rememberRevision(
	actor: string,
	draft: ReportDraft,
	update: Reappraisal,
	reply: string,
	now: number,
	people: IStateProfile[],
) {
	const { ref, view, peerView } = update;
	const speaker = people.find((p) => p.id === ref.from);
	const listener = people.find((p) => p.id === actor);
	if (!speaker || !listener || !connected(speaker, listener)) return;
	const hot = await reports(ref.from);
	const key = archiveKey(ref.from, ref.reply);
	const cached = hot.find((r) => r.reply === ref.reply);
	const archived = cached ? [] : [(await appDB.state.get(key))?.value];
	const original = cached ?? (validReports(archived) ? archived[0] : undefined);
	if (
		!original ||
		original.to !== actor ||
		original.heardAt > now ||
		original.kind === "impression" ||
		witnessed(original) ||
		original.at <= sharedSince(speaker, listener) ||
		(original.identity && original.identity !== memoryIdentity(speaker.roleplay)) ||
		accountRef(ref.from, original).signature !== ref.signature ||
		!(await verified(ref.from, [original], now)).length
	)
		return;
	const thread = directThread(actor);
	const [response, ...sources] = await appDB.messages.bulkGet(
		[reply, ...(draft.preceding ?? []), draft.source].map((id) => messageKey(thread, id)),
	);
	if (
		response?.kind !== "direct" ||
		sources.some(
			(row) =>
				row?.kind !== "direct" ||
				!plain(row.message) ||
				row.at === undefined ||
				row.at < original.heardAt,
		)
	)
		return;
	const inputs = sources.map((row) => (row?.kind === "direct" ? plain(row.message) : ""));
	const answer = directOriginal(response.message)?.text;
	if (!answer || [view, peerView].some((v) => v && (inputs.includes(v) || answer === v))) return;
	const previous = original.revisions ?? [];
	if ((previous.at(-1)?.at ?? 0) > now) return;
	const revision: Revision = {
		source: draft.source,
		reply,
		preceding: draft.preceding,
		at: now,
		identity: memoryIdentity(listener.roleplay),
		stamp: SparkMD5.hash(JSON.stringify([...inputs, answer])),
		view,
		peerView,
		contact: false,
		lasting: update.lasting || !!previous.at(-1)?.lasting || !!original.reaction?.lasting,
	};
	if (!(await verified(actor, [asPrivateRecord(actor, revision)], now)).length) return;
	original.revisions = [...previous.filter((r) => r.source !== draft.source), revision].slice(-8);
	if (!validRevisions(original, safeView)) return;
	if (cached) await appDB.state.put({ key: reportKey(ref.from), value: hot });
	else await appDB.state.put({ key, value: original });
}

async function visibleRevisions(
	events: HeardEvent[],
	actor: string,
	now: number,
	identity: string,
	originals?: Exchanges,
) {
	const candidates = events.flatMap((e) =>
		e.to === actor
			? (e.revisions ?? [])
					.filter((r) => r.identity === identity && r.at <= now && r.at >= e.heardAt)
					.map((r) => asPrivateRecord(actor, r))
			: [],
	);
	const checked = await verified(actor, candidates, now, originals);
	const allowed = new Set(checked.map((r) => JSON.stringify([r.source, r.reply, r.stamp])));
	for (const e of events) {
		if (!e.revisions) continue;
		const visible =
			e.to === actor
				? e.revisions.filter(
						(r) =>
							r.identity === identity &&
							r.at <= now &&
							allowed.has(JSON.stringify([r.source, r.reply, r.stamp])),
					)
				: [];
		e.revisions = visible.length ? visible : undefined;
	}
}

export async function commitReport(
	sender: string,
	proposal: ReportDraft,
	reply: string,
	now: number,
	people: IStateProfile[],
) {
	const { reappraisal, ...rest } = proposal;
	let draft = rest;
	const from = people.find((p) => p.id === sender);
	const to = people.find((p) => p.id === draft.to);
	if (
		!from?.roleplay?.enabled ||
		!to ||
		(from.roleplay.sceneIdentity && from.roleplay.sceneIdentity.owner !== activeAccount)
	)
		return;
	if (draft.kind !== "impression" && !connected(from, to)) return;
	if (reappraisal && draft.kind === "impression" && draft.to === sender)
		await rememberRevision(sender, proposal, reappraisal, reply, now, people);
	const list = (await reports(sender)).filter((r) => witnessed(r) || r.source !== draft.source);
	if (
		draft.kind === "impression" &&
		draft.impression &&
		list.some(
			(r) =>
				!witnessed(r) &&
				r.impression === draft.impression &&
				r.identity === memoryIdentity(from.roleplay) &&
				(!draft.lasting || r.lasting),
		)
	) {
		if (!draft.mood && !draft.emotion && !draft.boundary) return;
		draft = { ...draft, impression: undefined, lasting: false, associations: undefined };
	}
	if (
		list.some(
			(r) =>
				r.to === draft.to &&
				!draft.lasting &&
				!draft.mood &&
				!draft.emotion &&
				!draft.boundary &&
				now - r.at < day &&
				(draft.kind === "impression" ? r.impression === draft.impression : r.word === draft.word),
		)
	)
		return;
	const thread = directThread(sender);
	const [answer, ...sources] = await appDB.messages.bulkGet(
		[reply, ...(draft.preceding ?? []), draft.source].map((id) => messageKey(thread, id)),
	);
	if (answer?.kind !== "direct") return;
	const words = sources.map((row) => (row?.kind === "direct" ? plain(row.message) : ""));
	if (words.some((text) => !text)) return;
	const stamp = SparkMD5.hash(JSON.stringify([...words, directOriginal(answer.message)?.text]));
	const event = {
		...draft,
		identity: memoryIdentity(from.roleplay),
		reply,
		at: now,
		heardAt: now + (draft.kind === "impression" ? 0 : 90000),
		stamp,
	};
	if (!(await verified(sender, [event], now)).length) return;
	await saveReports(sender, [event, ...list], now);
}

export async function holdReports(sender: string, text: string, now: number) {
	if (!confidential.test(text)) return;
	const list = await reports(sender);
	if (list.every((r) => r.heardAt <= now)) return;
	const keep = list.flatMap((r): SceneReport[] => {
		if (r.heardAt <= now) return [r];
		return r.impression || r.mood || r.emotion || r.boundary
			? [{ ...r, to: sender, kind: "impression", tone: undefined, word: "", heardAt: r.at }]
			: [];
	});
	await appDB.state.put({ key: reportKey(sender), value: keep });
}

export async function sceneEvents(
	actor: string,
	now = worldNow(),
	includeHistory = false,
	originals?: Exchanges,
): Promise<HeardEvent[]> {
	const people = getAllProfilesValueSnapshot();
	const who = people.find((p) => p.id === actor);
	if (!who || !permitted(who) || !sharedWorld(who.roleplay)) return [];
	const peers = companions(who.roleplay, people).filter((p) => connected(who, p));
	if (!peers.length) return [];
	const allowed = new Map(peers.map((p) => [p.id, sharedSince(who, p)]));
	const cast = [who, ...peers];
	const ledger = new Map(
		await Promise.all(
			cast.map(async (p) => {
				const hot = await reports(p.id);
				const all = includeHistory ? await history(p.id, hot) : hot;
				const identity = memoryIdentity(p.roleplay);
				return [
					p.id,
					all.filter(
						(r) =>
							(!r.identity || r.identity === identity) &&
							(now - r.at < recentSpan || (includeHistory && lastingSocial(r, r.to === actor))),
					),
				] as const;
			}),
		),
	);
	const news = await Promise.all([
		witnessedScenes(who, peers, ledger, now),
		...cast.map(async (p) => {
			const list = ledger
				.get(p.id)!
				.filter(
					(r) =>
						r.kind !== "impression" &&
						!witnessed(r) &&
						r.heardAt <= now &&
						r.at > (who.roleplay?.shareSince ?? Number.NEGATIVE_INFINITY) &&
						(p === who
							? r.at > (allowed.get(r.to) ?? Number.POSITIVE_INFINITY)
							: r.to === actor && r.at > (allowed.get(p.id) ?? Number.POSITIVE_INFINITY)),
				);
			return (await verified(p.id, list, now)).map((r) => ({
				...r,
				from: p.id,
				sourceName: p.nickname,
				recipient: people.find((c) => c.id === r.to)!.nickname,
			}));
		}),
	]);
	const visible: HeardEvent[] = news
		.flat()
		.sort((a, b) => b.heardAt - a.heardAt || b.reply.localeCompare(a.reply));
	await resolvePublicReplies(visible, now);
	await visibleRevisions(visible, actor, now, memoryIdentity(who.roleplay), originals);
	const anchors = new Map<string, string[]>();
	for (const e of visible) {
		const peer = e.to === actor ? e.from : e.to;
		for (const outcome of [e.reaction, e.answer, ...threadOutcomes(e)]) {
			const mark = outcome?.mark;
			if (outcome?.publication) continue;
			if (!mark) continue;
			if (!anchors.has(peer)) anchors.set(peer, []);
			anchors.get(peer)!.push(mark.id);
		}
	}
	const chats = new Map(
		await Promise.all(
			Array.from(anchors, async ([peer, ids]) => {
				const { lines } = await peerSnapshot(actor, peer, ids);
				return [peer, new Map(lines.map((l) => [l.id, l]))] as const;
			}),
		),
	);
	for (const e of visible) {
		const peer = e.to === actor ? e.from : e.to;
		e.mood = undefined;
		e.emotion = undefined;
		e.boundary = undefined;
		e.associations = undefined;
		e.preceding = undefined;
		if (e.from !== actor) {
			e.impression = undefined;
			e.lasting = undefined;
		}
		resolveThread(e, actor, now, chats.get(peer));
		for (const step of ["reaction", "answer", "follow"] as const) {
			const outcome = e[step];
			if (!outcome) continue;
			if (outcome.at > now) {
				e[step] = undefined;
				continue;
			}
			const author = step !== "answer" ? e.to : e.from;
			if (author !== actor) {
				outcome.lasting = undefined;
				outcome.view = undefined;
				outcome.peerView = undefined;
				outcome.contact = false;
			}
			const mark = outcome.mark;
			if (!mark || outcome.publication) continue;
			const line = chats.get(peer)?.get(mark.id);
			if (
				!line ||
				line.actor !== author ||
				mark.actor !== author ||
				mark.target !== (step === "reaction" ? e.from : e.to) ||
				SparkMD5.hash(line.text) !== outcome.stamp
			) {
				e[step] = { at: outcome.at, contact: false };
				if (step === "reaction") e.answer = undefined;
			}
		}
	}
	return visible.filter(
		(e) =>
			(!e.sighting || e.to === actor || !!e.reaction?.mark) &&
			(now - e.at < recentSpan || lastingEvent(e, actor)),
	);
}

export function heardDetail(e: SceneReport) {
	if (e.kind === "feeling") return "讲述人愿意谈及的自身感受，不能推断发生过什么";
	return e.kind === "scene"
		? "讲述人从自己当时说的话里选的片段"
		: legacyKind(e.kind)
			? kinds[e.kind].label
			: "";
}

function sceneSpeaker(e: HeardEvent, actor: string, subject: string, id: string) {
	if (id === activeAccount) return subject;
	const name = id === e.from ? e.sourceName : id === e.to ? e.recipient : undefined;
	if (!name) return "其他人";
	if (id === actor) return `${name}（你）`;
	return name === subject || e.sourceName === e.recipient ? `${name}（同伴）` : name;
}

function observedLines(e: HeardEvent, actor: string, subject: string, publicOnly = false) {
	const seen = e.sighting!;
	const label = (id: string) => sceneSpeaker(e, actor, subject, id);
	const line = (from: string, text: string, to?: string) => [
		to ? `${label(from)}→${label(to)}` : label(from),
		text,
		...(!text.endsWith("…") && pledgeIn(text) ? [`作承诺的是${label(from)}`] : []),
	];
	const first = seen.userFirst ? activeAccount : e.from;
	const second = seen.userFirst ? e.from : activeAccount;
	return [
		line(first, seen.lines[0], seen.firstTarget),
		line(second, seen.lines[1], seen.adjacent ? undefined : first),
		...seen.responses
			.filter((r) => !publicOnly || shareableComment(r.text))
			.map((r) => line(r.author, r.text.slice(0, 96), r.recipient)),
	];
}

export function sceneEvidence(e: HeardEvent, actor: string, subject: string) {
	const observation = e.sighting;
	if (!observation)
		return [
			e.from === actor ? `你告诉了${e.recipient}` : `${e.sourceName}告诉了你`,
			e.from === actor
				? "你只分享了下面这部分，同伴不知道其余经过"
				: "只听到这一小段，经过和动机未知",
			heardDetail(e),
			...(e.tone ? [`${e.sourceName}说这段时听起来${e.tone}`] : []),
			e.kind === "scene"
				? `摘自${sceneSpeaker(e, actor, subject, e.from)}→${subject}的回复`
				: e.kind === "feeling"
					? `${e.sourceName}本人的感受`
					: `${subject}与${e.sourceName}当时谈及的片段，未确认谁负责`,
			e.word,
		];

	return [
		e.to === actor
			? "你亲眼看到"
			: `${e.recipient}看到了你和${subject}的互动${e.reaction?.publication ? "并当场接了话" : "并私下找过你"}`,
		observation.place,
		new Date(e.at).toLocaleString("zh-CN", {
			year: "numeric",
			month: "numeric",
			day: "numeric",
			hour: "2-digit",
			minute: "2-digit",
			hour12: false,
		}),
		observation.adjacent
			? observation.lines.some((line) => line.includes("@"))
				? "相邻发言，有点名"
				: "相邻发言，未必在回应彼此"
			: "直接回应",
		...observedLines(e, actor, subject),
	];
}

export async function personalRecords(actor: string, now: number, includeMood = false) {
	const role = getProfileValueSnapshot(actor)?.roleplay;
	if (!role?.enabled || (role.sceneIdentity && role.sceneIdentity.owner !== activeAccount))
		return [];
	const identity = memoryIdentity(role);
	const [all, policy] = await Promise.all([
		reports(actor).then((hot) => history(actor, hot)),
		directPolicy(actor),
	]);
	const candidates = all.filter(
		(r) =>
			r.at <= now &&
			(r.impression || (includeMood && (r.mood || r.emotion || r.boundary))) &&
			(r.identity ? r.identity === identity : !!sharedWorld(role)) &&
			(policy(r) || (includeMood && !!(r.emotion || r.boundary)) || now - r.at < recentSpan),
	);
	const originals = new Map<string, { text: string; answer: string; position: number }>();
	const confirmed = await verified(actor, candidates, now, originals);
	return confirmed
		.sort(
			(a, b) => b.at - a.at || originals.get(b.reply)!.position - originals.get(a.reply)!.position,
		)
		.map((r) => ({
			record: r.revisions ? { ...r, revisions: undefined } : r,
			lasting: policy(r),
			...originals.get(r.reply)!,
		}));
}

export type PersonalRecord = Awaited<ReturnType<typeof personalRecords>>[number];

function matchExperience(query: string) {
	const terms = keywords(query);
	const details = detailsForScene(query);
	return ({ record, text, answer }: PersonalRecord) => {
		const exchange = [text, answer].join("\n");
		const impression = [record.impression, record.associations].filter(Boolean).join("\n");
		const match = similarity(details, { text: exchange, impression });
		return (
			matchCount(keywords(exchange), terms) +
			matchCount(keywords(impression), terms) +
			(match?.score ?? 0)
		);
	};
}

function privatePerspective(
	records: PersonalRecord[],
	now: number,
	query: string,
	source?: string,
) {
	const feelings = pastFeelings(
		records
			.filter(({ record }) => record.emotion || now - record.at < recentSpan)
			.map((item) => item.record),
		now,
		query,
		source,
	);
	const judgments = relationshipHistory(records, feelings.settled, query, source);
	const prior = judgments.filter((t) => t.relevant);
	if (prior.length) {
		const details = detailsForScene(query, true);
		const anchors = new Set(prior.flatMap((t) => t.entries.map((item) => item.record.reply)));
		feelings.active = feelings.active.filter(
			({ first, r, focus }) =>
				anchors.has(first.reply) ||
				anchors.has(r.reply) ||
				similarity(details, { text: [focus].flat().join(" ") }),
		);
	}
	return { feelings, judgments, prior };
}

export async function privateHistory(actor: string, now: number, query: string, source?: string) {
	const records = await personalRecords(actor, now, true);
	const {
		feelings: { active },
		prior,
	} = privatePerspective(records, now, query, source);
	const leads = [
		...prior.map((t) => ({ r: t.first.record, first: t.first.record, focus: t.topic })),
		...active,
	];
	const concerns = leads
		.filter(({ r }, i) => leads.findIndex((item) => item.r.reply === r.reply) === i)
		.map(({ r, first, focus }) => {
			const index = records.findIndex((item) => item.record.reply === r.reply);
			const item = records[index];
			const topic = prior.find((t) => t.first.record === r);
			const witnesses = topic
				? [...new Set([topic.last, topic.first, ...topic.entries.slice(-2, -1)])]
				: [];
			const nextConcern = records
				.slice(0, index)
				.reverse()
				.find((entry) => entry.record.emotion || entry.record.boundary)?.record.source;
			return {
				at: r.at,
				anchors: new Set([r.source, r.reply, first.source, first.reply]),
				history: witnesses
					.filter((item) => !item.record.preceding?.length)
					.map(({ record }) => [record.source, record.reply]),
				nextConcern,
				reply: r.reply,
				focus: [focus, item.text.slice(0, 160), item.answer.slice(0, 120)].flat().join(" "),
			};
		});
	const score = matchExperience(query);
	const matches = records
		.filter((item) => item.record.impression && (item.lasting || now - item.record.at < recentSpan))
		.map((item) => ({ record: item.record, hits: score(item) }))
		.filter((item) => item.hits > 0)
		.sort((a, b) => b.hits - a.hits || b.record.at - a.record.at)
		.slice(0, 2);
	const related = new Set(
		matches.flatMap(({ record }) =>
			[...(record.preceding ?? []), record.source, record.reply].map((id) => `direct:${id}`),
		),
	);
	return { related, concerns };
}

export async function lastingOriginals(actor: string) {
	const ids = new Set<string>();
	for (const { record, lasting } of await personalRecords(actor, worldNow())) {
		if (lasting)
			for (const id of [...(record.preceding ?? []), record.source]) ids.add(`direct:${id}`);
	}
	for (const event of await sceneEvents(actor, worldNow(), true)) {
		if (!lastingEvent(event, actor)) continue;
		if (!event.sighting) {
			if (event.from === actor) ids.add(`direct:${event.source}`);
			continue;
		}
		const prefix = event.kind === "moment" ? "comment" : "group-line";
		ids.add(`${prefix}:${event.source}:${event.sighting.anchor}`);
		for (const entry of [event.reaction, event.answer, event.follow]) {
			if (!entry?.publication || !entry.mark) continue;
			ids.add(`${prefix}:${event.source}:${entry.publication.seq ?? entry.mark.id}`);
		}
	}
	return ids;
}

function keywords(value: string) {
	return memoryTerms(value.slice(-600));
}
function topicScore(e: HeardEvent, terms: Set<string>) {
	const visible = e.sighting
		? [...e.sighting.lines, ...e.sighting.responses.map((r) => r.text)]
		: [e.word, e.tone, currentBelief(e)?.view, peerBelief(e)?.peerView, e.sourceName];
	return matchCount(keywords(visible.join(" ")), terms);
}

export async function personalViews(
	actor: string,
	now: number,
	events: HeardEvent[],
	query = "",
	selective = false,
	records?: PersonalRecord[],
) {
	const terms = keywords(query);
	const memories: {
		at: number;
		view: string;
		lasting: boolean;
		score: number;
		related: boolean;
	}[] = [];
	const add = (at: number, view: string, lasting: boolean, hits: number) => {
		const related = hits > 0 || now - at <= 7 * day;
		if ((selective && !related) || (!lasting && (now - at >= recentSpan || !related))) return;
		memories.push({ at, view, lasting, related, score: recallWeight(at, now, lasting, hits) });
	};
	const score = matchExperience(query);
	for (const item of records ?? (await personalRecords(actor, now))) {
		if (item.record.impression)
			add(item.record.at, item.record.impression, item.lasting, score(item));
	}
	for (const event of events) {
		const hits = topicScore(event, terms);
		const latest = currentBelief(event);
		for (const entry of latest ? [latest] : perspective(event, event.to === actor)) {
			if (entry.view)
				add(
					entry.at,
					event.sighting
						? entry.view
						: `${event.to === actor ? `听${event.sourceName}说过后${latest ? "又和本人聊过，" : "，"}` : ""}${entry.view}`,
					lastingOutcome(event, entry),
					hits + matchCount(keywords(entry.view), terms),
				);
		}
	}
	const byDate = [...memories].sort((a, b) => b.at - a.at);
	const ranked = memories.sort((a, b) => b.score - a.score || b.at - a.at);
	const selected = new Set(
		[byDate[0], byDate.find((v) => v.lasting), ranked.find((v) => v.lasting)].filter(
			(v): v is (typeof ranked)[number] => !!v,
		),
	);
	for (const v of ranked) {
		if (selected.size >= (selective ? 3 : 5)) break;
		if (v.related || selected.size < 2) selected.add(v);
	}
	return [...selected]
		.sort((a, b) => a.at - b.at)
		.map((v) =>
			v.lasting ? `${new Date(v.at).toLocaleDateString("zh-CN")} 留下的影响：${v.view}` : v.view,
		);
}

function lastInteraction(e: HeardEvent) {
	return Math.max(
		e.heardAt,
		e.revisions?.at(-1)?.at ?? 0,
		e.reaction?.at ?? 0,
		e.answer?.at ?? 0,
		e.follow?.at ?? 0,
		...threadOutcomes(e).map((t) => t.at),
	);
}

export function peerViews(events: HeardEvent[], actor: string, peer: string, now = worldNow()) {
	const entries = events
		.filter((e) => e.to === peer || e.from === peer)
		.flatMap((e) => {
			const revision = peerBelief(e);
			const opinions: Reaction[] = perspective(e, e.to === actor).filter(
				(own) => !revision || own.at > revision.at,
			);
			if (revision)
				opinions.push({
					at: revision.at,
					peerView: revision.peerView,
					lasting: revision.lasting,
					contact: false,
				});
			return opinions
				.filter((own) => own.peerView || own.mark?.shift)
				.map((own) => ({ own, lasting: lastingOutcome(e, own) }));
		})
		.sort((a, b) => b.own.at - a.own.at);
	const chosen = new Set(entries.filter((v) => now - v.own.at <= 7 * day).slice(0, 4));
	for (const v of entries.filter((v) => v.lasting).slice(0, 2)) chosen.add(v);
	return [...chosen]
		.sort((a, b) => a.own.at - b.own.at)
		.flatMap(({ own, lasting }) =>
			[
				own.peerView && (lasting ? `长久的影响：${own.peerView}` : own.peerView),
				own.mark?.shift && shiftNames[own.mark.shift],
			].filter(Boolean),
		);
}

export async function sharedMomentContext(
	actor: string,
	members: string[],
	message: string,
	now: number,
) {
	if (
		members.length !== 2 ||
		!members.includes(actor) ||
		!/朋友圈|那条动态|那條動態|\bmoments\b/i.test(message)
	)
		return;
	const events = (await Promise.all(members.map((id) => sceneEvents(id, now)))).flat();
	const seen = events.filter(
		(e) =>
			e.kind === "moment" &&
			e.sighting &&
			members.includes(e.from) &&
			members.includes(e.to) &&
			now - e.at < 86400000,
	);
	if (!seen.length) return;
	const posts = ((await appDB.state.get("feedList"))?.value ?? []) as IStateFeed[];
	const related = seen
		.sort((a, b) => b.at - a.at)
		.find((e) =>
			posts.some(
				(p) =>
					p.id === e.source &&
					p.audience === undefined &&
					[activeAccount, ...members].includes(p.userId),
			),
		);
	if (!related?.sighting) return;
	const user =
		getAllProfilesValueSnapshot().find((p) => p.id === activeAccount)?.nickname || "共同朋友";
	const quotes = observedLines(related, actor, user, true);
	return `群里提到了朋友圈。最近你们三人都能看见的评论如下。只有话题确实相关时才自然接话，不确定指哪条就别猜，不复述记录。\n${JSON.stringify(quotes)}`;
}

export async function groupTone(
	actor: string,
	members: string[],
	now: number,
	aliases?: Record<string, string>,
) {
	const events = await sceneEvents(actor, now, true);
	const shifts = events
		.flatMap((event) => {
			const incoming = event.to === actor;
			const id = incoming ? event.from : event.to;
			if (!members.includes(id)) return [];
			const name = (aliases?.[id] || (incoming ? event.sourceName : event.recipient)).slice(0, 50);
			const revision = peerBelief(event);
			const marks = [
				event.reaction?.mark,
				event.answer?.mark,
				event.follow?.mark,
				...threadOutcomes(event).map((o) => o.mark),
			].filter(
				(mark): mark is StoryMark =>
					!!mark?.shift && (!revision || mark.actor !== actor || mark.at > revision.at),
			);
			const remembersPeer = perspective(event, incoming).some(
				(own) => (own.peerView || own.mark?.shift) && lastingOutcome(event, own),
			);
			const visible =
				now - lastInteraction(event) < recentSpan ? marks : remembersPeer ? marks.slice(-1) : [];
			return visible.flatMap((mark) =>
				mark?.shift
					? [
							{
								at: mark.at,
								tone: [
									name,
									mark.actor === actor ? "你对这位群友" : "你感觉这位群友对你，未必准确",
									shiftNames[mark.shift],
								],
							},
						]
					: [],
			);
		})
		.sort((a, b) => a.at - b.at)
		.slice(-4);
	if (shifts.length)
		return `你和这些群友的相处变化，按先后排列。只影响接话和语气，不说出记录，不提私聊或猜测原因。${JSON.stringify(shifts.map((item) => item.tone))}`;
}

function sharedPast(
	actor: string,
	events: HeardEvent[],
	query: string,
	now: number,
	subject: string,
) {
	const terms = memoryTerms(query.slice(-500));
	const matches = events.flatMap((e) => {
		if (!e.later?.question?.mark || !e.sighting) return [];
		const [starter] = participantsOf(e);
		const name = e.from === actor ? e.recipient : e.sourceName;
		const own = threadOutcomes(e, actor)
			.reverse()
			.filter((t) => now - t.at < recentSpan || lastingOutcome(e, t));
		const view = own.find((t) => t.view)?.view;
		const peer = own.find((t) => t.peerView)?.peerView;
		const response = e.sighting.responses.at(-1);
		if (!response) return [];
		const quote = response.text;
		const keys = memoryTerms(
			[name, ...e.sighting.lines, quote, peer, view].filter(Boolean).join(" "),
		);
		const score = matchCount(keys, terms);
		const status =
			e.later.response?.advice === "stop" || e.later.closing?.advice === "stop"
				? "对方或你已表明不想再谈，尊重边界"
				: e.later.response?.mark
					? "你们后来私下聊过"
					: actor === starter
						? "你后来私下问过，尚未得到回应，不追问"
						: "同伴后来私下问起，你还没回";
		const at = lastInteraction(e);
		return [
			{
				score,
				at,
				context: {
					同伴: name,
					当时: e.kind === "moment" ? "朋友圈" : "共同群聊",
					聊天对象当时说: e.sighting.lines[e.sighting.userFirst ? 0 : 1],
					公开原话: quote.slice(0, 72),
					说话人: sceneSpeaker(e, actor, subject, response.author),
					回应的是: sceneSpeaker(e, actor, subject, response.recipient),
					后续: status,
					时间: new Date(at).toLocaleDateString("zh-CN"),
					你对聊天对象的印象: view,
					你对同伴的印象: peer,
				},
			},
		];
	});
	const best = matches.sort((a, b) => b.score - a.score || b.at - a.at)[0];
	if (!best || (!best.score && now - best.at > day)) return;
	return `之前的事，只有话题相关才影响语气，不复述私聊，不把印象当事实，后来的变化优先。${JSON.stringify(best.context)}`;
}

async function laterAccounts(
	actor: string,
	events: HeardEvent[],
	now: number,
	notes: Exchanges,
	source?: string,
) {
	const link = new Map<HeardEvent, string>();
	if (!events.length) return link;
	const records: SceneReport[] = [];
	const rows = await messagesFor(directThread(actor)).reverse().limit(40).toArray();
	const byId = new Map(rows.map((row) => [row.id, row]));
	const clues = events.map((e) => ({
		e,
		details: detailsForScene(
			[
				e.word,
				e.reaction?.view,
				currentBelief(e)?.view,
				notes.get(currentBelief(e)?.reply ?? "")?.text.slice(0, 240),
			]
				.filter(Boolean)
				.join(" "),
		),
	}));
	const proposed = new Map<string, HeardEvent>();
	for (const row of rows) {
		if (
			row.kind !== "direct" ||
			row.at === undefined ||
			row.at > now ||
			notes.has(row.id) ||
			!row.message.replyAnchor ||
			row.message.replyAnchor === source
		)
			continue;
		const input = byId.get(row.message.replyAnchor);
		if (input?.kind !== "direct" || input.at === undefined || input.position >= row.position)
			continue;
		const sent = input.at;
		const text = plain(input.message);
		const answer = directOriginal(row.message)?.text;
		if (!suitable(text) || !answer || !suitable(answer) || hypothetical.test(text)) continue;
		const matches = clues
			.flatMap(({ e, details }) => {
				if (sent <= (currentBelief(e)?.at ?? e.heardAt)) return [];
				const score = similarity(details, { text })?.score ?? 0;
				return score >= 5 ? [{ e, score }] : [];
			})
			.sort((a, b) => b.score - a.score);
		if (!matches.length || matches[1]?.score === matches[0].score) continue;
		proposed.set(row.id, matches[0].e);
		records.push({
			to: actor,
			kind: "impression",
			source: input.id,
			reply: row.id,
			at: row.at,
			heardAt: row.at,
			word: "",
			impression: "相关对话",
		});
	}
	const valid = await verified(actor, records, now, notes);
	for (const r of valid.reverse()) {
		const e = proposed.get(r.reply);
		if (e) link.set(e, r.reply);
	}
	return link;
}

export async function sceneCue(
	actor: string,
	now: number,
	query = "",
	selective = false,
	turn?: EmotionTurn,
	lastSceneAt = 0,
	revisited?: string[],
	recalled?: ReadonlySet<string>,
	partner?: string,
) {
	const people = getAllProfilesValueSnapshot();
	const person = people.find((p) => p.id === actor);
	const role = person?.roleplay;
	if (
		!person ||
		!role?.enabled ||
		(role.sceneIdentity && role.sceneIdentity.owner !== activeAccount)
	)
		return "";
	const cast = companions(role, people)
		.filter((p) => castTie(person, p))
		.sort((a, b) => Number(query.includes(b.nickname)) - Number(query.includes(a.nickname)));
	const notes: Exchanges = new Map();
	const [events, records] = await Promise.all([
		sceneEvents(actor, now, true, notes),
		personalRecords(actor, now, true),
	]);
	const personal = await personalViews(actor, now, events, query, selective, records);
	const { feelings, judgments } = privatePerspective(records, now, query, turn?.source);
	const name = partner || people.find((p) => p.id === activeAccount)?.nickname;
	const subject = name && name !== "我" ? `${name}（聊天对象）` : "聊天对象";
	const impressions = [
		relationshipContext(judgments, turn, recalled, person.nickname, name || "聊天对象"),
		emotionalContext(feelings, turn, lastSceneAt, revisited),
		personal.length
			? `你过去留下的印象，只是你当时的理解，谁说过什么以原话为准。${JSON.stringify(personal)}`
			: "",
	]
		.filter(Boolean)
		.join("\n");
	if (!sharedWorld(role)) return impressions;
	const terms = keywords(query);
	const past = sharedPast(actor, events, query, now, subject);
	const selected = events
		.map((e) => {
			const revision = currentBelief(e);
			const exchange = revision && revision.source !== turn?.source && notes.get(revision.reply);
			const relevance =
				exchange && terms.size
					? matchCount(keywords(exchange.text), terms) +
						matchCount(keywords(exchange.answer), terms)
					: 0;
			return { e, score: topicScore(e, terms) + relevance, age: now - lastInteraction(e) };
		})
		.filter((v) => v.age <= 7 * day || v.score > 0)
		.sort((a, b) => b.score - a.score || a.age - b.age)
		.map((v) => v.e)
		.slice(0, 3);
	const heard = selected.filter((e) => !e.sighting && e.to === actor);

	const link = await laterAccounts(actor, heard, now, notes, turn?.source);
	const excerpt = (label: string, reply?: string) => {
		const exchange = reply && notes.get(reply);
		if (!exchange) return;
		const clip = (value: string, size: number) =>
			value.length > size ? `${value.slice(0, size)}…` : value;
		return [
			label,
			[subject, clip(exchange.text, 104)],
			[`${person.nickname}（你）`, clip(exchange.answer, 82)],
		];
	};
	const items = selected.map((e) => {
		const index = heard.indexOf(e);
		const revision = currentBelief(e);
		const peerJudgment = peerBelief(e);
		const own =
			threadOutcomes(e, actor).at(-1) ?? (e.to === actor ? e.follow ?? e.reaction : e.answer);
		return [
			...(!e.sighting && now - e.at >= recentSpan
				? [new Date(e.at).toLocaleDateString("zh-CN")]
				: []),
			...(index >= 0 && turn ? [`H${index + 1}`] : []),
			...sceneEvidence(e, actor, subject),
			revision && e.reaction?.view && `仅是初听时的想法：${e.reaction.view}`,
			revision && `后来你对${subject}的判断：${revision.view}`,
			peerJudgment && `你后来怎么看${e.sourceName}：${peerJudgment.peerView}`,
			revision &&
				revision.source !== turn?.source &&
				excerpt("形成这次判断时你们的对话节选", revision.reply),
			excerpt("可能相关的后续私聊，自行判断是否同一件事", link.get(e)),
			own?.mark?.feeling &&
				socialFeeling(own.mark, now) &&
				`你当时感到${feelingNames[own.mark.feeling]}`,
			!peerJudgment &&
				own?.peerView &&
				(now - own.at < recentSpan || lastingOutcome(e, own)) &&
				`你对同伴的看法：${own.peerView}`,
			e.reaction?.mark &&
				!e.reaction.publication &&
				(e.answer?.mark
					? "你们已就此聊过"
					: e.to === actor
						? "你说过这事，没收到答复"
						: "同伴曾向你问起"),
			e.to === actor && e.answer?.advice === "ask" && "同伴建议你自己去问",
			e.to === actor && e.answer?.advice === "stop" && "同伴不愿再谈，尊重界限，不要主动提起",
			e.to === actor &&
				e.reaction &&
				!e.reaction.publication &&
				!e.reaction.contact &&
				"你当时决定不找本人追问",
		].filter(Boolean);
	});
	if (turn) {
		turn.accounts = heard.map((e) => accountRef(e.from, e));
		turn.accountLines = heard.map((e) => JSON.stringify(items[selected.indexOf(e)]));
	}
	return [
		role.sceneIdentity?.world?.startsWith("oc:") &&
			`共同世界${JSON.stringify(role.sceneIdentity.world.slice(3))}`,
		`共同时间线第${timelineDay(role, now)}天。同伴各自生活，只知道自己经历、见过或听说的事。感受会变化，不把亲近等同恋爱。`,
		cast.length &&
			`同伴关系${JSON.stringify(cast.slice(0, 6).map((p) => [p.nickname, castTie(person, p)?.label.slice(0, 60), ...(role.scenePeers?.[p.id]?.view ? [`你起初的看法（仅自己知道）：${role.scenePeers[p.id].view.slice(0, 80)}`] : [])]))}`,
		impressions,
		heard.length && perspectiveRule,
		turn &&
			heard.length &&
			"如果这次私聊让你重新判断某条转述，末尾附[印象:H编号|现在怎么看聊天对象|现在怎么看讲述人]，最后一项可省，长久影响用铭记替代印象。只选相关的一条，写自己怎么想，不复述私聊。没变化就不写。",
		!heard.length && past,
		items.length &&
			`你经历过的事（对方指当前私聊对象，旧事不代表近况）。区分亲眼所见和转述，不把看到的互动说成同伴告诉你。只在相关时自然流露，别猜测私下发生了什么。不要照搬原话、泄露内心记录或反复追问。${JSON.stringify(items)}`,
		!!heard.length && past,
	]
		.filter(Boolean)
		.join("\n");
}
