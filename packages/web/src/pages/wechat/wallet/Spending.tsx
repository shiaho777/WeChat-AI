import { defaultLimit } from "@/services/roleActions";
import { activeAccount, primaryAccount } from "@/stateV2/identity";
import { type IStateProfile, updateProfiles } from "@/stateV2/profile";
import { walletAmount, walletCents } from "@/stateV2/wallet";
import { useState } from "react";
import { useTranslation } from "react-i18next";

export default function Spending({ profile }: { profile: IStateProfile }) {
	const limit = profile.spendingLimit ?? defaultLimit;
	const [value, write] = useState((limit / 100).toFixed(2));
	const [busy, lock] = useState(false);
	const [error, warn] = useState(false);
	const { t } = useTranslation();
	if (
		!profile.roleplay?.enabled ||
		profile.id === activeAccount ||
		profile.id === primaryAccount ||
		(profile.roleplay.sceneIdentity && profile.roleplay.sceneIdentity.owner !== activeAccount)
	)
		return null;
	const amount = walletCents(value);
	return (
		<details className="border-black/5 border-t bg-white text-[15px]">
			<summary className="cursor-pointer py-4">
				{t("links.budget")}　<span className="text-neutral-500">{walletAmount(limit)}</span>
			</summary>
			<form
				className="pb-4"
				onSubmit={async (e) => {
					e.preventDefault();
					if (busy || amount > 100000000 || !/^\d+(?:\.\d{1,2})?$/.test(value)) return;
					lock(true);
					warn(false);
					try {
						await updateProfiles((current) => ({
							profiles: current.map((p) =>
								p.id === profile.id ? { ...p, spendingLimit: amount } : p,
							),
							result: true,
						}));
					} catch {
						warn(true);
					} finally {
						lock(false);
					}
				}}
			>
				<p className="mb-3 text-neutral-500 text-sm">{t("links.budgetHint")}</p>
				<div className="flex items-center gap-3">
					¥
					<input
						aria-label={t("links.budget")}
						className="h-10 min-w-0 flex-1 rounded-md bg-neutral-100 px-3"
						maxLength={10}
						inputMode="decimal"
						value={value}
						onChange={(e) => write(e.target.value)}
					/>
					<button
						type="submit"
						className="min-h-10 rounded-md bg-wechatBrand px-4 text-white disabled:opacity-40"
						disabled={
							busy || amount === limit || amount > 100000000 || !/^\d+(?:\.\d{1,2})?$/.test(value)
						}
					>
						{t("base.save")}
					</button>
				</div>
				{error && <p role="alert">{t("base.storageWriteError")}</p>}
			</form>
		</details>
	);
}
