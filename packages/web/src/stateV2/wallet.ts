import { appDB } from "@/db/appDatabase";
import type { ServiceOrder } from "@/services/serviceOrders";
import { accountKey } from "@/stateV2/identity";
import atomWithDatabase, { flushDatabaseWrites, publishDurableSnapshot } from "./databaseAtom";
import { mainStore } from "./store";

export type TStateWallet = {
	/** 零钱余额 */
	balance: string;
	/** 零钱通 */
	miniFund: string;
	/** 零钱通收益率，单位 % */
	miniFundYield: string;
	entries?: WalletEntry[];
	orders?: ServiceOrder[];
	bankCards?: DemoBankCard[];
	familyCards?: FamilyCard[];
	hidden?: string[];
	privacy?: boolean;
	demoServices?: Record<string, boolean>;
	identity?: {
		occupation?: string;
		region?: string;
		address?: string;
		point?: { latitude: number; longitude: number };
	};
};

export const initialWallet: TStateWallet = {
	balance: "520.00",
	miniFund: "0.00",
	miniFundYield: "2.75",
};

export const walletAtom = atomWithDatabase(accountKey("wallet"), initialWallet);

export const getWalletVauleSnapshot = () => mainStore.get(walletAtom);

export type WalletOperation = "top-up" | "withdraw" | "fund-in" | "fund-out" | "pay" | "receive";

export type WalletEntry = {
	id: string;
	kind: WalletOperation;
	cents: number;
	timestamp: number;
	method?: string;
	agent?: boolean;
	expense?: string;
	giftPeer?: string;
	chatPayment?: {
		messageId: string;
		kind: "transfer" | "redPacket";
		refund?: boolean;
		roomId?: string;
		roomName?: string;
	};
	orderId?: string;
};

export type DemoBankCard = { id: string; bank: string; suffix: string };
export type FamilyCard = { contactId: string; limit: number };

export function walletCents(value: string) {
	const match = /^(\d{1,10})(?:\.(\d{0,2}))?$/.exec(value.trim());
	return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : 0;
}

export function walletAmount(value: number | string) {
	const cents = typeof value === "string" ? walletCents(value) : value;
	return `¥${(cents / 100).toFixed(2)}`;
}

export function applyWalletEntry(wallet: TStateWallet, entry: WalletEntry) {
	const { kind, cents } = entry;
	if (!Number.isSafeInteger(cents) || cents <= 0 || cents > 100_000_000) return wallet;
	if (wallet.entries?.some(({ id }) => id === entry.id)) return wallet;
	const balance = walletCents(wallet.balance);
	const fund = walletCents(wallet.miniFund);
	const credit = kind === "top-up" || kind === "receive" || kind === "fund-out";
	const nextBalance = balance + (credit ? cents : -cents);
	const nextFund = fund + (kind === "fund-in" ? cents : kind === "fund-out" ? -cents : 0);
	if (
		nextBalance < 0 ||
		nextFund < 0 ||
		nextBalance > 999_999_999_999 ||
		nextFund > 999_999_999_999
	)
		return wallet;
	return {
		...wallet,
		balance: (nextBalance / 100).toFixed(2),
		miniFund: (nextFund / 100).toFixed(2),
		entries: [entry, ...(wallet.entries ?? [])],
	};
}

export async function writeWalletEntry(owner: string, entry: WalletEntry) {
	const key = accountKey("wallet", owner);
	const current =
		((await appDB.state.get(key))?.value as TStateWallet | undefined) ?? initialWallet;
	if (current.entries?.some((item) => item.id === entry.id)) return;
	const value = applyWalletEntry(current, entry);
	if (value === current) return;
	await appDB.state.put({ key, value });
	return { key, value };
}

export async function postWalletEntry(entry: WalletEntry) {
	await flushDatabaseWrites();
	const next = await appDB.transaction("rw", appDB.state, async () => {
		const stored = await appDB.state.get(accountKey("wallet"));
		const current = (stored?.value as TStateWallet | undefined) ?? initialWallet;
		if (current.entries?.some(({ id }) => id === entry.id)) return current;
		const updated = applyWalletEntry(current, entry);
		if (updated === current) return;
		await appDB.state.put({ key: accountKey("wallet"), value: updated });
		return updated;
	});
	if (next) publishDurableSnapshot(accountKey("wallet"), next);
	return !!next;
}
