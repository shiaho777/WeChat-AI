import { AppLink as Link, useAppNavigate as useNavigate } from "@/router/navigation";
import { chatCardPath, conversationPath, groupCardPath } from "@/router/paths";
import { sendDirectMessages } from "@/services/chat";
import { plainChatContent } from "@/services/chatStickers";
import { activeAccount } from "@/stateV2/identity";
import { getModeValueSnapshot } from "@/stateV2/mode";
import { allProfilesAtom, reachableAtom } from "@/stateV2/profile";
import {
	type WalletOperation,
	postWalletEntry,
	walletAmount,
	walletAtom,
	walletCents,
} from "@/stateV2/wallet";
import { worldNow } from "@/stateV2/world";
import PhoneSelect from "@/wechatComponents/PhoneSelect";
import { DeleteOutlined } from "@ant-design/icons";
import { DatePicker } from "antd";
import dayjs from "dayjs";
import { useAtomValue } from "jotai";
import { nanoid } from "nanoid";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useLocation } from "react-router-dom";
import { queueRoleplayReply } from "../conversation/roleplay";
import ProfilePage, { ProfileRow } from "../my/profile-edit/ProfilePage";
import { DemoNotice, primaryAction, textAction, useWalletLabels, walletPath } from "./shared";

const moneyOperations = {
	"top-up": { title: "balancePage.topUp", credit: true },
	withdraw: { title: "balancePage.withdraw", credit: false },
	"fund-in": { title: "fundIn", credit: false },
	"fund-out": { title: "fundOut", credit: true },
	pay: { title: "pay", credit: false },
	receive: { title: "receive", credit: true },
} as const satisfies Record<WalletOperation, { title: string; credit: boolean }>;

export function MoneyForm({ operation }: { operation: "pay" | "top-up" | "fund-out" }) {
	const { label, t } = useWalletLabels();
	const wallet = useAtomValue(walletAtom);
	const navigate = useNavigate();
	const location = useLocation();
	const amount = location.state?.amount;
	const [raw, setRaw] = useState(() =>
		typeof amount === "string" && /^\d{0,7}(?:\.\d{0,2})?$/.test(amount) ? amount : "",
	);
	const [error, setError] = useState(false);
	const [entryId] = useState(() => nanoid());
	const [purpose, describe] = useState("");
	const title =
		operation === "pay"
			? t("links.expense")
			: operation === "top-up"
				? t("social.topUp")
				: t("social.restoreFund");
	const back = walletPath;
	const available = walletCents(operation === "fund-out" ? wallet.miniFund : wallet.balance);
	const capped = operation !== "top-up";
	const cents = walletCents(raw);
	const exceeds = capped && cents > available;
	const valid =
		cents > 0 && cents <= 100_000_000 && !exceeds && (operation !== "pay" || !!purpose.trim());
	const write = (value: string) => {
		const normalized = value.replace(",", ".").replace(/^\./, "0.");
		if (/^\d{0,7}(?:\.\d{0,2})?$/.test(normalized)) {
			setRaw(normalized);
			setError(false);
		}
	};
	const submit = async () => {
		if (!valid) return;
		const posted = await postWalletEntry({
			id: entryId,
			kind: operation,
			expense: operation === "pay" ? purpose.trim() : undefined,
			cents,
			timestamp: worldNow(),
		}).catch(() => false);
		if (!posted) {
			setError(true);
			return;
		}
		navigate(operation === "pay" ? `${walletPath}/bills/${entryId}` : back, { replace: true });
	};
	const keyClass = "min-h-11 bg-white text-xl active:bg-[#e8ebeb]";
	return (
		<ProfilePage title={title} back={back} white flat>
			<form
				className="flex min-h-full flex-col"
				onSubmit={(event) => {
					event.preventDefault();
					void submit();
				}}
			>
				<div className="space-y-3 border-[#ebeeee] border-b bg-white px-4 py-4">
					<DemoNotice />
					{operation === "pay" && (
						<input
							type="text"
							className="w-full rounded-lg bg-neutral-100 p-3"
							maxLength={80}
							placeholder={t("links.purpose")}
							aria-label={t("links.purpose")}
							value={purpose}
							onChange={(e) => describe(e.target.value)}
						/>
					)}
				</div>
				<div className="space-y-3 px-4 py-6">
					<label className="block">
						<span className="font-medium text-sm">{label("amount")}</span>
						<span className="mt-3 flex items-center gap-2 border-[#ebeeee] border-b pb-3 font-semibold text-4xl">
							<span aria-hidden="true">¥</span>
							<input
								className="min-w-0 flex-1 bg-transparent outline-none"
								inputMode="decimal"
								autoComplete="off"
								placeholder="0.00"
								value={raw}
								onChange={(event) => write(event.target.value)}
							/>
						</span>
					</label>
					{capped && (
						<div className="flex items-center justify-between gap-2 text-sm">
							<span className="text-black/55">
								{label("availableAmount", { amount: walletAmount(available) })}
							</span>
							{operation === "fund-out" && available > 0 && (
								<button
									type="button"
									className={`bg-transparent ${textAction}`}
									onClick={() => write((Math.min(available, 100_000_000) / 100).toFixed(2))}
								>
									{label("allAmount")}
								</button>
							)}
						</div>
					)}
					{(error || exceeds || cents > 100_000_000) && (
						<p role="alert" className="text-red-700 text-sm">
							{label(exceeds ? "insufficient" : "invalidAmount")}
						</p>
					)}
				</div>
				<div className="mt-auto grid grid-cols-[repeat(3,minmax(0,1fr))_minmax(72px,1.1fr)] grid-rows-4 gap-px border-[#ebeeee] border-t bg-[#ebeeee]">
					{[1, 2, 3].map((number) => (
						<button
							className={keyClass}
							key={number}
							type="button"
							onClick={() => write(raw + number)}
						>
							{number}
						</button>
					))}
					<button
						className={keyClass}
						type="button"
						aria-label={t("base.delete")}
						onClick={() => write(raw.slice(0, -1))}
					>
						<DeleteOutlined aria-hidden="true" />
					</button>
					<button
						type="submit"
						disabled={!valid}
						className={`col-start-4 row-span-3 row-start-2 ${primaryAction}`}
					>
						{label("confirm")}
					</button>
					{[4, 5, 6, 7, 8, 9, 0, "."].map((value) => (
						<button
							className={value === 0 ? `col-span-2 ${keyClass}` : keyClass}
							key={value}
							type="button"
							onClick={() => write(raw + value)}
						>
							{value}
						</button>
					))}
				</div>
			</form>
		</ProfilePage>
	);
}

function ShareExpense({ receipt }: { receipt: string }) {
	const contacts = useAtomValue(reachableAtom).filter((p) => p.id !== activeAccount);
	const [id, pick] = useState("");
	const [words, edit] = useState(receipt);
	const [busy, lock] = useState(false);
	const [error, warn] = useState(false);
	const { t } = useTranslation();
	const go = useNavigate();
	if (!contacts.length) return null;
	return (
		<details className="border-t pt-4 text-left">
			<summary className="cursor-pointer text-center text-wechatLink-3">
				{t("links.shareBill")}
			</summary>
			<form
				className="mt-4 space-y-3"
				onSubmit={async (e) => {
					e.preventDefault();
					if (!id || !words.trim() || busy) return;
					lock(true);
					try {
						const sent = await sendDirectMessages(id, [
							{ content: plainChatContent(words.trim()), emojiPreview: "" },
						]);
						if (!sent) {
							warn(true);
							return;
						}
						if (getModeValueSnapshot() === "preview") queueRoleplayReply(id);
						go(conversationPath(id));
					} catch {
						warn(true);
					} finally {
						lock(false);
					}
				}}
			>
				<select
					aria-label={t("links.select")}
					className="h-11 w-full rounded-md bg-neutral-100 px-2"
					value={id}
					onChange={(e) => pick(e.target.value)}
				>
					<option value="">{t("links.select")}</option>
					{contacts.map((p) => (
						<option key={p.id} value={p.id}>
							{p.remark || p.nickname}
						</option>
					))}
				</select>
				<p className="text-neutral-500 text-sm">{t("links.textOnly")}</p>
				<textarea
					rows={3}
					aria-label={t("links.shareBill")}
					className="w-full rounded-md bg-neutral-100 p-3"
					value={words}
					maxLength={500}
					onChange={(e) => edit(e.target.value)}
				/>
				<button
					className={`${primaryAction} w-full`}
					type="submit"
					disabled={busy || !id || !words.trim()}
				>
					{t("links.sendBill")}
				</button>
				{error && (
					<p className="text-red-700 text-sm" role="alert">
						{t("base.storageWriteError")}
					</p>
				)}
			</form>
		</details>
	);
}
export function WalletHistory({
	section,
	item,
}: { section: "bills" | "balance-history" | "fund-history"; item?: string }) {
	const wallet = useAtomValue(walletAtom);
	const { label, locale } = useWalletLabels();
	const profiles = useAtomValue(allProfilesAtom);
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "wechatPage.exchange" });
	const entryName = (entry: NonNullable<typeof wallet.entries>[number]) => {
		if (entry.expense) return entry.expense;
		const order = entry.orderId && wallet.orders?.find((item) => item.id === entry.orderId);
		if (order) return i18n.t(`wechatPage.services.${order.service}`);
		if (entry.chatPayment?.roomId)
			return `${i18n.t(
				`wechatPage.messageActions.${entry.chatPayment.refund ? "rejected" : "redPacket"}`,
			)} · ${entry.chatPayment.roomName}`;
		if (!entry.giftPeer) return label(moneyOperations[entry.kind].title);
		const peer = profiles.find((person) => person.id === entry.giftPeer);
		if (entry.chatPayment) {
			const title = i18n.t(
				`wechatPage.messageActions.${entry.chatPayment.refund ? "rejected" : entry.chatPayment.kind}`,
			);
			return `${title} · ${peer?.remark || peer?.nickname || t("contact")}`;
		}
		return t(entry.kind === "pay" ? "sentGift" : "gotGift", {
			name: peer?.nickname ?? t("contact"),
		});
	};
	const [query, setQuery] = useState("");
	const [month, setMonth] = useState("");
	const [flow, setFlow] = useState("");
	const root = `${walletPath}/${section}`;
	const view = {
		bills: [walletPath, "transactions"],
		"balance-history": [walletPath, "balancePage.transactions"],
		"fund-history": [walletPath, "fundDetails"],
	} as const;
	const [back, titleKey] = view[section];
	const title = label(titleKey);
	const entries = (wallet.entries ?? []).filter(({ kind }) => {
		if (section === "fund-history") return kind === "fund-in" || kind === "fund-out";
		return true;
	});
	const isCredit = (kind: WalletOperation) =>
		section === "fund-history" ? kind === "fund-in" : moneyOperations[kind].credit;
	const dateLabel = (timestamp: number) =>
		new Date(timestamp).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
	const price = (kind: WalletOperation, cents: number) =>
		`${isCredit(kind) ? "+" : "−"}${walletAmount(cents)}`;
	if (item) {
		const entry = entries.find(({ id }) => id === item);
		if (!entry) return <Navigate to={root} replace />;
		return (
			<ProfilePage title={title} back={root} flat>
				<div className="space-y-3 bg-white px-4 py-6 text-center">
					<DemoNotice />
					<h2 className="text-lg">{entryName(entry)}</h2>
					<p className="font-semibold text-3xl tabular-nums">{price(entry.kind, entry.cents)}</p>
					<p className="text-black/60 text-sm">{dateLabel(entry.timestamp)}</p>
					{entry.chatPayment && (entry.giftPeer || entry.chatPayment.roomId) && (
						<Link
							className="block min-h-11 text-wechatLink-3"
							to={
								entry.chatPayment.roomId
									? groupCardPath(entry.chatPayment.roomId, entry.chatPayment.messageId)
									: chatCardPath(entry.giftPeer!, entry.chatPayment.messageId)
							}
						>
							{i18n.t("wechatPage.messageActions.details")}
						</Link>
					)}
					{entry.orderId && (
						<Link
							className="block min-h-11 text-wechatLink-3"
							to={`/wechat/my/library/store?${new URLSearchParams({ order: entry.orderId })}`}
						>
							{i18n.t("wechatPage.orders.detail")}
						</Link>
					)}
					{entry.expense && (
						<ShareExpense
							key={entry.id}
							receipt={`${entry.expense}　${walletAmount(entry.cents)}`}
						/>
					)}
					{entry.method && <p className="text-black/60 text-sm">{entry.method}</p>}
				</div>
			</ProfilePage>
		);
	}
	const filtered = entries.filter((entry) => {
		if (
			query.trim() &&
			!entryName(entry).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
		)
			return false;
		const { timestamp, kind } = entry;
		const date = new Date(timestamp);
		const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
		return (!month || key === month) && (!flow || isCredit(kind) === (flow === "credit"));
	});
	return (
		<ProfilePage title={title} back={back} flat>
			<div className="space-y-2 pb-4">
				<div className="bg-white px-4 py-3">
					<input
						type="search"
						className="h-10 w-full rounded-md bg-neutral-100 px-3 text-base"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder={i18n.t("links.searchBill")}
					/>
					<div className="mt-3 flex flex-wrap justify-between gap-2 text-neutral-600 text-sm">
						{[true, false].map((credit) => (
							<span key={String(credit)}>
								{label(credit ? "credit" : "debit")}　
								{wallet.privacy
									? "••••"
									: walletAmount(
											filtered.reduce((n, e) => n + (isCredit(e.kind) === credit ? e.cents : 0), 0),
										)}
							</span>
						))}
					</div>
				</div>
				<div className="flex min-h-14 flex-wrap items-center gap-2 bg-white px-4 py-2 text-sm">
					<label className="flex items-center gap-2">
						{label("month")}
						<DatePicker
							aria-label={label("month")}
							className="w-32"
							variant="filled"
							picker="month"
							format="YYYY-MM"
							placeholder={label("allMonths")}
							value={month ? dayjs(`${month}-01`) : null}
							onChange={(date) => setMonth(date?.format("YYYY-MM") ?? "")}
						/>
					</label>
					<PhoneSelect
						aria-label={label("flow")}
						className="w-28"
						value={flow}
						onChange={setFlow}
						options={[
							{ value: "", label: label("allEntries") },
							{ value: "credit", label: label("credit") },
							{ value: "debit", label: label("debit") },
						]}
					/>
				</div>
				<div className="bg-white">
					{filtered.map((entry) => (
						<ProfileRow
							flat
							key={entry.id}
							to={`${root}/${encodeURIComponent(entry.id)}`}
							label={entryName(entry)}
							description={dateLabel(entry.timestamp)}
							value={<span className="tabular-nums">{price(entry.kind, entry.cents)}</span>}
						/>
					))}
				</div>
				{!filtered.length && (
					<p className="py-9 text-center text-black/55 text-sm">{label("emptyEntries")}</p>
				)}
			</div>
		</ProfilePage>
	);
}
