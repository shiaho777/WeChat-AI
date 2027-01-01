import { appDB } from "@/db/appDatabase";
import { directThread, messagesFor } from "@/db/messageRepository";
import { INIT_FEEDS } from "@/faker/wechat/moments";
import type { Ledger } from "@/services/agentUsage";
import type { ChatPayment } from "@/services/chatCards";
import { validReports } from "@/services/sceneReports";
import type { AgentMemory } from "@/stateV2/agentMemories";
import {
	databaseWriteErrorAtom,
	flushDatabaseWrites,
	publishDurableSnapshot,
} from "@/stateV2/databaseAtom";
import { type IDialogueItem, initialDialogues } from "@/stateV2/dialogueList";
import {
	accountKey,
	accountNotebook,
	activeAccount,
	directMarker,
	primaryAccount,
} from "@/stateV2/identity";
import type { IStateFeed } from "@/stateV2/moments";
import { type IStateProfile, initialProfiles } from "@/stateV2/profile";
import { apiSettingsAtom, bindCharacterModel } from "@/stateV2/roleplayModel";
import { mainStore } from "@/stateV2/store";
import { type TStateWallet, writeWalletEntry } from "@/stateV2/wallet";
import { worldNow } from "@/stateV2/world";
import { worldKey } from "@/stateV2/world";
import { stopRoleplayReply } from "../conversation/roleplay";
import { participants } from "../group/groupState";
import type { Bond } from "./independentSocial";

type Profile = IStateProfile & { contactViews?: Record<string, unknown> };

async function affected(id: string) {
	const rooms = await appDB.rooms.filter((room) => participants(room).includes(id)).toArray();
	const roomIds = new Set(rooms.map((room) => room.id));
	const pending = await appDB.state
		.where("key")
		.startsWith("group-gift-expiry/")
		.filter((row) => roomIds.has((row.value as { roomId: string }).roomId))
		.first();
	const payments = await appDB.state
		.where("key")
		.startsWith("chat-payment:")
		.filter((row) => {
			const payment = row.value as ChatPayment;
			return payment.status === "awaiting" && [payment.sender, payment.recipient].includes(id);
		})
		.toArray();
	return { rooms, payments, blocked: !!pending };
}

export async function deletionPreview(id: string) {
	const { rooms, payments, blocked } = await affected(id);
	return { groups: rooms.length, payments: payments.length, blocked };
}

function clearSettings(owners: string[], id: string) {
	for (const owner of owners) {
		const key = worldKey(accountKey("agentAutomationSettings", owner));
		const stored = localStorage.getItem(key);
		if (!stored) continue;
		const settings = JSON.parse(stored);
		if (settings.characters?.[id]) {
			delete settings.characters[id];
			localStorage.setItem(key, JSON.stringify(settings));
		}
	}
	const prefix = worldKey(accountKey("", id));
	for (const key of Object.keys(localStorage))
		if (key.startsWith(prefix)) localStorage.removeItem(key);
	if (mainStore.get(apiSettingsAtom).characterBindings[id])
		mainStore.set(apiSettingsAtom, (settings) => bindCharacterModel(settings, id, ""));
}

export async function removeCharacter(id: string) {
	if (id === primaryAccount || id === activeAccount) return false;
	await flushDatabaseWrites();
	const result = await appDB.transaction("rw", appDB.tables, async () => {
		const profiles = ((await appDB.state.get("allProfiles"))?.value ??
			initialProfiles) as Profile[];
		if (!profiles.some((person) => person.id === id)) return;
		const { rooms, payments, blocked } = await affected(id);
		if (blocked) return;
		for (const row of payments) {
			const payment = row.value as ChatPayment;
			const [, messageId] = JSON.parse(row.key.slice("chat-payment:".length));
			const refund = await writeWalletEntry(payment.sender, {
				id: `${row.key}:rejected`,
				kind: "receive",
				cents: payment.cents,
				timestamp: worldNow(),
				giftPeer: payment.recipient,
				chatPayment: { messageId, kind: payment.type, refund: true },
			});
			if (!refund) throw new Error("Refund failed");
			await appDB.state.put({ key: row.key, value: { ...payment, status: "rejected" } });
		}
		const remaining = structuredClone(profiles.filter((person) => person.id !== id));
		for (const person of remaining) {
			if (person.contactViews) delete person.contactViews[id];
			if (person.roleplay?.excludedPeers)
				person.roleplay.excludedPeers = person.roleplay.excludedPeers.filter((peer) => peer !== id);
			if (person.roleplay?.scenePeers) delete person.roleplay.scenePeers[id];
			if (person.roleplay?.relationships) delete person.roleplay.relationships[id];
			if (person.roleplay?.sceneIdentity?.owner === id) person.roleplay.sceneIdentity = undefined;
			const key = (name: string) => accountKey(name, person.id);
			await messagesFor(directThread(id, person.id)).delete();
			await appDB.state.bulkDelete([
				directMarker(id, person.id),
				key(`conversationDraft-${id}`),
				key(`memoryPins-${id}`),
				key(`memoryRules-${id}`),
				key(`life/${encodeURIComponent(id)}`),
				key(`firstContact/${encodeURIComponent(id)}`),
				key(`sceneReports/${encodeURIComponent(id)}`),
				key(`privateFollowUp/${encodeURIComponent(id)}`),
				key(`stories-${id}`),
			]);
			await appDB.state
				.where("key")
				.startsWith(key(`privateFollowUp/${encodeURIComponent(id)}/`))
				.delete();
			await appDB.state
				.where("key")
				.startsWith(key("sceneReports/"))
				.modify((row) => {
					if (validReports(row.value)) row.value = row.value.filter((r) => r.to !== id);
				});
			await appDB.state
				.where("key")
				.startsWith(key("sceneHistory/"))
				.filter((row) => {
					const items = [row.value];
					return (
						row.key.startsWith(key(`sceneHistory/${encodeURIComponent(id)}/`)) ||
						(validReports(items) && items[0].to === id)
					);
				})
				.delete();
			const calls = (await appDB.state.get(key("virtualCalls")))?.value as
				| import("@/services/virtualCalls").Calls
				| undefined;
			if (calls)
				await appDB.state.put({
					key: key("virtualCalls"),
					value: {
						records: calls.records.filter((r) => r.peer !== id),
						auto: calls.auto.filter((v) => v !== id),
						video: calls.video?.filter((v) => v !== id),
						looks: calls.looks?.filter((l) => l.peer !== id),
					},
				});
			const meetings = await appDB.state.get(key("peerMeetings"));
			if (Array.isArray(meetings?.value))
				await appDB.state.put({
					key: key("peerMeetings"),
					value: meetings.value.filter((m) => !m.members.includes(id)),
				});
			const bonds = (await appDB.state.get(key("peerBonds")))?.value as Bond[] | undefined;
			if (bonds)
				await appDB.state.put({
					key: key("peerBonds"),
					value: bonds.filter((b) => !b.members.includes(id)),
				});
			const ledger = (await appDB.state.get(key("modelLedger")))?.value as Ledger | undefined;
			if (ledger)
				await appDB.state.put({
					key: key("modelLedger"),
					value: {
						...ledger,
						entries: ledger.entries.filter((r) => r.actor !== id),
						recent: ledger.recent.filter((r) => r.actor !== id),
					},
				});
			const dialogueKey = key("dialogueList");
			const list = ((await appDB.state.get(dialogueKey))?.value ??
				initialDialogues(person.id)) as IDialogueItem[];
			if (list.some((item) => item.friendId === id))
				await appDB.state.put({
					key: dialogueKey,
					value: list.filter((item) => item.friendId !== id),
				});
			const wallet = (await appDB.state.get(key("wallet")))?.value as TStateWallet | undefined;
			if (wallet?.familyCards?.some((card) => card.contactId === id))
				await appDB.state.put({
					key: key("wallet"),
					value: {
						...wallet,
						familyCards: wallet.familyCards.filter((card) => card.contactId !== id),
					},
				});
			const runtime = (await appDB.state.get(key("agentAutomationRuntime")))?.value as
				| {
						slots: Record<string, unknown>;
						routines?: Record<string, unknown>;
						actorAttempts?: Record<string, number>;
						activity: { characterId: string }[];
						seen?: string[];
				  }
				| undefined;
			if (runtime) {
				delete runtime.routines?.[id];
				delete runtime.actorAttempts?.[id];
				for (const action of ["initiative", "moment", "comment"])
					delete runtime.slots[JSON.stringify([id, action])];
				runtime.seen = runtime.seen?.filter((key) => !key.startsWith(`[${JSON.stringify(id)},`));
				runtime.activity = runtime.activity.filter((event) => event.characterId !== id);
				await appDB.state.put({ key: key("agentAutomationRuntime"), value: runtime });
			}
			const notes = (await appDB.state.get(key("agentMemories")))?.value as
				| AgentMemory[]
				| undefined;
			if (notes)
				await appDB.state.put({
					key: key("agentMemories"),
					value: notes
						.map((note) => ({
							...note,
							characterIds: note.characterIds.filter((peer) => peer !== id),
						}))
						.filter((note) => note.characterIds.length),
				});
			const drafts = (await appDB.state.get(key("agentDrafts")))?.value as
				| { characterId: string }[]
				| undefined;
			if (drafts)
				await appDB.state.put({
					key: key("agentDrafts"),
					value: drafts.filter((draft) => draft.characterId !== id),
				});
		}
		const prefix = worldKey(accountKey("", id));
		await appDB.state.where("key").startsWith(prefix).delete();
		await messagesFor({ kind: "notebook", id: accountNotebook(id) }).delete();
		await appDB.ignored
			.filter(
				(row) =>
					row.contactId.startsWith(prefix) ||
					remaining.some((person) => row.contactId === accountKey(id, person.id)),
			)
			.delete();
		await appDB.runs.filter((run) => run.owner === id || run.contactId === id).delete();
		await appDB.rooms
			.filter((room) => room.circle?.owner === id)
			.modify((room) => {
				room.circle = undefined;
				room.enabled = false;
				room.revision++;
			});
		for (const room of rooms) {
			if (room.circle)
				room.circle = { ...room.circle, marks: [], preferred: undefined, remaining: 0 };
			const [creatorId, ...memberIds] = participants(room).filter((peer) => peer !== id);
			if (!creatorId) {
				await appDB.rooms.delete(room.id);
				await messagesFor({ kind: "group", id: room.id }).delete();
				await appDB.memories.where("roomId").equals(room.id).delete();
				await appDB.revisions.where("roomId").equals(room.id).delete();
				await appDB.traces.where("roomId").equals(room.id).delete();
				continue;
			}
			room.admins = room.admins?.filter((user) => user !== id && user !== creatorId);
			if (room.aliases) delete room.aliases[id];
			if (room.behaviors) delete room.behaviors[id];
			if (room.lastSpoken) delete room.lastSpoken[id];
			if (room.backgrounds) delete room.backgrounds[id];
			if (room.mentionByAccount) delete room.mentionByAccount[id];
			if (room.mutedByAccount) delete room.mutedByAccount[id];
			if (room.unreadByAccount) delete room.unreadByAccount[id];
			await appDB.rooms.put({
				...room,
				creatorId,
				memberIds,
				revision: room.revision + 1,
				unread:
					room.unreadByAccount?.[creatorId] ??
					(creatorId === (room.creatorId ?? primaryAccount) ? room.unread : 0),
				enabled: room.enabled && memberIds.length > 0,
				turnLease: undefined,
				index: { ...room.index, lease: undefined },
				plan: { ...room.plan, spokenIds: room.plan.spokenIds.filter((peer) => peer !== id) },
			});
		}
		const feeds = ((await appDB.state.get("feedList"))?.value ?? INIT_FEEDS) as IStateFeed[];
		const value = feeds
			.filter((feed) => feed.userId !== id)
			.map((feed) => ({
				...feed,
				likeUserIds: feed.likeUserIds?.filter((peer) => peer !== id),
				comments: feed.comments
					?.filter((comment) => comment.fromUserId !== id)
					.map((comment) =>
						comment.replyUserId === id ? { ...comment, replyUserId: undefined } : comment,
					),
			}));
		await appDB.state.bulkPut([
			{ key: "feedList", value },
			{ key: "allProfiles", value: remaining },
		]);
		const rows = await appDB.state.bulkGet([
			"allProfiles",
			"feedList",
			accountKey("dialogueList"),
			accountKey("wallet"),
		]);
		return { rows, owners: remaining.map((person) => person.id) };
	});
	if (!result) return false;
	stopRoleplayReply(id, false);
	for (const row of result.rows) if (row) publishDurableSnapshot(row.key, row.value);
	try {
		clearSettings(result.owners, id);
	} catch {
		mainStore.set(databaseWriteErrorAtom, true);
	}
	return true;
}
