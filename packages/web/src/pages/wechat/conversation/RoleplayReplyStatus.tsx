import { ENV_API_BASE_URL } from "@/consts";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink } from "@/router/navigation";
import { readDirectMatches } from "@/stateV2/conversation";
import { profileAtom } from "@/stateV2/profile";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { useAtomValue } from "jotai";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import ConnectModel from "../my/settings/ConnectModel";
import RoleplaySettings from "./RoleplaySettings";
import {
	getLastRoleplayTurn,
	requestRoleplayReply,
	roleplayStatusAtom,
	stopRoleplayReply,
} from "./roleplay";

const RoleplayReplyStatus = ({ id }: { id: string }) => {
	const status = useAtomValue(roleplayStatusAtom)[id];
	const settings = useAtomValue(profileAtom(id))?.roleplay;
	const model = resolveRoleplayModel(useAtomValue(apiSettingsAtom), id);
	const [panel, setPanel] = useState<"settings" | "model">();
	const { t } = useTranslation();
	const last = useLiveQueryResult(
		useCallback(
			async () => (await readDirectMatches(id, (m) => !!getLastRoleplayTurn([m]), 1))[0]?.role,
			[id],
		),
	);
	const disabled = !settings?.enabled || !settings.persona.trim();
	const missing = !model && !ENV_API_BASE_URL;
	const waiting = status?.state === "waiting";
	const collecting = status?.state === "collecting";
	const failed = status?.state === "failed";
	const needsReply = last?.value === "mine";
	const action = "min-h-10 shrink-0 px-1 font-medium text-sm text-wechatLink-1";
	if (!panel && !waiting && !collecting && !disabled && !missing && !needsReply && !failed)
		return null;
	const compact =
		!disabled &&
		!missing &&
		!failed &&
		!collecting &&
		status?.state !== "stopped" &&
		(waiting || settings.replyMode === "manual");
	return (
		<>
			<div
				data-compact={compact || undefined}
				className="wx-response flex shrink-0 items-center justify-between gap-2 px-3"
			>
				<p
					role="status"
					className={
						compact
							? "sr-only"
							: failed
								? "min-w-0 break-words text-red-700 text-xs"
								: "min-w-0 text-neutral-600 text-xs"
					}
				>
					{disabled
						? t("start.disabled")
						: missing
							? t("start.missing")
							: failed
								? status.error
								: waiting
									? t("start.typing")
									: collecting
										? t("start.collecting")
										: status?.state === "stopped"
											? t("wechatPage.conversation.replyStopped")
											: t(settings.replyMode === "manual" ? "start.manualHelp" : "start.pending")}
				</p>
				{disabled ? (
					<button type="button" className={action} onClick={() => setPanel("settings")}>
						{t("wechatPage.character.manage")}
					</button>
				) : missing ? (
					<button type="button" className={action} onClick={() => setPanel("model")}>
						{t("start.connect")}
					</button>
				) : (
					<>
						{failed && (
							<AppLink className={`${action} flex items-center`} to="/wechat/my/settings/model">
								{t("wechatPage.model.title")}
							</AppLink>
						)}
						{(waiting || collecting) && (
							<button type="button" className={action} onClick={() => stopRoleplayReply(id)}>
								{t("wechatPage.conversation.stopReply")}
							</button>
						)}
						{!waiting && (
							<button
								type="button"
								className={action}
								title={compact ? t("start.manualHelp") : undefined}
								onClick={() => void requestRoleplayReply(id)}
							>
								{t(
									failed || status?.state === "stopped"
										? "wechatPage.conversation.retryReply"
										: "start.now",
								)}
							</button>
						)}
					</>
				)}
			</div>
			{panel === "settings" && <RoleplaySettings id={id} close={() => setPanel(undefined)} />}
			{panel === "model" && <ConnectModel close={() => setPanel(undefined)} />}
		</>
	);
};

export default RoleplayReplyStatus;
