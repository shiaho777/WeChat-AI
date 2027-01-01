import { activeAccount } from "../identity";
import type { IStateProfile } from "./typing";

export type Boundary = {
	state: "removed" | "blocked" | "connected";
	at: number;
	previous?: "removed" | "blocked";
};
export function boundary(profiles: IStateProfile[], peer: string, owner = activeAccount) {
	return profiles.find((p) => p.id === owner)?.links?.[peer];
}
export function restricted(profiles: IStateProfile[], peer: string, owner = activeAccount) {
	const edge = boundary(profiles, peer, owner);
	return !!edge && edge.state !== "connected";
}
export function canTalk(profiles: IStateProfile[], peer: string, owner = activeAccount) {
	return !restricted(profiles, peer, owner) && !restricted(profiles, owner, peer);
}
export function withBoundary(
	profiles: IStateProfile[],
	owner: string,
	peer: string,
	state: Boundary["state"],
	at: number,
) {
	const old = boundary(profiles, peer, owner);
	return profiles.map((p) =>
		p.id === owner
			? {
					...p,
					links: {
						...p.links,
						[peer]: { state, at, previous: old?.state === "connected" ? undefined : old?.state },
					},
				}
			: p,
	);
}
