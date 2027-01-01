import { MYSELF_ID } from "@/faker/wechat/user";
import i18n from "@/i18n";
import { momentPath } from "@/router/paths";
import type { Recollection } from "@/services/characterLife";
import { decodeChatSticker } from "@/services/chatStickers";
import { circlePeers } from "@/services/circleStore";
import {
	type StoryTicket,
	storyCue,
	storyForConversation,
	storyOpportunity,
} from "@/services/circleStories";
import { conversationTopic } from "@/services/conversationTopic";
import { momentOriginal } from "@/services/messageFacts";
import { postMomentComment, publishMoment, setMomentLike } from "@/services/moments";
import { describeSharedPhoto } from "@/services/photoContext";
import type { FollowUpChange } from "@/services/privateFollowUp";
import { type RoleAction, offerActions, takeAction } from "@/services/roleActions";
import { canInvite, readCalls } from "@/services/virtualCalls";
import atomWithStorage from "@/stateV2/atomWithStorage";
import { thoughtTopic } from "@/stateV2/contactMemory";
import {
	type ContactRecall,
	contactRecallIsCurrent,
	ignoredContactMemory,
} from "@/stateV2/contactMemory";
import { readDirectTail } from "@/stateV2/conversation";
import atomWithDatabase from "@/stateV2/databaseAtom";
import { accountKey, activeAccount } from "@/stateV2/identity";
import { type IFeedComment, type IStateFeed, canReadMoment, readFeedList } from "@/stateV2/moments";
import { type IStateProfile, getMomentAudience, getProfileValueSnapshot } from "@/stateV2/profile";
import { type RoleplayModel, apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { mainStore } from "@/stateV2/store";
import { worldNow } from "@/stateV2/world";
import { getSlateOriginal } from "@/wechatComponents/SlateText/utils";
import { nanoid } from "nanoid";
import {
	chosenRest,
	contactChoice,
	readContactDecision,
	reconsideration,
	roleplayTextLimit,
} from "../../../../../shared/roleplayContext";
import {
	appendCharacterMessage,
	buildCharacterRequest,
	privateMessages,
} from "../conversation/roleplay";
import type { ContactDecision } from "./contactOpportunities";

import { requestWithContactRecall } from "./contactRecall";
import {
	type MomentDialogue,
	dialogueDirection,
	dialogueFor,
	meetingComment,
	peerComment,
	safePublicLine,
	unrelatedCast,
} from "./momentDialogue";
import { reservedCommentThreads } from "./momentScene";

export type AgentAction = "initiative" | "moment";
export type AutomationAction = AgentAction | "comment";
type CommentTarget = ReturnType<typeof momentOriginal> & {
	dialogue?: MomentDialogue;
	revisiting?: boolean;
	alreadyLiked?: boolean;
	alreadyCommented?: boolean;
	id: string;
	images: string[];
	reply?: {
		id: string;
		authorId: string;
		name: string;
		at: number;
		original: ReturnType<typeof getSlateOriginal>;
		parent?: ReturnType<typeof getSlateOriginal>;
		parentId?: string;
	};
	userId: string;
	author: string;
};
type GeneratedAction = {
	story?: StoryTicket;
	id: string;
	characterId: string;
	text: string;
	recallRunId?: string;
	recall?: ContactRecall;
};
export type AgentDraft = GeneratedAction & {
	operation?: RoleAction;
	call?: { at?: number };
	selection?: number;
	reconsiderInMinutes?: number;
	waiting?: boolean;
	restMinutes?: number;
	onlyForMe?: boolean;
	action: AgentAction;
	targetFeedId?: never;
	status?: string;
	previousStatus?: string;
	sticker?: string;
};
type AgentComment = GeneratedAction & { action: "comment"; targetFeedId: string; liked?: boolean };
type AgentWorkspace = { scene: string; action: AgentAction; characterIds: string[] };

export const agentLimits = { characters: 3, scene: 800, text: 600 };
export const skipAgentTurn = "[[SKIP]]";
const likeTurn = "[[LIKE]]";
const commentLength = 160;
const recentPostAge = 3 * 24 * 60 * 60_000;
const autoCommentPrefix = "agent-auto-";
export const agentWorkspaceAtom = atomWithStorage<AgentWorkspace>(accountKey("agentWorkspace"), {
	scene: "",
	action: "initiative",
	characterIds: [],
});
export const agentDraftsAtom = atomWithDatabase<AgentDraft[]>(accountKey("agentDrafts"), []);

export function canRunAgent(profile?: IStateProfile) {
	return !!(
		profile &&
		profile.id !== MYSELF_ID &&
		profile.roleplay?.enabled &&
		profile.roleplay.persona.trim()
	);
}

function commentTarget(
	post: IStateFeed,
	characterId: string,
	now: number,
	ignored = new Set<string>(),
	replyId?: string,
	peers = new Set<string>(),
	revisiting = false,
) {
	const author = getProfileValueSnapshot(post.userId);
	if (!author || post.sendTimestamp > now || !canReadMoment(post, characterId, getMomentAudience()))
		return;
	const comments = post.comments ?? [];
	const answered = new Set(
		comments
			.filter((c) => c.fromUserId === characterId || c.sceneReply)
			.map((c) => c.replyCommentId),
	);
	const alreadyLiked = !!post.likeUserIds?.includes(characterId);
	const alreadyCommented = comments.some((c) => c.fromUserId === characterId);
	const parent = comments
		.filter(
			(c) =>
				(!replyId || c.id === replyId) &&
				(meetingComment(post, characterId, c) ||
					(((c.fromUserId === MYSELF_ID && !c.generated && !c.id.startsWith(autoCommentPrefix)) ||
						peerComment(post, characterId, c, peers)) &&
						(c.replyUserId === characterId || (!c.replyUserId && post.userId === characterId)))) &&
				c.sendTimestamp <= now &&
				(revisiting || now - c.sendTimestamp <= recentPostAge) &&
				!answered.has(c.id) &&
				!ignored.has(JSON.stringify([post.id, c.id])),
		)
		.sort(
			(a, b) =>
				Number(b.fromUserId === MYSELF_ID) - Number(a.fromUserId === MYSELF_ID) ||
				b.sendTimestamp - a.sendTimestamp,
		)[0];
	if (
		!parent &&
		(post.userId === characterId ||
			(!revisiting && now - post.sendTimestamp > recentPostAge) ||
			ignored.has(post.id) ||
			(!revisiting && (alreadyLiked || alreadyCommented)) ||
			(alreadyLiked && alreadyCommented) ||
			(!alreadyCommented &&
				comments.filter((c) => c.generated || c.id.startsWith(autoCommentPrefix)).length >= 2))
	)
		return;
	const dialogue = dialogueFor(characterId, post, peers, parent);
	if (!parent && !dialogue && unrelatedCast(characterId, post)) return;
	if (
		dialogue &&
		!parent &&
		!alreadyCommented &&
		comments.some((c) => c.generated && !c.replyCommentId)
	)
		return;
	const original = momentOriginal(post.content);
	if (!original.text.trim() && !original.emoji?.length && !original.fact) return;
	const previous = parent?.replyCommentId && comments.find((c) => c.id === parent.replyCommentId);
	const sender = parent && getProfileValueSnapshot(parent.fromUserId);
	return {
		id: post.id,
		revisiting,
		alreadyLiked,
		alreadyCommented,
		dialogue,
		images: post.content.type === "textWithImages" ? post.content.imagesInfo : [],
		userId: post.userId,
		author: ((dialogue && author.nickname) || author.remark || author.nickname).slice(0, 120),
		reply: parent
			? {
					id: parent.id,
					authorId: parent.fromUserId,
					name:
						(dialogue && sender?.nickname) ||
						sender?.remark ||
						sender?.nickname ||
						parent.fromUserId,
					at: parent.sendTimestamp,
					original: getSlateOriginal(parent.text),
					parent: previous ? getSlateOriginal(previous.text) : undefined,
					parentId: previous ? previous.id : undefined,
				}
			: undefined,
		...original,
	};
}

export async function offlineCommentTarget(
	postId: string,
	actor: string,
	at: number,
	reply?: string,
) {
	const post = (await readFeedList([actor])).find((p) => p.id === postId);
	if (!post || post.audience || post.comments?.some((c) => c.sendTimestamp > at)) return;
	const target = commentTarget(post, actor, at, undefined, reply, await circlePeers(actor));
	return target?.dialogue &&
		target.reply?.id === reply &&
		(await currentCommentPost(actor, target, at))
		? target
		: undefined;
}

export async function findAgentCommentTarget(
	characterId: string,
	now: number,
	ignoredPosts: Set<string>,
	exact?: { postId: string; replyId?: string; revisiting?: boolean },
) {
	const model = resolveRoleplayModel(mainStore.get(apiSettingsAtom), characterId);
	const hidden = await ignoredContactMemory(characterId);
	const peers = await circlePeers(characterId);
	const posts = await readFeedList([characterId]);
	const reserved = await reservedCommentThreads(characterId, now, posts);
	const targets = posts
		.filter(
			(p) =>
				(!exact || p.id === exact.postId) && !reserved.has(p.id) && !hidden.has(`moment:${p.id}`),
		)
		.sort((a, b) => b.sendTimestamp - a.sendTimestamp)
		.map((post) =>
			commentTarget(post, characterId, now, ignoredPosts, exact?.replyId, peers, exact?.revisiting),
		)
		.filter(
			(target) =>
				target &&
				(!exact || target.reply?.id === exact.replyId) &&
				!hidden.has(`comment:${target.id}:${target.reply?.id}`) &&
				!hidden.has(`comment:${target.id}:${target.reply?.parentId}`) &&
				(model || commentTask(target).length <= roleplayTextLimit),
		);
	const score = (target?: CommentTarget) =>
		target?.reply
			? target.reply.authorId === MYSELF_ID
				? 3
				: 2
			: target && (target.dialogue || peers.has(target.userId))
				? 1
				: 0;
	return targets.sort(
		(a, b) => score(b) - score(a) || (b?.reply?.at ?? 0) - (a?.reply?.at ?? 0),
	)[0];
}

type PhotoObservation = { index: number; description: string };

async function commentPhotos(
	characterId: string,
	model: RoleplayModel | null,
	target: CommentTarget,
	signal: AbortSignal,
) {
	const requested = Array.from(
		(target.reply?.original.text ?? "").matchAll(/第([1-9一二三四五六七八九])张/g),
		([, number]) => (Number(number) || "一二三四五六七八九".indexOf(number) + 1) - 1,
	);
	const selected = [
		...new Set(requested.length ? requested : target.images.map((_, index) => index)),
	]
		.filter((index) => index < target.images.length)
		.slice(0, 3);
	const records = await Promise.all(
		selected.map(async (index) => {
			const description = await describeSharedPhoto(
				model,
				target.images[index],
				signal,
				characterId,
			);
			return description ? { index: index + 1, description } : undefined;
		}),
	);
	return records.filter((record): record is PhotoObservation => !!record);
}

const commentTask = (
	{ author, text, emoji, fact, reply, dialogue }: CommentTarget,
	photos: PhotoObservation[] = [],
	commentOnly = false,
) => {
	if (
		dialogue &&
		!fact &&
		!emoji?.length &&
		!photos.length &&
		!reply?.original.emoji?.length &&
		!reply?.parent?.emoji?.length
	) {
		return [
			reply || commentOnly
				? `不回就只发 ${skipAgentTurn}。`
				: `也可只发 ${likeTurn} 点赞，或 ${skipAgentTurn} 略过。求助或伤心时别点赞。`,
			`${author}的朋友圈：${JSON.stringify(text)}`,
			reply?.parent && `你刚才说：${JSON.stringify(reply.parent.text)}`,
			reply &&
				`${reply.name}${dialogue.step === "meet" && !reply.parent ? "在评论区说" : "对你说"}：${JSON.stringify(reply.original.text)}`,
		]
			.filter(Boolean)
			.join("\n");
	}
	return `根据以下朋友圈写一条自然的评论，不超过${commentLength}字。${commentOnly ? "只写公开留言，不提私聊，改变主意就略过。" : reply ? "有人给你留言，请接对方的这句话，不能用点赞代替回复。" : `若只想点个赞，就只输出 ${likeTurn}。遇到伤心的事、求助或提问不要点赞。`}如果没有值得评论的内容，只输出 ${skipAgentTurn}。\n${JSON.stringify({ 发布者: author, 动态正文: text, 表情: emoji, 附件: fact, 首图可见内容: photos.find((photo) => photo.index === 1)?.description, 其他图片: photos.filter((photo) => photo.index !== 1), 回复对象: reply?.name, 对方原话: reply?.original, 上一句: reply?.parent })}`;
};

function matchesCommentTarget(
	post: IStateFeed,
	characterId: string,
	target: CommentTarget,
	now: number,
) {
	const current = commentTarget(
		post,
		characterId,
		now,
		undefined,
		target.reply?.id,
		new Set(target.dialogue ? [target.dialogue.peer] : []),
		target.revisiting,
	);
	return JSON.stringify(current) === JSON.stringify(target);
}

export async function currentCommentPost(
	characterId: string,
	target: CommentTarget,
	at = worldNow(),
) {
	const peers = await circlePeers(characterId);
	const hidden = await ignoredContactMemory(characterId);
	if (
		hidden.has(`moment:${target.id}`) ||
		hidden.has(`comment:${target.id}:${target.reply?.id}`) ||
		hidden.has(`comment:${target.id}:${target.reply?.parentId}`)
	)
		return;
	return (await readFeedList([characterId])).find(
		(post) =>
			post.id === target.id &&
			JSON.stringify(
				commentTarget(post, characterId, at, undefined, target.reply?.id, peers, target.revisiting),
			) === JSON.stringify(target),
	);
}

export async function createAgentComment(
	characterId: string,
	target: CommentTarget,
	signal: AbortSignal,
	occurredAt?: number,
	commentOnly = false,
): Promise<AgentComment> {
	const profile = getProfileValueSnapshot(characterId);
	if (!profile?.roleplay || !canRunAgent(profile))
		throw new Error(i18n.t("wechatPage.agent.unavailable"));
	const model = resolveRoleplayModel(mainStore.get(apiSettingsAtom), characterId);
	const id = `agent-${nanoid()}`;
	const skipped: AgentComment = {
		id,
		characterId,
		action: "comment",
		targetFeedId: target.id,
		text: skipAgentTurn,
	};
	if (!(await currentCommentPost(characterId, target, occurredAt))) return skipped;
	const photos = await commentPhotos(characterId, model, target, signal);
	const shared = !occurredAt
		? await storyForConversation(characterId, "", "", target.id, true, {
				answeringAuthor: target.reply?.authorId === activeAccount,
			})
		: undefined;
	const direction = shared
		? "你也在场，顺着这条公开动态接话。不要透露私聊内容。"
		: target.dialogue
			? await dialogueDirection(characterId, target.id, target.text, target.dialogue)
			: undefined;
	const request = await buildCharacterRequest(
		profile,
		profile.roleplay,
		[
			{
				role: "user",
				content: [
					direction,
					target.alreadyLiked && "你之前已给这条动态点过赞。",
					commentTask(target, photos, commentOnly),
				]
					.filter(Boolean)
					.join("\n"),
			},
		],
		"comment",
		{
			publicThread: !!target.dialogue || !!shared,
			asOf: occurredAt,
			query: [target.text, target.reply?.original.text].filter(Boolean).join("\n"),
			model,
		},
	);
	if (!(await currentCommentPost(characterId, target, occurredAt))) return skipped;
	request.story = shared;
	const raw = (
		await requestWithContactRecall(
			model,
			request,
			signal,
			id,
			occurredAt ?? (target.dialogue ? worldNow() : undefined),
		)
	).trim();
	const liked = !commentOnly && raw === likeTurn && !target.reply;
	if (
		(target.dialogue || shared) &&
		!liked &&
		!safePublicLine(raw, [
			target.text,
			target.reply?.original.text ?? "",
			target.reply?.parent?.text ?? "",
		])
	)
		return skipped;
	const text = liked ? i18n.t("together.liked") : raw.includes(likeTurn) ? skipAgentTurn : raw;
	if (text.length > commentLength)
		throw new Error(i18n.t("wechatPage.agent.responseTooLong", { count: commentLength }));
	return {
		id,
		recallRunId: id,
		characterId,
		action: "comment",
		targetFeedId: target.id,
		liked,
		text,
		recall: request.recall,
		story: request.story,
	};
}

export function contactSituation(
	contactDecision: Pick<ContactDecision, "occasion" | "options" | "thought" | "updatedContext">,
	at: number,
	lastAt?: number,
	callAllowed = false,
	scene = "",
	activeHours?: { start: string; end: string },
) {
	return JSON.stringify({
		日常活跃时段: activeHours,
		事件: contactDecision.occasion
			? {
					newPost: "看到朋友圈动态或回复",
					reminiscence: "想起了以前的事",
					circleStory: "最近和朋友有过互动",
					sharedGroup: "看到对方在共同群聊的发言",
					lifeChange: "自己的近况有变化",
					dailyScene: "自己有了新的日常经历",
				}[contactDecision.occasion.kind]
			: "已添加微信好友",
		发生时间:
			contactDecision.occasion && new Date(contactDecision.occasion.at).toLocaleString("zh-CN"),
		可选行动: contactDecision.options?.map(({ action, name }, i) =>
			name ? { action, target: i + 1, name } : { action },
		),
		允许再考虑: !!contactDecision.options || !!contactDecision.occasion,
		上次之后: contactDecision.thought && {
			缘由: "这件事还在心上。看看后来发生了什么，你的想法可能变了。现在可以什么也不做。",
			已经做过: contactDecision.thought.steps.map((s) => ({
				行动: s.action,
				对方:
					s.action === "peer" && s.target ? getProfileValueSnapshot(s.target)?.nickname : undefined,
				时间: new Date(s.at).toLocaleString("zh-CN"),
			})),
			现况: contactDecision.updatedContext,
		},
		允许来电: callAllowed,
		上次私聊: lastAt ? new Date(lastAt).toLocaleString("zh-CN") : undefined,
		相关情况: scene.trim() || undefined,
		当前时间: new Date(at).toLocaleString("zh-CN"),
	});
}

export async function createAgentDraft(
	characterId: string,
	scene: string,
	action: AgentAction,
	signal: AbortSignal,
	automatic = false,
	focus?: string,
	story?: StoryTicket,
	recollection?: Recollection,
	topic?: string,
	contactDecision?: ContactDecision,
): Promise<AgentDraft> {
	const profile = getProfileValueSnapshot(characterId);
	if (!profile?.roleplay || !canRunAgent(profile))
		throw new Error(i18n.t("wechatPage.agent.unavailable"));
	const at = recollection?.at ?? worldNow();
	const recentChat = action === "initiative" ? await readDirectTail(characterId, 24) : [];
	const model = resolveRoleplayModel(mainStore.get(apiSettingsAtom), characterId);
	const chat = action === "initiative" ? await privateMessages(characterId, recentChat) : undefined;
	const history = (chat?.filtered ?? [])
		.filter((m) => !m.at || (m.at <= at && (contactDecision || at - m.at < 7 * 86400000)))
		.filter(({ content }) => !!model || content.length <= roleplayTextLimit)
		.slice(-8);
	const callAllowed =
		!!contactDecision &&
		(!contactDecision.options || contactDecision.options.some((o) => o.action === "send")) &&
		!document.hidden &&
		canInvite(await readCalls(), characterId, at);
	const task =
		contactDecision !== undefined
			? contactSituation(
					contactDecision,
					at,
					history.at(-1)?.at,
					callAllowed,
					scene,
					profile.roleplay.activeHours,
				)
			: [
					automatic
						? `现在是${new Intl.DateTimeFormat("zh-CN", { weekday: "long", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at))}。你在忙自己的事。没人发来新消息，别接着回答上一次，也别重复说过的话。如果没有什么真的想说的，只输出 ${skipAgentTurn}。`
						: "按自己的性格和最近的生活决定想说什么。话题只是参考，不代表事情发生过，也不代表对方说过这些话。",
					scene.trim() && `可选话题\n${scene.trim().slice(0, agentLimits.scene)}`,
				]
					.filter(Boolean)
					.join("\n\n");
	const selected =
		story ??
		(contactDecision === undefined && automatic && !focus && !scene.trim()
			? (await storyOpportunity(characterId, action, 0, worldNow()))?.story
			: undefined);
	const joint = !!selected && "pair" in selected;
	const request = await buildCharacterRequest(
		profile,
		profile.roleplay,
		[...history.map(({ role, content }) => ({ role, content })), { role: "user", content: task }],
		action,
		{
			focus,
			asOf: recollection?.at,
			publicThread: (joint || !!recollection) && action === "moment",
			previousTurn: chat?.filtered
				.slice()
				.reverse()
				.find((m) => m.role === "assistant" && m.at && m.at <= at)?.at,
			query: contactDecision
				? [focus && (await thoughtTopic(characterId, focus)), topic, conversationTopic(history)]
						.filter(Boolean)
						.join("\n")
				: topic ?? (scene.trim() || conversationTopic(history)),
			omit: new Set(history.map(({ id }) => `direct:${id}`).filter((key) => key !== focus)),
			model,
			recentStickers: history.flatMap(({ stickerId }) => stickerId ?? []),
		},
	);
	const id = `agent-${nanoid()}`;
	if (focus && !request.recall.refs.some((r) => r.ref.id === focus))
		return { id, characterId, action, text: skipAgentTurn };
	request.story = selected;
	request.recall.recent = chat && {
		...chat.check,
		lastReplyAt: history
			.slice()
			.reverse()
			.find((m) => m.role === "assistant")?.at,
	};
	if (recollection) request.request.status = undefined;
	if (contactDecision !== undefined) {
		request.request.contactDecision = true;
	}
	const catalog =
		action === "initiative" && contactDecision && !recollection && !joint
			? await offerActions(request.request, characterId)
			: undefined;
	const response = await requestWithContactRecall(model, request, signal, id, recollection?.at);
	let reconsiderInMinutes: number | undefined;
	if (contactDecision) {
		const value = contactChoice(response);
		reconsiderInMinutes = reconsideration(value);
		if (value?.action === "wait")
			return {
				id,
				characterId,
				action,
				text: skipAgentTurn,
				waiting: true,
				restMinutes: chosenRest(value),
				reconsiderInMinutes,
				recall: request.recall,
			};
		if (contactDecision.options && value?.action !== "wait" && value?.action !== "call") {
			const selected = contactDecision.options.findIndex(
				(o, i) => o.action === value?.action && (o.name === undefined || value.target === i + 1),
			);
			if (selected < 0) return { id, characterId, action, text: skipAgentTurn };
			if (value.action !== "send")
				return {
					id,
					characterId,
					action,
					text: "",
					selection: selected,
					reconsiderInMinutes,
					recall: request.recall,
					recallRunId: id,
				};
		}
	}
	const raw = contactDecision !== undefined ? readContactDecision(response, callAllowed) : response;
	if (typeof raw !== "string")
		return {
			id,
			characterId,
			action,
			text: "",
			reconsiderInMinutes,
			call: raw,
			recall: request.recall,
		};
	if (
		(recollection || joint) &&
		(raw.includes(skipAgentTurn) ||
			/[［【\[]\s*(?:心情|心情变化|心情變化|释怀|釋懷|分寸|铭记|銘記|转告|轉告|印象|状态|狀態)/.test(
				raw,
			) ||
			(action === "moment" && !safePublicLine(raw)))
	)
		return { id, characterId, action, text: skipAgentTurn };
	const parsed = takeAction(raw, catalog);
	const { text, sticker, status } =
		action === "initiative"
			? decodeChatSticker(parsed.text, request.request.stickers)
			: { text: raw, sticker: undefined, status: undefined };
	if (text.length > agentLimits.text)
		throw new Error(i18n.t("wechatPage.agent.responseTooLong", { count: agentLimits.text }));
	return {
		id,
		recallRunId: id,
		characterId,
		action,
		reconsiderInMinutes,
		operation: parsed.action,
		text,
		sticker,
		status,
		previousStatus: profile.status,
		recall: request.recall,
		story: request.story,
	};
}

export function agentDestination({
	action,
	characterId,
	id,
	targetFeedId,
	liked,
}: {
	liked?: boolean;
	action: AutomationAction;
	characterId: string;
	id: string;
	targetFeedId?: string;
}) {
	return action === "initiative"
		? `/wechat/conversation/${encodeURIComponent(characterId)}`
		: momentPath(targetFeedId ?? id, action === "comment" && !liked ? id : undefined);
}

export async function publishAgentComment(
	draft: AgentComment,
	target: CommentTarget,
	allowed = () => true,
	occurredAt?: number,
) {
	if (
		!draft.text.trim() ||
		draft.text.trim() === skipAgentTurn ||
		draft.targetFeedId !== target.id ||
		!canRunAgent(getProfileValueSnapshot(draft.characterId)) ||
		!(await contactRecallIsCurrent(draft.recall)) ||
		!allowed()
	)
		return false;
	const post = await currentCommentPost(draft.characterId, target, occurredAt);
	if (!post) return false;
	const story = draft.story;
	const now = occurredAt ?? worldNow();
	if (draft.liked) {
		if (
			target.alreadyLiked ||
			target.reply ||
			post.userId === draft.characterId ||
			(story && !(await storyCue(story)))
		)
			return false;
		return setMomentLike(
			post.id,
			draft.characterId,
			true,
			(candidate) => allowed() && matchesCommentTarget(candidate, draft.characterId, target, now),
			draft.recallRunId,
			occurredAt,
		);
	}
	if (target.alreadyCommented && !target.reply) return false;
	const comment: IFeedComment = {
		id: draft.id,
		fromUserId: draft.characterId,
		generated: true,
		replyUserId: target.reply?.authorId,
		replyCommentId: target.reply?.id,
		sendTimestamp: now,
		text: draft.text.split("\n").map((line) => ({ type: "paragraph", children: [{ text: line }] })),
	};
	return postMomentComment(
		post.id,
		comment,
		(candidate) => allowed() && matchesCommentTarget(candidate, draft.characterId, target, now),
		draft.recallRunId,
		story ? async () => !!(await storyCue(story)) : undefined,
	);
}

export async function publishAgentDraft(
	draft: AgentDraft,
	allowed = () => true,
	expectedTailId?: string | null,
	followUp?: FollowUpChange,
	occurredAt?: number,
) {
	if (!(await contactRecallIsCurrent(draft.recall)) || !allowed()) return false;
	const text = draft.text;
	const profile = getProfileValueSnapshot(draft.characterId);
	const sticker =
		draft.action === "initiative" && profile?.roleplay?.stickersEnabled !== false
			? draft.sticker
			: undefined;
	if ((!text.trim() && !sticker) || text.length > agentLimits.text || !canRunAgent(profile))
		return false;
	if (draft.action === "initiative") {
		return appendCharacterMessage(
			draft.characterId,
			draft.id,
			text,
			undefined,
			expectedTailId,
			sticker,
			draft.recallRunId,
			draft.status,
			draft.previousStatus,
			followUp,
			undefined,
			undefined,
			draft.story,
			occurredAt,
			undefined,
			undefined,
			draft.operation,
		);
	}
	return publishMoment(
		{
			id: draft.id,
			userId: draft.characterId,
			agentReview: { owner: activeAccount, actor: draft.characterId },
			audience: draft.onlyForMe ? { type: "include", ids: [activeAccount] } : undefined,
			sendTimestamp: occurredAt ?? worldNow(),
			content: {
				type: "text",
				text: text.split("\n").map((line) => ({ type: "paragraph", children: [{ text: line }] })),
			},
		},
		draft.recallRunId,
		[],
		draft.story,
	);
}
