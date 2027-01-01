import { appDB } from "@/db/appDatabase";
import { assetReference, notebookMessageRow, storeAttachment } from "@/db/messageRepository";
import { notebookTextLimit } from "@/pages/wechat/index/notebookStore";
import { flushDatabaseWrites, publishDurableSnapshot } from "@/stateV2/databaseAtom";
import { accountKey, accountNotebook, activeAccount } from "@/stateV2/identity";
import { recordNotebookArrival } from "@/stateV2/notebookUnread";
import { type IStateProfile, initialProfiles } from "@/stateV2/profile";
import { canTalk } from "@/stateV2/profile/access";
import { type TStateWallet, applyWalletEntry, initialWallet } from "@/stateV2/wallet";
import { worldNow } from "@/stateV2/world";
import { chatFileLimit } from "./chatAttachments";

export type ReceiveCode = { kind: "files" | "gifts"; token: string; owner?: string };

type CodeTokens = Partial<Record<ReceiveCode["kind"], string>>;
const codesKey = (owner: string) => accountKey("receiveCodes", owner);

export async function readReceiveCode(kind: ReceiveCode["kind"]) {
	const row = await appDB.state.get(codesKey(activeAccount));
	const token = (row?.value as CodeTokens | undefined)?.[kind];
	return token ? { kind, token, owner: activeAccount } : undefined;
}

export function issueReceiveCode(kind: ReceiveCode["kind"], renew = false) {
	return appDB.transaction("rw", appDB.state, async () => {
		const key = codesKey(activeAccount);
		const tokens = (await appDB.state.get(key))?.value as CodeTokens | undefined;
		const token = (!renew && tokens?.[kind]) || crypto.randomUUID();
		if (token !== tokens?.[kind])
			await appDB.state.put({ key, value: { ...tokens, [kind]: token } });
		return { kind, token, owner: activeAccount };
	});
}

export async function receiveDestination({ owner, kind, token }: ReceiveCode) {
	if (!owner) return;
	const stored = await appDB.state.get(codesKey(owner));
	if ((stored?.value as CodeTokens | undefined)?.[kind] !== token) return;
	const profiles = (await appDB.state.get("allProfiles"))?.value as IStateProfile[] | undefined;
	if (!canTalk(profiles ?? initialProfiles, owner)) return;
	return (profiles ?? initialProfiles).find((profile) => profile.id === owner);
}

type Delivery = { kind: "files"; file: File; text: string } | { kind: "gifts"; cents: number };
export async function deliverToCode(code: ReceiveCode, payload: Delivery, requestId: string) {
	if (!requestId || payload.kind !== code.kind || code.owner === activeAccount)
		return "invalid" as const;
	if (
		payload.kind === "files" &&
		(payload.file.size > chatFileLimit || payload.text.length > notebookTextLimit)
	)
		return "invalid" as const;
	if (
		payload.kind === "gifts" &&
		(!Number.isSafeInteger(payload.cents) || payload.cents <= 0 || payload.cents > 20000)
	)
		return "invalid" as const;
	const ref = payload.kind === "files" ? await assetReference(payload.file) : undefined;
	const id = `face-${activeAccount}-${requestId}`;
	await flushDatabaseWrites();
	const result = await appDB.transaction(
		"rw",
		[appDB.state, appDB.messages, appDB.assets],
		async () => {
			const recipient = await receiveDestination(code);
			if (!recipient) return { status: "expired" as const };
			const at = worldNow();
			const owners = [activeAccount, recipient.id];
			if (payload.kind === "files" && ref) {
				const rows = owners.map((owner) =>
					notebookMessageRow(
						{
							id,
							at,
							text: payload.text,
							senderId: activeAccount,
							recipientId: recipient.id,
							attachment: ref,
						},
						{ kind: "notebook", id: accountNotebook(owner) },
					),
				);
				const existing = (await appDB.messages.bulkGet(rows.map((row) => row.key))).find(Boolean);
				if (existing) {
					const matches =
						existing.kind === "notebook" &&
						existing.senderId === activeAccount &&
						existing.recipientId === recipient.id &&
						existing.attachment?.id === ref.id &&
						existing.attachment.name === ref.name &&
						existing.text === payload.text;
					return { status: matches ? ("sent" as const) : ("invalid" as const) };
				}
				await storeAttachment(ref, payload.file);
				await appDB.messages.bulkAdd(rows);
				await recordNotebookArrival(recipient.id, id, at);
				return { status: "sent" as const };
			}
			if (payload.kind !== "gifts") return { status: "invalid" as const };
			const keys = owners.map((owner) => accountKey("wallet", owner));
			const wallets = (await appDB.state.bulkGet(keys)).map(
				(row) => (row?.value as TStateWallet | undefined) ?? initialWallet,
			);
			const existing = wallets[0].entries?.find((entry) => entry.id === id);
			if (existing)
				return {
					status:
						existing.giftPeer === recipient.id && existing.cents === payload.cents
							? ("sent" as const)
							: ("invalid" as const),
				};
			const updated = wallets.map((wallet, index) =>
				applyWalletEntry(wallet, {
					id,
					kind: index === 0 ? "pay" : "receive",
					cents: payload.cents,
					timestamp: at,
					giftPeer: owners[1 - index],
				}),
			);
			if (updated.some((wallet, i) => wallet === wallets[i]))
				return { status: "balanceError" as const };
			const changes = keys.map((key, i) => ({ key, value: updated[i] }));
			await appDB.state.bulkPut(changes);
			return { status: "sent" as const, changes };
		},
	);
	for (const row of result.changes ?? []) publishDurableSnapshot(row.key, row.value);
	return result.status;
}
