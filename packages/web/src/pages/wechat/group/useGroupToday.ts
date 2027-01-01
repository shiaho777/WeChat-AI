import { worldNow } from "@/stateV2/world";
import { useEffect, useState } from "react";
import { groupDateKey } from "./groupState";

export default function useGroupToday() {
	const [today, setToday] = useState(() => groupDateKey(worldNow()));
	useEffect(() => {
		const refresh = () => setToday(groupDateKey(worldNow()));
		const timer = window.setInterval(refresh, 60_000);
		document.addEventListener("visibilitychange", refresh);
		return () => {
			window.clearInterval(timer);
			document.removeEventListener("visibilitychange", refresh);
		};
	}, []);
	return today;
}
