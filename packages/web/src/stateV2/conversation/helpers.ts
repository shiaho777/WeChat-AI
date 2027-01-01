import { worldNow } from "@/stateV2/world";
import dayjs from "dayjs";
import type { TConversationItem } from "./typing";

export const fromLastGenerateUpperText = (list: TConversationItem[], at = worldNow()) => {
	const last = list[list.length - 1];
	let upperText: undefined | string;
	if (!last || !last.sendTimestamp) upperText = dayjs(at).format("HH:mm");
	if (last?.sendTimestamp && dayjs(at).diff(last.sendTimestamp, "minute") >= 4) {
		upperText = dayjs(at).format("HH:mm");
	}
	return upperText;
};
