import { appDB } from "@/db/appDatabase";
import { awayLimit } from "@/services/away";
import { readLife } from "@/services/characterLife";
import { circleLines, isOwnedCircle, ownedCircles } from "@/services/circleStore";
import { acceptsContact, pendingContacts } from "@/services/contactWatch";
import { elapsedScenes, localDay } from "@/services/dailyRoutine";
import { nextPeerTurn } from "@/services/peerReactions";
import { localTime, privateFollowUps } from "@/services/privateFollowUp";
import { occasions } from "@/services/reminiscence";
import { storyContext } from "@/services/socialStory";
import { sharedStarterTies } from "@/services/starterTies";
import { readDirectTail } from "@/stateV2/conversation";
import { canMessage } from "@/stateV2/profile";
import { getProfileValueSnapshot } from "@/stateV2/profile";
import { nanoid } from "nanoid";
import {
	type LifeAction,
	type LifeTask,
	lifeDelay,
	lifeHorizon,
} from "../../../../../shared/offlineLife";
import { privateMessages } from "../conversation/roleplay";
import { participants } from "../group/groupState";
import { agentAttemptsToday, localRuntime, privateUnavailable } from "./agentAutomation";
import { canRunAgent } from "./agentWorkspace";
import {
	getAgentChannel,
	localSettings,
	observesChanges,
	reactsToEvents,
	supportsBackgroundContact,
} from "./automationPreferences";
import { characterContext, nextActiveTime } from "./card";
import { type ContactDecision, contactOpportunities } from "./contactOpportunities";
import { availableAttempts, dailyMode } from "./dailyUsage";
import { askedForSpace, memoryOccasion } from "./eventTriggers";
import { type HostedOptions, type SocialSlot, addSocialSlots, prepareHosted } from "./hostedSocial";
import { followPlan, hostedObservation, hostedReflection } from "./hostedThoughts";
import { originActive, pairActors, pairReady, readBonds } from "./independentSocial";
import { momentFriend } from "./momentDialogue";
import { readyForRoutine } from "./routineJob";
import { socialChoices } from "./socialChoices";
import { sceneRule } from "./starters";

export type LifeSlot = SocialSlot & {
	template?: string;
	lane?: LifeTask["lane"];
	momentSchedule?: string;
	chatSchedule?: string;
	publicPost?: string;
	original?: string;
	publicContext?: string;
	follow?: LifeTask["follow"];
	previous?: string;
	waiting?: boolean;
	liked?: boolean;
	reminiscence?: string;
	contact?: ContactDecision;
	dialogue?: { post: string; reply?: string; liked?: boolean };
	id: string;
	actor: string;
	kind: LifeTask["kind"] | "peer";
	at: number;
	schedule: string;
	room?: string;
	version?: number;
	tail?: string | null;
	call?: boolean;
	video?: boolean;
	parent?: string;
	slot: string;
};
const minute = 60000;
const lineUp = (at: number, to: number, actor: string) => {
	const next = nextActiveTime(getProfileValueSnapshot(actor)?.roleplay, at);
	if (next >= at && next <= to) return next;
};

export async function openForChat(id: string, at: number, continuing = false) {
	if (!canMessage(id)) return;
	const history = await readDirectTail(id, 16);
	const tail = history.at(-1);
	if (
		privateUnavailable(id, at, tail, continuing) ||
		tail?.role === "mine" ||
		history.some((m) => (m.sendTimestamp ?? 0) > at)
	)
		return;
	const last = (await privateMessages(id, history)).filtered
		.reverse()
		.find((m) => m.role === "user");
	if (await askedForSpace(id, at, last)) return;
	return { history, tail: tail?.id ?? null };
}

export async function planLife(
	from: number,
	end: number,
	hosted = false,
	publicMoments = false,
	options: HostedOptions = {},
) {
	const settings = localSettings();
	const runtime = await localRuntime();
	const to = Math.min(end, from + lifeHorizon);
	const continuous = hosted && options.continuous;
	let first = from + (continuous ? 0 : lifeDelay);
	let remaining =
		dailyMode(settings) === "shared"
			? settings.dailyLimit - agentAttemptsToday(runtime, hosted ? from : end)
			: Number.POSITIVE_INFINITY;
	if (hosted && !continuous && remaining <= 0) {
		const tomorrow = new Date(from);
		tomorrow.setHours(24, 0, 0, 0);
		first = Math.max(first, tomorrow.getTime());
		remaining = settings.dailyLimit;
	}
	const limit = Math.min(awayLimit(), remaining);
	if (settings.paused || (!continuous && limit <= 0) || first > to) return [];
	const candidates: LifeSlot[] = [];
	const reactions = new Map<string, LifeAction[]>();
	const rooms = await ownedCircles();
	const replies: LifeSlot[] = [];
	const ready = (id: string) =>
		canRunAgent(getProfileValueSnapshot(id)) && (hosted || readyForRoutine(id));
	const busy = new Map<string, number>();
	const start = async (id: string) => {
		if (!busy.has(id)) busy.set(id, (await readLife(id))?.current.busyUntil ?? 0);
		let earliest = Math.max(first, busy.get(id)!);
		if (hosted && !continuous && !availableAttempts(settings, runtime, earliest, id)) {
			const date = new Date(earliest);
			date.setHours(24, 0, 0, 0);
			earliest = date.getTime();
		}
		return earliest;
	};
	for (const room of rooms) {
		if (!room.enabled || room.circle.next > to || room.lastAt > from) continue;
		const members = participants(room);
		const last = (id: string) => room.lastSpoken?.[id] ?? 0;
		const choices: LifeSlot[] = [];
		for (const actor of members
			.slice()
			.sort(
				(a, b) =>
					Number(b === room.circle.preferred) - Number(a === room.circle.preferred) ||
					last(a) - last(b),
			)) {
			const gap = room.behaviors?.[actor]?.minutes ?? 0;
			if (!ready(actor) || gap < 0 || (room.circle.remaining && last(actor) === room.lastAt))
				continue;
			const at = lineUp(Math.max(await start(actor), room.circle.next), to, actor);
			if (at)
				choices.push({
					actor,
					at,
					kind: "circle",
					room: room.id,
					version: room.revision,
					schedule: String(room.circle.next),
					id: nanoid(),
					slot: `circle:${room.id}`,
				});
		}
		const winner = choices.sort((a, b) => a.at - b.at)[0];
		if (winner) {
			candidates.push(winner);
			if (room.circle.remaining !== 1) {
				const follow = choices.find((c) => c.actor !== winner.actor);
				if (follow)
					replies.push({
						...follow,
						at: Math.max(follow.at, winner.at),
						parent: winner.id,
						slot: `reply:${room.id}`,
					});
			}
		}
	}
	if (hosted && options.hostedSocial)
		await addSocialSlots(candidates, from, to, start, lineUp, publicMoments, continuous);
	const reminders = await privateFollowUps();
	const contacts = await pendingContacts(from);
	const opportunities = contactOpportunities(contacts, from);
	const destinations = hosted ? undefined : await socialChoices(to);
	const actors = new Set([...Object.keys(settings.characters), ...contacts.map((c) => c.id)]);
	const continuousSlot = (
		actor: string,
		kind: "initiative" | "moment",
		at: number,
		tail?: string | null,
	): LifeSlot => ({
		actor,
		kind,
		at,
		tail,
		id: nanoid(),
		slot: JSON.stringify([actor, kind]),
		schedule: getAgentChannel(settings, actor, kind).scheduleId,
	});
	for (const actor of actors) {
		if (!ready(actor)) continue;
		if (settings.characters[actor]?.daily) {
			const log = await readLife(actor);
			const date = new Date(await start(actor));
			if (
				log?.days?.some((d) => d.day === localDay(date.getTime())) ||
				runtime.routines?.[actor]?.day === localDay(date.getTime())
			)
				date.setHours(24, 0, 0, 0);
			const at = continuous ? date.getTime() : lineUp(date.getTime(), to, actor);
			if (at && !log?.days?.some((d) => d.day === localDay(at)))
				candidates.push({
					id: nanoid(),
					kind: "routine",
					actor,
					at,
					schedule: localDay(at),
					slot: `routine:${actor}`,
				});
		}
		if (continuous) {
			const at = await start(actor);
			if (getAgentChannel(settings, actor, "moment").enabled)
				candidates.push(continuousSlot(actor, "moment", at));
			if (
				supportsBackgroundContact(settings, actor) &&
				acceptsContact(getProfileValueSnapshot(actor)?.roleplay, true) &&
				!reminders.some((r) => r.characterId === actor)
			) {
				const chat = await openForChat(actor, at, true);
				if (chat) candidates.push(continuousSlot(actor, "initiative", at, chat.tail));
			}
			if (!publicMoments) continue;
		}
		if (hosted && publicMoments) {
			const watch = contacts.find((c) => c.id === actor);
			const observation =
				watch &&
				(await hostedObservation(
					watch,
					from,
					() => opportunities(watch, undefined, false, true),
					continuous,
				));
			if (observation) {
				const { contact, post, actions, publicPost } = observation;
				const due = Math.max(await start(actor), contact.thought?.due ?? from);
				const at = continuous ? due : lineUp(due, to, actor);
				if (at) {
					const chat =
						!reminders.some((r) => r.characterId === actor && r.at <= end) &&
						(await openForChat(actor, at));
					if (chat && !continuous) actions.push("send");
					if (actions.length) {
						const id = nanoid();
						reactions.set(id, actions);
						candidates.push({
							id,
							actor,
							kind: "comment",
							at,
							contact,
							publicPost,
							original: post.original,
							publicContext: post.context,
							slot: JSON.stringify([actor, "comment"]),
							schedule: getAgentChannel(settings, actor, "comment").scheduleId,
							chatSchedule: chat
								? getAgentChannel(settings, actor, "initiative").scheduleId
								: undefined,
							tail: chat ? chat.tail : undefined,
						});
						continue;
					}
				}
			}
		}
		if (continuous) continue;
		const publicChannel =
			getAgentChannel(settings, actor, "moment").enabled ||
			getAgentChannel(settings, actor, "comment").enabled;
		if (
			!hosted &&
			(publicChannel || destinations?.has(actor)) &&
			contacts.some((c) => c.id === actor) &&
			!candidates.some(
				(c) =>
					c.kind === "circle" &&
					rooms.some((r) => r.id === c.room && participants(r).includes(actor)),
			)
		)
			continue;
		let memory: { key: string; at: number; route: "initiative" | "moment" } | undefined;
		if (
			!hosted &&
			reactsToEvents(settings, actor) &&
			!reminders.some((r) => r.characterId === actor && r.at <= end)
		) {
			const log = await readLife(actor);
			if (log) {
				const midnight = new Date(to);
				midnight.setHours(0, 0, 0, 0);
				const dates = from < midnight.getTime() ? [to, midnight.getTime() - 1] : [to];
				const scenes = dates.flatMap((date) =>
					occasions(log, !!settings.characters[actor]?.daily, date),
				);
				for (const scene of scenes) {
					if (scene.at < from) continue;
					const at = lineUp(Math.max(await start(actor), scene.at), to, actor);
					if (!at || at - scene.at >= 3 * 3600000) continue;
					const trigger = await memoryOccasion(actor, log, at);
					if (!trigger || trigger.at !== scene.at || runtime.seen?.includes(trigger.key)) continue;
					memory = { key: trigger.key, at, route: trigger.route };
					break;
				}
			}
		}
		for (const kind of ["initiative", "moment"] as const) {
			if (memory && kind !== memory.route) continue;
			const channel = getAgentChannel(settings, actor, kind);
			if (!channel.enabled) continue;
			const slot = JSON.stringify([actor, kind]);
			let contact: ContactDecision | undefined;
			let thoughtAt: number | undefined;
			if (kind === "initiative") {
				if (
					!acceptsContact(
						getProfileValueSnapshot(actor)?.roleplay,
						settings.characters[actor]?.initiative?.enabled,
					)
				)
					continue;
				const background = supportsBackgroundContact(settings, actor);
				if (hosted && !background) continue;
				const watch = contacts.find((w) => w.id === actor);
				if (background && watch && observesChanges(settings, actor)) {
					const log = await readLife(actor);
					if (hosted)
						contact = hostedReflection(watch, log, to, !!settings.characters[actor]?.daily);
					const since = Math.max(from, watch.watch?.through ?? watch.at);
					if (settings.characters[actor]?.daily) {
						const endToday = new Date(from);
						endToday.setHours(23, 59, 59, 999);
						const scenes = log?.days
							?.flatMap((day) =>
								elapsedScenes(
									day,
									day.day === localDay(from) ? Math.min(endToday.getTime(), to) : to,
								),
							)
							.filter((scene) => scene.at > since && (!hosted || scene.share));
						thoughtAt = scenes?.sort((a, b) => a.at - b.at)[0]?.at;
					}
					if (
						hosted &&
						log?.current.share &&
						log.current.at > (watch.watch?.through ?? watch.at) &&
						log.current.at <= from &&
						localDay(log.current.at) === localDay(from)
					)
						thoughtAt = from;
				}
				if (!hosted && watch)
					contact = await opportunities(
						watch,
						await readLife(actor),
						!!settings.characters[actor]?.daily,
						observesChanges(settings, actor),
					);
				if (
					!contact &&
					!thoughtAt &&
					!memory &&
					!(
						background &&
						candidates.some(
							(c) =>
								(c.actor === actor && (c.kind === "routine" || c.kind === "group")) ||
								(c.kind === "circle" &&
									rooms.some((r) => r.id === c.room && participants(r).includes(actor))),
						)
					)
				)
					continue;
			}
			if (
				hosted &&
				kind === "moment" &&
				!candidates.some((c) => c.actor === actor && c.kind === "initiative")
			) {
				const watch = contacts.find((c) => c.id === actor);
				const log = await readLife(actor);
				if (watch && observesChanges(settings, actor)) {
					const since = watch.watch?.through ?? watch.at;
					if (
						log?.current.share &&
						log.current.at > since &&
						log.current.at <= from &&
						localDay(log.current.at) === localDay(from)
					)
						thoughtAt = from;
					else if (settings.characters[actor]?.daily)
						thoughtAt = log?.days
							?.flatMap((d) => elapsedScenes(d, to))
							.filter((e) => e.share && e.at > Math.max(since, from))
							.sort((a, b) => a.at - b.at)[0]?.at;
				}
			}
			const due = contact?.thought?.due ?? thoughtAt ?? from;
			const circle = candidates.find((c) => c.actor === actor && c.kind === "circle");
			if (
				kind === "moment" &&
				!thoughtAt &&
				!memory &&
				(!circle || candidates.some((c) => c.actor === actor && c.kind === "initiative"))
			)
				continue;
			const ownGroup =
				hosted &&
				kind === "initiative" &&
				!memory &&
				!circle &&
				!thoughtAt &&
				!contact &&
				!candidates.some((s) => s.actor === actor && s.kind === "routine")
					? candidates.find((s) => s.actor === actor && s.kind === "group")
					: undefined;
			const preferred = circle?.at ?? (ownGroup ? ownGroup.at + minute : 0);
			const at = memory?.at ?? lineUp(Math.max(await start(actor), due, preferred), to, actor);
			if (!at) continue;
			if (kind === "initiative" && reminders.some((r) => r.characterId === actor && r.at <= end))
				continue;
			if (thoughtAt && !contact) {
				const pending = contacts.find((c) => c.id === actor);
				if (pending?.watch)
					contact = {
						...pending,
						occasion: {
							kind: thoughtAt === from ? "lifeChange" : "dailyScene",
							key: thoughtAt === from ? "life" : "routine",
							at: thoughtAt,
						},
						next: { ...pending.watch, through: at, seen: at === thoughtAt ? ["routine"] : [] },
					};
			}
			const chat = kind === "initiative" ? await openForChat(actor, at) : undefined;
			if (kind === "initiative" && !chat) continue;
			candidates.push({
				id: nanoid(),
				actor,
				kind,
				at,
				slot,
				schedule: channel.scheduleId,
				momentSchedule:
					hosted && kind === "initiative" && getAgentChannel(settings, actor, "moment").enabled
						? getAgentChannel(settings, actor, "moment").scheduleId
						: undefined,
				tail: chat?.tail,
				contact,
				reminiscence: memory?.key,
				parent: !memory && circle && circle.at <= at ? circle.id : ownGroup?.id,
			});
		}
	}
	if (!hosted)
		for (const stored of await readBonds()) {
			const bond = await nextPeerTurn(stored, to);
			const [actor] = pairActors(bond);
			if (!bond.enabled || !ready(actor) || bond.next > to || !(await originActive(bond))) continue;
			const at = lineUp(Math.max(bond.next, await start(actor)), to, actor);
			if (at && pairReady(bond, at))
				candidates.push({
					actor,
					at,
					kind: "peer",
					schedule: bond.version,
					id: nanoid(),
					slot: `peer:${bond.id}`,
				});
		}
	for (const post of candidates.filter((c) => c.kind === "moment")) {
		for (const actor of Object.keys(settings.characters)) {
			const channel = getAgentChannel(settings, actor, "comment");
			if (!channel.enabled || actor === post.actor || !ready(actor)) continue;
			const circle = rooms.some(
				(r) => r.enabled && [post.actor, actor].every((id) => participants(r).includes(id)),
			);
			if (post.reminiscence ? !momentFriend(actor, post.actor, post.at, circle) : !circle) continue;
			const slot = JSON.stringify([actor, "comment"]);
			const due = Math.max(post.at, await start(actor));
			const at = continuous ? due : lineUp(due, to, actor);
			if (!at) continue;
			const id = nanoid();
			candidates.push({
				actor,
				at,
				kind: "comment",
				id,
				parent: post.id,
				schedule: channel.scheduleId,
				slot,
				dialogue: post.reminiscence ? { post: post.id } : undefined,
			});
			if (!post.reminiscence) continue;
			const author = post.actor;
			const answer = getAgentChannel(settings, author, "comment");
			const key = JSON.stringify([author, "comment"]);
			const later = answer.enabled && lineUp(Math.max(at, await start(author)), to, author);
			if (later)
				candidates.push({
					actor: author,
					at: later,
					kind: "comment",
					id: nanoid(),
					parent: id,
					schedule: answer.scheduleId,
					slot: key,
					dialogue: { post: post.id, reply: id },
				});
			break;
		}
	}
	if (continuous) {
		const rooms = new Map<string, number>();
		const result = [...candidates, ...replies].filter(
			(s) => Number.isSafeInteger(s.at) && s.at >= from,
		);
		for (const item of result) {
			const { actor, room, peer } = item;
			if (room && !rooms.has(room)) rooms.set(room, rooms.size + 1);
			item.lane = {
				room: room ? rooms.get(room) : undefined,
				peer,
				awake: getProfileValueSnapshot(actor)?.roleplay?.activeHours,
				bonded: item.kind === "dialogue" && !!item.schedule,
				actions: reactions.get(item.id)?.filter((a) => a === "like" || a === "comment"),
			};
		}
		if (options.hostedSocial || options.hostedMoney) await prepareHosted(result, options);
		return result;
	}
	const ordered = candidates.sort((a, b) => a.at - b.at);
	const chosen = new Map<string, LifeSlot>();
	const select = (item?: LifeSlot) => {
		if (!item || chosen.size >= limit || chosen.has(item.slot)) return;
		const when = hosted ? item.at : end;
		const already = [...chosen.values()].filter(
			(s) => s.actor === item.actor && (!hosted || localDay(s.at) === localDay(when)),
		).length;
		if (already >= availableAttempts(settings, runtime, when, item.actor)) return;
		if (
			(item.kind === "meeting" || item.kind === "group") &&
			item.parent &&
			![...chosen.values()].some((p) => p.id === item.parent)
		)
			return;
		if (
			item.kind === "comment" &&
			!item.publicPost &&
			![...chosen.values()].some((p) => p.id === item.parent)
		)
			return;
		chosen.set(item.slot, item);
	};
	for (const item of ordered) if (item.publicPost) select(item);
	const firstMeeting = ordered.find((s) => s.kind === "meeting" && !s.exchange && !s.parent);
	if (firstMeeting) {
		select(firstMeeting);
		select(ordered.find((s) => s.parent === firstMeeting.id));
	}
	const firstGroup = ordered.find((s) => s.kind === "group" && !s.parent);
	select(firstGroup);
	if (firstGroup) select(ordered.find((s) => s.kind === "group" && s.parent === firstGroup.id));
	if (ordered.length > limit) {
		const moment = ordered.find((s) => s.kind === "moment");
		const initiative = ordered.find((s) => s.kind === "initiative");
		const scene =
			ordered.find((s) => s.id === moment?.parent || s.id === initiative?.parent) ??
			ordered.find((s) => s.kind === "circle" || s.kind === "peer") ??
			ordered.find((s) => s.kind === "routine");
		for (const item of [scene, initiative, moment]
			.filter((s): s is LifeSlot => !!s)
			.sort((a, b) => a.at - b.at))
			select(item);
	}
	for (const item of ordered) select(item);
	for (const reply of replies) if (reply.at <= to) select(reply);
	const result: LifeSlot[] = [];
	let after = first;
	const selected = [...chosen.values()].sort((a, b) => a.at - b.at);
	for (const reply of selected.slice()) {
		if (reply.kind !== "circle" || !reply.parent) continue;
		const parent = selected.findIndex((s) => s.id === reply.parent);
		if (parent < 0 || selected[parent].at !== reply.at) continue;
		selected.splice(selected.indexOf(reply), 1);
		selected.splice(parent + 1, 0, reply);
	}
	for (const item of selected) {
		const parent = result.find((s) => s.id === item.parent);
		if (
			((item.kind === "comment" && !item.publicPost) ||
				(["circle", "meeting", "group", "dialogue"].includes(item.kind) && item.parent)) &&
			!parent
		)
			continue;
		const at = lineUp(Math.max(item.at, after, parent?.at ?? 0), to, item.actor);
		if (!at) continue;
		result.push({
			...item,
			at,
			schedule: item.kind === "routine" ? localDay(at) : item.schedule,
			parent: parent?.id,
		});
		after = at + (hosted ? minute : 1);
	}
	if (hosted)
		for (const slot of result) {
			const { actor, kind, at } = slot;
			if (!supportsBackgroundContact(settings, actor) || !observesChanges(settings, actor))
				continue;
			let actions = reactions.get(slot.id);
			if (kind === "initiative")
				actions = slot.momentSchedule && !slot.parent ? ["send", "moment"] : ["send"];
			if (
				kind === "comment" &&
				!slot.publicPost &&
				!result.some((s) => s.actor === actor && s.kind === "initiative") &&
				!reminders.some((r) => r.characterId === actor && r.at <= end)
			) {
				const chat = await openForChat(actor, at);
				if (chat) {
					slot.tail = chat.tail;
					slot.chatSchedule = getAgentChannel(settings, actor, "initiative").scheduleId;
					actions = ["comment", "send"];
				}
			}
			if (actions && at < to) slot.follow = followPlan(slot, actions, from, limit);
		}
	if (hosted && (options.hostedSocial || options.hostedMoney)) await prepareHosted(result, options);
	return result;
}

export async function makeLifeTask(slot: LifeSlot, from: number): Promise<LifeTask | undefined> {
	const { actor, at, kind } = slot;
	const p = getProfileValueSnapshot(actor);
	if (!p?.roleplay || !canRunAgent(p) || kind === "peer") return;
	const name = p.nickname.slice(0, 120) || "朋友";
	const card = characterContext(
		p.roleplay,
		name,
		"朋友",
		[],
		kind === "initiative" ? sceneRule(p.roleplay) : undefined,
	);
	const log = await readLife(actor);
	const today = localDay(at);
	const scene = localSettings().characters[actor]?.daily
		? elapsedScenes(
				log?.days?.find((d) => d.day === today),
				at,
			)
				.filter((s) => s.share)
				.at(-1)
		: undefined;
	const recent =
		log?.current.share && log.current.at <= at && localDay(log.current.at) === today
			? log.current.event
			: undefined;
	const hints = [scene?.event, recent].filter(Boolean);
	const task: LifeTask = {
		lane: slot.lane,
		kind,
		actor,
		id: slot.id,
		delay: at - from,
		share:
			slot.momentSchedule && !slot.call && !slot.parent && kind === "initiative"
				? "both"
				: undefined,
		call: slot.call,
		video: slot.video,
		name,
		persona: (p.roleplay.starterId
			? [card.persona, card.scenario].filter(Boolean).join("\n")
			: card.persona
		).slice(0, 4000),
		background: card.background,
		voice: card.voice?.slice(0, 1200),
		when: localTime(at),
		context: hints.length ? `自己今天已经经历的事 ${JSON.stringify(hints).slice(0, 600)}` : "",
		parent: slot.parent,
	};
	if (kind === "group" && !slot.grant?.tools.group) return;
	if (!slot.call && slot.grant) task.tools = slot.grant.tools;
	if (kind === "dialogue" || kind === "group" || kind === "meeting") {
		if (!slot.socialContext) return;
		task.context = [task.context, slot.socialContext].filter(Boolean).join("\n");
		task.exchange = slot.exchange;
		task.answering = slot.answering;
	}
	if (!slot.call && slot.follow) task.follow = slot.follow;
	if (slot.publicPost) {
		if ((!task.follow && !slot.lane) || !slot.publicContext) return;
		task.context += `\n${slot.publicContext}`;
	}
	if (!slot.lane && p.roleplay.activeHours && kind !== "routine")
		task.context += `\n日常活跃时段 ${p.roleplay.activeHours.start}–${p.roleplay.activeHours.end}`;
	if (kind === "initiative" && slot.contact && !slot.call) {
		if (slot.contact.updatedContext) task.context += `\n${slot.contact.updatedContext}`;
		task.context += "\n本次允许再考虑。";
	}
	if (kind === "routine") {
		const prior = log?.days?.find((d) => d.day < today);
		task.context = JSON.stringify({
			作息: p.roleplay.activeHours,
			上次近况: prior?.scenes
				.filter((s) => s.share)
				.slice(-2)
				.map((s) => s.event),
			计划: task.context,
		});
	}
	if (kind === "circle" && slot.room) {
		const room = await appDB.rooms.get(slot.room);
		if (
			!isOwnedCircle(room) ||
			!room.enabled ||
			(room.revision !== slot.version &&
				!(slot.parent && room.circle.marks.at(-1)?.id === `agent-auto-${slot.parent}`))
		)
			return;
		const members = participants(room);
		const names = new Map(
			members.map((id) => [id, getProfileValueSnapshot(id)?.nickname.slice(0, 50) ?? ""]),
		);
		const lines = (await circleLines(room)).filter((m) => m.at <= at);
		const { context } = storyContext(
			room.followUpsEnabled === false
				? room.circle.marks.filter((m) => !m.move)
				: room.circle.marks,
			lines,
			actor,
			names,
			at,
		);
		const sharing = room.circle.sharing;
		if (sharing === "chat" || sharing === "both") task.share = sharing;
		task.context = JSON.stringify({
			成员: members.map((id, i) => [i + 1, names.get(id)]),
			你的编号: members.indexOf(actor) + 1,
			圈子背景: room.circle.premise,
			已有交情: sharedStarterTies(p, members, getProfileValueSnapshot),
			...context,
			最近群聊: lines
				.filter((m) => at - m.at < 7 * 86400000)
				.slice(-6)
				.map((m) => [names.get(m.actor), m.text.slice(0, 130)]),
			任务: "承接同伴做过的具体选择。可以有意外或暂缓。到时间不等于完成。用 thread 指向还没说完的事项，延续已结束事情的新提议用 after 指向已有结果编号。",
			分享: task.share
				? `仅自己愿分享的物件或活动可附 detail，从 text 逐字截取 2 至 24 字短语，避开整句、人名、隐私、秘密和惊喜。share 为 ${task.share === "both" ? "both（也能公开）或 chat（只私聊）" : "chat"}。`
				: undefined,
		}).slice(0, 8000);
	}
	return task;
}
