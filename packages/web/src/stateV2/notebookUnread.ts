import { appDB } from "@/db/appDatabase";
import atomWithDatabase from "./databaseAtom";
import { accountKey } from "./identity";

type Notices = Record<string, number>;
const key = accountKey("notebookUnread");
export const notebookUnreadAtom = atomWithDatabase<Notices>(key, {});

export async function recordNotebookArrival(owner: string, id: string, at: number) {
	const key = accountKey("notebookUnread", owner);
	const previous = (await appDB.state.get(key))?.value as Notices | undefined;
	await appDB.state.put({ key, value: { ...previous, [id]: at } });
}

export function markNotebookRead(through: number | string) {
	return appDB.transaction("rw", appDB.state, async () => {
		const current = (await appDB.state.get(key))?.value as Notices | undefined;
		if (!current) return;
		const entries = Object.entries(current);
		const keep = entries.filter(([id, at]) =>
			typeof through === "string" ? id !== through : at > through,
		);
		if (keep.length < entries.length)
			await appDB.state.put({ key, value: Object.fromEntries(keep) });
	});
}
