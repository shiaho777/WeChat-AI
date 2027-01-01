import useModeNavigate from "@/components/useModeNavigate";
import { notebookConversationId } from "@/router/paths";
import { conversationPath, groupChatPath } from "@/router/paths";
import { startCall } from "@/services/virtualCalls";
import { showToast } from "@/wechatComponents/Toast";
import { PhoneOutlined, VideoCameraOutlined } from "@ant-design/icons";
import { ContactsOutlined, RedEnvelopeOutlined, SwapOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";

const options = [
	["redPacket", "redPacket", RedEnvelopeOutlined],
	["transfer", "transfer", SwapOutlined],
	["personalCard", "contactCard", ContactsOutlined],
] as const;

export default function CardActions({
	id,
	group = false,
	onCall,
}: { id: string; group?: boolean; onCall?: () => void }) {
	const navigate = useModeNavigate({ silence: true });
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "wechatPage.messageActions" });
	return (
		<>
			{options
				.filter(([kind]) => !group || kind !== "transfer")
				.map(([kind, label, Icon]) => (
					<button
						type="button"
						key={kind}
						className="flex min-w-0 flex-col items-center gap-2 text-neutral-600 text-xs"
						onClick={() =>
							navigate(`${group ? groupChatPath(id) : conversationPath(id)}/send/${kind}`)
						}
					>
						<span className="grid size-14 place-items-center rounded-xl bg-white text-[25px] text-neutral-700">
							<Icon aria-hidden="true" />
						</span>
						{t(label)}
					</button>
				))}
			{!group &&
				id !== notebookConversationId &&
				[false, true].map((video) => (
					<button
						type="button"
						key={video ? "video" : "audio"}
						className="flex min-w-0 flex-col items-center gap-2 text-neutral-600 text-xs"
						onClick={async () => {
							if (!(await startCall(id, undefined, undefined, video).catch(() => false)))
								showToast({ type: "error", content: i18n.t("world.failed") });
							else onCall?.();
						}}
					>
						<span className="grid size-14 place-items-center rounded-xl bg-white text-[25px] text-neutral-700">
							{video ? (
								<VideoCameraOutlined aria-hidden="true" />
							) : (
								<PhoneOutlined aria-hidden="true" />
							)}
						</span>
						{i18n.t(video ? "world.videoCall" : "world.call")}
					</button>
				))}
		</>
	);
}
