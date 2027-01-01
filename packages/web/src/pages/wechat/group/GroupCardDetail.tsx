import useLiveQueryResult from "@/db/useLiveQueryResult";
import { groupChatPath } from "@/router/paths";
import { claimGroupGift, readGroupCard } from "@/services/groupCards";
import { activeAccount } from "@/stateV2/identity";
import { allProfilesAtom } from "@/stateV2/profile";
import { walletAmount } from "@/stateV2/wallet";
import { worldNow } from "@/stateV2/world";
import GiftCover from "@/wechatComponents/Chat/GiftCover";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { useAtomValue } from "jotai";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { SharedContact } from "../conversation/ChatCardDetail";
import ProfilePage from "../my/profile-edit/ProfilePage";

export default function GroupCardDetail() {
	const { id = "", seq = "" } = useParams();
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "wechatPage.messageActions" });
	const profiles = useAtomValue(allProfilesAtom);
	const result = useLiveQueryResult(useCallback(() => readGroupCard(id, Number(seq)), [id, seq]));
	const row = result?.value;
	const card = row?.card;
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState(false);
	const name = (id: string) => profiles.find((profile) => profile.id === id)?.nickname ?? id;
	if (!row || !card || card.kind === "personalCard")
		return (
			<ProfilePage title={t(card ? "contactCard" : "details")} back={groupChatPath(id)} flat>
				{card?.kind === "personalCard" ? (
					<SharedContact card={card} />
				) : (
					<p className="p-6 text-center text-neutral-500">
						{t(result ? "unavailable" : "loading")}
					</p>
				)}
			</ProfilePage>
		);
	const mine = card.claims.find((claim) => claim.user === activeAccount);
	const open =
		!mine &&
		!card.refunded &&
		card.shares > card.claims.length &&
		row.actorId !== activeAccount &&
		worldNow() < row.at + 86_400_000;
	const claim = async () => {
		setBusy(true);
		try {
			setError(!(await claimGroupGift(id, Number(seq))));
		} catch {
			setError(true);
		} finally {
			setBusy(false);
		}
	};
	return (
		<ProfilePage title={t("redPacket")} back={groupChatPath(id)} flat>
			{open ? (
				<GiftCover
					sender={row.actorId}
					name={row.actorName}
					note={row.text}
					busy={busy}
					error={error}
					open={claim}
				/>
			) : (
				<>
					<header
						className="wx-receipt flex flex-col items-center bg-white px-6 pb-6 text-center"
						data-gift="true"
					>
						<UserAvatar id={row.actorId} className="size-16 rounded-2xl ring-4 ring-white" />
						<p className="mt-3 max-w-full break-words">{t("fromGift", { name: row.actorName })}</p>
						<h2 className="mt-1 max-w-full break-words text-black/55">
							{row.text || t("blessing")}
						</h2>
						{mine && <strong className="wx-figure mt-4">{walletAmount(mine.cents)}</strong>}
						<progress
							className="mt-6 h-1 w-full accent-[#d95944]"
							max={card.shares}
							value={card.claims.length}
							aria-label={t("receiptReceived")}
						/>
					</header>
					<p className="px-4 py-3 text-neutral-600 text-sm">
						{t("groupGiftCount", {
							claimed: card.claims.length,
							shares: card.shares,
							total: walletAmount(card.cents),
						})}
					</p>
					{card.refunded !== undefined && (
						<p className="px-4 pb-3 text-neutral-600 text-sm">
							{t("groupGiftRefund", { amount: walletAmount(card.refunded) })}
						</p>
					)}
					{card.claims.map((item) => (
						<div
							key={item.user}
							className="flex min-h-14 items-center gap-3 border-black/5 border-b bg-white px-4"
						>
							<UserAvatar id={item.user} size="small" />
							<span className="min-w-0 flex-1 truncate">
								{name(item.user)}
								<small className="block text-black/50">
									{new Date(item.at).toLocaleString(i18n.language)}
								</small>
							</span>
							<span>{walletAmount(item.cents)}</span>
						</div>
					))}
				</>
			)}
		</ProfilePage>
	);
}
