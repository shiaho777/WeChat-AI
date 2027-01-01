import { readBonds } from "@/pages/wechat/characters/independentSocial";
import { participants, readGroupRooms } from "@/pages/wechat/group/groupState";
import { readDirectTail } from "@/stateV2/conversation";
import { activeAccount } from "@/stateV2/identity";
import { readProfiles } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import { ownedCircles } from "./circleStore";
import { threadOutcomes } from "./sceneFollowUp";
import { sceneEvents } from "./sceneReports";
import type { StoryMark } from "./socialStory";
import { castTie } from "./starterTies";

export async function socialGraph() {
	const [people, bonds, rooms, circles] = await Promise.all([
		readProfiles(),
		readBonds(),
		readGroupRooms(),
		ownedCircles(),
	]);
	const pairs = new Map<
		string,
		{
			members: string[];
			groups: string[];
			note?: string;
			turns: number;
			bond: boolean;
			changes: Pick<StoryMark, "actor" | "at" | "shift">[];
		}
	>();
	function edge(a: string, b: string) {
		const members = [a, b].sort();
		const key = JSON.stringify(members);
		if (!pairs.has(key))
			pairs.set(key, { members, groups: [], turns: 0, bond: false, changes: [] });
		return pairs.get(key)!;
	}
	await Promise.all(
		people
			.filter((p) => p.id !== activeAccount)
			.map(async (p) => {
				const item = edge(activeAccount, p.id);
				item.note = p.roleplay?.relationships?.[activeAccount];
				item.turns = (await readDirectTail(p.id, 30)).filter((m) => m.type !== "centerText").length;
			}),
	);
	const cast = people.filter(
		(p) => p.id !== activeAccount && (p.roleplay?.starterId || p.roleplay?.sceneIdentity?.world),
	);
	for (const [index, person] of cast.entries()) {
		for (const peer of cast.slice(index + 1)) {
			const tie = castTie(person, peer);
			if (tie) edge(person.id, peer.id).note = tie.label;
		}
	}
	function changes(marks: StoryMark[] = []) {
		for (const { actor, target, at, shift } of marks) {
			if (target && actor !== target && shift && at <= worldNow())
				edge(actor, target).changes.push({ actor, at, shift });
		}
	}
	for (const bond of bonds) {
		changes(bond.marks);
		const item = edge(...bond.members);
		item.bond = true;
		item.note = bond.note || item.note;
		item.turns = bond.turns;
	}
	const counted = new Set<string>();
	for (const person of cast) {
		if (person.roleplay?.sceneIdentity?.owner !== activeAccount) continue;
		for (const e of await sceneEvents(person.id, worldNow(), true)) {
			for (const entry of [e.reaction, e.answer, e.follow, ...threadOutcomes(e)]) {
				if (!entry?.mark || counted.has(entry.mark.id)) continue;
				counted.add(entry.mark.id);
				edge(e.from, e.to).turns++;
				changes([entry.mark]);
			}
		}
	}
	for (const room of [
		...rooms.map((r) => ({
			name: r.name,
			members: [activeAccount, ...r.memberIds],
			circle: r.circle,
		})),
		...circles.map((r) => ({ name: r.name, members: participants(r), circle: r.circle })),
	]) {
		changes(room.circle?.marks);
		const ids = room.members;
		for (let i = 0; i < ids.length; i++)
			for (const id of ids.slice(i + 1)) edge(ids[i], id).groups.push(room.name);
	}
	for (const pair of pairs.values())
		pair.changes = pair.changes.sort((a, b) => b.at - a.at).slice(0, 6);
	return [...pairs.values()];
}
