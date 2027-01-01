import FavoritesIcon from "@/assets/favorites.svg?react";
import MomentsIcon from "@/assets/moment.svg?react";
import ServicesIcon from "@/assets/paylogo-outlined.svg?react";
import QrIcon from "@/assets/qrcode-outlined.svg?react";
import SettingsIcon from "@/assets/setting-outlined.svg?react";
import StickerIcon from "@/assets/sticker-outlined.svg?react";
import { canBeDetected } from "@/components/NodeDetected";
import { MYSELF_ID } from "@/faker/wechat/user";
import { AppLink as Link } from "@/router/navigation";
import { EBottomNavBars } from "@/stateV2/bottomNavbars";
import { EMetaDataType } from "@/stateV2/detectedNode";
import { allProfilesAtom, myProfileAtom } from "@/stateV2/profile";
import BottomNavbar, { useToggleNavbarActivated } from "@/wechatComponents/BottomNavbar";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import {
	BookOutlined,
	CalendarOutlined,
	PlusOutlined,
	RightOutlined,
	SwapOutlined,
	TeamOutlined,
} from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import MyIdentity from "../characters/MyIdentity";
import RoleplaySettings from "../conversation/RoleplaySettings";
import { ProfileRow, profilePath } from "./profile-edit/ProfilePage";

const library = "/wechat/my/library/";
const statusLinkClass =
	"inline-flex min-h-8 min-w-0 max-w-full items-center gap-1.5 rounded-full border border-[#dedede] bg-white px-2.5 text-[#555555] text-[13px] focus-visible:ring-2 focus-visible:ring-wechatBrand active:bg-[#e6e6e6]";

export default function My() {
	const [identityOpen, setIdentityOpen] = useState(false);
	const [editingRole, setEditingRole] = useState(false);
	const profile = useAtomValue(myProfileAtom);
	const activeFriends = useAtomValue(allProfilesAtom).filter(
		(item) => item.id !== MYSELF_ID && item.status?.trim(),
	);
	const { t, i18n } = useTranslation();
	useToggleNavbarActivated(EBottomNavBars.MY);
	if (!profile) return null;
	const label = (value: string) => t(`wechatPage.my.profile.library.${value}`);
	const status = profile.status?.trim();
	const firstActiveFriend = activeFriends[0];
	const groups = [
		[
			{
				icon: <ServicesIcon className="size-6 text-wechatBrand" fill="currentColor" />,
				name: t("wechatPage.wallet.title"),
				to: "/wechat/wallet",
			},
		],
		[
			{
				icon: <FavoritesIcon className="size-6" />,
				name: label("favorites"),
				to: `${library}favorites`,
			},
			{
				icon: <MomentsIcon className="size-6" />,
				name: t("wechatPage.my.moments"),
				to: `/wechat/moments/user/${profile.id}`,
			},
			{
				icon: <StickerIcon className="size-6 text-[#c8942b]" fill="currentColor" />,
				name: label("emoji"),
				to: `${library}emoji`,
			},
		],
		[
			{
				icon: <BookOutlined className="text-[#ad8656] text-xl" />,
				name: t("wechatPage.life.journal"),
				to: "/wechat/my/journal",
			},
			{
				icon: <CalendarOutlined className="text-[#596b86] text-xl" />,
				name: t("wechatPage.group.agenda.calendar"),
				to: "/wechat/my/agenda",
			},
			{
				icon: <SwapOutlined className="text-[#596b86] text-xl" />,
				name: t("wechatPage.life.switch"),
				to: "/wechat/my/settings/accounts",
			},
			{
				icon: <SettingsIcon className="size-6 text-[#4b85bc]" fill="currentColor" />,
				name: t("wechatPage.my.settings"),
				to: "/wechat/my/settings",
			},
		],
	];
	return (
		<>
			<div className="wx-tab-content wx-me flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-contain bg-white">
				<canBeDetected.div
					className="shrink-0 bg-white pt-[clamp(2rem,5.5vh,3rem)] pr-4 pb-5 pl-5"
					metaData={{ type: EMetaDataType.MyProfile, treeItemDisplayName: (data) => data.nickname }}
				>
					<div className="relative">
						<Link
							to={profilePath}
							className="grid grid-cols-[4rem_minmax(0,1fr)_4rem] grid-rows-[2.375rem_1.625rem] items-center gap-x-4 text-[#191919] focus-visible:ring-2 focus-visible:ring-wechatBrand"
							aria-label={t("wechatPage.my.profile.title")}
						>
							<UserAvatar id={profile.id} size="large" className="row-span-2 rounded-[10px]" />
							<h1 className="col-start-2 row-start-1 truncate font-semibold text-[23px] leading-tight">
								{profile.nickname}
							</h1>
							<p className="col-start-2 row-start-2 truncate text-[#737373] text-sm">
								{t("wechatPage.my.wid")}
								{i18n.resolvedLanguage === "en-US" ? ": " : "："}
								{profile.wechat}
							</p>
							<span
								className="col-start-3 row-start-2 grid size-4 place-items-center justify-self-end text-[#999999] text-xs"
								aria-hidden="true"
							>
								<RightOutlined />
							</span>
						</Link>
						<Link
							to={`${profilePath}/qr`}
							aria-label={t("wechatPage.my.profile.qr")}
							className="absolute right-4 bottom-[-8px] grid size-11 place-items-center rounded-md text-[#888] active:bg-wechatPressed"
						>
							<QrIcon className="size-[18px]" fill="currentColor" aria-hidden="true" />
						</Link>
					</div>
					<div className="mt-3 ml-20 flex flex-wrap gap-2">
						<Link className={statusLinkClass} to={`${library}status`}>
							{status ? (
								<span
									className="size-1.5 shrink-0 rounded-full bg-wechatBrand"
									aria-hidden="true"
								/>
							) : (
								<PlusOutlined className="shrink-0 text-[11px]" aria-hidden="true" />
							)}
							<span className="truncate">{status || label("status")}</span>
						</Link>
						<Link className={statusLinkClass} to={`${library}friends`}>
							{firstActiveFriend ? (
								<UserAvatar
									id={firstActiveFriend.id}
									className="h-5 w-5 shrink-0 rounded-full text-xs"
								/>
							) : (
								<TeamOutlined className="shrink-0" aria-hidden="true" />
							)}
							<span className="truncate">{t("wechatPage.my.profile.friendStatuses")}</span>
							{firstActiveFriend && (
								<span className="shrink-0 rounded-full bg-[#eeeeee] px-1.5 text-[#555555] text-xs tabular-nums">
									{activeFriends.length}
								</span>
							)}
						</Link>
					</div>
				</canBeDetected.div>
				<div className="wx-main-groups flex-1">
					{groups.map((items) => (
						<div key={items[0].to} className="bg-white">
							{items[0].to === "/wechat/my/journal" && (
								<>
									<ProfileRow
										flat
										label={t("start.me")}
										icon={<TeamOutlined className="text-[#596b86] text-xl" />}
										onClick={() => setIdentityOpen(true)}
									/>
									<ProfileRow
										flat
										label={t("wechatPage.life.myRole")}
										icon={<TeamOutlined className="text-[#596b86] text-xl" />}
										onClick={() => setEditingRole(true)}
									/>
								</>
							)}
							{items.map((item) => (
								<ProfileRow flat key={item.to} to={item.to} label={item.name} icon={item.icon} />
							))}
						</div>
					))}
				</div>
			</div>
			{identityOpen && <MyIdentity close={() => setIdentityOpen(false)} />}
			{editingRole && <RoleplaySettings id={profile.id} close={() => setEditingRole(false)} />}
			<BottomNavbar />
		</>
	);
}
