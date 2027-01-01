import { AppLink, useAppSearchParams } from "@/router/navigation";
import { type ServiceId, finishServiceOrder } from "@/services/serviceOrders";
import { walletAmount, walletAtom } from "@/stateV2/wallet";
import { Popconfirm } from "antd";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { saveNotebookItem } from "../index/notebookStore";
import ProfilePage, { ProfileRow } from "../my/profile-edit/ProfilePage";

const library = "/wechat/my/library/store";
export const orderPath = (id: string) => `${library}?${new URLSearchParams({ order: id })}`;
const actionClass =
	"min-h-10 rounded bg-wechatBrand px-4 text-white disabled:bg-neutral-200 disabled:text-neutral-500";

export default function ServiceOrders() {
	const wallet = useAtomValue(walletAtom);
	const { t } = useTranslation();
	const label = (key: string) => t(`wechatPage.orders.${key}`);
	const serviceName = (id: ServiceId) => t(`wechatPage.services.${id}`);
	const [params] = useAppSearchParams();
	const [error, setError] = useState(false);
	const [saved, setSaved] = useState("");
	const [busy, setBusy] = useState(false);
	const orders = wallet.orders ?? [];
	const order = orders.find((o) => o.id === params.get("order"));
	const perform = async (fn: () => Promise<boolean>) => {
		if (busy) return;
		setBusy(true);
		setError(false);
		try {
			if (!(await fn())) setError(true);
		} catch {
			setError(true);
		} finally {
			setBusy(false);
		}
	};
	const errorText = error && (
		<p role="alert" className="p-3 text-red-700">
			{label("saveError")}
		</p>
	);
	const title = t("social.archive");
	if (params.has("order"))
		return (
			<ProfilePage flat title={label("detail")} back={library}>
				{order ? (
					<div className="mt-2 space-y-3 bg-white p-4">
						<h2 className="font-medium text-lg">{serviceName(order.service)}</h2>
						<p className="break-words">{order.text}</p>
						<p>
							{label(order.status)} · {walletAmount(order.cents)}
						</p>
						{order.date && (
							<p>
								{label("date")}　{order.date}
							</p>
						)}
						{order.invoice && (
							<p>
								{label("titleName")}　{order.invoice}
							</p>
						)}
						<div className="flex flex-wrap gap-3">
							{order.status === "placed" && (
								<>
									<button
										type="button"
										className={actionClass}
										disabled={busy}
										onClick={() => void perform(() => finishServiceOrder(order.id, "completed"))}
									>
										{label("complete")}
									</button>
									<Popconfirm
										title={label("cancelConfirm")}
										onConfirm={() => perform(() => finishServiceOrder(order.id, "cancelled"))}
										okText={label("cancelOrder")}
										cancelText={t("wechatPage.character.cancel")}
									>
										<button type="button" disabled={busy} className="min-h-10 px-2 text-red-700">
											{label("cancelOrder")}
										</button>
									</Popconfirm>
								</>
							)}
							<button
								type="button"
								className="min-h-10 px-1 text-wechatLink-3"
								disabled={busy || saved === order.id + order.status}
								onClick={() =>
									void perform(async () => {
										const receipt = [
											serviceName(order.service),
											order.text,
											label(order.status),
											walletAmount(order.cents),
											order.date,
											order.invoice,
										]
											.filter(Boolean)
											.join("\n");
										const ok = await saveNotebookItem(
											receipt,
											undefined,
											undefined,
											`receipt-${order.id}-${order.status}`,
										);
										if (ok) setSaved(order.id + order.status);
										return ok;
									})
								}
							>
								{label("saveReceipt")}
							</button>
						</div>
						{saved === order.id + order.status && (
							<AppLink to="/wechat/file-transfer" className="block py-2 text-wechatLink-3">
								{t("wechatPage.inbox.notebook")}
							</AppLink>
						)}
						{order.cents > 0 && (
							<AppLink
								to={`/wechat/wallet/bills/${encodeURIComponent(order.id)}`}
								className="block py-2 text-wechatLink-3"
							>
								{label("bill")}
							</AppLink>
						)}
						{order.status === "cancelled" && order.cents > 0 && (
							<AppLink
								to={`/wechat/wallet/bills/${encodeURIComponent(`${order.id}-refund`)}`}
								className="block py-2 text-wechatLink-3"
							>
								{label("refund")}
							</AppLink>
						)}
					</div>
				) : (
					<p role="status" className="p-4">
						{label("missing")}
					</p>
				)}
				{errorText}
			</ProfilePage>
		);
	const filter = params.get("service");
	const visible = orders.filter((o) => !filter || o.service === filter);
	return (
		<ProfilePage flat title={title} back="/wechat/wallet">
			<div className="mt-2 bg-white">
				{visible.map((o) => (
					<ProfileRow
						key={o.id}
						to={orderPath(o.id)}
						label={serviceName(o.service)}
						description={o.text}
						value={label(o.status)}
					/>
				))}
				{!visible.length && <p className="p-5 text-neutral-600 text-sm">{t("social.noOrders")}</p>}
			</div>
		</ProfilePage>
	);
}
