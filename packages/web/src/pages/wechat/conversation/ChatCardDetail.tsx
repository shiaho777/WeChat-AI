import useLiveQueryResult from "@/db/useLiveQueryResult";
import ProfilePage from "@/pages/wechat/my/profile-edit/ProfilePage";
import { useAppNavigate } from "@/router/navigation";
import { conversationPath, friendPath } from "@/router/paths";
import { settleChatPayment } from "@/services/chatCards";
import { saveContact } from "@/services/contacts";
import {
	EConversationType,
	type IConversationTypePersonalCard,
	type IConversationTypeRedPacket,
	type IConversationTypeTransfer,
	readDirectMessage,
} from "@/stateV2/conversation";
import { activeAccount } from "@/stateV2/identity";
import { getModeValueSnapshot } from "@/stateV2/mode";
import { allProfilesAtom, profileAtom } from "@/stateV2/profile";
import { walletAmount } from "@/stateV2/wallet";
import GiftCover from "@/wechatComponents/Chat/GiftCover";
import UserAvatar, { AvatarImage } from "@/wechatComponents/User/UserAvatar";
import { CheckCircleFilled, ClockCircleOutlined, UndoOutlined } from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import SparkMD5 from "spark-md5";
import { queueRoleplayReply } from "./roleplay";

const primary =
	"mx-auto block min-h-11 w-52 max-w-full rounded-md bg-wechatBrand px-4 font-medium text-white disabled:opacity-50";

export function SharedContact({
	card,
}: { card: Pick<IConversationTypePersonalCard, "contactId" | "nickname" | "avatarInfo"> }) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "wechatPage.messageActions" });
	const profiles = useAtomValue(allProfilesAtom);
	const navigate = useAppNavigate();
	const [pending, setPending] = useState(false);
	const [error, setError] = useState(false);
	const snapshotId =
		card.contactId ?? `card-${SparkMD5.hash(JSON.stringify([card.nickname, card.avatarInfo]))}`;
	const matches = profiles.filter(
		(profile) => profile.nickname === card.nickname && profile.avatarInfo === card.avatarInfo,
	);
	const contact =
		profiles.find((profile) => profile.id === snapshotId) ??
		(!card.contactId && matches.length === 1 ? matches[0] : undefined);
	useEffect(() => {
		if (contact) navigate(friendPath(contact.id), { replace: true });
	}, [contact?.id, navigate]);
	const add = async () => {
		setPending(true);
		setError(false);
		try {
			const saved = await saveContact(
				{ id: snapshotId, nickname: card.nickname, avatarInfo: card.avatarInfo },
				true,
			);
			if (!saved) setError(true);
		} catch {
			setError(true);
		} finally {
			setPending(false);
		}
	};
	return (
		<>
			<div className="flex items-center gap-4 bg-white px-6 py-8">
				<AvatarImage size="large" name={card.nickname} src={card.avatarInfo} />
				<div className="min-w-0">
					<h2 className="break-words font-semibold text-xl">{card.nickname}</h2>
					<p className="mt-1 text-black/50 text-sm">{i18n.t("cardUI.shared")}</p>
				</div>
			</div>
			<button
				type="button"
				className="mt-3 min-h-14 w-full bg-white font-medium text-[#576b95] active:bg-wechatPressed"
				disabled={pending || !!contact}
				onClick={() => void add()}
			>
				{t("addContact")}
			</button>
			{error && (
				<p role="alert" className="p-4 text-center text-red-700">
					{t("writeError")}
				</p>
			)}
		</>
	);
}

function Payment({
	card,
	peer,
}: { card: IConversationTypeTransfer | IConversationTypeRedPacket; peer: string }) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "wechatPage.messageActions" });
	const gift = card.type === EConversationType.redPacket;
	const status = gift ? card.redPacketStatus : card.transferStatus;
	const incoming = card.originalSender === "friend";
	const sender = incoming ? peer : activeAccount;
	const receiver = incoming ? activeAccount : peer;
	const from = useAtomValue(profileAtom(sender));
	const to = useAtomValue(profileAtom(receiver));
	const [pending, setPending] = useState(false);
	const [error, setError] = useState(false);
	const settledAt = useLiveQueryResult(
		useCallback(async () => {
			if (status !== "accepted" && status !== "rejected") return;
			const receipt = await readDirectMessage(peer, `${status}:${card.id}`);
			return receipt?.sendTimestamp;
		}, [peer, status, card.id]),
	)?.value;
	const ready = incoming && status === "awaiting" && card.role === "friend";
	const settle = async (answer: "accepted" | "rejected") => {
		setPending(true);
		setError(false);
		try {
			if (!(await settleChatPayment(peer, card.id, answer))) setError(true);
			else if (getModeValueSnapshot() === "preview") void queueRoleplayReply(peer);
		} catch {
			setError(true);
		} finally {
			setPending(false);
		}
	};
	if (gift && ready)
		return (
			<GiftCover
				sender={sender}
				name={from?.remark || from?.nickname}
				note={card.note}
				busy={pending}
				error={error}
				open={() => void settle("accepted")}
			/>
		);
	const statusLabel =
		status === "accepted"
			? gift
				? "giftReceived"
				: "accepted"
			: status === "awaiting"
				? gift
					? "giftPending"
					: "pending"
				: status;
	return (
		<div
			key={status}
			className="wx-receipt flex min-h-full flex-col items-center bg-white px-6 pt-10 pb-6 text-center"
			data-gift={gift}
		>
			{gift ? (
				<>
					<UserAvatar id={sender} className="size-16 rounded-2xl ring-4 ring-white" />
					<p className="mt-3 max-w-full break-words text-lg">{from?.remark || from?.nickname}</p>
					<p className="mt-1 max-w-full break-words text-black/55">{card.note || t("blessing")}</p>
				</>
			) : (
				<span
					className={
						status === "accepted" ? "text-5xl text-wechatBrand" : "text-5xl text-[#eaa345]"
					}
				>
					{status === "accepted" ? (
						<CheckCircleFilled />
					) : status === "rejected" ? (
						<UndoOutlined />
					) : (
						<ClockCircleOutlined />
					)}
				</span>
			)}
			<h2 className="mt-4 text-lg">{t(statusLabel)}</h2>
			<div className="wx-figure mt-4 font-medium tabular-nums">
				<span className="mr-1 text-2xl">¥</span>
				{walletAmount(card.amount).slice(1)}
			</div>
			<dl className="mt-9 w-full space-y-3 border-black/10 border-t pt-5 text-sm">
				{[
					[t("from"), from?.remark || from?.nickname],
					[t("to"), to?.remark || to?.nickname],
					[t("note"), gift ? "" : card.note],
					[
						t("sentAt"),
						card.sendTimestamp && new Date(card.sendTimestamp).toLocaleString(i18n.language),
					],
					[
						i18n.t(
							gift
								? "cardUI.claimedTime"
								: status === "rejected"
									? "cardUI.returnTime"
									: "cardUI.paidTime",
						),
						settledAt && new Date(settledAt).toLocaleString(i18n.language),
					],
				].map(([label, value]) =>
					value ? (
						<div key={label} className="flex justify-between gap-3">
							<dt className="shrink-0 text-neutral-500">{label}</dt>
							<dd className="break-words text-right">{value}</dd>
						</div>
					) : null,
				)}
			</dl>
			{ready && (
				<div className="mt-10 w-full">
					<button
						type="button"
						className={primary}
						disabled={pending}
						onClick={() => void settle("accepted")}
					>
						{t("accept")}
					</button>
					<button
						type="button"
						className="mt-3 min-h-11 px-5 text-[#576b95]"
						disabled={pending}
						onClick={() => void settle("rejected")}
					>
						{t("return")}
					</button>
				</div>
			)}
			{error && (
				<p role="alert" className="mt-4 text-red-700">
					{t("writeError")}
				</p>
			)}
			<p className="mt-auto pt-10 text-neutral-500 text-xs">
				{t(card.walletPayment ? "walletEntry" : "exampleEntry")}
			</p>
		</div>
	);
}

export default function ChatCardDetail() {
	const { id = "", messageId = "" } = useParams();
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.messageActions" });
	const read = useCallback(async () => {
		const card = await readDirectMessage(id, messageId);
		if (card?.type === EConversationType.transfer && /^(accepted|rejected):/.test(card.id)) {
			const original = await readDirectMessage(id, card.id.slice(card.id.indexOf(":") + 1));
			if (original?.type === card.type) return original;
		}
		return card;
	}, [id, messageId]);
	const result = useLiveQueryResult(read);
	const card = result?.value;
	const payment =
		card?.type === EConversationType.transfer || card?.type === EConversationType.redPacket;
	const title = payment
		? card.type === EConversationType.redPacket
			? "redPacket"
			: "transfer"
		: card?.type === EConversationType.personalCard
			? "contactCard"
			: "details";
	return (
		<ProfilePage title={t(title)} back={conversationPath(id)} flat white={payment}>
			{payment ? (
				<Payment key={card.id} card={card} peer={id} />
			) : card?.type === EConversationType.personalCard ? (
				<SharedContact card={card} />
			) : (
				<p role="status" className="p-8 text-center text-neutral-500">
					{t(result ? "unavailable" : "loading")}
				</p>
			)}
		</ProfilePage>
	);
}
