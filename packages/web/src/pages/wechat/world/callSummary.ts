import { type Call, isVideoSession } from "@/services/virtualCalls";
import type { TFunction } from "i18next";

export const duration = (seconds: number) =>
	[Math.floor(seconds / 60), seconds % 60].map((v) => String(v).padStart(2, "0")).join(":");

export function callSummary(call: Call, t: TFunction) {
	const initial = t(call.video ? "world.videoCall" : "world.call");
	const kind =
		call.mediaMode && isVideoSession(call) !== !!call.video
			? `${initial} → ${t(isVideoSession(call) ? "world.videoCall" : "world.call")}`
			: initial;
	const state =
		call.state === "ended" && call.seconds !== undefined
			? duration(call.seconds)
			: t(`world.${call.state}`);
	return `${kind} · ${state}`;
}
