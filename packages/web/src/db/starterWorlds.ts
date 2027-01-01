import i18n, { ALL_LANGUAGES } from "@/i18n";
import { joinTimeline, sameTimeline, sharedWorld } from "@/services/sceneWorld";
import { starterTie } from "@/services/starterTies";
import type { IStateProfile } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import { upgradeMarketContact } from "./marketDefaults";
import { upgradeStarterScene } from "./starterScenes";

export function upgradeWorlds(people: IStateProfile[]) {
	const now = worldNow();
	const next: IStateProfile[] = [];
	for (const profile of people) {
		const person = upgradeStarterScene(upgradeMarketContact(profile));
		const role = person.roleplay;
		if (!role?.starterId || !role.sceneIdentity || !sharedWorld(role) || role.sceneIdentity.track) {
			next.push(person);
			continue;
		}
		next.push({ ...person, roleplay: joinTimeline(role, next, now) });
	}
	const cast = next.filter((p) => p.roleplay?.starterId);
	for (const person of cast) {
		const role = person.roleplay!;
		if (!sharedWorld(role)) continue;
		const relationships = { ...role.relationships };
		for (const peer of cast) {
			const old = relationships[peer.id];
			if (!old) continue;
			const a = role.starterId;
			const b = peer.roleplay?.starterId;
			for (const { value } of ALL_LANGUAGES) {
				const t = i18n.getFixedT(value);
				if (old !== starterTie(a, b, false, t)?.view) continue;
				if (!sameTimeline(role, peer.roleplay)) delete relationships[peer.id];
				else relationships[peer.id] = starterTie(a, b, true, t)?.view ?? old;
				break;
			}
		}
		role.relationships = relationships;
	}
	return next;
}
