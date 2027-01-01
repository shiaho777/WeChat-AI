import { ENV_API_BASE_URL } from "@/consts";
import { companion,scheduleContext } from "@/services/companion";
import { visibleDirect } from "@/db/messageRepository";
import i18n from "@/i18n";
import { beginForegroundAgentJob, startAgentSession } from "@/services/agentJobs";
import { readLife } from "@/services/characterLife";
import { sendDirectMessages } from "@/services/chat";
import { offeredPayment, paymentDecision, settleCharacterPayment } from "@/services/chatCards";
import {
	decodeChatSticker,
	plainChatContent,
	selectChatStickers,
	stickerChatContent,
} from "@/services/chatStickers";
import { type StoryTicket, storyBubble, storyForConversation } from "@/services/circleStories";
import {
	burstStart,
	conversationContext,
	conversationTopic,
	resumesExchange,
} from "@/services/conversationTopic";
import { directMomentDecision, offerDirectMoments } from "@/services/directMoments";
import { askIntroduced } from "@/services/introduction";
import { directOriginal, lastDirectTurn } from "@/services/messageFacts";
import type { MomentChange } from "@/services/momentActions";
import { describeSharedPhoto } from "@/services/photoContext";
import {
	type FollowUpChange,
	followUpDecision,
	localTime,
	privateFollowUps,
} from "@/services/privateFollowUp";
import { momentOrigin } from "@/services/reminiscence";
import { type RoleAction, offerActions, takeAction } from "@/services/roleActions";
import {
	type ReportDraft,
	privateHistory,
	readReport,
	reportOptions,
} from "@/services/sceneReports";
import { recentPhoneConversation } from "@/services/virtualCalls";
import { recentMemoryState } from "@/stateV2/contactMemory";
import { recallContactMemory } from "@/stateV2/contactMemory";
import {
	type TConversationItem,
	readDirectContext,
	readDirectMatches,
	readDirectMessage,
} from "@/stateV2/conversation";
import { activeAccount, directPair } from "@/stateV2/identity";
import { factSlot } from "@/stateV2/memoryLayers";
import { estimateTokens, roleplayMemoryBudget } from "@/stateV2/modelBudget";
import type { RoleplayRequest } from "@/stateV2/modelRequest";
import { canMessage } from "@/stateV2/profile";
import {
	type IRoleplaySettings,
	type IStateProfile,
	getMyProfileValueSnapshot,
	getProfileValueSnapshot,
} from "@/stateV2/profile";
import { type RoleplayModel, apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { mainStore } from "@/stateV2/store";
import { worldNow } from "@/stateV2/world";
import { atom } from "jotai";
import { nanoid } from "nanoid";
import { matchPath } from "react-router-dom";
import { messageBubbles } from "../../../../../shared/characterVoice";
import { directDirection, roleplayTextLimit } from "../../../../../shared/roleplayContext";
import { privateFollowUpsEnabled } from "../characters/automationPreferences";
import { characterContext, characterLimits } from "../characters/card";
import { type PreparedContactRequest, requestWithContactRecall } from "../characters/contactRecall";
import { scenePartner, sceneRule, sceneUser } from "../characters/starters";

type ReplyStatus =
	| { state: "collecting" }
	| { state: "waiting" }
	| { state: "stopped" }
	| { state: "failed"; error: string };

export const roleplayStatusAtom = atom<Partial<Record<string, ReplyStatus>>>({});
const activeReplies = new Map<string, { messageId: string; controller: AbortController }>();

function setStatus(id: string, status?: ReplyStatus) {
	mainStore.set(roleplayStatusAtom, (previous) => ({ ...previous, [id]: status }));
}

const queued = new Map<string, number>();
const changes = new Map<string, number>();

function cancelTimer(id: string) {
	window.clearTimeout(queued.get(id));
	queued.delete(id);
}

export function queueRoleplayReply(id: string) {
	stopRoleplayReply(id, false);
	if (!canMessage(id)) return;
	const settings = getProfileValueSnapshot(id)?.roleplay;
	if (!settings?.enabled || !settings.persona.trim() || settings.replyMode === "manual") return;
	if (!ENV_API_BASE_URL && !resolveRoleplayModel(mainStore.get(apiSettingsAtom), id)) return;
	if (settings.replyMode !== "pause") {
		void requestRoleplayReply(id);
		return;
	}
	setStatus(id, { state: "collecting" });
	reschedule(id);
}

function reschedule(id: string) {
	cancelTimer(id);
	const seconds = getProfileValueSnapshot(id)?.roleplay?.replyDelay;
	const delay = Number.isFinite(seconds) ? Math.min(12, Math.max(1, seconds!)) : 3;
	queued.set(
		id,
		window.setTimeout(() => {
			queued.delete(id);
			void requestRoleplayReply(id);
		}, delay * 1000),
	);
}

export function continueTyping(id: string) {
	if (queued.has(id)) reschedule(id);
}

export function stopRoleplayReply(id: string, offerRetry = true) {
	changes.set(id, (changes.get(id) ?? 0) + 1);
	const scheduled = queued.has(id);
	cancelTimer(id);
	const pending = activeReplies.get(id);
	pending?.controller.abort();
	activeReplies.delete(id);
	setStatus(id, (scheduled || pending) && offerRetry ? { state: "stopped" } : undefined);
}

export const getLastRoleplayTurn = lastDirectTurn;

export function characterMessages(
	history: TConversationItem[],
): (RoleplayRequest["messages"][number] & { id: string; at?: number; stickerId?: string })[] {
	return history.flatMap((message) => {
		const original = directOriginal(message);
		if (!original) return [];
		const content =
			original.emoji?.length || original.fact ? JSON.stringify(original) : original.text;
		return content.trim()
			? [
					{
						id: message.id,
						at: message.sendTimestamp,
						role: message.role === "mine" ? "user" : "assistant",
						content,
						stickerId: original.sticker?.id,
					},
				]
			: [];
	});
}

export async function privateMessages(id: string, items: TConversationItem[]) {
	const messages = characterMessages(items);
	const { values, check } = await recentMemoryState(
		id,
		messages.map((m) => m.id),
	);
	const facts = new Set<string>();
	const filtered = messages
		.reverse()
		.filter((message, i) => {
			const { hidden, edit } = values[messages.length - i - 1];
			if (hidden || edit?.mergedInto) return false;
			const correction = edit?.correction.trim();
			if (correction) message.content = correction;
			const slot = message.role === "user" && factSlot(message.content);
			if (slot) {
				if (facts.has(slot)) return false;
				facts.add(slot);
			}
			if (correction) message.content = JSON.stringify({ 修订记录: correction });
			return true;
		})
		.reverse();
	return { filtered, check };
}
export async function buildCharacterRequest(
	profile: Pick<IStateProfile, "id" | "nickname" | "remark" | "status">,
	settings: IRoleplaySettings,
	messages: RoleplayRequest["messages"],
	purpose?: RoleplayRequest["purpose"],
	options: {
		query?: string;
		asOf?: number;
		publicThread?: boolean;
		resuming?: string[];
		source?: string;
		focus?: string;
		previousTurn?: number;
		omit?: ReadonlySet<string>;
		model?: RoleplayModel | null;
		recentStickers?: string[];
	} = {},
): Promise<PreparedContactRequest> {
	const name = (profile.nickname.trim() || profile.remark?.trim() || "角色").slice(0, 120);
	const direct = !purpose || purpose === "reply" || purpose === "initiative";
	if (options.publicThread && (purpose === "comment" || purpose === "moment")) {
		return {
			request: {
				name,
				purpose,
				messages,
				...characterContext(
					{
						...settings,
						worldBook: [],
						examples: undefined,
						voiceOriginals: [],
					},
					name,
					"朋友",
					[],
				),
			},
			recall: { contactId: profile.id, scope: { kind: "moments" }, refs: [] },
		};
	}
	const partner = direct ? scenePartner(settings) : undefined;
	const me = getMyProfileValueSnapshot();
	const user = direct
		? sceneUser(settings, me?.nickname)
		: me?.nickname.trim() || i18n.t("wechatPage.character.defaultUser");
	const request: RoleplayRequest = {
		name,
		purpose,
		status: settings.autoStatus === false ? undefined : (profile.status ?? "").slice(0, 120),
		...characterContext(
			settings,
			name,
			user,
			messages.map((message) => message.content),
			direct ? sceneRule(settings) : undefined,
		),
		messages,
	};
	if (direct) {
		request.partner = {
			name: user.slice(0, 120),
			previousTurn: options.previousTurn ? localTime(options.previousTurn) : undefined,
			introduction: partner ? undefined : me?.introduction?.trim().slice(0, 500) || undefined,
			relationship: settings.relationships?.[activeAccount]?.trim().slice(0, 400) || undefined,
		};
	}
	const query = options.query ?? conversationTopic(messages);
	const now = options.asOf ?? worldNow();
	const reply = !purpose || purpose === "reply";
 if(reply){
  if(companion(profile.id).story)request.narrative=true;
  const plan=scheduleContext(profile.id,now);
  if(plan)request.scenario=[plan,request.scenario].filter(Boolean).join('\n').slice(0,characterLimits.scenario);
 }
	const link = reply ? await momentOrigin(profile.id, now, query, options.focus) : undefined;
	const topic = link ? [query, link.text].join("\n") : query;
	const focus = options.focus ?? link?.post;
	const prior = direct ? await privateHistory(profile.id, now, topic, options.source) : undefined;
	const related = new Set([...(link ? [] : prior?.related ?? []), ...(options.resuming ?? [])]);
	if (link) related.add(link.source);
	if (link?.response) related.add(link.response);
	for (const id of link?.preceding ?? []) related.add(id);
	const explicitSticker = /表情包?|贴图|貼圖|sticker/i.test(query);
	if (direct && settings.stickersEnabled !== false) {
		const available = roleplayMemoryBudget(request, options.model);
		if (available >= 380)
			request.stickers = selectChatStickers(
				query,
				options.recentStickers,
				profile.id + messages.at(-1)?.content.slice(-60),
				Math.min(explicitSticker ? 12 : 3, Math.floor((available - 250) / 30)),
				!explicitSticker,
			);
	}
	const { memories, recall } = await recallContactMemory(
		profile.id,
		{ kind: purpose === "moment" || purpose === "comment" ? "moments" : "private" },
		topic,
		{
			focus,
			asOf: options.asOf,
			related,
			linked: link?.source,
			selective: direct,
			concerns: prior?.concerns,
			omit: options.omit,
			tokens: roleplayMemoryBudget(request, options.model),
		},
	);
	if (memories.length) request.memories = memories;
	if (
		link &&
		recall.refs.some((r) => r.ref.id === link.post) &&
		recall.refs.some((r) => r.ref.id === link.source)
	) {
		request.scenario = [
			`发第${recall.refs.findIndex((r) => r.ref.id === link.post) + 1}项动态时，你想起了第${recall.refs.findIndex((r) => r.ref.id === link.source) + 1}项经历。旁人只看得见公开内容。`,
			request.scenario,
		]
			.filter(Boolean)
			.join("\n")
			.slice(0, characterLimits.scenario);
	}
	return {
		recall,
		request,
		topic,
		recallingPost: !!link && recall.refs.some((r) => r.ref.id === link.source),
	};
}

export async function appendCharacterMessage(
	id: string,
	messageId: string,
	text: string,
	expectedLastId?: string,
	expectedTailId?: string | null,
	sticker?: string,
	recallRunId?: string,
	status?: string,
	previousStatus?: string,
	followUp?: FollowUpChange,
	replaceReply?: string[],
	signal?: AbortSignal,
	story?: StoryTicket,
	occurredAt?: number,
	report?: ReportDraft,
	momentChange?: MomentChange,
	operation?: RoleAction,
) {
	const isReading = () => {
		const active = matchPath("/wechat/conversation/:id", window.location.pathname)?.params.id;
		return (
			document.visibilityState === "visible" &&
			!new URLSearchParams(window.location.search).has("message") &&
			(active === id || active === encodeURIComponent(id))
		);
	};
	const lines = messageBubbles(text);
	const messages = [
		...lines.map(plainChatContent),
		...(sticker ? [stickerChatContent(sticker)] : []),
	];
	const sharedLine = story && lines.length > 1 ? await storyBubble(story, lines) : 0;
	const drafts = messages.map((content, index) => ({
		id:
			index === 0
				? messageId
				: sticker && index === messages.length - 1
					? `${messageId}:sticker`
					: `${messageId}:part:${index + 1}`,
		role: "friend" as const,
		story: index === sharedLine ? story : undefined,
		operation: index === 0 ? operation : undefined,
		momentChange: index === 0 ? momentChange : undefined,
		report: index === 0 ? report : undefined,
		replaceReply: index === 0 ? replaceReply : undefined,
		replyAnchor: expectedLastId,
		recallRunId: index === 0 ? recallRunId : undefined,
		statusChange: index === 0 && status ? { value: status, previous: previousStatus } : undefined,
		unread: !isReading(),
		emojiPreview: i18n.t("wechatPage.conversation.emojiPreview"),
		followUp: index === 0 ? followUp : undefined,
		expectedLastId: index === 0 ? expectedLastId : undefined,
		expectedTailId: index === 0 ? expectedTailId : undefined,
		content,
	}));
	if (operation || momentChange || !signal || replaceReply?.length || drafts.length < 2)
		return sendDirectMessages(id, drafts, occurredAt);
	for (const [index, draft] of drafts.entries()) {
		if (index) {
			const delay = 550 + Math.min(950, (lines[index]?.length ?? 4) * 36);
			await new Promise<void>((resolve) => {
				const finish = () => {
					window.clearTimeout(timer);
					signal.removeEventListener("abort", finish);
					resolve();
				};
				const timer = window.setTimeout(finish, delay);
				signal.addEventListener("abort", finish, { once: true });
				if (signal.aborted) finish();
			});
			draft.expectedTailId = drafts[index - 1].id;
			draft.unread = !isReading();
		}
		if (signal.aborted || !(await sendDirectMessages(id, [draft]))) return false;
	}
	return true;
}

export async function requestRoleplayReply(id: string, regenerate?: string) {
	cancelTimer(id);
	if (mainStore.get(roleplayStatusAtom)[id]?.state === "collecting") setStatus(id);
	const generation = changes.get(id);
	const profile = getProfileValueSnapshot(id);
	const settings = profile?.roleplay;
	if (!canMessage(id) || !profile || !settings?.enabled || !settings.persona.trim()) return;
	const turns = await readDirectMatches(id, (item) => !!directOriginal(item), regenerate ? 32 : 1);
	if (changes.get(id) !== generation) return;
	const replace: string[] = [];
	if (regenerate) {
		if (turns[0]?.id !== regenerate || !turns[0].replyAnchor) return;
		const originalAnchor = turns[0].replyAnchor;
		const root = regenerate.replace(/:(?:part:\d+|sticker)$/, "");
		while (
			turns[0]?.role === "friend" &&
			(turns[0].id === root || turns[0].id.startsWith(`${root}:`))
		)
			replace.push(turns.shift()!.id);
		if (!replace.length || turns[0]?.id !== originalAnchor || offeredPayment(turns[0])) return;
	}
	const [latest] = turns;
	if (latest?.role !== "mine") return;

	const previous = activeReplies.get(id);
	if (previous?.messageId === latest.id) return;
	previous?.controller.abort();
	const config = resolveRoleplayModel(mainStore.get(apiSettingsAtom), id);
	const boundedByModel = !!(config?.limits?.context || config?.limits?.input);
	const { controller, close } = startAgentSession(45_000);
	const pending = { messageId: latest.id, controller };
	activeReplies.set(id, pending);
	setStatus(id, { state: "waiting" });
	let release: Awaited<ReturnType<typeof beginForegroundAgentJob>> | undefined;

	try {
		release = await beginForegroundAgentJob(JSON.stringify([directPair(id).id, latest.id]));
		if (activeReplies.get(id) !== pending) return;
		if (!release) {
			setStatus(id);
			return;
		}
		controller.signal.throwIfAborted();
		const budget = boundedByModel
			? Math.min(
					config?.limits?.context ?? Number.POSITIVE_INFINITY,
					config?.limits?.input ?? Number.POSITIVE_INFINITY,
				)
			: undefined;
		const busy = (await readLife(id))?.current.busyUntil;
		if (busy && busy > worldNow())
			await new Promise<void>((resolve) => {
				const timer = setTimeout(resolve, Math.min(2500, busy - worldNow()));
				controller.signal.addEventListener(
					"abort",
					() => {
						clearTimeout(timer);
						resolve();
					},
					{ once: true },
				);
			});
		controller.signal.throwIfAborted();
		const history = await readDirectContext(
			id,
			(item) => {
				if (replace.includes(item.id)) return 0;
				const message = characterMessages([item])[0];
				if (!message) return 0;
				if (!config && message.content.length > roleplayTextLimit) {
					if (item.id === latest.id) throw new Error(i18n.t("wechatPage.modelCatalog.overBudget"));
					return 0;
				}
				return 8 + estimateTokens(message.content);
			},
			budget,
		);
		if (activeReplies.get(id) !== pending) return;
		if (history.at(-1)?.id !== latest.id) {
			setStatus(id);
			return;
		}
		const { filtered, check } = await privateMessages(id, history);
		const recent = filtered.filter(
			(m) =>
				m.id === latest.id || !m.at || (latest.sendTimestamp ?? worldNow()) - m.at < 7 * 86400000,
		);
		if (recent.at(-1)?.id !== latest.id) {
			setStatus(id);
			return;
		}
		const turn = recent.slice(burstStart(recent)).reverse();
		const mentionsCall = turn.some(({ id, content }) => {
			const row = history.find((item) => item.id === id);
			const original = row && directOriginal(row);
			if (!original?.text || original.fact) return false;
			const text = original.emoji?.length ? original.text : content;
			return /电话|電話|通话|通話|回拨|回撥|语音里|語音裡|打给我|打給我|未接来电|未接來電|\b(phone|called|missed call|our call|on the call|video call)\b/i.test(
				text,
			);
		});
		const imageSource =
			latest.type === "image"
				? latest.imageInfo
				: latest.type === "text" && directOriginal(latest)?.fact?.kind === "image"
					? latest.favoriteAttachment?.source
					: undefined;
		const observation = await describeSharedPhoto(config, imageSource, controller.signal, id);
		if (observation && recent.at(-1)?.id === latest.id) {
			const last = recent[recent.length - 1];
			last.content = JSON.stringify({ ...directOriginal(latest), visualObservation: observation });
		}
		if (latest.type === "text" && latest.referenceId) {
			const ref = await readDirectMessage(id, latest.referenceId);
			const last = recent.at(-1);
			if (
				ref &&
				last &&
				ref.id !== latest.id &&
				visibleDirect(ref, id) &&
				(ref.sendTimestamp ?? 0) <= (latest.sendTimestamp ?? 0)
			) {
				const { values, check: quoteCheck } = await recentMemoryState(id, [...check.ids, ref.id]);
				if ((await recentMemoryState(id, check.ids)).check.stamp !== check.stamp)
					throw new Error(i18n.t("wechatPage.contactMemory.changed"));
				const value = values.at(-1);
				if (value && !value.hidden && !value.edit?.mergedInto) {
					const correction = value.edit?.correction.trim();
					last.content = JSON.stringify({
						message: last.content,
						quoted: correction ? { text: correction, edited: true } : directOriginal(ref),
						引用原话来自: directDirection(
							ref.role === "mine" ? "user" : "character",
							profile.nickname,
							sceneUser(settings, getMyProfileValueSnapshot()?.nickname),
						),
					});
					Object.assign(check, quoteCheck);
				}
			}
		}
		const quote = turn
			.map((m) => history.find((row) => row.id === m.id))
			.find((row) => row?.type === "text" && (row.momentId || row.referenceId));
		const fromPost = quote?.type === "text" ? quote.momentId : undefined;
		const { topic, context } = conversationContext(recent);
		const prior = !quote
			? context
					.slice(0, -turn.length)
					.reverse()
					.map((m) => history.find((row) => row.id === m.id))
					.find((row) =>
						row?.role === "friend" ? row.managedMomentId : row?.type === "text" && row.momentId,
					)
			: undefined;
		const priorResult = prior?.role === "friend" ? prior.managedMomentId : undefined;
		const aboutPost =
			fromPost ?? priorResult ?? (prior?.type === "text" ? prior.momentId : undefined);
		const older = filtered.slice(0, filtered.length - recent.length);
		const resuming =
			recent.length === turn.length && !quote && resumesExchange(topic)
				? older.slice(-3).map((m) => `direct:${m.id}`)
				: undefined;
		const messages = recent.map(({ role, content }) => ({ role, content }));
		if (
			turn.length > 1 &&
			!quote &&
			!mentionsCall &&
			turn.every((m) => !m.content.trimStart().startsWith("{"))
		) {
			const burst = messages
				.slice(-turn.length)
				.map((m) => m.content)
				.join("\n");
			if (burst.length <= roleplayTextLimit)
				messages.splice(-turn.length, turn.length, { role: "user", content: burst });
		}
		const request = await buildCharacterRequest(profile, settings, messages, undefined, {
			source: latest.id,
			focus: aboutPost ? `moment:${aboutPost}` : undefined,
			query: topic,
			resuming,
			previousTurn: filtered
				.slice()
				.reverse()
				.find((m) => m.role === "assistant")?.at,
			omit: new Set([...replace, ...recent.map((item) => item.id)].map((id) => `direct:${id}`)),
			model: config,
			recentStickers: recent.slice(-8).flatMap(({ stickerId }) => stickerId ?? []),
		});
		request.recall.recent = {
			...check,
			lastReplyAt: recent
				.slice()
				.reverse()
				.find((m) => m.role === "assistant")?.at,
		};
		const quoteIndex = fromPost
			? request.recall.refs.findIndex((r) => r.ref.id === `moment:${fromPost}`)
			: -1;
		if (fromPost) {
			const last = request.request.messages.at(-1);
			if (last)
				last.content = JSON.stringify({
					本条私聊: last.content,
					回应的朋友圈:
						quoteIndex >= 0
							? `历史原文中的第${quoteIndex + 1}项，先回应对方对这条动态的提问`
							: "已不可用，不要猜测内容",
				});
		}
		if (!fromPost || quoteIndex >= 0)
			request.story = await storyForConversation(
				id,
				turn
					.slice()
					.reverse()
					.map((m) => m.content)
					.join("\n"),
				recent
					.slice(-turn.length - 5, -turn.length)
					.map((m) => m.content)
					.join("\n"),
				fromPost,
				false,
				{ priorPost: aboutPost },
			);
		const userOriginal = directOriginal(latest);
		if (mentionsCall) {
			const last = request.request.messages.at(-1);
			const call = await recentPhoneConversation(id, latest.sendTimestamp ?? worldNow());
			if (last && call) {
				const content = JSON.stringify({ 本条私聊: last.content, 最近一次通话记录: call });
				if (content.length <= roleplayTextLimit) last.content = content;
			}
		}

		const scheduling =
			!!userOriginal?.text.trim() && !userOriginal.fact && privateFollowUpsEnabled(id);
		const existingPlan = scheduling ? (await privateFollowUps(id)).slice(0, 8) : [];
		if (scheduling)
			request.request.followUp = {
				now: new Date(worldNow()).toLocaleString("sv-SE"),
				pending:
					existingPlan
						.map((p, i) => [i + 1, localTime(p.at), p.quote.slice(0, 36)].join(" "))
						.join("\n") || undefined,
			};
		const offer = offeredPayment(latest);
		request.request.paymentOffer = offer;
		const replyId = nanoid();
		const options = reportOptions(
			profile,
			latest,
			turn
				.slice()
				.reverse()
				.map((m) => m.content)
				.join("\n"),
			request.recallingPost,
		);
		request.emotions = options?.emotions;
		request.request.privateNotes = options?.directive.slice(0, 1200);
		const targets =
			regenerate ||
			offer ||
			(fromPost && quoteIndex < 0) ||
			(quote && !fromPost) ||
			new Set(
				turn
					.map((m) => history.find((row) => row.id === m.id))
					.flatMap((row) => (row?.type === "text" && row.momentId ? [row.momentId] : [])),
			).size > 1
				? []
				: await offerDirectMoments(
						request.request,
						id,
						topic,
						request.recall.refs.map((r) => r.ref.id),
						latest.sendTimestamp ?? worldNow(),
						aboutPost,
					);
		const catalog =
			regenerate || offer
				? undefined
				: await offerActions(
						request.request,
						id,
						undefined,
						latest.type === "personalCard" ? latest.contactId : undefined,
					);
		const output = await requestWithContactRecall(config, request, controller.signal, replyId);
		const { text: result, action: proposed } = takeAction(output, catalog);
		const operation =
			proposed?.op === "connect" &&
			!(await askIntroduced(id, proposed.contact, proposed.words, controller.signal))
				? undefined
				: proposed;
		const { reply: raw, change } = directMomentDecision(result, targets);
		if (change && operation) throw Error(i18n.t("wechatPage.conversation.replyFailed"));
		const { text: reply, report } = readReport(raw, options);
		if (report && turn.length > 1)
			report.preceding = turn
				.slice(1)
				.reverse()
				.map((m) => m.id);
		const plan = followUpDecision(
			reply,
			{ id: latest.id, text: userOriginal?.text ?? "" },
			id,
			scheduling && privateFollowUpsEnabled(id),
			existingPlan,
		);
		const decision = paymentDecision(plan.text, offer);
		const { text, sticker, status } = decodeChatSticker(decision.text, request.request.stickers);
		if (!messageBubbles(text).length && !sticker && !decision.status)
			throw new Error(i18n.t("wechatPage.conversation.replyFailed"));
		if (activeReplies.get(id) !== pending) return;
		const [current] = await readDirectMatches(id, (item) => !!directOriginal(item), 1);
		if (activeReplies.get(id) !== pending) return;
		if (
			current?.id !== (regenerate ?? latest.id) ||
			!getProfileValueSnapshot(id)?.roleplay?.enabled
		) {
			setStatus(id);
			return;
		}
		let anchor = latest.id;
		if (decision.status) {
			const settled = await settleCharacterPayment(id, latest.id, decision.status, replyId);
			if (!settled || activeReplies.get(id) !== pending) {
				if (activeReplies.get(id) === pending) setStatus(id);
				return;
			}
			anchor = `${decision.status}:${latest.id}`;
		}
		const canSendSticker = getProfileValueSnapshot(id)?.roleplay?.stickersEnabled !== false;
		const saved =
			text || (canSendSticker && sticker)
				? await appendCharacterMessage(
						id,
						replyId,
						text,
						anchor,
						undefined,
						canSendSticker ? sticker : undefined,
						replyId,
						request.request.status === undefined ? undefined : status,
						profile.status,
						plan.change,
						replace,
						!settings.replyMode || settings.replyMode === "instant" ? undefined : controller.signal,
						request.story,
						undefined,
						report,
						change,
						operation,
					)
				: !!decision.status;
		if (activeReplies.get(id) === pending) setStatus(id);
		return saved;
	} catch (error) {
		if (activeReplies.get(id) !== pending) return;
		let message =
			error instanceof Error ? error.message : i18n.t("wechatPage.conversation.replyFailed");
		if (controller.signal.aborted) message = i18n.t("wechatPage.conversation.replyTimeout");
		else if (error instanceof TypeError)
			message = i18n.t(
				config ? "wechatPage.model.network" : "wechatPage.conversation.replyOffline",
			);
		setStatus(id, { state: "failed", error: message });
	} finally {
		close();
		if (release) await release().catch(() => {});
		if (activeReplies.get(id) === pending) activeReplies.delete(id);
	}
}
