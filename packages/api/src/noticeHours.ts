import type { Database } from "bun:sqlite";
import { z } from "zod";
import { insideHours } from "../../shared/hours";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const hours = z.object({ start: hhmm, end: hhmm });
export const zone = z
	.string()
	.max(80)
	.refine((zone) => {
		try {
			new Intl.DateTimeFormat("en", { timeZone: zone });
			return true;
		} catch {
			return false;
		}
	});

export const silence = hours.extend({ zone });
type Silence = z.infer<typeof silence>;
export function noticeHours(db: Database) {
	db.exec(`CREATE TABLE IF NOT EXISTS life_silence(token TEXT, channel TEXT, policy TEXT NOT NULL, PRIMARY KEY(token,channel));
	CREATE TRIGGER IF NOT EXISTS clear_silence AFTER DELETE ON life BEGIN DELETE FROM life_silence WHERE token=old.token; END;
	INSERT OR IGNORE INTO life_silence(token,channel,policy)
	SELECT token,'push',json_set(json_extract(state,'$.quiet'),'$.zone',json_extract(state,'$.zone')) FROM life_world WHERE json_type(state,'$.quiet')='object';`);
	const read = db.query<{ policy: string }, [string, string]>(
		"SELECT policy FROM life_silence WHERE token=? AND channel=?",
	);
	function channel(name: string) {
		return {
			set(token: string, plan?: Silence) {
				if (plan)
					db.run("INSERT OR REPLACE INTO life_silence(token,channel,policy) VALUES(?,?,?)", [
						token,
						name,
						JSON.stringify(plan),
					]);
				else db.run("DELETE FROM life_silence WHERE token=? AND channel=?", [token, name]);
			},
			muted(token: string, at: number, now: number) {
				const row = read.get(token, name);
				if (!row) return false;
				const plan: Silence = JSON.parse(row.policy);
				const clock = new Intl.DateTimeFormat("en-GB", {
					timeZone: plan.zone,
					hour: "2-digit",
					minute: "2-digit",
					hourCycle: "h23",
				});
				return insideHours(clock.format(at), plan) || insideHours(clock.format(now), plan);
			},
		};
	}
	return { push: channel("push"), voip: channel("voip") };
}
export type NoticePolicy = ReturnType<typeof noticeHours>["push"];
