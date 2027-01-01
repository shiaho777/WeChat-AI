import { startAgentAutomation } from "@/pages/wechat/characters/agentAutomation";
import { agentAutomationSettingsAtom } from "@/pages/wechat/characters/automationPreferences";
import { startGroupRuntime } from "@/pages/wechat/group/groupRuntime";
import { startPresence } from "@/services/away";
import { startGroupGiftExpiry } from "@/services/groupCards";
import { maintainHostedLife } from "@/services/hostedLife";
import { databaseWriteErrorAtom } from "@/stateV2/databaseAtom";
import { dialogueListEffect } from "@/stateV2/dialogueList";
import { accountSessionKey, activeAccount, primaryAccount } from "@/stateV2/identity";
import { modeAtom } from "@/stateV2/mode";
import { allProfilesAtom, allProfilesIdsAtom } from "@/stateV2/profile";
import { mainStore } from "@/stateV2/store";
import { unreadCountEffect } from "@/stateV2/unreadCount";
import { appTheme } from "@/theme";
import { ConfigProvider } from "antd";
import { useAtomValue } from "jotai";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import Screen from "./components/Screen";
import { ANTD_LANG_MAP, getCurrentLanguage } from "./i18n";

const App = () => {
	const { t } = useTranslation();
	const ids = useAtomValue(allProfilesIdsAtom);
	useEffect(() => {
		if (activeAccount !== primaryAccount && !ids.includes(activeAccount)) {
			sessionStorage.removeItem(accountSessionKey);
			location.replace("/wechat");
		}
	}, [ids]);
	const storageFailed = useAtomValue(databaseWriteErrorAtom);
	useAtomValue(dialogueListEffect);
	useAtomValue(unreadCountEffect);
	useEffect(startPresence, []);
	useEffect(() => {
		const change = () => window.dispatchEvent(new Event("life-change"));
		const stop = maintainHostedLife();
		const unsub = [agentAutomationSettingsAtom, allProfilesAtom, modeAtom].map((a) =>
			mainStore.sub(a, change),
		);
		return () => {
			stop();
			for (const off of unsub) off();
		};
	}, []);
	useEffect(startAgentAutomation, []);
	useEffect(startGroupRuntime, []);
	useEffect(startGroupGiftExpiry, []);

	return (
		<ConfigProvider
			locale={ANTD_LANG_MAP[getCurrentLanguage()]}
			theme={appTheme}
			button={{ autoInsertSpace: false }}
			modal={{ className: "phone-dialog" }}
		>
			<main className="mx-auto w-full sm:max-w-[430px]">
				{storageFailed && (
					<p role="alert" className="bg-white px-3 py-2 text-red-700">
						{t("base.storageWriteError")}
					</p>
				)}
				<Screen />
			</main>
		</ConfigProvider>
	);
};

export default App;
