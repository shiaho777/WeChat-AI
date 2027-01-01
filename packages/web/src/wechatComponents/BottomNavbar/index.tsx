import AddressBookFilledSVG from "@/assets/address-book-filled.svg?react";
import AddressBookOutlinedSVG from "@/assets/address-book-outlined.svg?react";
import DiscoverFilledSVG from "@/assets/discover-filled.svg?react";
import DiscoverOutlinedSVG from "@/assets/discover-outlined.svg?react";
import PeopleFilledSVG from "@/assets/people-filled.svg?react";
import PeopleOutlinedSVG from "@/assets/people-outlined.svg?react";
import WechatSVG from "@/assets/wechat.svg?react";
import Badge from "@/components/Badge";
import { canBeDetected } from "@/components/NodeDetected";
import TopOperations from "@/components/TopOperations";
import { EBottomNavBars, bottomNavbarsAtom } from "@/stateV2/bottomNavbars";
import { EMetaDataType } from "@/stateV2/detectedNode";
import { unreadMomentCountAtom } from "@/stateV2/moments/activity";
import { brandColor } from "@/theme";
import { useAtomValue, useSetAtom } from "jotai";
import { mapValues } from "lodash-es";
import { useEffect, useRef } from "react";
import type { ComponentPropsWithoutRef } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

const commonOperations = [
	{
		onClick: TopOperations.OperationSelectParent.selectParentNode,
		element: <TopOperations.OperationSelectParent />,
	},
];

export const useToggleNavbarActivated = (index: EBottomNavBars) => {
	const setBottomNavbars = useSetAtom(bottomNavbarsAtom);

	useEffect(() => {
		setBottomNavbars((prev) => mapValues(prev, (v, k) => ({ ...v, activated: k === index })));
	}, [index]);
};

const NavButton = canBeDetected((props: ComponentPropsWithoutRef<"button">) => (
	<button type="button" {...props} />
));

const tabs = [
	{
		index: EBottomNavBars.WECHAT,
		label: "wechat",
		name: "微信",
		path: "/wechat",
		outline: WechatSVG,
		filled: WechatSVG,
	},
	{
		index: EBottomNavBars.ADDRESS_BOOK,
		label: "contacts",
		name: "通讯录",
		path: "/wechat/contacts",
		outline: AddressBookOutlinedSVG,
		filled: AddressBookFilledSVG,
	},
	{
		index: EBottomNavBars.DISCOVER,
		label: "discover",
		name: "发现",
		path: "/wechat/discover/home",
		outline: DiscoverOutlinedSVG,
		filled: DiscoverFilledSVG,
	},
	{
		index: EBottomNavBars.MY,
		label: "me",
		name: "我",
		path: "/wechat/my",
		outline: PeopleOutlinedSVG,
		filled: PeopleFilledSVG,
	},
];

const BottomNavbar = () => {
	const state = useAtomValue(bottomNavbarsAtom);
	const navigate = useNavigate();
	const activity = useAtomValue(unreadMomentCountAtom);
	const tapped = useRef(0);
	const cursor = useRef<string>();
	const revisit = (inbox: boolean) => {
		const container = document.querySelector<HTMLElement>("#screen .wx-tab-content");
		if (!container) return;
		const now = performance.now();
		const twice = inbox && tapped.current > 0 && now - tapped.current < 380;
		tapped.current = twice ? 0 : now;
		const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
		const rows = twice
			? Array.from(container.querySelectorAll<HTMLElement>("[data-wx-unread]"))
			: [];
		if (!rows.length) {
			container.scrollTo({ top: 0, behavior });
			return;
		}
		const next =
			rows[(rows.findIndex((row) => row.dataset.wxUnread === cursor.current) + 1) % rows.length];

		cursor.current = next.dataset.wxUnread;
		next.scrollIntoView({ block: "center", behavior });
		(next.querySelector(".wx-chat-row") ?? next).animate(
			[{ backgroundColor: "#ddf5e8" }, { backgroundColor: "transparent" }],
			{ duration: behavior === "instant" ? 0 : 1100 },
		);
	};
	const { t } = useTranslation();
	return (
		<canBeDetected.div
			role="navigation"
			className="wx-tab-bar wx-glass"
			metaData={{ treeItemDisplayName: "底部导航栏" }}
		>
			{tabs.map(({ index, label, name, path, outline, filled }) => {
				const { activated, badgeNumber, badgeType, badgeHide } = state[index];
				const dot = index === EBottomNavBars.DISCOVER && activity > 0 && !badgeNumber;
				const Icon = activated ? filled : outline;
				const outlinedChat = index === EBottomNavBars.WECHAT && !activated;
				const title = t(`wechatPage.bottomNavbar.${label}`);
				return (
					<NavButton
						key={index}
						metaData={{
							type: EMetaDataType.NavigationBar,
							index,
							treeItemDisplayName: name,
							operations: commonOperations,
						}}
						aria-label={title}
						aria-current={activated ? "page" : undefined}
						onClick={() => {
							if (location.pathname !== path) navigate(path);
							else revisit(index === EBottomNavBars.WECHAT);
						}}
						className="flex min-w-0 flex-col items-center justify-center gap-0.5 active:bg-black/5"
					>
						<Badge
							text={dot ? undefined : badgeNumber}
							type={dot ? "dot" : badgeType}
							hidden={badgeHide}
							className={dot || badgeType === "dot" ? "top-0 right-0" : "-right-3"}
						>
							<Icon
								aria-hidden="true"
								className="size-7"
								fill={activated ? brandColor : outlinedChat ? "none" : "currentColor"}
								stroke={outlinedChat ? "currentColor" : undefined}
							/>
						</Badge>
						<span className={activated ? "text-wechatBrand" : undefined}>{title}</span>
					</NavButton>
				);
			})}
		</canBeDetected.div>
	);
};

export default BottomNavbar;
