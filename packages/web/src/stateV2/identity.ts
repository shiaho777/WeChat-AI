import { worldKey } from "./world";
export const primaryAccount = "0";
export const accountSessionKey = worldKey("smallIPhone.activeAccount");
if (!sessionStorage.getItem(accountSessionKey) && location.hash.startsWith("#notice=")) {
	try {
		const owner = JSON.parse(localStorage.getItem(worldKey("notificationOwner")) ?? "null");
		if (owner?.scope && owner.account && location.hash.startsWith(`#notice=${owner.scope}.`))
			sessionStorage.setItem(accountSessionKey, owner.account);
	} catch {}
}
export const activeAccount = sessionStorage.getItem(accountSessionKey) || primaryAccount;

export function accountKey(key: string, owner = activeAccount) {
	return owner === primaryAccount ? key : `account/${encodeURIComponent(owner)}/${key}`;
}

export function directPair(peer: string, owner = activeAccount) {
	if (owner === primaryAccount) return { id: peer, reverse: false };
	if (peer === primaryAccount) return { id: owner, reverse: true };
	const pair = [owner, peer].sort();
	return { id: `pair:${JSON.stringify(pair)}`, reverse: owner !== pair[0] };
}

export function directMarker(peer: string, owner = activeAccount) {
	return `direct-present:${directPair(peer, owner).id}`;
}

export function accountNotebook(owner = activeAccount) {
	return accountKey("file-transfer", owner);
}
