import "@/wechatComponents/Chat/cards.css";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import { useAppNavigate, useReturnToPrevious } from "@/router/navigation";
import { conversationPath, groupChatPath } from "@/router/paths";
import { sendChatPayment } from "@/services/chatCards";
import { sendGroupCard } from "@/services/groupCards";
import { EConversationType } from "@/stateV2/conversation";
import { getModeValueSnapshot } from "@/stateV2/mode";
import { reachableAtom } from "@/stateV2/profile";
import { walletAmount, walletAtom, walletCents } from "@/stateV2/wallet";
import { PageHeader } from "@/wechatComponents/Page";
import GroupAvatar from "@/wechatComponents/User/GroupAvatar";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { CloseOutlined, MinusOutlined, PlusOutlined } from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { nanoid } from "nanoid";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { readGroupRoom } from "../group/groupState";
import ProfilePage from "../my/profile-edit/ProfilePage";
import ShareContact from "./ShareContact";
import { queueRoleplayReply } from "./roleplay";

export default function SendChatCard({
	group = false,
	profile = false,
}: { group?: boolean; profile?: boolean }) {
	const { id = "", kind } = useParams();
	if (profile || kind === "personalCard")
		return (
			<ShareContact
				key={String(profile) + String(group) + id}
				id={id}
				from={profile ? "profile" : group ? "group" : "direct"}
			/>
		);
	return <SendPayment key={id + kind} id={id} kind={kind} group={group} />;
}
function SendPayment({ id, kind, group }: { id: string; kind?: string; group: boolean }) {
	const room = useLiveQueryResult(
		useCallback(async () => (group ? readGroupRoom(id) : undefined), [id, group]),
	)?.value;
	const [shares, setShares] = useState("1");
	const profiles = useAtomValue(reachableAtom);
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.messageActions" });
	const navigate = useAppNavigate();
	const previous = useReturnToPrevious();
	const [requestId] = useState(() => nanoid());
	const [amount, setAmount] = useState("");
	const [note, setNote] = useState("");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState(false);
	const { t: ui } = useTranslation(undefined, { keyPrefix: "cardUI" });
	const balance = walletCents(useAtomValue(walletAtom).balance);
	const gift = kind === "redPacket";
	const peer = profiles.find((p) => p.id === id);
	const cents = walletCents(amount);
	const valid = cents > 0 && cents <= balance && (!gift || cents <= 20000);
	const back = group ? groupChatPath(id) : conversationPath(id);
	const validShares =
		!group ||
		!gift ||
		(Number.isInteger(+shares) &&
			+shares > 0 &&
			+shares <= cents &&
			+shares <= (room?.memberIds.length ?? 0));
	const send = async () => {
		if (!valid || !validShares || pending) return;
		setPending(true);
		setError(false);
		try {
			const saved = group
				? await sendGroupCard(
						id,
						requestId,
						{ kind: "redPacket", cents, shares: +shares },
						note.trim(),
					)
				: await sendChatPayment(
						id,
						gift ? EConversationType.redPacket : EConversationType.transfer,
						amount,
						note.trim(),
						requestId,
					);
			if (saved) {
				if (!group && getModeValueSnapshot() === "preview") void queueRoleplayReply(id);
				if (previous.canPop) previous.back();
				else navigate(back, { replace: true });
			} else setError(true);
		} catch {
			setError(true);
		} finally {
			setPending(false);
		}
	};
	if ((group ? !room : !peer) || (!gift && (group || kind !== "transfer")))
		return (
			<ProfilePage title={t("details")} back={back}>
				<p className="p-6">{t("unavailable")}</p>
			</ProfilePage>
		);

	const recipient = room?.name ?? (peer?.remark || peer?.nickname);
	const avatar = room ? (
		<GroupAvatar memberIds={room.memberIds} />
	) : (
		<UserAvatar id={id} className="size-12 rounded-xl" />
	);
	const disabled = pending || !valid || !validShares;
	const warning =
		amount && !cents
			? ui("invalid")
			: gift && cents > 20000
				? ui("limit")
				: cents > balance
					? ui("insufficient")
					: cents && !validShares
						? ui("count", { max: room?.memberIds.length })
						: "";
	const split = validShares ? cents / Number(shares) : 0;
	return (
		<>
			<PageHeader title={gift ? ui(group ? "group" : "packet") : t("transfer")} back={back} />
			<form
				className="wx-payment"
				data-gift={gift}
				onSubmit={(e) => {
					e.preventDefault();
					if (!disabled) void send();
				}}
			>
				<div className="wx-payee">
					{avatar}
					<strong className="min-w-0 truncate">
						{gift ? t("sendTo", { name: recipient }) : ui("recipient", { name: recipient })}
					</strong>
				</div>
				<fieldset disabled={pending}>
					<label htmlFor="send-amount">{ui(gift ? "total" : "amount")}</label>
					<div className="wx-amount">
						<span>¥</span>
						<input
							id="send-amount"
							inputMode="decimal"
							autoComplete="off"
							aria-label={t("amount")}
							placeholder="0.00"
							value={amount}
							maxLength={13}
							style={{ fontSize: amount.length > 9 ? 24 : amount.length > 6 ? 32 : undefined }}
							aria-invalid={!!amount && !valid}
							onChange={(e) => {
								setAmount(e.target.value.replace(/[。．,]/g, ".").replace(/^\./, "0."));
								setError(false);
							}}
						/>
					</div>
					<div className="wx-presets">
						{(gift ? ["6.66", "8.88", "52.00", "88.88"] : ["10", "20", "50", "100"]).map(
							(value) => (
								<button
									key={value}
									type="button"
									aria-pressed={cents === walletCents(value)}
									onClick={() => {
										setAmount(value);
										setError(false);
									}}
								>
									¥{Number(value)}
								</button>
							),
						)}
					</div>
					{group && room && (
						<>
							<div className="wx-count">
								<label htmlFor="shares">{t("shares")}</label>
								<button
									type="button"
									disabled={+shares <= 1}
									aria-label={ui("less")}
									onClick={() => setShares(String(+shares - 1))}
								>
									<MinusOutlined />
								</button>
								<input
									id="shares"
									type="number"
									min={1}
									max={room.memberIds.length}
									inputMode="numeric"
									value={shares}
									onChange={(e) => setShares(e.target.value)}
								/>
								<button
									type="button"
									disabled={+shares >= room.memberIds.length}
									aria-label={ui("more")}
									onClick={() => setShares(String(+shares + 1))}
								>
									<PlusOutlined />
								</button>
							</div>
							{validShares && (
								<p className="text-right text-black/55 text-sm">
									{ui("each", {
										amount:
											walletAmount(Math.floor(split)) +
											(Number.isInteger(split) ? "" : ` – ${walletAmount(Math.ceil(split))}`),
									})}
								</p>
							)}
						</>
					)}
					<div className="wx-memo">
						<input
							aria-label={t("note")}
							maxLength={80}
							placeholder={gift ? t("blessing") : ui("memo")}
							value={note}
							onChange={(e) => setNote(e.target.value)}
						/>
						{note && (
							<button type="button" aria-label={ui("clearNote")} onClick={() => setNote("")}>
								<CloseOutlined />
							</button>
						)}
					</div>
				</fieldset>
				<p className="wx-pay-help">
					{gift
						? t(group ? "groupGiftHelp" : "giftLimit")
						: ui("balance", { amount: walletAmount(balance) })}
				</p>
				{(warning || error) && (
					<p role="alert" className="text-center text-red-600 text-sm">
						{warning || t("paymentFailed")}
					</p>
				)}
				{gift && (
					<div className="wx-total" aria-live="polite" key={cents}>
						<small>¥</small>
						{(cents / 100).toFixed(2)}
					</div>
				)}
				<button aria-label={t("send")} className="wx-pay-submit" type="submit" disabled={disabled}>
					{pending ? ui("pending") : gift ? ui("pay") : t("transfer")}
				</button>
				{gift && <p className="wx-wallet">{ui("balance", { amount: walletAmount(balance) })}</p>}
			</form>
		</>
	);
}
