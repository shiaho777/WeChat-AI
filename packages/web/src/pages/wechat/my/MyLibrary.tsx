import { MYSELF_ID } from "@/faker/wechat/user";
import { savedEmojiAtom } from "@/stateV2/myLibrary";
import { allProfilesAtom, momentAudienceAtom, myProfileAtom } from "@/stateV2/profile";
import EmojiList from "@/wechatComponents/ChatEmojiPanel/EmojiList";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { Button, Input } from "antd";
import { useAtom, useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useParams } from "react-router-dom";
import ServiceOrders from "../service/ServiceOrders";
import Favorites from "./Favorites";
import InvoiceTitles from "./InvoiceTitles";

import ProfilePage, { ProfileRow } from "./profile-edit/ProfilePage";

const library = "/wechat/my/library/";
const my = "/wechat/my";

function StatusEditor({ friends }: { friends?: boolean }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.my.profile" });
	const [profile, update] = useAtom(myProfileAtom);
	const audience = useAtomValue(momentAudienceAtom);
	const contacts = useAtomValue(allProfilesAtom).filter(
		(item) => item.id !== MYSELF_ID && item.status?.trim() && audience(MYSELF_ID, item.id),
	);
	const [status, setStatus] = useState(profile?.status ?? "");
	const [notice, setNotice] = useState(false);
	return (
		<ProfilePage
			title={t(friends ? "friendStatuses" : "library.status")}
			back={my}
			save={
				friends
					? undefined
					: () => {
							update((current) => ({ ...current, status: status.trim() }));
							setNotice(true);
						}
			}
			disabled={status.trim() === (profile?.status ?? "")}
		>
			<div className="mx-3 space-y-3">
				{friends ? (
					<div className="divide-y divide-black/5 overflow-hidden rounded-xl bg-white">
						{contacts.map((item) => (
							<ProfileRow
								key={item.id}
								to={`/wechat/friend/${item.id}`}
								label={item.remark || item.nickname}
								icon={<UserAvatar id={item.id} size="small" className="h-8 w-8" />}
								description={item.status}
							/>
						))}
						{!contacts.length && (
							<p className="p-4 text-black/55 text-sm">{t("noFriendStatuses")}</p>
						)}
					</div>
				) : (
					<div className="space-y-3 rounded-xl bg-white p-4">
						<Input
							aria-label={t("library.status")}
							placeholder={t("writeStatus")}
							value={status}
							maxLength={60}
							onChange={(event) => {
								setStatus(event.target.value);
								setNotice(false);
							}}
						/>
						<div className="flex flex-wrap gap-2">
							{["available", "busy", "away"].map((value) => (
								<Button
									size="small"
									key={value}
									onClick={() => {
										setStatus(t(`statusPresets.${value}`));
										setNotice(false);
									}}
								>
									{t(`statusPresets.${value}`)}
								</Button>
							))}
						</div>
						{notice && (
							<p role="status" className="text-sm text-wechatBrand">
								{t("statusSaved")}
							</p>
						)}
					</div>
				)}
			</div>
		</ProfilePage>
	);
}

function EmojiManager() {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.my.profile" });
	const [saved, update] = useAtom(savedEmojiAtom);
	return (
		<ProfilePage title={t("library.emoji")} back={my}>
			<p className="px-4 pb-2 text-black/60 text-sm">
				{t("emojiManageHelp", { count: saved.length })}
			</p>
			<EmojiList
				manage
				onSelect={(value) =>
					update((old) =>
						old.includes(value)
							? old.filter((emoji) => emoji !== value)
							: [value, ...old].slice(0, 24),
					)
				}
			/>
		</ProfilePage>
	);
}

export default function MyLibrary() {
	const { section } = useParams();
	switch (section) {
		case "invoices":
			return <InvoiceTitles />;
		case "favorites":
			return <Favorites />;
		case "works":
			return <Navigate to={`/wechat/moments/user/${encodeURIComponent(MYSELF_ID)}`} replace />;
		case "status":
			return <StatusEditor key="own" />;
		case "friends":
			return <StatusEditor key="friends" friends />;
		case "emoji":
			return <EmojiManager />;
		case "services":
			return <Navigate to="/wechat/wallet" replace />;
		case "cards":
		case "goods":
			return <Navigate to={`${library}store`} replace />;
		case "store":
			return <ServiceOrders />;
		default:
			return <Navigate to={my} replace />;
	}
}
