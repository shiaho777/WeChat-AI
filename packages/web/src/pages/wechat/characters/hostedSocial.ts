import { appDB } from "@/db/appDatabase";
import {
	directMessageRows,
	directThread,
	groupMessageById,
	groupMessageRow,
	groupMessages,
	messagesFor,
	orientDirectMessage,
} from "@/db/messageRepository";
import { settleWalletCard } from "@/services/chatCards";
import { meetingHistory, pairId, recentEncounters } from "@/services/encounters";
import { claimForMember, prepareGroupCard } from "@/services/groupCards";
import { savePeerExchange } from "@/services/peerConversation";
import {
	actsAsRole,
	authorize,
	fundPayment,
	manageGroup,
	remaining,
	roleWallet,
} from "@/services/roleActions";
import { canMeet } from "@/services/sceneWorld";
import { socialIdle } from "@/services/socialStory";
import { castTie } from "@/services/starterTies";
import { activeAccount, primaryAccount } from "@/stateV2/identity";
import { withheldOriginals } from "@/stateV2/memoryLayers";
import { getAllProfilesValueSnapshot, getProfileValueSnapshot } from "@/stateV2/profile";
import { canTalk } from "@/stateV2/profile/access";
import { worldNow } from "@/stateV2/world";
import { nanoid } from "nanoid";
import type { HostedTools, LifeResult } from "../../../../../shared/offlineLife";
import { priorTags, takeAction } from "../../../../../shared/wechatAction";
import {
	type GroupEvent,
	type GroupRoom,
	groupMessageLimit,
	participants,
	updateAfterMessage,
} from "../group/groupState";
import { bondKey, originActive, readBonds } from "./independentSocial";
import type { LifeSlot } from "./offlinePlan";

export type HostedOptions = { continuous?: boolean; hostedSocial?: boolean; hostedMoney?: boolean };
export type SocialSlot = {
	socialContext?: string;
	peer?: string;
	exchange?: [string, string];
	answering?: boolean;
	momentMeeting?: string;
	grant?: { tools: HostedTools; friends: string[] };
	muted?: boolean;
};
const name = (id: string) => getProfileValueSnapshot(id)?.nickname.slice(0, 50) ?? "";
const validActor = (id: string) =>
	actsAsRole(getProfileValueSnapshot(id)) && canTalk(getAllProfilesValueSnapshot(), id);
function inGroup(room: GroupRoom, actor: string) {
	const members = participants(room);
	return (
		room.enabled &&
		!room.circle &&
		members.includes(activeAccount) &&
		members.includes(actor) &&
		validActor(actor) &&
		(room.behaviors?.[actor]?.minutes ?? 0) >= 0 &&
		(room.turnLease?.until ?? 0) <= Date.now()
	);
}
export async function addSocialSlots(
	slots: LifeSlot[],
	from: number,
	to: number,
	start: (id: string) => Promise<number>,
	lineUp: (at: number, to: number, actor: string) => number | undefined,
	publicMoments: boolean,
	continuous = false,
) {
	const people = getAllProfilesValueSnapshot();
	const jobs = await recentEncounters(from, people, await meetingHistory());
	const paired = new Set<string>();
	const bonds = await readBonds();
	async function meet(
		a: string,
		b: string,
		earliest: number,
		place: string,
		job?: (typeof jobs)[number],
		exchange?: [string, string],
	) {
		const key = continuous && exchange ? JSON.stringify([a, b, exchange]) : pairId([a, b]);
		if (paired.has(key) || !validActor(a) || !validActor(b) || !canTalk(people, a, b)) return;
		paired.add(key);
		let parent = exchange?.[1];
		let at = earliest;
		for (const actor of job?.pending ? [a] : [a, b]) {
			const peer = actor === a ? b : a;
			const answering = !!job?.pending || actor === b;
			const time = lineUp(Math.max(at, await start(actor)), to, actor);
			if (!time) return;
			const id = nanoid();
			const socialContext = JSON.stringify({
				场合: place,
				对方: name(peer),
				现场:
					job &&
					[job.entry.first, job.entry.second].map((line) => [
						line.author === actor ? "自己" : "对方",
						line.text,
					]),
				关系: job?.entry.adjacent ? "发言相邻，不一定在和对方说话" : "第二句回复第一句",
				好友申请: job?.pending?.request?.text,
			});
			slots.push({
				id,
				actor,
				peer,
				answering,
				kind: "meeting",
				at: time,
				schedule: job?.stamp ?? "",
				socialContext,
				exchange,
				parent,
				slot: `meet:${key}:${actor}`,
				momentMeeting: job?.entry.kind === "moment" ? job.entry.source : undefined,
			});
			parent = id;
			at = time + 60000;
		}
	}
	for (const job of jobs) {
		if (job.entry.kind === "moment") {
			if (!publicMoments) continue;
			const feeds = (await appDB.state.get("feedList"))?.value as
				| { id: string; audience?: unknown }[]
				| undefined;
			if (!feeds?.some((p) => p.id === job.entry.source && !p.audience)) continue;
		}
		await meet(job.members[0], job.members[1], job.next, job.entry.place, job);
	}
	const rooms = await appDB.rooms
		.orderBy("lastAt")
		.reverse()
		.filter(
			(r) => !r.circle && r.enabled && r.lastAt <= from && participants(r).includes(activeAccount),
		)
		.toArray();
	for (const room of rooms) {
		if (!continuous && slots.length >= 36) break;
		const ids = participants(room);
		const members = ids.map((id) => (room.aliases?.[id] || name(id)).slice(0, 50));
		const choices = ids
			.filter((id) => inGroup(room, id))
			.sort((a, b) => (room.lastSpoken?.[a] ?? 0) - (room.lastSpoken?.[b] ?? 0));
		const lines = await groupMessages(room.id, 1, room.head || 1)
			.reverse()
			.limit(8)
			.toArray();
		const turns: LifeSlot[] = [];
		for (const actor of choices) {
			const first = turns[0];
			const at = lineUp(Math.max(await start(actor), first ? first.at + 60000 : 0), to, actor);
			if (!at) continue;
			const joined = Math.max(
				room.joinedAfter?.[actor] ?? 0,
				room.joinedAfter?.[activeAccount] ?? 0,
			);
			const ref = (seq: number) => `group-line:${room.id}:${seq}`;
			const hidden = await withheldOriginals(
				[actor],
				lines.map((l) => ref(l.seq)),
				from,
			);
			const recent = lines
				.filter(
					(l) =>
						l.seq > joined &&
						ids.includes(l.actorId) &&
						l.at <= from &&
						!l.attachment &&
						!l.card &&
						!l.speech &&
						!hidden.has(ref(l.seq)) &&
						l.text.trim(),
				)
				.reverse();
			const socialContext = JSON.stringify({
				群名: room.name,
				群公告: room.announcement?.slice(0, 300),
				成员: members.map((m, i) => [i + 1, m]),
				yourMember: ids.indexOf(actor) + 1,
				最近文字: recent.map((l) => ({
					member: ids.indexOf(l.actorId) + 1,
					text: l.text.slice(0, 220),
					replyingTo: recent.find((r) => r.seq === l.replyTo)?.actorName,
				})),
			});
			turns.push({
				id: nanoid(),
				actor,
				room: room.id,
				version: room.revision,
				schedule: String(room.head),
				at,
				kind: "group",
				parent: first?.id,
				slot: `room:${room.id}:${actor}`,
				socialContext,
				muted: room.mutedByAccount?.[activeAccount],
			});
			if (!continuous && turns.length === 2) break;
		}
		slots.push(...turns);
		if (continuous) {
			for (const turn of turns) {
				turn.parent = undefined;
				turn.at = await start(turn.actor);
			}
			for (const one of turns)
				for (const two of turns) {
					if (
						one === two ||
						bonds.some((b) => b.id === pairId([one.actor, two.actor])) ||
						!canMeet(getProfileValueSnapshot(one.actor), getProfileValueSnapshot(two.actor), one.at)
					)
						continue;
					await meet(
						two.actor,
						one.actor,
						Math.max(one.at, two.at),
						`群聊「${room.name}」`,
						undefined,
						[one.id, two.id],
					);
				}
			continue;
		}
		const [one, two] = turns;

		if (!two) continue;
		const exchange: [string, string] = [one.id, two.id];
		const bond = bonds.find((b) => b.id === pairId([one.actor, two.actor]));
		let source = two;
		if (!bond) {
			if (!canMeet(getProfileValueSnapshot(one.actor), getProfileValueSnapshot(two.actor), one.at))
				continue;
			await meet(two.actor, one.actor, two.at + 60000, `群聊「${room.name}」`, undefined, exchange);
			const accepted = slots.find((s) => s.exchange === exchange && s.answering);
			if (!accepted) continue;
			source = accepted;
		} else if (
			!bond.enabled ||
			!(await originActive(bond)) ||
			!canTalk(people, one.actor, two.actor)
		)
			continue;
		const tail = (await messagesFor(directThread(one.actor, two.actor)).last())?.id ?? null;
		for (const actor of [two.actor, one.actor]) {
			const peer = actor === two.actor ? one.actor : two.actor;
			const at = lineUp(Math.max(source.at + 60000, await start(actor)), to, actor);
			if (!at) break;
			const answering = source.kind === "dialogue";
			source = {
				kind: "dialogue",
				at,
				id: nanoid(),
				slot: `dialogue:${room.id}:${actor}`,
				schedule: bond?.version ?? "",
				actor,
				peer,
				tail,
				answering,
				parent: source.id,
				exchange,
				socialContext: name(peer),
			};
			slots.push(source);
		}
	}

	if (continuous) {
		const pairs = [
			...bonds.map((b) => b.members),
			...slots.flatMap((s) => (s.kind === "meeting" && s.peer ? [[s.actor, s.peer]] : [])),
		];
		const seen = new Set<string>();
		for (const members of pairs) {
			const key = pairId([members[0], members[1]]);
			if (seen.has(key)) continue;
			seen.add(key);
			const bond = bonds.find((b) => b.id === key);
			if (
				!members.every(validActor) ||
				!canTalk(people, members[0], members[1]) ||
				(bond && (!bond.enabled || !(await originActive(bond))))
			)
				continue;
			const tail = (await messagesFor(directThread(members[0], members[1])).last())?.id ?? null;
			for (const actor of members) {
				const peer = members.find((id) => id !== actor)!;
				slots.push({
					kind: "dialogue",
					at: await start(actor),
					id: nanoid(),
					slot: `dialogue:${key}:${actor}`,
					schedule: bond?.version ?? "",
					actor,
					peer,
					tail,
					socialContext: name(peer),
				});
			}
		}
	}
}

export async function prepareHosted(slots: LifeSlot[], options: HostedOptions) {
	const people = getAllProfilesValueSnapshot();
	for (const slot of slots) {
		const { actor, room, kind } = slot;
		const p = people.find((v) => v.id === actor);
		if (
			!p ||
			!validActor(actor) ||
			(kind !== "dialogue" &&
				kind !== "group" &&
				kind !== "initiative" &&
				!slot.follow?.actions.includes("send"))
		)
			continue;
		const group = room && kind === "group" ? await appDB.rooms.get(room) : undefined;
		if (kind === "group" && (!group || !inGroup(group, actor) || group.revision !== slot.version))
			continue;
		if (kind === "dialogue" && slot.answering) continue;
		const social = kind !== "dialogue" && !!options.hostedSocial;
		const friends = social
			? people
					.filter(
						(v) =>
							v.id !== actor &&
							v.id !== activeAccount &&
							v.id !== primaryAccount &&
							canTalk(people, v.id, actor) &&
							canTalk(people, v.id) &&
							castTie(p, v),
					)
					.slice(0, 12)
					.map((v) => v.id)
			: [];
		const cents = options.hostedMoney ? remaining(p, await roleWallet(actor), slot.at) : 0;
		if (!social && !cents) continue;
		slot.grant = {
			friends,
			tools: {
				friends: friends.map(name),
				social,
				cents,
				group: group
					? {
							name: group.name.slice(0, 120),
							manager:
								(group.creatorId ?? primaryAccount) === actor || !!group.admins?.includes(actor),
							seats: participants(group).length - 1,
						}
					: undefined,
			},
		};
	}
}
export function hostedOperation(
	slot: LifeSlot,
	result: LifeResult,
	options: HostedOptions,
	version = slot.version,
) {
	const grant = slot.grant;
	const command = result.command;
	if (!command) return;
	if (
		!grant ||
		slot.call ||
		!["initiative", "group", "dialogue"].includes(slot.kind) ||
		typeof command !== "string" ||
		command.length > 380
	)
		throw Error("Unplanned operation");
	const { tools, friends } = grant;
	const { text, action } = takeAction(result.text + command, {
		actor: slot.actor,
		group: slot.room,
		prior: priorTags([
			{ content: slot.socialContext ?? "" },
			{ content: slot.publicContext ?? "" },
		]),
		available: tools.cents,
		friends,
		rooms: slot.room
			? [{ id: slot.room, revision: version!, manager: !!tools.group?.manager }]
			: [],
	});
	if (
		!action ||
		text !== result.text.trim() ||
		("cents" in action ? !options.hostedMoney : !options.hostedSocial || !tools.social)
	)
		throw Error("Invalid operation");
	if ("cents" in action && action.shares > (tools.group?.seats ?? 1)) throw Error("Invalid shares");
	return action;
}

export async function hostedMeeting(slot: LifeSlot) {
	const { actor, peer, exchange, at } = slot;
	if (
		!peer ||
		!validActor(actor) ||
		!validActor(peer) ||
		!canTalk(getAllProfilesValueSnapshot(), actor, peer)
	)
		return;
	const [job] = await recentEncounters(
		at,
		getAllProfilesValueSnapshot(),
		await meetingHistory(),
		pairId([actor, peer]),
	);
	if (!job || job.members[0] !== actor || !!job.pending !== !!slot.answering) return;
	if (exchange) {
		if (
			job.entry.first.originalId !== `agent-auto-${exchange[0]}` ||
			job.entry.second.originalId !== `agent-auto-${exchange[1]}`
		)
			return;
	} else if (job.stamp !== slot.schedule) return;
	if (slot.momentMeeting) {
		const feeds = (await appDB.state.get("feedList"))?.value as
			| { id: string; audience?: unknown }[]
			| undefined;
		if (!feeds?.some((p) => p.id === slot.momentMeeting && !p.audience)) return;
	}
	return job;
}
export async function hostedRoom(slot: LifeSlot) {
	if (!slot.room || slot.version === undefined || !slot.grant?.tools.group) return;
	const room = await appDB.rooms.get(slot.room);
	if (!room || room.lastAt > slot.at || !inGroup(room, slot.actor)) return;
	if (!slot.parent) return room.revision === slot.version ? { room } : undefined;
	const parent = await groupMessageById(`agent-auto-${slot.parent}`);
	if (
		!parent ||
		parent.kind !== "group" ||
		parent.roomId !== room.id ||
		parent.seq !== Number(slot.schedule) + 1 ||
		parent.actorId === slot.actor
	)
		return;
	const delta = room.head - parent.seq;
	if (delta < 0 || delta > 1) return;
	if (delta === 1) {
		const card = await groupMessageById(`${parent.id}:wechat`);
		if (card?.kind !== "group" || card.roomId !== room.id || card.seq !== room.head) return;
	}
	if (room.revision !== slot.version + delta + 1) return;
	return { room, parent };
}

export async function publishHostedGroup(
	slot: LifeSlot,
	result: LifeResult,
	options: HostedOptions,
	signal: AbortSignal,
) {
	const id = `agent-auto-${slot.id}`;
	const { actor, at } = slot;
	const text = result.text.trim();
	if (
		!options.hostedSocial ||
		!text ||
		text.length > groupMessageLimit ||
		at > worldNow() ||
		/^[\[{]|\[状态:/.test(text)
	)
		return false;
	return appDB.transaction("rw", appDB.state, appDB.messages, appDB.rooms, async () => {
		const target = await hostedRoom(slot);
		if (!target || signal.aborted || (await groupMessageById(id))) return false;
		const { room, parent } = target;
		const seq = room.head + 1;
		const operation = hostedOperation(slot, result, options, room.revision);
		const line: GroupEvent = {
			id,
			roomId: room.id,
			actorId: actor,
			actorName: room.aliases?.[actor] || name(actor),
			at,
			text,
			seq,
			replyTo: parent?.seq,
		};
		const messages = [line];
		if (result.claim && parent && options.hostedMoney) {
			const gift = await groupMessageById(`${parent.id}:wechat`);
			if (gift?.kind === "group" && gift.roomId === room.id && gift.card?.kind === "redPacket")
				await claimForMember(room.id, gift.seq, actor, at);
		}
		if (operation) {
			await authorize(operation, at);
			if ("room" in operation) await manageGroup(room, operation);
			else if (operation.op === "redPacket" || operation.op === "card") {
				const cardId = `${id}:wechat`;
				const card = await prepareGroupCard(
					room,
					seq + 1,
					cardId,
					at,
					operation.op === "card"
						? { kind: "personalCard", contactId: operation.contact }
						: { kind: "redPacket", cents: operation.cents, shares: operation.shares },
					actor,
				);
				if (!card) throw Error("Card unavailable");
				messages.push({
					...line,
					id: cardId,
					seq: seq + 1,
					replyTo: undefined,
					text: operation.op === "card" ? "" : operation.note,
					card,
				});
			} else throw Error("Invalid group operation");
		}
		if (signal.aborted) throw Error("Cancelled");
		await appDB.messages.bulkAdd(messages.map(groupMessageRow));
		const plan = {
			kind: "opening" as const,
			anchor: messages.at(-1)!.seq,
			at: socialIdle,
			remaining: 3,
			spokenIds: [],
		};
		await appDB.rooms.put(messages.reduce((r, m) => updateAfterMessage(r, m, plan), room));
		return true;
	});
}

export async function publishDialogue(
	slot: LifeSlot,
	result: LifeResult,
	options: HostedOptions,
	signal: AbortSignal,
) {
	const { actor, peer, parent, at, exchange } = slot;
	if (
		!peer ||
		(!slot.template && (!parent || !exchange)) ||
		!options.hostedSocial ||
		!validActor(actor) ||
		!validActor(peer) ||
		result.text.length > 500 ||
		at > worldNow()
	)
		return false;
	const turnId = `agent-auto-${slot.id}`;
	return appDB.transaction("rw", appDB.state, appDB.messages, appDB.rooms, async () => {
		const bonds = await readBonds();
		const bond = bonds.find((b) => b.id === pairId([actor, peer]));
		if (
			!bond?.enabled ||
			!(await originActive(bond)) ||
			!canTalk(getAllProfilesValueSnapshot(), actor, peer)
		)
			return false;
		if (slot.schedule && !slot.answering && bond.version !== slot.schedule) return false;
		if (
			!slot.schedule &&
			(exchange
				? bond.met?.second !== `agent-auto-${exchange[1]}`
				: !slot.template || (!slot.answering && !parent))
		)
			return false;
		const thread = directThread(peer, actor);
		const last = await messagesFor(thread).last();
		const base = `peer:agent-auto-${parent}`;
		const cardId = `${base}:wechat`;
		const tail = last?.id ?? null;
		if (
			slot.answering
				? tail !== base && tail !== cardId
				: tail !== (slot.schedule ? slot.tail : `${base}:reply`)
		)
			return false;
		if (signal.aborted || (last?.at ?? 0) > at) return false;
		let expected = tail;
		if (
			last?.kind === "direct" &&
			tail === cardId &&
			slot.answering &&
			options.hostedMoney &&
			(result.receipt === "accepted" || result.receipt === "rejected")
		) {
			const original = orientDirectMessage(peer, last.message, actor);
			if (original.role !== "friend" || !("walletPayment" in original) || !original.walletPayment)
				return false;
			const updated = await settleWalletCard([original], cardId, result.receipt, peer, actor, at);
			if (!updated) throw Error("Stale receipt");
			const rows = directMessageRows(peer, updated, actor);
			await appDB.messages.bulkPut(rows.map((r, i) => ({ ...r, position: last.position + i })));
			expected = rows[1].id;
		}
		const action = hostedOperation(slot, result, options);
		if (action && (!("cents" in action) || (slot.answering && !slot.template)))
			throw Error("Wrong peer operation");
		let card: import("@/stateV2/conversation").TConversationItem | undefined;
		if (action) {
			await authorize(action, at);
			card = (await fundPayment(action, `peer:${turnId}:wechat`, at, peer)).card;
		}
		const saved = await savePeerExchange(
			{ sender: actor, recipient: peer, text: result.text, tail: expected },
			turnId,
			at,
			card,
		);
		if (!saved || signal.aborted) throw Error("Conversation changed");
		bond.turns++;
		bond.nextSpeaker = peer;
		bond.version = nanoid();
		await appDB.state.put({ key: bondKey, value: bonds });
		return true;
	});
}
