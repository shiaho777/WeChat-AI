import PlusCircle from "@/assets/plus-circle.svg?react";
import SearchOutlinedSVG from "@/assets/search-outlined.svg?react";
import { canBeDetected } from "@/components/NodeDetected";
import { useMemoScrollPos } from "@/components/useMemoScrollPos";
import { AppLink as Link } from "@/router/navigation";
import { EBottomNavBars } from "@/stateV2/bottomNavbars";
import { EMetaDataType } from "@/stateV2/detectedNode";
import { visibleUnreadCountAtom } from "@/stateV2/unreadCount";
import BottomNavbar, { useToggleNavbarActivated } from "@/wechatComponents/BottomNavbar";
import {
	CommentOutlined,
	EllipsisOutlined,
	ScanOutlined,
	UserAddOutlined,
	WalletOutlined,
} from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { groupPath } from "../group/groupState";
import { scanPath } from "../my/profile-edit/profileShare";
import AwayNews from "./AwayNews";
import DialogueList from "./DialogueList";
import FirstChat from "./FirstChat";
import { addFriendPath, searchPath } from "./chatPreferences";

const row = "wx-shortcut";

const WechatIndex = () => {
	const { scrollRef } = useMemoScrollPos("wechatInbox");
	const count = useAtomValue(visibleUnreadCountAtom);
	const { t } = useTranslation();
	useToggleNavbarActivated(EBottomNavBars.WECHAT);
	const [menu, setMenu] = useState(false);
	const [managing, setManaging] = useState(false);
	const menuButton = useRef<HTMLButtonElement>(null);
	const menuBody = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (menu) menuBody.current?.querySelector("a")?.focus();
	}, [menu]);
	const closeMenu = () => {
		setMenu(false);
		menuButton.current?.focus();
	};

	return (
		<>
			<header
				className="wx-main-head relative z-20 grid grid-cols-[92px_minmax(0,1fr)_92px] items-center"
				onKeyDown={(event) => {
					if (event.key === "Escape" && menu) {
						event.stopPropagation();
						closeMenu();
					}
				}}
			>
				<button
					type="button"
					aria-label={t("wechatPage.inbox.manage")}
					aria-pressed={managing}
					className="wx-glass grid size-10 place-items-center rounded-full text-[#252525] text-xl hover:bg-black/5 aria-pressed:bg-black/10"
					onClick={() => {
						setMenu(false);
						setManaging((value) => !value);
					}}
				>
					<EllipsisOutlined />
				</button>
				<canBeDetected.span
					className="truncate text-center font-medium text-[#181818] text-[17px]"
					metaData={{
						type: EMetaDataType.UnreadCount,
						treeItemDisplayName: (d) => `顶栏 ${d.count} 个未读消息`,
					}}
				>
					{count > 0
						? t("wechatPage.main.title", { totalUnreadCount: count })
						: t("wechatPage.main.title2")}
				</canBeDetected.span>
				<div className="wx-glass flex justify-end justify-self-end rounded-full">
					<Link
						to={searchPath}
						aria-label={t("wechatPage.main.searchConversations")}
						className="grid size-10 place-items-center rounded-full text-[#222] hover:bg-black/5"
					>
						<SearchOutlinedSVG width={22} height={22} fill="currentColor" aria-hidden="true" />
					</Link>
					<button
						type="button"
						ref={menuButton}
						aria-label={t("wechatPage.inbox.shortcuts")}
						aria-expanded={menu}
						className="grid size-10 place-items-center rounded-full bg-transparent text-[#222] hover:bg-black/5 aria-expanded:bg-black/10"
						onClick={() => setMenu((value) => !value)}
					>
						<PlusCircle fill="currentColor" className="size-[22px]" aria-hidden="true" />
					</button>
				</div>
				{menu && (
					<>
						<button
							type="button"
							tabIndex={-1}
							aria-label={t("wechatPage.inbox.dismiss")}
							className="fixed inset-0 z-20 bg-transparent"
							onClick={closeMenu}
						/>
						<div
							ref={menuBody}
							aria-label={t("wechatPage.inbox.shortcuts")}
							className="wx-shortcuts absolute top-full right-2 z-30 mt-1"
						>
							<Link className={row} to={`${groupPath}?new=1`} onClick={() => setMenu(false)}>
								<CommentOutlined aria-hidden="true" className="text-white text-xl" />
								{t("wechatPage.inbox.startGroup")}
							</Link>
							<Link className={row} to={addFriendPath} onClick={() => setMenu(false)}>
								<UserAddOutlined aria-hidden="true" className="text-white text-xl" />
								{t("wechatPage.inbox.addFriend")}
							</Link>
							<Link
								className={row}
								to={scanPath}
								state={{ fromInbox: true }}
								onClick={() => setMenu(false)}
							>
								<ScanOutlined aria-hidden="true" className="text-white text-xl" />
								{t("wechatPage.inbox.scan")}
							</Link>
							<Link
								className={row}
								to="/wechat/wallet/payments?from=inbox"
								onClick={() => setMenu(false)}
							>
								<WalletOutlined aria-hidden="true" className="text-white text-xl" />
								{t("wechatPage.inbox.pay")}
							</Link>
						</div>
					</>
				)}
			</header>
			<div
				ref={scrollRef}
				className="wx-tab-content flex min-h-0 flex-1 flex-col overflow-y-auto bg-white"
			>
				{managing && (
					<div className="flex items-center justify-between border-[#dedede] border-b bg-[#f4f4f4] px-4 py-2 text-[#525252] text-sm">
						<span>{t("wechatPage.inbox.pinHelp")}</span>
						<Link className="shrink-0 py-1 underline" to={groupPath}>
							{t("wechatPage.group.title")}
						</Link>
					</div>
				)}
				{managing && (
					<Link
						className="border-black/5 border-b px-4 py-3 text-sm text-wechatLink-1"
						to="/wechat/my/settings/worlds?tab=saves"
					>
						{t("start.fresh")}
					</Link>
				)}
				{!managing && <AwayNews />}
				<FirstChat />
				<DialogueList query="" managing={managing} />
			</div>
			<BottomNavbar />
		</>
	);
};

export default WechatIndex;
