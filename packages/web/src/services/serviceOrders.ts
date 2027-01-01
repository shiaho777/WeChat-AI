import { appDB } from "@/db/appDatabase";
import { flushDatabaseWrites, publishDurableSnapshot } from "@/stateV2/databaseAtom";
import { accountKey } from "@/stateV2/identity";
import { type TStateWallet, applyWalletEntry, initialWallet } from "@/stateV2/wallet";
import { worldNow } from "@/stateV2/world";

export type ServiceId =
	| "cardRepay"
	| "mobile"
	| "utilities"
	| "qqCoin"
	| "charity"
	| "insurance"
	| "public"
	| "health"
	| "mobility"
	| "r&f"
	| "didi"
	| "hotels"
	| "eventTickets"
	| "brandMall"
	| "jd"
	| "meituan"
	| "meituan2"
	| "pdd"
	| "wph";
export type ServiceOrder = {
	id: string;
	service: ServiceId;
	text: string;
	date?: string;
	cents: number;
	at: number;
	status: "placed" | "completed" | "cancelled";
	changedAt?: number;
	invoice?: string;
};
function changeOrders(change: (wallet: TStateWallet) => TStateWallet | undefined) {
	const key = accountKey("wallet");
	return flushDatabaseWrites().then(async () => {
		const result = await appDB.transaction("rw", appDB.state, async () => {
			const row = await appDB.state.get(key);
			const wallet = (row?.value as TStateWallet | undefined) ?? initialWallet;
			const next = change(wallet);
			if (next && next !== wallet) await appDB.state.put({ key, value: next });
			return next;
		});
		if (result) publishDurableSnapshot(key, result);
		return !!result;
	});
}
export function finishServiceOrder(id: string, status: "completed" | "cancelled") {
	return changeOrders((wallet) => {
		const order = wallet.orders?.find((entry) => entry.id === id);
		if (!order) return;
		if (order.status !== "placed") return order.status === status ? wallet : undefined;
		const at = worldNow();
		const refund = status === "cancelled" && order.cents > 0;
		const next = refund
			? applyWalletEntry(wallet, {
					id: `${id}-refund`,
					kind: "receive",
					cents: order.cents,
					timestamp: at,
					orderId: id,
				})
			: wallet;
		if (refund && next === wallet) return;
		return {
			...next,
			orders: wallet.orders!.map((item) =>
				item.id === id ? { ...item, status, changedAt: at } : item,
			),
		};
	});
}
