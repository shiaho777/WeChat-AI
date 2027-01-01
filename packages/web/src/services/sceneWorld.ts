import { activeAccount, primaryAccount } from "@/stateV2/identity";
import type { IRoleplaySettings, IStateProfile } from "@/stateV2/profile";
import type { Portrait } from "./portraits";

export function series(key?: Portrait) {
	if (key === "levi" || key === "mikasa" || key === "eren") return "scouts";
	if (key === "l" || key === "light") return "toOh";
}

export function sharedWorld(role?: IRoleplaySettings) {
	if (role?.sceneIdentity?.mode !== "self") return;
	if (role.starterId) return series(role.starterId);
	const world = role.sceneIdentity.world;
	if (
		world === "scouts" ||
		world === "toOh" ||
		(typeof world === "string" && /^oc:.{1,40}$/u.test(world) && world.slice(3).trim())
	)
		return world.startsWith("oc:") ? `oc:${world.slice(3).trim()}` : world;
}

export function sameTimeline(a?: IRoleplaySettings, b?: IRoleplaySettings) {
	const world = sharedWorld(a);
	return (
		!!world &&
		world === sharedWorld(b) &&
		a?.sceneIdentity?.owner === b?.sceneIdentity?.owner &&
		(a?.sceneIdentity?.track ?? 1) === (b?.sceneIdentity?.track ?? 1)
	);
}

export function joinTimeline<T extends IRoleplaySettings>(
	role: T,
	people: IStateProfile[],
	now: number,
): T {
	const scene = role.sceneIdentity;
	const world = sharedWorld(role);
	if (!scene || !world) return role;
	const cast = people.flatMap((p) => {
		const identity = p.roleplay?.sceneIdentity;
		return identity?.owner === scene.owner && sharedWorld(p.roleplay) === world
			? [
					{
						key: p.roleplay?.starterId,
						track: identity.track ?? 1,
						since: identity.since,
						setting: identity.setting,
						discoverSince: identity.discoverSince,
					},
				]
			: [];
	});
	if (!role.starterId) {
		const track = scene.track ?? 1;
		const member = cast.find((p) => p.track === track);
		const since = member?.since ?? scene.since ?? now;
		const setting = world.startsWith("oc:")
			? member
				? member.setting
				: scene.setting?.trim().slice(0, 400)
			: undefined;
		return {
			...role,
			sceneIdentity: {
				...scene,
				world,
				track,
				since,
				setting,
				discoverSince: scene.discoverSince ?? member?.discoverSince,
			},
		};
	}
	const occupied = new Set(cast.filter((p) => p.key === role.starterId).map((p) => p.track));
	let track = 1;
	while (occupied.has(track)) track++;
	const member = cast.find((p) => p.track === track);
	const since = member?.since ?? now;
	return {
		...role,
		sceneIdentity: {
			...scene,
			track,
			since,
			discoverSince: member?.discoverSince ?? scene.discoverSince,
		},
	};
}

export function companions(role: IRoleplaySettings | undefined, people: IStateProfile[]) {
	if (role?.sceneIdentity?.owner !== activeAccount || !sharedWorld(role)) return [];
	return people.filter(
		(p) =>
			p.id !== activeAccount &&
			(role.starterId && p.roleplay?.starterId
				? p.roleplay.starterId !== role.starterId
				: !!role.scenePeers?.[p.id]) &&
			sameTimeline(role, p.roleplay),
	);
}

export function starterWork(key?: Portrait) {
	return `start.${key}.work`;
}

export function timelineDay(role: IRoleplaySettings | undefined, now: number) {
	return Math.max(1, Math.floor((now - (role?.sceneIdentity?.since ?? now)) / 86400000) + 1);
}

export function customPair(a?: IStateProfile, b?: IStateProfile) {
	return !!(a?.roleplay?.sceneIdentity?.world || b?.roleplay?.sceneIdentity?.world);
}

export function sharedSince(a: IStateProfile, b: IStateProfile) {
	return Math.max(
		a.roleplay?.shareSince ?? Number.NEGATIVE_INFINITY,
		b.roleplay?.shareSince ?? Number.NEGATIVE_INFINITY,
		a.roleplay?.scenePeers?.[b.id]?.since ?? Number.NEGATIVE_INFINITY,
		b.roleplay?.scenePeers?.[a.id]?.since ?? Number.NEGATIVE_INFINITY,
	);
}

export function canMeet(a: IStateProfile | undefined, b: IStateProfile | undefined, at: number) {
	if (
		!a ||
		!b ||
		a.id === b.id ||
		!customPair(a, b) ||
		!sameTimeline(a.roleplay, b.roleplay) ||
		at <= sharedSince(a, b)
	)
		return false;
	return [
		[a, b],
		[b, a],
	].every(([p, peer]) => {
		const role = p.roleplay;
		const scene = role?.sceneIdentity;
		return (
			p.id !== activeAccount &&
			p.id !== primaryAccount &&
			!!role?.enabled &&
			!!role.persona.trim() &&
			scene?.owner === activeAccount &&
			!!scene.discoverSince &&
			scene.discoverSince <= at &&
			!role.scenePeers?.[peer.id] &&
			!role.excludedPeers?.includes(peer.id)
		);
	});
}
