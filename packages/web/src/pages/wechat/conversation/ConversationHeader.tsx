import MoreFilledSVG from "@/assets/more-filled.svg?react";
import { canBeDetected } from "@/components/NodeDetected";
import useMode from "@/components/useMode";
import { AppLink } from "@/router/navigation";
import { conversationPath, friendPath } from "@/router/paths";
import { EMetaDataType } from "@/stateV2/detectedNode";
import { visibleUnreadCountAtom } from "@/stateV2/unreadCount";
import ChatHistoryLink from "@/wechatComponents/Chat/ChatHistoryLink";
import { PageHeader } from "@/wechatComponents/Page";
import { SettingOutlined } from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { conversationHistoryPath, notebookHistoryPath } from "../index/chatPreferences";
import ConversationFavorites from "./ConversationFavorites";
import RoleplaySettings from "./RoleplaySettings";
import { roleplayStatusAtom } from "./roleplay";

const ConversationHeader = ({
	id,
	title,
	notebook,
}: { id: string; title: string; notebook: boolean }) => {
	const typing = useAtomValue(roleplayStatusAtom)[id]?.state === "waiting";
	const unreadCount = useAtomValue(visibleUnreadCountAtom);
	const { isPreview } = useMode();
	const { t } = useTranslation();
	const [settingsOpen, setSettingsOpen] = useState(false);

	return (
		<>
			<PageHeader
				title={title}
				titleAction={
					!notebook && isPreview ? (
						<AppLink
							to={friendPath(id)}
							aria-label={t("daily.card", { name: title })}
							className="pointer-events-auto block truncate py-2"
						>
							{typing ? (
								<span className="text-[14px]" aria-live="polite">
									{t("start.typing")}
								</span>
							) : (
								title
							)}
						</AppLink>
					) : undefined
				}
				back="/wechat"
				protectEdit
				leftExtra={
					<div className="wx-chat-leading flex items-center">
						{(!isPreview || unreadCount > 0) && (
							<canBeDetected.div
								className="rounded-2xl bg-black/[0.15] px-2 py-0.5 text-xs"
								metaData={{
									type: EMetaDataType.UnreadCount,
									treeItemDisplayName: "未读消息数",
								}}
							>
								{unreadCount}
							</canBeDetected.div>
						)}
						{!notebook && <ChatHistoryLink to={conversationHistoryPath(id)} />}
					</div>
				}
				right={
					<div className="wx-chat-actions wx-glass flex justify-end rounded-full px-1">
						{notebook && <ChatHistoryLink to={notebookHistoryPath} />}
						{!notebook && (
							<>
								{isPreview && <ConversationFavorites id={id} />}
								<button
									type="button"
									className="grid h-10 w-8 place-items-center rounded-md bg-transparent"
									aria-label={t("wechatPage.conversation.roleplaySettings")}
									disabled={!isPreview}
									onClick={() => setSettingsOpen(true)}
								>
									<SettingOutlined aria-hidden="true" className="text-[17px]" />
								</button>
								{isPreview && (
									<AppLink
										to={`${conversationPath(id)}/info`}
										aria-label={t("socialUI.info")}
										className="grid h-10 place-items-center"
									>
										<MoreFilledSVG fill="black" className="size-5" />
									</AppLink>
								)}
							</>
						)}
					</div>
				}
			/>
			{settingsOpen && id && (
				<RoleplaySettings key={id} id={id} close={() => setSettingsOpen(false)} />
			)}
		</>
	);
};

export default ConversationHeader;
