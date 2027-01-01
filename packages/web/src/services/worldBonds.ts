import { appDB } from "@/db/appDatabase";
import type { Bond } from "@/pages/wechat/characters/independentSocial";
import { accountKey, activeAccount, primaryAccount } from "@/stateV2/identity";
import type { IRoleplaySettings, IStateProfile } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import { nanoid } from "nanoid";
import { customPair, joinTimeline, sameTimeline, sharedWorld } from "./sceneWorld";

export type Connection = { label: string; view: string; other: string; chat: boolean };
export type WorldChanges = Record<string, Connection | null>;
export const validWorld = (role: IRoleplaySettings, changes: WorldChanges) =>
	(!role.sceneIdentity?.world || !!sharedWorld(role)) &&
	Object.values(changes).every((c) => !c || !!c.label.trim());

export function syncConnection(
	people: IStateProfile[],
	members: [string, string],
	edit: Connection | null,
	now: number,
) {
	const [a, b] = members.map((id) => people.find((p) => p.id === id));
	if (!a || !b || a === b || members.some((id) => id === activeAccount || id === primaryAccount))
		throw Error("Invalid pair");
	if (
		edit &&
		(!sameTimeline(a.roleplay, b.roleplay) ||
			!customPair(a, b) ||
			a.roleplay?.sceneIdentity?.owner !== activeAccount ||
			!edit.label.trim())
	)
		throw Error("Invalid world");
	const since = a.roleplay?.scenePeers?.[b.id]?.since ?? now;
	return people.map((p) => {
		if ((p !== a && p !== b) || !p.roleplay) return p;
		const peer = p === a ? b : a;
		const scenePeers = { ...p.roleplay.scenePeers };
		if (edit)
			scenePeers[peer.id] = {
				label: edit.label.trim().slice(0, 350),
				view: (p === a ? edit.view : edit.other).trim().slice(0, 400),
				since,
				chat: edit.chat,
			};
		else delete scenePeers[peer.id];
		const excludedPeers = (p.roleplay.excludedPeers ?? []).filter((id) => id !== peer.id);
		if (!edit) excludedPeers.push(peer.id);
		return { ...p, roleplay: { ...p.roleplay, scenePeers, excludedPeers } };
	});
}

export async function saveWorld(
	input: IStateProfile[],
	id: string,
	changes: WorldChanges,
	previous?: IRoleplaySettings,
	now = worldNow(),
) {
	let people = input;
	const person = people.find((p) => p.id === id)!;
	const role = person.roleplay;
	if (!role) return people;
	const moved =
		!!(previous?.sceneIdentity?.world || role.sceneIdentity?.world) &&
		!sameTimeline(previous, role);
	const scene = role.sceneIdentity;
	if (
		scene?.owner === activeAccount &&
		scene.discoverSince !== undefined &&
		(moved || scene.discoverSince !== previous?.sceneIdentity?.discoverSince)
	) {
		people = people.map((p) =>
			p !== person && p.roleplay?.sceneIdentity && sameTimeline(role, p.roleplay)
				? {
						...p,
						roleplay: {
							...p.roleplay,
							sceneIdentity: { ...p.roleplay.sceneIdentity, discoverSince: scene.discoverSince },
						},
					}
				: p,
		);
	}
	if (
		!moved &&
		scene?.world?.startsWith("oc:") &&
		scene.owner === activeAccount &&
		scene.setting !== previous?.sceneIdentity?.setting
	) {
		const setting = scene.setting?.trim().slice(0, 400);
		people = people.map((p) =>
			p.roleplay?.sceneIdentity && sameTimeline(role, p.roleplay)
				? {
						...p,
						roleplay: { ...p.roleplay, sceneIdentity: { ...p.roleplay.sceneIdentity, setting } },
					}
				: p,
		);
	}
	if (!moved && !Object.keys(changes).length) return people;
	if (
		!validWorld(role, changes) ||
		(role.sceneIdentity && role.sceneIdentity.owner !== activeAccount) ||
		(previous?.sceneIdentity && previous.sceneIdentity.owner !== activeAccount)
	)
		throw Error("Invalid world");

	if (moved) {
		const joined = joinTimeline(
			{
				...role,
				scenePeers: undefined,
				shareSince: now,
				sceneIdentity: role.sceneIdentity && { ...role.sceneIdentity, since: undefined },
			},
			people.filter((p) => p !== person),
			now,
		);
		people = people.map((p) => (p === person ? { ...p, roleplay: joined } : p));
	}
	const key = accountKey("peerBonds");
	let bonds = ((await appDB.state.get(key))?.value ?? []) as Bond[];

	if (moved) {
		for (const peer of Object.keys(previous?.scenePeers ?? {})) {
			if (!people.some((p) => p.id === peer)) continue;
			people = syncConnection(people, [id, peer], null, now);
			bonds = bonds.filter((b) => !(b.members.includes(id) && b.members.includes(peer)));
		}
	}
	for (const [peer, edit] of Object.entries(changes)) {
		const members: [string, string] = [id, peer];
		const pair = JSON.stringify([...members].sort());
		const before = bonds.find((b) => b.id === pair);
		people = syncConnection(people, members, edit, now);
		bonds = bonds.filter((b) => b.id !== pair);
		if (edit)
			bonds.push({
				id: pair,
				members,
				minutes: 360,
				turns: 0,
				...before,
				note: edit.label.trim().slice(0, 350),
				enabled: edit.chat,
				invite: edit.chat ? before?.invite : undefined,
				next: before?.enabled === edit.chat ? before.next : now,
				version: nanoid(),
			});
	}
	await appDB.state.put({ key, value: bonds });
	const meetingKey = accountKey("peerMeetings");
	const pending = (await appDB.state.get(meetingKey))?.value;
	if (Array.isArray(pending))
		await appDB.state.put({
			key: meetingKey,
			value: pending.filter(
				(m) =>
					!m.members.includes(id) ||
					(!moved &&
						!m.members.some((peer: string) => Object.prototype.hasOwnProperty.call(changes, peer))),
			),
		});
	return people;
}
