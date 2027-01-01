import i18n from "@/i18n";
import { localSettings } from "@/pages/wechat/characters/automationPreferences";
import {
	type ContactRecall,
	contactRecallIsCurrent,
	recordContactMemoryRun,
} from "@/stateV2/contactMemory";
import type { RoleplayUsage } from "@/stateV2/modelRequest";
import {
	ModelRequestError,
	type RoleplayRequest,
	requestRoleplayCompletion,
} from "@/stateV2/modelRequest";
import type { RoleplayModel } from "@/stateV2/roleplayModel";
import { clockStamp, worldNow } from "@/stateV2/world";
import { nanoid } from "nanoid";
import { visibleReply } from "../../../shared/roleplayContext";
import { modelLabel, recordUsage } from "./agentUsage";
import { lifeScenario, readLife } from "./characterLife";
import { type StoryTicket, storyCue } from "./circleStories";
import { elapsedScenes, localDay } from "./dailyRoutine";
import type { EmotionTurn } from "./emotionalContinuity";
import { mentionsMoment } from "./momentActions";
import { sceneCue } from "./sceneReports";
import { socialAtmosphere } from "./socialAtmosphere";

const localClock = (at: number) =>
	new Date(at).toLocaleString("zh-CN", { dateStyle: "full", timeStyle: "medium" });

export class StaleAgentContext extends Error {}

export function agentFailure(error: unknown, signal: AbortSignal, server = false) {
	if (error instanceof StaleAgentContext) return "stale";
	if (signal.aborted) return signal.reason === "timeout" ? "timeout" : "interrupted";
	if (error instanceof ModelRequestError) return error.reason;
	if (error instanceof TypeError) return "network";
	if (error instanceof Error && error.message === i18n.t("wechatPage.modelCatalog.overBudget"))
		return "overBudget";
	return server ? "serverError" : "providerError";
}
function continueExchange(request: RoleplayRequest, recall?: ContactRecall): RoleplayRequest {
	const index = recall?.dialogueIndex;
	if (index === undefined || !request.memories || (request.purpose && request.purpose !== "reply"))
		return request;
	const memory = request.memories[index];
	if (!memory || typeof memory === "string" || memory.source !== "direct") return request;
	const lines = memory.originals;
	if (
		!request.partner ||
		lines[0]?.role !== "user" ||
		lines.at(-1)?.role !== "character" ||
		lines.some(
			(l) =>
				!l.role ||
				l.quotedRole ||
				l.edited ||
				!l.text.trim() ||
				l.emoji?.length ||
				l.fact ||
				l.sticker ||
				!l.localTime,
		) ||
		request.messages.length + lines.length > 20
	)
		return request;
	const history: RoleplayRequest["messages"] = lines.map((l) => ({
		role: l.role === "character" ? "assistant" : "user",
		content: l.text,
	}));
	return {
		...request,
		examples: undefined,
		memories: request.memories.map((m, i) =>
			i === index ? "已按原顺序放在对话开头的历史私聊" : m,
		),
		historyTimes: lines.map((l) => l.localTime!),
		messages: [...history, ...request.messages],
	};
}

export async function executeAgentRequest(
	model: RoleplayModel | null,
	request: RoleplayRequest,
	signal: AbortSignal,
	{
		frame,
		emotions,
		story,
		occurredAt,
		topic,
		recall,
		validate,
		trace,
		traceId,
		task,
		actorId,
		peer,
	}: {
		frame?: string;
		emotions?: EmotionTurn;
		story?: StoryTicket;
		occurredAt?: number;
		topic?: string;
		actorId?: string;
		peer?: boolean;
		recall?: ContactRecall;
		trace?: boolean;
		traceId?: string;
		task?: string;
		validate?: () => Promise<boolean>;
	} = {},
) {
	const initialClock = clockStamp();
	const actor = actorId ?? recall?.contactId ?? "";
	const useLife =
		actor &&
		occurredAt === undefined &&
		request.purpose !== "routine" &&
		request.purpose !== "story" &&
		request.purpose !== "journal";
	const life = useLife ? await readLife(actor) : undefined;
	const dayStamp = (log: typeof life) =>
		localSettings().characters[actor]?.daily
			? elapsedScenes(log?.days?.find((d) => d.day === localDay())).at(-1)?.at ?? 0
			: undefined;
	const sceneAt = useLife ? dayStamp(life) : undefined;
	const shared =
		peer ||
		request.purpose === "moment" ||
		request.purpose === "comment" ||
		request.purpose === "group-turn";
	const timeline =
		actor &&
		!peer &&
		(!request.purpose || request.purpose === "reply" || request.purpose === "initiative");
	const query = timeline
		? topic ??
			request.messages
				.slice()
				.reverse()
				.find((m) => m.role === "user")?.content
		: undefined;
	const sceneTime = occurredAt ?? worldNow();
	const lastReplyAt = recall?.recent?.lastReplyAt;
	const atmosphere = async () =>
		(
			await Promise.all([
				timeline &&
					(!request.purpose || request.purpose === "reply") &&
					query &&
					mentionsMoment(query) &&
					import("./momentPerception").then((m) => m.perceptionForChat(actor, query, sceneTime)),
				timeline &&
					sceneCue(
						actor,
						sceneTime,
						query,
						topic !== undefined && (request.purpose !== "initiative" || !!topic),
						emotions,
						Math.max(life?.current.at ?? 0, sceneAt ?? 0, lastReplyAt ?? sceneTime),
						recall?.revisited,
						new Set(recall?.refs.map(({ ref }) => ref.id)),
						request.partner?.name,
					),
				useLife &&
					!peer &&
					socialAtmosphere(
						actor,
						request.purpose === "social" && task === "moment" ? "reply" : request.purpose,
						sceneTime,
					),
			])
		)
			.filter(Boolean)
			.join("\n")
			.slice(0, 1450);
	const social = await atmosphere();
	const sources = JSON.stringify(emotions?.accounts);
	const cue = story && (await storyCue(story));
	if (
		story &&
		(!cue || story.actor !== actor || story.via !== (shared ? "moment" : "chat") || peer)
	)
		throw new StaleAgentContext(i18n.t("wechatPage.contactMemory.changed"));
	const check = async () => {
		signal.throwIfAborted();
		const current = useLife ? await readLife(actor) : undefined;
		if (
			initialClock !== clockStamp() ||
			(story && cue !== (await storyCue(story))) ||
			social !== (await atmosphere()) ||
			sources !== JSON.stringify(emotions?.accounts) ||
			(useLife && (current?.current.at !== life?.current.at || dayStamp(current) !== sceneAt)) ||
			!(await contactRecallIsCurrent(recall)) ||
			(validate && !(await validate()))
		)
			throw new StaleAgentContext(i18n.t("wechatPage.contactMemory.changed"));
		signal.throwIfAborted();
	};
	const at = Date.now();
	let usage: RoleplayUsage | undefined;
	let label = modelLabel(model);
	let reason: string | undefined;
	let attempted = false;
	let result: "completed" | "failed" | "discarded" = "failed";
	try {
		await check();
		attempted = true;
		const conversation = timeline && task !== "call" ? continueExchange(request, recall) : request;
		const submitted = lifeScenario(
			useLife
				? {
						...conversation,
						scenario: [
							`当前世界时间 ${localClock(worldNow())}`,
							cue,
							social,
							request.scenario?.slice(0, Math.max(0, 1940 - social.length - (cue?.length ?? 0))),
						]
							.filter(Boolean)
							.join("\n"),
					}
				: occurredAt === undefined
					? request
					: {
							...conversation,
							scenario: [`当前世界时间 ${localClock(occurredAt)}`, cue, social, request.scenario]
								.filter(Boolean)
								.join("\n")
								.slice(0, 2000),
						},
			life,
			shared,
			sceneAt !== undefined,
			topic,
			lastReplyAt,
		);
		const completion = await requestRoleplayCompletion(
			model,
			submitted,
			signal,
			task === "call" ? frame : undefined,
		);
		usage = completion.usage;
		if (completion.actualModel)
			label = `${model?.provider ?? "server"} / ${completion.actualModel}`;
		await check();
		if (emotions?.accounts && emotions.accountLines) {
			const missing = emotions.accountLines.findIndex(
				(line) => !submitted.scenario?.includes(line),
			);
			if (missing >= 0) emotions.accounts.length = missing;
		}
		result = "completed";
		if (
			!request.contactDecision &&
			!request.privateNotes &&
			(!request.purpose || ["reply", "comment", "initiative", "moment"].includes(request.purpose))
		)
			return { ...completion, text: visibleReply(completion.text) };
		return completion;
	} catch (error) {
		reason = agentFailure(error, signal, !model);
		if (error instanceof StaleAgentContext || signal.aborted) result = "discarded";
		throw error;
	} finally {
		if (attempted)
			await recordUsage(
				{
					actor,
					model: label,
					task: task ?? (peer ? "peer" : request.purpose ?? "reply"),
					at,
					elapsed: Date.now() - at,
					result,
					reason,
				},
				usage,
			).catch(() => {});
		if (trace && recall) {
			await recordContactMemoryRun({
				id: traceId ?? nanoid(),
				at,
				contactId: recall.contactId,
				scope: recall.scope.kind,
				refs: recall.refs.map(({ ref }) => ref),
				result,
			}).catch(() => {});
		}
	}
}
