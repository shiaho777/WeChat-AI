import { AppLink } from "@/router/navigation";
import { conversationPath } from "@/router/paths";
import { matchesContact, normalizeSearch } from "@/services/search";
import { activeAccount } from "@/stateV2/identity";
import { invoiceTitlesAtom } from "@/stateV2/myLibrary";
import { reachableAtom } from "@/stateV2/profile";
import { walletAmount, walletAtom, walletCents } from "@/stateV2/wallet";
import SearchField from "@/wechatComponents/Page/SearchField";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import {
	EyeInvisibleOutlined,
	EyeOutlined,
	FormOutlined,
	QrcodeOutlined,
	RedEnvelopeOutlined,
	SwapOutlined,
} from "@ant-design/icons";
import { useAtom, useAtomValue } from "jotai";
import { useState } from "react";
import { Navigate, useParams, useSearchParams } from "react-router-dom";
import ProfilePage, { ProfileRow, profilePath } from "../my/profile-edit/ProfilePage";
import { MoneyForm, WalletHistory } from "./Balance";
import { WalletHeaderLink, useWalletLabels, walletPath } from "./shared";

function Recipient({ kind }: { kind: "redPacket" | "transfer" }) {
	const { t } = useWalletLabels();
	const [query, set] = useState("");
	const contacts = useAtomValue(reachableAtom).filter(
		(p) => p.id !== activeAccount && matchesContact(p, normalizeSearch(query), { tags: true }),
	);
	return (
		<ProfilePage back={walletPath} title={t(`wechatPage.messageActions.${kind}`)} flat>
			<div className="p-3">
				<SearchField value={query} onChange={set} label={t("wechatPage.character.search")} />
			</div>
			<div className="bg-white">
				{contacts.map((p) => (
					<AppLink
						key={p.id}
						className="flex min-h-16 items-center gap-3 border-black/5 border-b px-4 active:bg-wechatPressed"
						to={`${conversationPath(p.id)}/send/${kind}`}
					>
						<UserAvatar id={p.id} className="size-10 rounded-md" />
						<span className="truncate">{p.remark || p.nickname}</span>
					</AppLink>
				))}
				{!contacts.length && (
					<ProfileRow to="/wechat/add-friend" label={t("wechatPage.inbox.addFriend")} />
				)}
			</div>
		</ProfilePage>
	);
}

export default function Wallet() {
	const { section, item } = useParams();
	const [params] = useSearchParams();
	const { label, t } = useWalletLabels();
	const invoices = useAtomValue(invoiceTitlesAtom);
	const [wallet, update] = useAtom(walletAtom);
	if (section === "pay" || section === "top-up" || section === "fund-out")
		return <MoneyForm key={section} operation={section} />;
	if (section === "bills" || section === "balance-history" || section === "fund-history")
		return <WalletHistory key={section} section={section} item={item} />;
	if (section === "redPacket" || section === "transfer")
		return <Recipient key={section} kind={section} />;
	if (section && section !== "payments" && section !== "balance")
		return <Navigate replace to={walletPath} />;
	return (
		<ProfilePage
			title={label("title")}
			flat
			back={params.get("from") === "inbox" ? "/wechat" : "/wechat/my"}
			action={
				<WalletHeaderLink to={`${walletPath}/bills`}>{label("transactions")}</WalletHeaderLink>
			}
		>
			<div className="space-y-3">
				<div className="bg-white px-4 pt-3 pb-5">
					<div className="rounded-xl bg-[#17866d] px-5 py-5 text-white">
						<div className="flex items-center justify-between">
							<span>{label("balancePage.my")}</span>
							<button
								type="button"
								aria-label={label("hideAmount")}
								aria-pressed={!!wallet.privacy}
								className="grid size-10 place-items-center text-xl"
								onClick={() => update((w) => ({ ...w, privacy: !w.privacy }))}
							>
								{wallet.privacy ? <EyeInvisibleOutlined /> : <EyeOutlined />}
							</button>
						</div>
						<div className="mb-5 font-semibold text-3xl tabular-nums">
							{wallet.privacy ? "••••" : walletAmount(wallet.balance)}
						</div>
						<div className="flex items-center justify-between border-white/20 border-t pt-3 text-sm">
							<span className="text-white/85">{label("demo")}</span>
							<AppLink className="rounded-md bg-white/15 px-4 py-2" to={`${walletPath}/top-up`}>
								{t("social.topUp")}
							</AppLink>
						</div>
					</div>
				</div>
				<div className="bg-white">
					<ProfileRow
						flat
						label={t("wechatPage.messageActions.redPacket")}
						icon={<RedEnvelopeOutlined className="text-[#e3654d]" />}
						to={`${walletPath}/redPacket`}
					/>
					<ProfileRow
						flat
						label={t("wechatPage.messageActions.transfer")}
						icon={<SwapOutlined className="text-[#eb991e]" />}
						to={`${walletPath}/transfer`}
					/>
					<ProfileRow
						flat
						label={t("links.expense")}
						icon={<FormOutlined className="text-wechatLink-3" />}
						to={`${walletPath}/pay`}
					/>
					<ProfileRow
						flat
						label={t("wechatPage.my.profile.receiveDemoGifts")}
						icon={<QrcodeOutlined className="text-wechatBrand" />}
						to={`${profilePath}/qr/gifts`}
					/>
				</div>
				{!!invoices.length && (
					<ProfileRow
						label={t("wechatPage.my.profile.invoiceTitles")}
						to="/wechat/my/library/invoices"
					/>
				)}
				{!!wallet.orders?.length && (
					<ProfileRow label={t("social.archive")} to="/wechat/my/library/store" />
				)}
				{walletCents(wallet.miniFund) > 0 && (
					<ProfileRow label={t("social.restoreFund")} to={`${walletPath}/fund-out`} />
				)}
			</div>
		</ProfilePage>
	);
}
