import { appDB } from "@/db/appDatabase";
import { orientDirectMessage } from "@/db/messageRepository";
import { isDurableStateKey } from "@/db/migrate";
import { accountKey, activeAccount, directPair, primaryAccount } from "@/stateV2/identity";
import { readFeedList } from "@/stateV2/moments";
import { readProfiles } from "@/stateV2/profile";
import { worldKey } from "@/stateV2/world";

const deviceSettings = ["statusBarConfig", "multipleDeviceLogin"];
const accountSettings = [
	"qrTransfer",
	"payReward",
	"transfer",
	"redPacket",
	"creditCardRepayments",
	"bottomNavbars",
	"unreadCount",
	"friendsTotalCountDisplayConfig",
];

export async function exportLocalStorage() {
	const result: Record<string, unknown> = {};
	for (const key of [...deviceSettings, ...accountSettings]) {
		const raw = localStorage.getItem(
			worldKey(accountSettings.includes(key) ? accountKey(key) : key),
		);
		if (raw === null) continue;
		try {
			result[key] = JSON.parse(raw);
		} catch {
			result[key] = raw;
		}
	}
	const [profiles, feeds] = await Promise.all([readProfiles(), readFeedList()]);
	const peers = new Map(
		profiles
			.filter((profile) => profile.id !== activeAccount)
			.map((profile) => [directPair(profile.id).id, profile.id]),
	);
	const prefix = accountKey("");
	const [state, messages] = await appDB.transaction("r", appDB.state, appDB.messages, () =>
		Promise.all([appDB.state.toArray(), appDB.messages.where("kind").equals("direct").toArray()]),
	);
	for (const { key, value } of state) {
		if (key.startsWith("direct-present:")) {
			const peer = peers.get(key.slice("direct-present:".length));
			if (peer) result[`conversationList-${peer}`] = [];
			continue;
		}
		if (activeAccount === primaryAccount ? key.startsWith("account/") : !key.startsWith(prefix))
			continue;
		const visibleKey = key.slice(prefix.length);
		if (visibleKey !== "allProfiles" && visibleKey !== "feedList" && isDurableStateKey(visibleKey))
			result[visibleKey] = value;
	}
	result.allProfiles = profiles.map((profile) => {
		if (!profile.roleplay) return profile;
		const relationship = profile.roleplay.relationships?.[activeAccount];
		return {
			...profile,
			roleplay: {
				...profile.roleplay,
				relationships: relationship ? { [activeAccount]: relationship } : {},
			},
		};
	});
	result.feedList = feeds;
	for (const row of messages.sort((a, b) => a.position - b.position)) {
		if (row.kind !== "direct") continue;
		const [, id] = JSON.parse(row.thread) as [string, string];
		const peer = peers.get(id);
		if (!peer) continue;
		const key = `conversationList-${peer}`;
		const list = (result[key] ?? []) as unknown[];
		list.push(orientDirectMessage(peer, row.message));
		result[key] = list;
	}
	return result;
}
