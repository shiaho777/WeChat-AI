import MomentIcon from "@/assets/moment.svg?react";
import ScanIcon from "@/assets/scan-outlined.svg?react";
import SearchIcon from "@/assets/search-outlined.svg?react";
import { EBottomNavBars } from "@/stateV2/bottomNavbars";
import { momentActivityAtom, unreadMomentCountAtom } from "@/stateV2/moments/activity";
import BottomNavbar, { useToggleNavbarActivated } from "@/wechatComponents/BottomNavbar";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { TeamOutlined } from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import { ProfileRow } from "../my/profile-edit/ProfilePage";
import { scanPath } from "../my/profile-edit/profileShare";

export default function Discover() {
	useToggleNavbarActivated(EBottomNavBars.DISCOVER);
	const latest = useAtomValue(momentActivityAtom).find((a) => a.unread);
	const unread = useAtomValue(unreadMomentCountAtom);
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.discover" });
	return (
		<>
			<header className="wx-main-head grid place-items-center">
				<h1 className="font-medium text-[17px]">{t("title")}</h1>
			</header>
			<div className="wx-tab-content wx-main-groups min-h-0 flex-1 overflow-y-auto">
				<div>
					<ProfileRow
						flat
						label={t("moments")}
						value={
							latest && (
								<span className="relative mr-1 block">
									<UserAvatar id={latest.actor} size="small" className="rounded-lg" />
									<span className="wx-activity-badge">{unread > 99 ? "99+" : unread}</span>
								</span>
							)
						}
						to="/wechat/moments"
						icon={<MomentIcon className="size-6" />}
					/>
				</div>
				<div>
					<ProfileRow
						flat
						label={t("market")}
						to="/wechat/discover/market"
						icon={<TeamOutlined style={{ fontSize: 23, color: "#397fcb" }} />}
					/>
				</div>
				<div>
					<ProfileRow
						flat
						label={t("scan")}
						to={scanPath}
						state={{ fromDiscover: true }}
						icon={<ScanIcon className="size-6" fill="#467db5" />}
					/>
					<ProfileRow
						flat
						label={t("search")}
						to="/wechat/discover/search"
						icon={<SearchIcon className="size-6" fill="#d36462" />}
					/>
				</div>
			</div>
			<BottomNavbar />
		</>
	);
}
