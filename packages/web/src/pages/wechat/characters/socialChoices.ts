import { ownedCircles } from "@/services/circleStore";
import { nextPeerTurn } from "@/services/peerReactions";
import { getProfileValueSnapshot } from "@/stateV2/profile";
import { participants, readGroupRooms } from "../group/groupState";
import { runCircle } from "./circleRuntime";
import { originActive, pairReady, readBonds, runPeer } from "./independentSocial";

type Destination = {
	id: string;
	action: "group" | "peer";
	name: string;
	run: (
		signal: AbortSignal,
		allowed: () => Promise<boolean>,
		enabled: () => boolean,
		postId?: string,
	) => Promise<boolean>;
};

export async function socialChoices(now: number) {
	const [rooms, circles, bonds] = await Promise.all([
		readGroupRooms(),
		ownedCircles(),
		readBonds(),
	]);
	const byActor = new Map<string, Destination[]>();
	const register = (actor: string, dest: Destination) => {
		const choices = byActor.get(actor) ?? [];
		choices.push(dest);
		byActor.set(actor, choices);
	};
	for (const room of rooms) {
		if (
			!room.enabled ||
			room.circle ||
			room.plan.kind !== "opening" ||
			room.plan.at <= now ||
			(room.turnLease?.until ?? 0) > Date.now()
		)
			continue;
		for (const actor of room.memberIds) {
			if ((room.behaviors?.[actor]?.minutes ?? 0) < 0) continue;
			register(actor, {
				action: "group",
				id: room.id,
				name: room.name,
				run: async (signal, allowed, enabled, postId) => {
					const { chosenGroupTurn } = await import("../group/groupRuntime");
					return chosenGroupTurn(room, actor, signal, allowed, enabled, postId);
				},
			});
		}
	}
	for (const room of circles) {
		if (!room.enabled || room.circle.remaining || room.circle.next <= now) continue;
		const members = participants(room);
		for (const speaker of members) {
			if ((room.behaviors?.[speaker]?.minutes ?? 0) < 0) continue;
			register(speaker, {
				action: "group",
				id: room.id,
				name: room.name,
				run: (signal, allowed, _enabled, postId) =>
					runCircle(
						{
							circleId: room.id,
							revision: room.revision,
							next: room.circle.next,
							minutes: room.minutes,
							members,
							speaker,
							chosen: true,
							postId,
						},
						signal,
						allowed,
					),
			});
		}
	}
	for (const bond of bonds) {
		if (bond.responding || bond.next <= now || !(await originActive(bond))) continue;
		for (const actor of bond.members) {
			const other = bond.members.find((id) => id !== actor);
			if (!other || !pairReady(bond, now, actor)) continue;
			const name = getProfileValueSnapshot(other)?.nickname;
			if (!name) continue;
			register(actor, {
				action: "peer",
				id: other,
				name,
				run: async (signal, allowed, _enabled, postId) => {
					if ((await nextPeerTurn(bond, now)).next <= now || !(await allowed())) return false;
					return runPeer(
						{ ...bond, next: now, nextSpeaker: actor },
						signal,
						allowed,
						undefined,
						postId,
					);
				},
			});
		}
	}
	return byActor;
}
