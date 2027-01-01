import { type Call, type Calls, changeCall, pastCalls, startCall } from "@/services/virtualCalls";
import { showToast } from "@/wechatComponents/Toast";
import { PhoneFilled, VideoCameraFilled } from "@ant-design/icons";
import { useTranslation } from "react-i18next";

export type Missed = { latest: Call; count: number; mixed: boolean };

export function callsByContact(book: Calls, remind: boolean) {
	const grouped = new Map<string, { latest: Call; missed?: Missed }>();
	for (const call of pastCalls(book)) {
		const entry = grouped.get(call.peer) ?? { latest: call };
		if (remind && call.state === "missed" && !call.dismissed) {
			if (entry.missed) {
				entry.missed.count++;
				if (!!entry.missed.latest.video !== !!call.video) entry.missed.mixed = true;
			} else entry.missed = { latest: call, count: 1, mixed: false };
		}
		grouped.set(call.peer, entry);
	}
	return grouped;
}

export function MissedLabel({ missed: { latest, count, mixed } }: { missed: Missed }) {
	const { t } = useTranslation();
	return (
		<span className="flex min-w-0 items-center gap-1 text-[#dc4141] text-sm">
			{latest.video ? (
				<VideoCameraFilled aria-hidden="true" />
			) : (
				<PhoneFilled className="rotate-[135deg]" aria-hidden="true" />
			)}
			<span className="truncate">
				{t(mixed ? "daily.missed" : latest.video ? "world.missedVideo" : "world.missedLabel")}
			</span>
			{count > 1 && <span>({count})</span>}
		</span>
	);
}

export function MissedActions({ call }: { call: Call }) {
	const { t } = useTranslation();
	const run = async (task: Promise<boolean>) => {
		if (!(await task.catch(() => false))) showToast({ type: "error", content: t("world.failed") });
	};
	return (
		<div className="flex shrink-0 items-center pr-1">
			<button
				type="button"
				className="min-h-11 px-2 text-[#07854b] text-sm"
				title={t(call.video ? "world.videoCall" : "world.call")}
				onClick={() => void run(startCall(call.peer, undefined, undefined, call.video))}
			>
				{t("world.redial")}
			</button>
			<button
				type="button"
				aria-label={t("world.dismiss")}
				className="size-10 text-lg text-neutral-500"
				onClick={() => void run(changeCall(call.id, "dismiss"))}
			>
				×
			</button>
		</div>
	);
}
