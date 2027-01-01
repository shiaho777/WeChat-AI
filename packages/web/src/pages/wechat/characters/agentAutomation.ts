import { blocksAutomaticContact } from "@/services/companion";
import { notificationsQuiet } from "./automationPreferences";
import i18n from "@/i18n";
import { awayBlocked, finishAway, readAway, reserveAway } from "@/services/away";
import { storyCue, storyOpportunity } from "@/services/circleStories";
import {
	type SocialStep,
	acceptsContact,
	keepThinking,
	pendingContacts,
	resumeContacts,
	takeContactDecision,
} from "@/services/contactWatch";
import { localDay as routineDate } from "@/services/dailyRoutine";
import type { Encounter } from "@/services/encounters";
import { nextPeerTurn } from "@/services/peerReactions";
import { socialIdle } from "@/services/socialStory";
import { liveCall, readCalls, startCall } from "@/services/virtualCalls";
import { contactRecallIsCurrent } from "@/stateV2/contactMemory";
import { pausedWorld, worldNow } from "@/stateV2/world";
import { liveQuery } from "dexie";
import { type SocialOption, continueThought, thoughtContext } from "./contactOpportunities";
import { socialChoices } from "./socialChoices";

import {
	type AutomationSettings,
	type Channel,
	agentAutomationSettingsAtom,
	getAgentChannel,
	localSettings,
	observesChanges,
	reactsToEvents,
} from "./automationPreferences";
import { type CircleJob, nextCircle, runCircle, scheduleCircle } from "./circleRuntime";
import { type ContactDecision, contactOpportunities } from "./contactOpportunities";
import { nextMeeting, runMeeting } from "./meetingJob";
import { type ReviewJob, pendingReview, reviewMoment } from "./momentReview";
import { runMomentExchange } from "./momentScene";
import { type RoutineJob, createRoutine, readyForRoutine } from "./routineJob";
import { type SceneJob, nextSceneJob, runSceneJob, sceneToken } from "./sceneReaction";
export {
	agentAutomationSettingsAtom,
	getAgentChannel,
	privateFollowUpsEnabled,
} from "./automationPreferences";
import { type AgentLease as Lease, appDB as automationDB } from "@/db/appDatabase";
import {
	agentPriority,
	agentRetryDelay,
	claimAgentJob,
	ownsAgentJob,
	releaseAgentJob,
	startAgentSession,
} from "@/services/agentJobs";
import { agentFailure } from "@/services/agentRequest";
import { modelLabel } from "@/services/agentUsage";
import { type LifeLog, lifeKey, readLife, rememberRest } from "@/services/characterLife";
import { chatStickerPreview } from "@/services/chatStickers";
import { directOriginal } from "@/services/messageFacts";
import {
	type PrivateFollowUp,
	changeFollowUp,
	finishPlan,
	privateFollowUps,
} from "@/services/privateFollowUp";
import { rememberOccasion } from "@/services/reminiscence";
import { agentMemoriesAtom } from "@/stateV2/agentMemories";

import { ignoredContactMemory } from "@/stateV2/contactMemory";
import { type TConversationItem, readDirectMessage, readDirectTail } from "@/stateV2/conversation";
import atomWithDatabase, { readDurableValue } from "@/stateV2/databaseAtom";
import { getDialogueListValueSnapshot } from "@/stateV2/dialogueList";
import { accountKey } from "@/stateV2/identity";
import { getModeValueSnapshot } from "@/stateV2/mode";
import { feedListAtom, getFeedListValueSnapshot } from "@/stateV2/moments";
import { allProfilesAtom, canMessage, getProfileValueSnapshot } from "@/stateV2/profile";
import { resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { apiSettingsAtom } from "@/stateV2/roleplayModel";
import { mainStore } from "@/stateV2/store";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import { atom } from "jotai";

import { nanoid } from "nanoid";
import { messageBubbles } from "../../../../../shared/characterVoice";
import { characterMessages, privateMessages, roleplayStatusAtom } from "../conversation/roleplay";
import {
	type AutomationAction,
	canRunAgent,
	createAgentComment,
	createAgentDraft,
	currentCommentPost,
	findAgentCommentTarget,
	publishAgentComment,
	publishAgentDraft,
	skipAgentTurn,
} from "./agentWorkspace";
import { isCharacterAwake, nextActiveTime } from "./card";
import { type Trigger, askedForSpace, eventFor, memoryOccasion, space } from "./eventTriggers";
import {
	type Bond,
	originActive,
	pairActors,
	pairReady,
	readBonds,
	runPeer,
	schedulePeer,
} from "./independentSocial";

import {
	type DailyUsage,
	availableAttempts,
	countAttempt,
	agentAttemptsToday as dailyAttempts,
	dailyMode,
} from "./dailyUsage";
export { agentAttemptsToday, localDay } from "./dailyUsage";
type Slot = { blockedUntil?: number; scheduleId: string; nextAt: number; failures: number };
export type AgentActivity = {
	continued?: boolean;
	meeting?: { peer: string; stage: "ask" | "answer" };
	id: string;
	characterId: string;
	action: AutomationAction;
	targetFeedId?: string;
	liked?: boolean;
	targetCommentId?: string;
	at: number;
	result: "published" | "failed" | "skipped";
	preview?: string;
	reason?: string;
	model?: string;
	retryAt?: number;
	trigger?: string;
};
export type Runtime = DailyUsage & {
	hostedRevision?: string;
	routines?: Record<string, { day: string; state: "started" | "done" | "failed"; reason?: string }>;
	slots: Partial<Record<string, Slot>>;
	lastAttempt: number;
	activity: AgentActivity[];
	catchUp?: number;
	seen?: string[];
};
type Job = {
	contactDecision?: ContactDecision;
	destinations?: ReturnType<Awaited<ReturnType<typeof socialChoices>>["get"]>;
	trigger?: Trigger;
	since?: number;
	key: string;
	characterId: string;
	action: AutomationAction;
	channel: Channel;
	nextAt: number;
	followUp?: PrivateFollowUp;
};

export const agentActions = ["initiative", "moment", "comment"] as const;
export const agentIntervals = [15, 30, 60, 120, 360, 720, 1440, 2880];

const minute = 60_000;
const pollInterval = 15_000;
const timeout = 80_000;

const maxActivity = 40;

export const runtimeKey = accountKey("agentAutomationRuntime");
const initialRuntime: Runtime = { slots: {}, day: "", attempts: 0, lastAttempt: 0, activity: [] };

export const agentAutomationRuntimeAtom = atomWithDatabase(runtimeKey, initialRuntime);
export const agentAutomationUnavailableAtom = atom(false);

const channelKey = (characterId: string, action: AutomationAction) =>
	JSON.stringify([characterId, action]);

export function changeAgentChannel(
	settings: AutomationSettings,
	characterId: string,
	action: AutomationAction,
	patch: Partial<Pick<Channel, "enabled" | "minutes">>,
) {
	const previous = getAgentChannel(settings, characterId, action);
	const updated = { ...previous, ...patch };
	if (!agentIntervals.includes(updated.minutes)) return settings;
	if (
		previous.enabled === updated.enabled &&
		previous.minutes === updated.minutes &&
		(action !== "initiative" || previous.scheduleId)
	)
		return settings;
	return {
		...settings,
		characters: {
			...settings.characters,
			[characterId]: {
				...settings.characters[characterId],
				[action]: {
					...updated,
					scheduleId: nanoid(),
					initialAt: 0,
				},
			},
		},
	};
}

export function nextAgentActivity(
	settings: AutomationSettings,
	runtime: Runtime,
	characterId: string,
	action: AutomationAction,
	now: number,
	plan?: PrivateFollowUp,
) {
	const channel = getAgentChannel(settings, characterId, action);
	if (settings.paused || !channel.enabled || action !== "initiative" || !plan) return undefined;
	const role = getProfileValueSnapshot(characterId)?.roleplay;
	let at = nextActiveTime(role, Math.max(plan.at, plan.notBefore ?? 0, now),characterId);
	if (!availableAttempts(settings, runtime, at, characterId)) {
		const tomorrow = new Date(at);
		tomorrow.setHours(24, 0, 0, 0);
		at = nextActiveTime(role, tomorrow.getTime(), characterId);
	}
	return at;
}

function contactDecisionAllowed(settings: AutomationSettings, id: string) {
	return (
		getAgentChannel(settings, id, "initiative").enabled &&
		acceptsContact(
			getProfileValueSnapshot(id)?.roleplay,
			settings.characters[id]?.initiative?.enabled,
		)
	);
}

async function privateContext(
	settings: AutomationSettings,
	id: string,
	since: number,
	now: number,
	life?: LifeLog,
) {
	const responsive = reactsToEvents(settings, id);
	const storyEnabled = getAgentChannel(settings, id, "moment").enabled;
	if (!responsive && !settings.characters[id]?.inquiry && !storyEnabled) return;
	const social = await eventFor(id, "initiative", since, now, true);
	if (social) return social;
	if (!responsive && !storyEnabled) return;
	const memory = life && (await memoryOccasion(id, life, now, true));
	if (memory === null) return;
	if (memory && memory.at > since)
		return { ...memory, scene: memory.thought, focus: memory.privateFocus };

	return (
		(await storyOpportunity(id, "initiative", since, now)) ??
		(getAgentChannel(settings, id, "moment").enabled
			? await storyOpportunity(id, "moment", since, now)
			: undefined)
	);
}

async function contactDecisionJob(
	eligible: (id: string) => boolean,
	settings: AutomationSettings,
	now: number,
): Promise<Job | undefined> {
	const destinations = await socialChoices(now);
	const contacts = (await pendingContacts(now)).filter(({ id }) => {
		const profile = getProfileValueSnapshot(id);
		return (
			eligible(id) &&
			canRunAgent(profile) &&
			profile &&
			(contactDecisionAllowed(settings, id) ||
				getAgentChannel(settings, id, "moment").enabled ||
				getAgentChannel(settings, id, "comment").enabled ||
				destinations.has(id)) &&
			readyForRoutine(id) &&
			isCharacterAwake(profile.roleplay, now,id) &&
			!privateUnavailable(id, now)
		);
	});
	if (!contacts.length) return;
	const next = contactOpportunities(contacts, now);
	const lives = await automationDB.state.bulkGet(contacts.map(({ id }) => lifeKey(id)));
	for (const [index, contact] of contacts.entries()) {
		const { id } = contact;
		const life = lives[index]?.value as LifeLog | undefined;
		if ((life?.current.busyUntil ?? 0) > now) continue;
		const prefs = settings.characters[id];

		const since = contact.watch?.through ?? contact.at;
		const revisit = continueThought(contact, now);
		const context: Trigger | null | undefined = revisit
			? undefined
			: await privateContext(settings, id, since, now, life);
		const extra = context && {
			kind: context.kind === "circleStory" ? ("circleStory" as const) : ("reminiscence" as const),
			at: context.at,
			key: context.key,
			focus: context.focus,
		};
		const contactDecision =
			revisit ??
			(await next(
				contact,
				life,
				!!prefs?.daily,
				observesChanges(settings, id),
				extra ?? undefined,
				context === null,
				getAgentChannel(settings, id, "comment").enabled,
			));
		if (!contactDecision) continue;
		const last = (await readDirectTail(id, 1)).at(-1);
		const occasion = contactDecision.occasion;
		const canSend =
			contactDecisionAllowed(settings, id) &&
			!privateUnavailable(id, now, last) &&
			!(last?.role === "mine" && occasion?.focus?.startsWith("direct:"));
		if (
			!canSend &&
			!revisit &&
			(!occasion ||
				(!destinations.has(id) &&
					!getAgentChannel(settings, id, "moment").enabled &&
					!(occasion.postId && getAgentChannel(settings, id, "comment").enabled)))
		)
			continue;
		contactDecision.options = canSend ? [{ action: "send" }] : [];
		return {
			contactDecision,
			destinations:
				occasion || revisit
					? destinations
							.get(id)
							?.filter(
								(dest) =>
									!revisit?.thought?.steps.some(
										(s) => s.action === dest.action && s.target === dest.id,
									),
							)
					: undefined,
			trigger:
				extra && contactDecision.occasion?.key === extra.key ? context ?? undefined : undefined,
			since,
			characterId: id,
			action: "initiative",
			nextAt: now,
			key: channelKey(id, "initiative"),
			channel: getAgentChannel(settings, id, "initiative"),
		};
	}
}

async function dueJob(
	settings: AutomationSettings,
	runtime: Runtime,
	now: number,
): Promise<Job | Bond | CircleJob | SceneJob | Encounter | RoutineJob | ReviewJob | undefined> {
	const eligible = (id: string) => {
		const recent = runtime.activity.find((a) => a.characterId === id);
		return (
			!(recent?.result === "failed" && now - recent.at < minute) &&
			availableAttempts(settings, runtime, now, id) > 0
		);
	};
	const plans = (await privateFollowUps()).filter((p) => eligible(p.characterId) && !privateUnavailable(p.characterId,now) && now-p.at<86400000);
	const promised = plans.some(
		(p) =>
			Math.max(p.at, p.notBefore ?? 0) <= now &&
			getAgentChannel(settings, p.characterId, "initiative").enabled,
	);
	const contact = promised ? undefined : await contactDecisionJob(eligible, settings, now);
	if (contact) return contact;

	const away = await readAway();
	const jobs: Job[] = [];
	let routine: RoutineJob | undefined;
	let review: ReviewJob | undefined;
	const catchUp = dailyAttempts(runtime, now) ? runtime.catchUp ?? 0 : 0;
	for (const characterId of new Set([
		...Object.keys(settings.characters),
		...plans.map((p) => p.characterId),
	])) {
		const profile = getProfileValueSnapshot(characterId);
		if (
			!eligible(characterId) ||
			!canRunAgent(profile) ||
			!readyForRoutine(characterId) ||
			!isCharacterAwake(profile?.roleplay, now,characterId)
		)
			continue;
		const life = await readLife(characterId);
		if ((life?.current.busyUntil ?? 0) > now) continue;
		const date = routineDate(now);
		if (
			!routine &&
			settings.characters[characterId]?.daily &&
			runtime.routines?.[characterId]?.day !== date &&
			!life?.days?.some((d) => d.day === date) &&
			!["waiting", "collecting"].includes(
				mainStore.get(roleplayStatusAtom)[characterId]?.state ?? "",
			)
		)
			routine = { routine: characterId, date };
		for (const action of agentActions) {
			const channel = getAgentChannel(settings, characterId, action);
			if (!channel.enabled) continue;
			if (
				action === "moment" &&
				!["waiting", "collecting"].includes(
					mainStore.get(roleplayStatusAtom)[characterId]?.state ?? "",
				)
			) {
				const candidate = await pendingReview(characterId, channel, now, runtime.seen);
				if (
					candidate &&
					(!review || review.due > candidate.due) &&
					!awayBlocked(away, candidate.due, now, channel.minutes)
				)
					review = candidate;
			}
			const key = channelKey(characterId, action);
			const followUp =
				action === "initiative"
					? plans.find(
							(p) =>
								p.characterId === characterId &&
								Math.max(p.at, p.notBefore ?? 0) <= now &&
								(now - p.at < 3600000 || catchUp < 3),
						)
					: undefined;
			if (followUp) jobs.push({ key, characterId, action, channel, followUp, nextAt: followUp.at });
		}
	}
	const first = jobs.sort((a, b) => a.nextAt - b.nextAt)[0];
	if (first) return first;
	if (promised) {
		const pending = await contactDecisionJob(eligible, settings, now);
		if (pending) return pending;
	}
	const inquiry = await nextSceneJob(now, runtime.seen, eligible);
	if (inquiry && !awayBlocked(away, inquiry.next, now, inquiry.minutes)) return inquiry;
	const meeting = await nextMeeting(now, runtime.seen, eligible);
	if (meeting && !awayBlocked(away, meeting.next, now, meeting.minutes)) return meeting;
	if (routine) return routine;
	const circle = await nextCircle(
		now,
		(at, minutes) => awayBlocked(away, at, now, minutes),
		eligible,
	);
	const turns = await Promise.all((await readBonds()).map((b) => nextPeerTurn(b, now)));
	for (const bond of turns.sort((a, b) => a.next - b.next)) {
		const [sender] = pairActors(bond);
		if (
			awayBlocked(away, bond.next, now, bond.minutes) ||
			bond.next > now ||
			!eligible(sender) ||
			!pairReady(bond, now) ||
			!readyForRoutine(sender) ||
			(circle && circle.next <= bond.next) ||
			!(await originActive(bond))
		)
			continue;
		if (((await readLife(sender))?.current.busyUntil ?? 0) <= now) return bond;
	}
	return circle ?? review;
}

async function runReview(
	job: ReviewJob,
	runtime: Runtime,
	now: number,
	lease: Lease,
	lifetime: AbortSignal,
) {
	const token = await reserveAway(job.due, "moment", job.actor, job.channel.minutes);
	if (token === null) return;
	const session = startAgentSession(timeout, { lease, lifetime });
	let result = "skipped";
	try {
		const reserved: Runtime = {
			...runtime,
			...countAttempt(runtime, now, job.actor),
			lastAttempt: now,
			catchUp: dailyAttempts(runtime, now) ? runtime.catchUp : 0,
			seen: [job.key, ...(runtime.seen ?? [])].slice(0, 128),
		};
		await automationDB.state.put({ key: runtimeKey, value: reserved });
		const ok = await reviewMoment(
			job,
			session.controller.signal,
			async () =>
				agentAutomaticWindowOpen() &&
				getModeValueSnapshot() === "preview" &&
				!document.hidden &&
				(await ownsAgentJob(lease)),
		);
		if (ok) result = "completed";
	} catch {
		result = "failed";
	} finally {
		session.close();
		if (token) await finishAway(token, result);
	}
}

async function routineJob(
	job: RoutineJob,
	runtime: Runtime,
	now: number,
	lease: Lease,
	lifetime: AbortSignal,
) {
	const { routine: id, date } = job;
	const entry = { day: date, state: "started" as const };
	const reserved: Runtime = {
		...runtime,
		routines: { ...runtime.routines, [id]: entry },
		...countAttempt(runtime, now, id),
		lastAttempt: now,
		catchUp: dailyAttempts(runtime, now) ? runtime.catchUp : 0,
	};
	await automationDB.state.put({ key: runtimeKey, value: reserved });
	const session = startAgentSession(timeout, { lease, lifetime });
	let ok = false;
	let reason: string | undefined;
	try {
		ok = await createRoutine(
			job,
			session.controller.signal,
			() => agentAutomaticWindowOpen() && getModeValueSnapshot() === "preview",
		);
	} catch (error) {
		reason = agentFailure(error, session.controller.signal);
	} finally {
		session.close();
	}
	const current = await localRuntime();
	await automationDB.state.put({
		key: runtimeKey,
		value: {
			...current,
			routines: { ...current.routines, [id]: { day: date, state: ok ? "done" : "failed", reason } },
		},
	});
}

async function peerJob(
	bond: Bond | CircleJob | SceneJob | Encounter,
	runtime: Runtime,
	now: number,
	lease: Lease,
	lifetime: AbortSignal,
) {
	const actor =
		"circleId" in bond
			? bond.speaker
			: "scene" in bond || "meeting" in bond
				? bond.members[0]
				: pairActors(bond)[0];
	const reserved = {
		...runtime,
		seen:
			"meeting" in bond
				? [bond.meeting, ...(runtime.seen ?? [])].slice(0, 128)
				: "scene" in bond
					? [sceneToken(bond), ...(runtime.seen ?? [])].slice(0, 128)
					: runtime.seen,
		...countAttempt(runtime, now, actor),
		lastAttempt: now,
		catchUp: dailyAttempts(runtime, now) ? runtime.catchUp : 0,
	};
	await automationDB.state.put({ key: runtimeKey, value: reserved });
	const session = startAgentSession(timeout, { lease, lifetime });
	const event: AgentActivity = {
		id: nanoid(),
		at: now,
		action: "initiative",
		characterId: actor,
		trigger: "circleId" in bond ? "circle" : "peer",
		meeting:
			"meeting" in bond
				? { peer: bond.members[1], stage: bond.pending ? "answer" : "ask" }
				: undefined,
		model: modelLabel(resolveRoleplayModel(mainStore.get(apiSettingsAtom), actor)),
		result: "skipped",
	};
	try {
		const allowed = async () =>
			agentAutomaticWindowOpen() &&
			getModeValueSnapshot() === "preview" &&
			(await ownsAgentJob(lease));
		if ("scene" in bond && bond.publicComment) {
			event.id = `agent-auto-${event.id}`;
			event.action = "comment";
			event.targetFeedId = bond.scene.source;
			event.trigger = "circleStory";
		}
		const published =
			"meeting" in bond
				? await runMeeting(bond, session.controller.signal, allowed)
				: "circleId" in bond
					? await runCircle(bond, session.controller.signal, allowed)
					: "scene" in bond
						? bond.publicComment
							? await runMomentExchange(bond, event.id, session.controller.signal, allowed)
							: await runSceneJob(bond, session.controller.signal, allowed)
						: await runPeer(bond, session.controller.signal, allowed);
		if (published === "private") {
			event.action = "initiative";
			event.trigger = "peer";
			event.targetFeedId = undefined;
		}
		if (published) event.result = "published";
		else event.reason = "skipped";
	} catch (error) {
		event.result = "failed";
		event.reason = agentFailure(error, session.controller.signal);
	} finally {
		session.close();
	}
	if (event.result !== "published" && !("scene" in bond) && !("meeting" in bond)) {
		if (event.result === "failed") event.retryAt = worldNow() + 15 * minute;
		if ("circleId" in bond) await scheduleCircle(bond, event.retryAt ?? socialIdle);
		else await schedulePeer(bond, event.retryAt ?? socialIdle);
	}
	const current = await localRuntime();
	await automationDB.state.put({
		key: runtimeKey,
		value: { ...current, activity: [event, ...current.activity].slice(0, maxActivity) },
	});
}

async function saveActivity(runtime: Runtime, event?: AgentActivity) {
	await automationDB.state.put({
		key: runtimeKey,
		value: event
			? { ...runtime, activity: [event, ...runtime.activity].slice(0, maxActivity) }
			: runtime,
	});
}

export function privateUnavailable(
	characterId: string,
	now: number,
	last?: TConversationItem,
	scheduled = false,
) {
	if (!canMessage(characterId)||notificationsQuiet(now)||blocksAutomaticContact(characterId,now)) return true;
	const lastAuto = last?.id.startsWith("agent-auto-");
	const row=getDialogueListValueSnapshot().find(item=>item.friendId===characterId);
 if(row?.isMuted)return true;
 const unread=row?.unreadMarkNumber??0;
	return (
		["waiting", "collecting"].includes(
			mainStore.get(roleplayStatusAtom)[characterId]?.state ?? "",
		) ||
		(lastAuto && unread>0) || (!scheduled && (last?.sendTimestamp??0)>now)
	);
}

export function recentlyRepeated(
	job: Pick<Job, "action" | "characterId">,
	text: string,
	history: TConversationItem[],
) {
	const normalize = (value: string) =>
		value
			.normalize("NFKC")
			.replace(/[\p{P}\s]+/gu, "")
			.toLowerCase();
	const authored =
		job.action === "initiative"
			? characterMessages(history)
					.filter((message) => message.role === "assistant")
					.map((message) => message.content)
			: getFeedListValueSnapshot()
					.filter((item) => item.userId === job.characterId)
					.slice(0, 5)
					.map((item) => getSlateText(item.content.text ?? []));
	const phrase = normalize(messageBubbles(text).join(""));
	if (!phrase) return false;
	const phrases =
		job.action === "initiative"
			? [...authored, ...authored.slice(1).map((m, i) => authored[i] + m)]
			: authored;
	return phrases.some((message) => {
		const before = normalize(message);
		if (before === phrase) return true;
		if (
			Math.min(before.length, phrase.length) < 12 ||
			Math.min(before.length, phrase.length) / Math.max(before.length, phrase.length) < 0.8
		)
			return false;
		const pieces = (s: string) =>
			new Set(Array.from({ length: s.length - 2 }, (_, i) => s.slice(i, i + 3)));
		const a = pieces(before);
		const b = pieces(phrase);
		return ([...a].filter((piece) => b.has(piece)).length * 2) / (a.size + b.size) > 0.84;
	});
}

export const localRuntime = () => readDurableValue(runtimeKey, initialRuntime);

export async function claimAutomationAttempt(id: string) {
	return automationDB.transaction("rw", automationDB.state, async () => {
		const current = ((await automationDB.state.get(runtimeKey))?.value ??
			initialRuntime) as Runtime;
		const now = worldNow();
		const settings = localSettings();
		if (settings.paused || !availableAttempts(settings, current, now, id)) return false;
		await automationDB.state.put({
			key: runtimeKey,
			value: { ...current, ...countAttempt(current, now, id) },
		});
		return true;
	});
}
export function agentAutomaticWindowOpen() {
	return !pausedWorld() && !localSettings().paused;
}

async function runJob(
	job: Job,
	runtime: Runtime,
	now: number,
	lease: Lease,
	lifetime: AbortSignal,
) {
	const history = job.action === "initiative" ? await readDirectTail(job.characterId, 16) : [];
	const previousMessage = history.at(-1);
	const deciding = !!job.contactDecision;
	if (
		job.contactDecision &&
		!(await takeContactDecision(job.contactDecision, job.contactDecision.next))
	)
		return;
	const characterStamp = () => {
		const p = getProfileValueSnapshot(job.characterId);
		return JSON.stringify([p?.nickname, p?.status, p?.roleplay]);
	};
	const original = deciding ? characterStamp() : undefined;
	const lastUser = history.length
		? (await privateMessages(job.characterId, history)).filtered
				.reverse()
				.find((m) => m.role === "user")
		: undefined;
	let plan = job.followUp;
	const reasonForContact = deciding
		? job.trigger?.kind ?? job.contactDecision?.occasion?.kind ?? "firstContact"
		: plan
			? "promise"
			: job.trigger?.kind ?? "intervalTrigger";
	const defer = (reason: string) =>
		saveActivity(runtime, {
			id: nanoid(),
			at: now,
			action: job.action,
			characterId: job.characterId,
			trigger: reasonForContact,
			result: "skipped",
			reason,
			retryAt: deciding ? undefined : now + 15 * minute,
		});
	if (plan) {
		const source = await readDirectMessage(job.characterId, plan.sourceId);
		if (
			!source ||
			!directOriginal(source)?.text.includes(plan.quote) ||
			(await ignoredContactMemory(job.characterId)).has(`direct:${plan.sourceId}`)
		) {
			await changeFollowUp(job.characterId, finishPlan(plan, "cancelled"));
			return;
		}
		const reserved = { ...plan, notBefore: now + 15 * minute };
		if (
			!(await changeFollowUp(job.characterId, {
				expected: plan.id,
				revision: plan.revision ?? 0,
				next: reserved,
			}))
		)
			return;
		plan = { ...reserved, revision: (plan.revision ?? 0) + 1 };
	}
	if (
		!deciding &&
		job.action === "initiative" &&
		(privateUnavailable(job.characterId, now, previousMessage, !!plan) ||
			(!plan && (await askedForSpace(job.characterId, now, lastUser))))
	) {
		await defer("unavailable");
		return;
	}
	const occasion = job.contactDecision?.occasion;
	const thought = job.contactDecision?.thought;
	const prior = thought?.steps ?? [];
	const options: SocialOption[] = job.contactDecision?.options ?? [];
	if (job.contactDecision && thought) {
		const update = await thoughtContext(job.characterId, thought, now);
		if (update === undefined) return;
		job.contactDecision.updatedContext = update;
		if (prior.some((s) => s.action === "send" && s.at >= (lastUser?.at ?? 0))) options.length = 0;
	}
	const settings = localSettings();
	const asked = deciding && (await askedForSpace(job.characterId, now, lastUser));
	if (asked) options.length = 0;
	const target =
		occasion?.postId && !asked && getAgentChannel(settings, job.characterId, "comment").enabled
			? await findAgentCommentTarget(job.characterId, now, new Set(), {
					postId: occasion.postId,
					replyId: occasion.replyId,
					revisiting: !!thought,
				})
			: undefined;
	if (occasion?.fromPeer && !target && !thought) return;
	if (target && !space.test(target.text)) {
		if (!target.reply && !target.alreadyLiked && !prior.some((s) => s.action === "like"))
			options.push({ action: "like" });
		if ((!target.alreadyCommented || target.reply) && !prior.some((s) => s.action === "comment"))
			options.push({ action: "comment" });
	}
	if (
		(occasion || thought) &&
		!prior.some((s) => s.action === "moment") &&
		getAgentChannel(settings, job.characterId, "moment").enabled
	)
		options.push({ action: "moment" });
	const destinationIndex = options.length;
	for (const { action, name } of job.destinations ?? []) options.push({ action, name });
	if (deciding && !options.length) return;
	const originalMessage = previousMessage?.id ?? null;
	const slot = runtime.slots[job.key];
	const failures = slot?.scheduleId === job.channel.scheduleId ? slot.failures : 0;
	const nextAt = now;
	const reserved: Runtime = {
		...runtime,
		seen: job.trigger ? [job.trigger.key, ...(runtime.seen ?? [])].slice(0, 128) : runtime.seen,
		catchUp:
			(dailyAttempts(runtime, now) ? runtime.catchUp ?? 0 : 0) +
			Number(!!plan && now - plan.at >= 3600000),
		...countAttempt(runtime, now, job.characterId),
		lastAttempt: now,
	};
	await saveActivity(reserved);
	const { controller, cancel, close } = startAgentSession(timeout, {
		lease,
		lifetime,
		interrupted: "cancelled",
	});
	const id = `agent-auto-${nanoid()}`;
	const bound = modelLabel(resolveRoleplayModel(mainStore.get(apiSettingsAtom), job.characterId));
	let liked = false;
	let performed: AutomationAction = job.action;
	let destination: "group" | "peer" | undefined;
	const permissions = () =>
		JSON.stringify([
			contactDecisionAllowed(localSettings(), job.characterId),
			localSettings().characters[job.characterId],
		]);
	const permitted = permissions();
	const record = (
		result: AgentActivity["result"],
		at: number,
		preview?: string,
	): AgentActivity => ({
		id,
		characterId: job.characterId,
		action: performed,
		continued: thought ? true : undefined,
		targetFeedId:
			performed === "moment" || destination
				? undefined
				: target?.id ??
					job.trigger?.post ??
					(job.contactDecision?.occasion?.focus?.startsWith("moment:")
						? job.contactDecision.occasion.focus.slice(7)
						: undefined),
		liked,
		model: bound,
		trigger: destination === "group" ? "circle" : destination ?? reasonForContact,
		targetCommentId: target?.reply?.id,
		at,
		result,
		preview,
	});
	const isEnabled = (at: number) => {
		const settings = localSettings();
		const channel = getAgentChannel(settings, job.characterId, job.action);
		return (
			!lifetime.aborted &&
   (job.action!=="initiative"||!privateUnavailable(job.characterId,at,previousMessage,!!plan)) &&
			getModeValueSnapshot() === "preview" &&
			!settings.paused &&
			!pausedWorld() &&
			(!job.trigger ||
				reactsToEvents(settings, job.characterId) ||
				(!!job.trigger.heard && !!settings.characters[job.characterId]?.inquiry)) &&
			(deciding
				? permissions() === permitted &&
					(!job.contactDecision?.occasion ||
						job.contactDecision.occasion.kind === "reminiscence" ||
						job.trigger?.heard ||
						observesChanges(settings, job.characterId)) &&
					!privateUnavailable(job.characterId, at) &&
					original === characterStamp() &&
					readyForRoutine(job.characterId)
				: channel.enabled && channel.scheduleId === job.channel.scheduleId) &&
			canRunAgent(getProfileValueSnapshot(job.characterId)) &&
			isCharacterAwake(getProfileValueSnapshot(job.characterId)?.roleplay, at,job.characterId)
		);
	};
	const stillCurrent = async () => {
		return (
			(await ownsAgentJob(lease)) &&
			isEnabled(worldNow()) &&
			(!thought ||
				job.contactDecision?.updatedContext ===
					(await thoughtContext(job.characterId, thought, worldNow()))) &&
			(!!thought ||
				!occasion?.fromPeer ||
				(!!target && !!(await currentCommentPost(job.characterId, target))))
		);
	};
	const onSettingsChange = () => {
		if (!isEnabled(worldNow())) cancel();
	};
	const offSettings = mainStore.sub(agentAutomationSettingsAtom, onSettingsChange);
	const offProfiles = mainStore.sub(allProfilesAtom, onSettingsChange);

	const readMemories = () =>
		JSON.stringify(
			mainStore
				.get(agentMemoriesAtom)
				.filter(({ characterIds }) => characterIds.includes(job.characterId)),
		);
	const memories = readMemories();
	const offMemories = mainStore.sub(agentMemoriesAtom, () => {
		if (readMemories() !== memories) cancel();
	});
	try {
		const triggerValid = async () =>
			!job.trigger ||
			job.trigger.key ===
				(
					await privateContext(
						localSettings(),
						job.characterId,
						job.since ?? 0,
						worldNow(),
						await readLife(job.characterId),
					)
				)?.key;
		if (!(await triggerValid())) {
			await saveActivity(await localRuntime(), {
				...record("skipped", now),
				reason: "stale",
			});
			return;
		}
		const decision = await createAgentDraft(
			job.characterId,
			plan
				? `这是按约定时间发起的私聊。对方当时的原话是 ${JSON.stringify(plan.quote)}。结合后续聊天自然跟进；如果事情已结束或取消，只输出 ${skipAgentTurn}。`
				: occasion?.fromPeer && target
					? JSON.stringify({
							发布者: target.author,
							正文: target.text,
							留言者: target.reply?.name,
							留言: target.reply?.original.text,
						})
					: job.trigger?.story?.via === "moment"
						? (await storyCue(job.trigger.story)) ?? ""
						: job.trigger?.scene ?? "",
			"initiative",
			controller.signal,
			true,
			occasion?.fromPeer ? undefined : occasion?.focus ?? job.trigger?.focus,
			job.trigger?.story?.via === "chat" ? job.trigger.story : undefined,
			job.trigger?.recollection,
			plan?.quote ??
				job.contactDecision?.occasion?.topic ??
				job.trigger?.topic ??
				(job.trigger?.scene ? "" : undefined),
			job.contactDecision,
		);
		if (!(await stillCurrent()) || controller.signal.aborted) return;
		const at = worldNow();
		const currentMessage = (await readDirectTail(job.characterId, 1)).at(-1);
		let stale =
			!(await triggerValid()) ||
			(currentMessage?.id ?? null) !== originalMessage ||
			(decision.selection === undefined &&
				(privateUnavailable(job.characterId, at, currentMessage, !!plan) ||
					(!plan && (await askedForSpace(job.characterId, at, lastUser)))));
		let draft: typeof decision | Awaited<ReturnType<typeof createAgentComment>> = decision;
		const choice = decision.selection === undefined ? undefined : options[decision.selection];
		const revisit = async (action?: SocialStep["action"], target?: string) => {
			if (!job.contactDecision || decision.reconsiderInMinutes === undefined) return;
			await keepThinking(
				job.contactDecision,
				occasion,
				thought,
				action ? { action, at: worldNow(), target } : undefined,
				decision.reconsiderInMinutes,
			);
		};
		const allowed = () => !controller.signal.aborted && isEnabled(worldNow());
		const valid = async () =>
			allowed() &&
			(await stillCurrent()) &&
			(await contactRecallIsCurrent(decision.recall)) &&
			((await readDirectTail(job.characterId, 1)).at(-1)?.id ?? null) === originalMessage;
		if (choice && !stale && decision.selection !== undefined) {
			if (!(await valid())) stale = true;
			if (!stale && choice.action !== "like") {
				if (!(await claimAutomationAttempt(job.characterId))) stale = true;
			}
			if (!stale) {
				if (choice.action === "peer" || choice.action === "group") {
					destination = choice.action;
					const dest = job.destinations?.[decision.selection - destinationIndex];
					const placed = await dest?.run(controller.signal, valid, allowed, occasion?.postId);
					if (placed) await revisit(choice.action, dest?.id);
					await saveActivity(
						await localRuntime(),
						record(placed ? "published" : "skipped", worldNow()),
					);
					return;
				}
				if (choice.action === "moment") {
					performed = "moment";
					draft = await createAgentDraft(
						job.characterId,
						"",
						"moment",
						controller.signal,
						true,
						undefined,
						job.trigger?.story?.via === "moment" ? job.trigger.story : undefined,
						job.trigger?.recollection,
					);
				} else if (target && (choice.action === "like" || choice.action === "comment")) {
					performed = "comment";
					draft =
						choice.action === "like"
							? {
									id,
									action: "comment",
									characterId: job.characterId,
									text: i18n.t("together.liked"),
									liked: true,
									targetFeedId: target.id,
									recallRunId: decision.recallRunId,
								}
							: await createAgentComment(
									job.characterId,
									target,
									controller.signal,
									undefined,
									true,
								);
					if (choice.action === "comment" && draft.liked) draft.text = skipAgentTurn;
				} else stale = true;
				if (!(await valid())) stale = true;
			}
		}
		if (
			!stale &&
			draft.action === "initiative" &&
			draft.call &&
			!document.hidden &&
			(await contactRecallIsCurrent(draft.recall)) &&
			(await stillCurrent()) &&
			(await startCall(job.characterId, draft.call.at, reasonForContact))
		) {
			await revisit("call");
			await saveActivity(await localRuntime(), {
				...record("published", at),
				trigger: "call",
			});
			return;
		}
		if (
			stale ||
			(draft.action === "initiative" && draft.call) ||
			draft.text.trim() === skipAgentTurn ||
			(draft.action !== "comment" &&
				!!draft.text &&
				recentlyRepeated({ ...job, action: draft.action }, draft.text, history))
		) {
			if (!stale && decision.waiting && (await valid())) {
				await revisit();
				await rememberRest(job.characterId, at, decision.restMinutes);
			}
			if (!stale && job.trigger?.recollection)
				await rememberOccasion(job.characterId, job.trigger.recollection);
			await saveActivity(await localRuntime(), {
				...record("skipped", at),
				reason: stale ? "stale" : draft.text.trim() === skipAgentTurn ? "skipped" : "duplicate",
				retryAt: deciding ? undefined : plan?.notBefore ?? nextAt,
			});
			return;
		}
		liked = draft.action === "comment" && !!draft.liked;
		const published =
			draft.action === "comment" && target
				? await publishAgentComment(
						{ ...draft, id },
						target,
						() => !controller.signal.aborted && isEnabled(worldNow()),
					)
				: draft.action !== "comment" &&
					(await publishAgentDraft(
						{ ...draft, id },
						() => !controller.signal.aborted && isEnabled(worldNow()),
						draft.action === "initiative" ? originalMessage : undefined,
						plan && {
							...finishPlan(plan, "completed"),
							fromSource: { id: plan.sourceId, quote: plan.quote },
						},
					));
		if (published) await revisit(choice?.action ?? "send");
		if (published && job.trigger?.recollection)
			await rememberOccasion(
				job.characterId,
				job.trigger.recollection,
				draft.action === "moment" ? { id, text: draft.text } : undefined,
			);
		await saveActivity(
			await localRuntime(),
			published
				? record(
						"published",
						at,
						(draft.action === "initiative"
							? messageBubbles(draft.text).join(" ")
							: draft.text
						).slice(0, 100) ||
							("sticker" in draft && draft.sticker ? chatStickerPreview(draft.sticker) : undefined),
					)
				: {
						...record("skipped", at),
						reason: "stale",
						retryAt: deciding ? undefined : plan?.notBefore ?? nextAt,
					},
		);
	} catch (error) {
		if (controller.signal.reason === "cancelled" || !(await stillCurrent())) return;
		const at = worldNow();
		const retry = agentRetryDelay(failures + 1, 15 * minute, 6 * 60 * minute);
		if (job.trigger) {
			const state = await localRuntime();
			await automationDB.state.put({
				key: runtimeKey,
				value: { ...state, seen: state.seen?.filter((k) => k !== job.trigger?.key) },
			});
		}
		if (plan)
			await changeFollowUp(job.characterId, {
				expected: plan.id,
				revision: plan.revision,
				next: { ...plan, notBefore: at + retry },
			});
		await saveActivity(await localRuntime(), {
			...record("failed", at),
			reason: agentFailure(error, controller.signal),
			retryAt: deciding ? undefined : at + retry,
		});
	} finally {
		close();
		offSettings();
		offProfiles();
		offMemories();
	}
}

export function startAgentAutomation() {
	const lifetime = new AbortController();
	let busy = false;
	let dirty = false;
	const unsubscribers = [
		mainStore.sub(allProfilesAtom, () => {}),
		mainStore.sub(apiSettingsAtom, () => contextChanged()),
		mainStore.sub(agentAutomationSettingsAtom, () => contextChanged()),
		mainStore.sub(feedListAtom, () => {}),
		mainStore.sub(agentMemoriesAtom, () => queueMicrotask(wake)),
	];
	const canCheck = (settings: AutomationSettings, runtime: Runtime, now: number) =>
		!lifetime.signal.aborted &&
		!pausedWorld() &&
		navigator.onLine &&
		getModeValueSnapshot() === "preview" &&
		!settings.paused &&
		(dailyMode(settings) !== "shared" || dailyAttempts(runtime, now) < settings.dailyLimit);
	const check = async () => {
		if (document.hidden || lifetime.signal.aborted) return;
		if (busy) {
			dirty = true;
			return;
		}
		busy = true;
		try {
			if ((await readAway())?.replay) {
				if (
					lifetime.signal.aborted ||
					!navigator.onLine ||
					pausedWorld() ||
					getModeValueSnapshot() !== "preview" ||
					(await readCalls()).records.some(liveCall)
				)
					return;
				const { resumeLife } = await import("./offlineRuntime");
				if (!lifetime.signal.aborted) await resumeLife(lifetime.signal);
				if (document.hidden || (await readAway())?.replay) return;
			}
			const now = worldNow();
			const settings = localSettings();
			const runtime = await localRuntime();
			if (
				!canCheck(settings, runtime, now) ||
				!(await dueJob(settings, runtime, now)) ||
				(await readCalls()).records.some(liveCall)
			)
				return;
			const lease = await claimAgentJob(agentPriority.background, 2 * minute);
			if (!lease) return;
			mainStore.set(agentAutomationUnavailableAtom, false);
			try {
				const at = worldNow();
				const currentSettings = localSettings();
				const currentRuntime = await localRuntime();
				if (!canCheck(currentSettings, currentRuntime, at)) return;
				const job = await dueJob(currentSettings, currentRuntime, at);
				if (!job) return;
				if ("contactDecision" in job) {
					await runJob(job, currentRuntime, at, lease, lifetime.signal);
					if (!lifetime.signal.aborted) contextChanged();
					return;
				}
				if ("routine" in job) {
					await routineJob(job, currentRuntime, at, lease, lifetime.signal);
					return;
				}
				if ("reviewMoment" in job) {
					await runReview(job, currentRuntime, at, lease, lifetime.signal);
					return;
				}
				const peer = "members" in job;
				const token = peer
					? await reserveAway(
							job.next,
							"peer",
							"circleId" in job
								? job.speaker
								: "scene" in job || "meeting" in job
									? job.members[0]
									: pairActors(job)[0],
							job.minutes,
						)
					: await reserveAway(
							job.nextAt,
							job.followUp ? "promise" : job.action,
							job.characterId,
							job.channel.minutes,
							!!job.followUp,
						);
				if (token === null) return;
				try {
					if (peer) await peerJob(job, currentRuntime, at, lease, lifetime.signal);
					else await runJob(job, currentRuntime, at, lease, lifetime.signal);
				} finally {
					if (token) {
						const event = (await localRuntime()).activity[0];
						await finishAway(
							token,
							event && event.id !== currentRuntime.activity[0]?.id ? event.result : "skipped",
						);
					}
				}
			} finally {
				await releaseAgentJob(lease);
			}
		} catch {
			mainStore.set(agentAutomationUnavailableAtom, true);
		} finally {
			busy = false;
			if (dirty && !lifetime.signal.aborted) {
				dirty = false;
				queueMicrotask(wake);
			}
		}
	};
	function wake() {
		void check();
	}
	let wakeTimer: number | undefined;
	const contextChanged = () => {
		if (wakeTimer !== undefined) return;
		wakeTimer = window.setTimeout(() => {
			wakeTimer = undefined;
			wake();
		}, 3200);
	};
	const changes = liveQuery(async () =>
		Promise.all([
			automationDB.rooms.orderBy("lastAt").last(),
			automationDB.state.get("feedList"),
			automationDB.state.where("key").startsWith(accountKey("life/")).toArray(),
		]),
	).subscribe({
		next: wake,
		error: () => mainStore.set(agentAutomationUnavailableAtom, true),
	});
	const resumed = () => {
		if (!document.hidden) {
			resumeContacts();
			wake();
		}
	};
	document.addEventListener("visibilitychange", resumed);
	window.addEventListener("friend-added", contextChanged);
	const interval = window.setInterval(wake, pollInterval);
	window.addEventListener("world-present", wake);
	window.addEventListener("world-change", wake);

	wake();
	return () => {
		lifetime.abort();
		window.clearInterval(interval);
		window.clearTimeout(wakeTimer);
		changes.unsubscribe();
		document.removeEventListener("visibilitychange", resumed);
		window.removeEventListener("friend-added", contextChanged);
		window.removeEventListener("world-present", wake);
		window.removeEventListener("world-change", wake);

		unsubscribers.forEach((unsubscribe) => unsubscribe());
	};
}
