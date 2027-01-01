import { flushDatabaseWrites } from "@/stateV2/databaseAtom";
import { invoiceTitlesAtom } from "@/stateV2/myLibrary";
import { Popconfirm } from "antd";
import { useAtom } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate } from "react-router-dom";
import ProfilePage from "./profile-edit/ProfilePage";

export default function InvoiceTitles() {
	const { t } = useTranslation();
	const [items, setItems] = useAtom(invoiceTitlesAtom);
	const [error, setError] = useState(false);
	if (!items.length && !error) return <Navigate to="/wechat/wallet" replace />;
	return (
		<ProfilePage flat title={t("wechatPage.my.profile.invoiceTitles")} back="/wechat/wallet">
			{items.map((item) => (
				<div
					key={item.id}
					className="flex items-center gap-2 border-black/5 border-b bg-white px-4 py-3"
				>
					<div className="min-w-0 flex-1 break-words">
						{item.name}
						<p className="text-neutral-500 text-sm">
							{item.taxId || t("wechatPage.orders.person")}
						</p>
					</div>
					<Popconfirm
						title={t("wechatPage.orders.deleteTitle")}
						okText={t("base.delete")}
						cancelText={t("wechatPage.character.cancel")}
						onConfirm={async () => {
							setError(false);
							try {
								setItems((list) => list.filter((entry) => entry.id !== item.id));
								await flushDatabaseWrites();
							} catch {
								setError(true);
							}
						}}
					>
						<button type="button" className="min-h-11 text-red-700">
							{t("base.delete")}
						</button>
					</Popconfirm>
				</div>
			))}
			{error && (
				<p className="p-3 text-red-700" role="alert">
					{t("base.storageWriteError")}
				</p>
			)}
		</ProfilePage>
	);
}
