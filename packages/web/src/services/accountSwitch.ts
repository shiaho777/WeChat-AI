import { appDB } from "@/db/appDatabase";
import { groupChatPath } from "@/router/paths";
import { flushDatabaseWrites } from "@/stateV2/databaseAtom";
import { type IDialogueItem, initialDialogues } from "@/stateV2/dialogueList";
import { accountKey, accountSessionKey, activeAccount, primaryAccount } from "@/stateV2/identity";
import { readProfiles } from "@/stateV2/profile";

export async function switchAccount(id: string, roomId?: string) {
	if (id === activeAccount) return;
	await flushDatabaseWrites();
	if (roomId) {
		const room = await appDB.rooms.get(roomId);
		if (
			!room?.circle ||
			room.circle.owner !== activeAccount ||
			![room.creatorId, ...room.memberIds].includes(id)
		)
			throw new Error("Group unavailable");
	}
	if (!(await readProfiles()).some((profile) => profile.id === id))
		throw new Error("Account unavailable");
	if (id !== primaryAccount) {
		await appDB.transaction("rw", appDB.state, async () => {
			const key = accountKey("dialogueList", id);
			const stored = await appDB.state.get(key);
			const list = (stored?.value as IDialogueItem[] | undefined) ?? initialDialogues(id);
			const original = await appDB.state.get("dialogueList");
			const previous = (
				(original?.value as IDialogueItem[] | undefined) ?? initialDialogues(primaryAccount)
			).find((item) => item.friendId === id);
			if (previous && !stored) {
				await appDB.state.put({
					key,
					value: [
						{
							...previous,
							friendId: primaryAccount,
							isPinned: false,
							isMuted: false,
							unreadMarkNumber: 0,
						},
					],
				});
			} else if (previous && !list.some((item) => item.friendId === primaryAccount)) {
				await appDB.state.put({
					key,
					value: [
						...list,
						{
							...previous,
							friendId: primaryAccount,
							isPinned: false,
							isMuted: false,
							unreadMarkNumber: 0,
						},
					],
				});
			}
		});
	}
	await (await import("./hostedLife")).suspendHosted();
	sessionStorage.setItem(accountSessionKey, id);
	window.location.replace(roomId ? groupChatPath(roomId) : "/wechat");
}
