import { AppLink } from "@/router/navigation";
import { callLogPath } from "@/router/paths";
import { type Call, changeCall, isVideoSession, startCall } from "@/services/virtualCalls";
import type { TConversationItem } from "@/stateV2/conversation";
import { activeAccount } from "@/stateV2/identity";
import { profileAtom } from "@/stateV2/profile";
import { PhoneFilled, VideoCameraFilled } from "@ant-design/icons";
import { Drawer } from "antd";
import { useAtomValue } from "jotai";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { inboxTime } from "../../index/inboxTime";
import { callSummary } from "../../world/callSummary";
import CommonBlock, { textBubbleClass } from "./ConversationItem/CommonBlock";

function CallBubble({ call, open }: { call: Call; open: () => void }) {
	const { t, i18n } = useTranslation();
	const missed = call.state === "missed";
	const label = missed
		? t(call.video ? "world.missedVideo" : "world.missedLabel")
		: callSummary(call, t);
	return (
		<div className={call.incoming ? "group friend flex flex-col" : "group mine flex flex-col"}>
			<CommonBlock
				upperText={inboxTime(call.at, i18n.language)}
				senderId={call.incoming ? call.peer : activeAccount}
				innerBlockClassName={textBubbleClass}
				innerBlockComponent="button"
				innerBlockProps={{ type: "button", onClick: open, "aria-haspopup": "dialog" }}
			>
				<span className={`flex items-center gap-2 ${missed ? "text-red-600" : ""}`}>
					{isVideoSession(call) ? (
						<VideoCameraFilled aria-hidden="true" />
					) : (
						<PhoneFilled aria-hidden="true" className="rotate-[135deg]" />
					)}
					{label}
				</span>
			</CommonBlock>
		</div>
	);
}

export function mergeCalls(
	items: TConversationItem[],
	rows: ReactNode[],
	calls: Call[],
	select: (id: string) => void,
) {
	if (!calls.length) return rows;
	const result: ReactNode[] = [];
	let i = calls.length - 1;
	const append = (through: number) => {
		while (i >= 0 && calls[i].at <= through) {
			const call = calls[i--];
			result.push(<CallBubble key={`phone:${call.id}`} call={call} open={() => select(call.id)} />);
		}
	};
	items.forEach((item, index) => {
		if (item.sendTimestamp !== undefined) append(item.sendTimestamp);
		result.push(rows[index]);
	});
	append(Number.POSITIVE_INFINITY);
	return result;
}

export function CallDetails({ call, close }: { call: Call; close: () => void }) {
	const { t, i18n } = useTranslation();
	const profile = useAtomValue(profileAtom(call.peer));
	const [confirming, confirm] = useState(false);
	const [error, fail] = useState(false);
	const [busy, setBusy] = useState(false);
	const name = profile?.remark || profile?.nickname;
	const run = async (task: Promise<boolean>) => {
		setBusy(true);
		if (await task.catch(() => false)) close();
		else {
			fail(true);
			setBusy(false);
		}
	};
	return (
		<Drawer
			open
			title={t("daily.callDetails")}
			placement="bottom"
			height="min(65dvh,520px)"
			getContainer={false}
			rootStyle={{ position: "absolute" }}
			onClose={close}
			footer={
				confirming ? (
					<div className="space-y-2 text-center">
						<p>{t("daily.deleteCall")}</p>
						<div className="grid grid-cols-2 gap-3">
							<button type="button" className="min-h-11" onClick={() => confirm(false)}>
								{t("world.cancel")}
							</button>
							<button
								type="button"
								disabled={busy}
								className="min-h-11 text-red-700"
								onClick={() => void run(changeCall(call.id, "delete"))}
							>
								{t("world.confirmDelete")}
							</button>
						</div>
					</div>
				) : (
					<div className="flex items-center gap-4">
						<button
							type="button"
							disabled={busy}
							className="min-h-11 flex-1 rounded-lg bg-wechatBrand text-base text-white"
							onClick={() =>
								void run(startCall(call.peer, undefined, undefined, isVideoSession(call)))
							}
						>
							{t("world.redial")}
						</button>
						<button
							type="button"
							className="min-h-11 px-3 text-red-700"
							onClick={() => confirm(true)}
						>
							{t("world.remove")}
						</button>
					</div>
				)
			}
		>
			<div className="space-y-3">
				<h3 className="break-words font-medium text-base">
					{name} · {callSummary(call, t)}
				</h3>
				<p className="text-neutral-500">
					{t(call.incoming ? "world.incoming" : "world.outgoing")} ·{" "}
					{new Date(call.at).toLocaleString(i18n.language)}
					{call.answeredAs &&
						` · ${t(call.answeredAs === "text" ? "world.textAnswer" : "world.audioAnswer")}`}
				</p>
				<AppLink className="block py-1 text-wechatLink-1" to={callLogPath(call.peer)}>
					{t("daily.showLog", { name })}
				</AppLink>
				{error && <p role="alert">{t("world.failed")}</p>}
				{!!call.lines.length && (
					<section className="space-y-2 border-black/5 border-t pt-3">
						<h4 className="text-neutral-500 text-xs">{t("world.transcript")}</h4>
						{call.lines.map((line, i) => (
							<p key={i} className="whitespace-pre-wrap text-[15px] [overflow-wrap:anywhere]">
								<span className="text-wechatLink-1">
									{line.role === "user" ? t("world.me") : name} ·{" "}
								</span>
								{line.content}
							</p>
						))}
					</section>
				)}
			</div>
		</Drawer>
	);
}
