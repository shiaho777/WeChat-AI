import { appDB } from "@/db/appDatabase";
import { accountKey, activeAccount } from "@/stateV2/identity";
import { updateProfiles } from "@/stateV2/profile";
import type { IStateProfile } from "@/stateV2/profile";
import { type Boundary, boundary, withBoundary } from "@/stateV2/profile/access";
import { worldNow } from "@/stateV2/world";
import { contactWatchKey, validContactWatch } from "./contactWatch";
import { featured, github, marketPath, original, shareable } from "./market";
import { castTie } from "./starterTies";
import type { Calls } from "./virtualCalls";

export function sharePath(p: IStateProfile) {
	if (shareable(p)) return `${marketPath}?${new URLSearchParams({ publish: "1", person: p.id })}`;
	const key = p.roleplay?.starterId;
	const item = key && featured().find((i) => original(i.id)?.includes(key));
	const source = p.marketSource;
	const id = item
		? item.id
		: source?.pack.startsWith(`${github}/`)
			? source.pack.slice(github.length + 1)
			: undefined;
	const slot = item && key ? original(item.id)?.indexOf(key) : source?.slot;
	if (id && slot !== undefined)
		return `${marketPath}?${new URLSearchParams({ id, slot: String(slot) })}`;
}
export function knows(a: IStateProfile, b: IStateProfile) {
	return !!castTie(a, b);
}
export async function setBoundary(peer: string, state: Boundary["state"]) {
	const at = worldNow();
	const saved = await updateProfiles(async (people) => {
		const old = boundary(people, peer);
		if (
			peer === activeAccount ||
			!people.some((p) => p.id === peer) ||
			!people.some((p) => p.id === activeAccount) ||
			(old?.state ?? "connected") === state
		)
			return { profiles: people, result: false };
		for (const [owner, person] of [
			[activeAccount, peer],
			[peer, activeAccount],
		]) {
			const key = accountKey("virtualCalls", owner);
			const calls = (await appDB.state.get(key))?.value as Calls | undefined;
			if (calls && state !== "connected") {
				for (const c of calls.records)
					if (c.peer === person && ["scheduled", "ringing", "active"].includes(c.state)) {
						c.state = "cancelled";
						c.dismissed = true;
					}
				await appDB.state.put({ key, value: calls });
			}
			const watchKey = contactWatchKey(person, owner);
			const watch = (await appDB.state.get(watchKey))?.value;
			if (watch !== undefined)
				await appDB.state.put({
					key: watchKey,
					value: {
						...(validContactWatch(watch) ? watch : { at, seen: [] }),
						through: Math.max(at, validContactWatch(watch) ? watch.through : at),
						thoughts: [],
					},
				});
		}
		return { profiles: withBoundary(people, activeAccount, peer, state, at), result: true };
	});
	if (saved) window.dispatchEvent(new Event("life-change"));
	return saved;
}
