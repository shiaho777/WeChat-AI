import i18n from "@/i18n";
import type { IStateProfile } from "@/stateV2/profile";
import type { TFunction } from "i18next";
import type { Portrait } from "./portraits";
import { customPair, sameTimeline, sharedWorld } from "./sceneWorld";

const pairs = [
	["levi", "eren"],
	["levi", "mikasa"],
	["mikasa", "eren"],
	["l", "light"],
] as const satisfies readonly (readonly [Portrait, Portrait])[];

export function starterTie(
	a?: Portrait,
	b?: Portrait,
	shared = false,
	t: TFunction = i18n.t.bind(i18n),
) {
	if (!a || !b || a === b) return;
	const match = pairs.find(([x, y]) => (a === x && b === y) || (a === y && b === x));
	if (!match) return;
	const key =
		shared && match[0] === "levi" && match[1] === "eren"
			? "start.world.command"
			: `start.links.${match.join("_")}`;
	return {
		label: t(`${key}.label`),
		view: t(`${key}.${a === match[0] ? "from" : "to"}`),
	};
}

export function castTie(a?: IStateProfile, b?: IStateProfile) {
	const left = a?.roleplay;
	const right = b?.roleplay;
	const shared = sameTimeline(left, right);
	if ((sharedWorld(left) || sharedWorld(right)) && !shared) return;
	if (customPair(a, b)) {
		if (!a || !b || !shared || a.id === b.id) return;
		const own = left?.scenePeers?.[b.id];
		const other = right?.scenePeers?.[a.id];
		if (!own || !other || own.since !== other.since || own.label !== other.label) return;
		return { label: own.label, view: own.view || own.label };
	}
	return starterTie(left?.starterId, right?.starterId, shared);
}

export function linkStarters(people: IStateProfile[], added?: string) {
	const cast = people.filter((p) => p.roleplay?.starterId);
	const newcomers = added ? cast.filter((p) => p.id === added) : cast;
	return people.map((person) => {
		const role = person.roleplay;
		if (!role?.starterId) return person;
		const peers = person.id === added ? cast : newcomers;
		let relationships = role.relationships;
		for (const peer of peers) {
			if (relationships?.[peer.id] !== undefined) continue;
			const tie = castTie(person, peer);
			if (tie) relationships = { ...relationships, [peer.id]: tie.view };
		}
		return relationships === role.relationships
			? person
			: { ...person, roleplay: { ...role, relationships } };
	});
}

export function sharedStarterTies(
	speaker: IStateProfile,
	members: string[],
	find: (id: string) => IStateProfile | undefined,
	aliases?: Record<string, string>,
) {
	if (!speaker.roleplay) return;
	const ties: string[][] = [];
	for (const id of members) {
		if (id === speaker.id) continue;
		const peer = find(id);
		const tie = castTie(speaker, peer);
		if (peer && tie) ties.push([(aliases?.[id] || peer.nickname).slice(0, 50), tie.label]);
		if (ties.length === 6) break;
	}
	return ties.length ? ties : undefined;
}
