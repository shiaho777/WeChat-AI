import AddIcon from "@/assets/add-friend-outlined.svg?react";
import { AppLink } from "@/router/navigation";
import { socialPath } from "@/services/circleStore";
import { EBottomNavBars } from "@/stateV2/bottomNavbars";
import BottomNavbar, { useToggleNavbarActivated } from "@/wechatComponents/BottomNavbar";
import Loading from "@/wechatComponents/Loading";
import { FormOutlined } from "@ant-design/icons";
import { Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import AddCharacter from "../characters/AddCharacter";
import { settingsHistoryBackState } from "../my/settings/SettingsHeader";
import MainSection from "./MainSection";

const Contacts = () => {
	useToggleNavbarActivated(EBottomNavBars.ADDRESS_BOOK);
	const [creating, create] = useState(false);
	const { t } = useTranslation();

	return (
		<>
			<header className="wx-main-head grid grid-cols-3 items-center">
				<AppLink
					to={socialPath}
					state={settingsHistoryBackState}
					className="wx-glass justify-self-start rounded-full px-3 py-2 text-[15px]"
				>
					{t("circles.title")}
				</AppLink>
				<h1 className="text-center font-medium text-[17px]">{t("wechatPage.contacts.title")}</h1>
				<div className="flex items-center gap-2 justify-self-end">
					<button
						type="button"
						aria-label={t("wechatPage.character.add")}
						title={t("wechatPage.character.add")}
						className="wx-glass grid size-10 place-items-center rounded-full text-xl active:bg-wechatPressed"
						onClick={() => create(true)}
					>
						<FormOutlined aria-hidden />
					</button>
					<AppLink
						to="/wechat/add-friend"
						aria-label={t("wechatPage.inbox.addFriend")}
						title={t("wechatPage.inbox.addFriend")}
						className="wx-glass grid size-10 place-items-center justify-self-end rounded-full active:bg-wechatPressed"
					>
						<AddIcon className="size-[23px]" fill="currentColor" aria-hidden="true" />
					</AppLink>
				</div>
			</header>
			<Suspense
				fallback={
					<div className="flex flex-1 items-center justify-center">
						<Loading className="h-8 w-8 text-wechatBrand" />
					</div>
				}
			>
				<MainSection />
			</Suspense>
			<BottomNavbar />
			{creating && <AddCharacter onClose={() => create(false)} />}
		</>
	);
};

export default Contacts;
