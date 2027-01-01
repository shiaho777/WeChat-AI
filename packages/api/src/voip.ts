import type { Database } from "bun:sqlite";
import { createPrivateKey, sign } from "node:crypto";
import { connect } from "node:http2";
import { z } from "zod";
import { ringWindow } from "../../shared/offlineLife";
import { type NoticePolicy, silence } from "./noticeHours";

const id = z.string().regex(/^[\w-]{12,64}$/);
export const voipCommand = z
	.object({
		op: z.literal("voip"),
		silence: silence.optional(),
		token: id,
		apns: z
			.string()
			.regex(/^[0-9a-f]{32,256}$/)
			.optional(),
		calls: z.array(z.object({ id, at: z.number().int().positive() }).strict()).max(32),
	})
	.strict();
type Invite = { id: string; at: number; apns: string };
export type Delivery = (invite: Invite) => Promise<number>;
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
export function appleDelivery(env = process.env): Delivery | undefined {
	const {
		APNS_TEAM_ID: team,
		APNS_KEY_ID: kid,
		APNS_PRIVATE_KEY: key,
		APNS_BUNDLE_ID: bundle,
	} = env;
	if (!team || !kid || !key || !bundle) return;
	const url =
		env.APNS_ENVIRONMENT === "production"
			? "https://api.push.apple.com"
			: "https://api.sandbox.push.apple.com";
	let jwt = "";
	let issued = 0;
	return async ({ id, at, apns }) => {
		const now = Math.floor(Date.now() / 1000);
		if (!jwt || now - issued >= 2700) {
			const value = `${encode({ alg: "ES256", kid })}.${encode({ iss: team, iat: now })}`;
			const signature = sign("sha256", Buffer.from(value), {
				key: createPrivateKey(key.replace(/\\n/g, "\n")),
				dsaEncoding: "ieee-p1363",
			});
			jwt = `${value}.${signature.toString("base64url")}`;
			issued = now;
		}
		return new Promise<number>((resolve) => {
			const client = connect(url);
			const finish = (code: number) => {
				clearTimeout(timer);
				client.destroy();
				resolve(code);
			};
			const timer = setTimeout(() => finish(503), 9000);
			client.on("error", () => finish(503));
			client.once("connect", () => {
				try {
					const stream = client.request({
						":method": "POST",
						":path": `/3/device/${apns}`,
						authorization: `bearer ${jwt}`,
						"apns-push-type": "voip",
						"apns-topic": `${bundle}.voip`,
						"apns-priority": "10",
						"apns-expiration": "0",
						"apns-collapse-id": id,
					});
					stream.on("error", () => finish(503));
					stream.once("response", (headers) => finish(Number(headers[":status"]) || 503));
					stream.end(JSON.stringify({ aps: {}, id, at }));
				} catch {
					finish(503);
				}
			});
		});
	};
}
export function voipQueue(
	db: Database,
	clock: () => number,
	policy: NoticePolicy,
	send = appleDelivery(),
) {
	db.exec(`
 CREATE TABLE IF NOT EXISTS voip(token TEXT,id TEXT,apns TEXT,at INTEGER,due INTEGER,attempt INTEGER DEFAULT 0,PRIMARY KEY(token,id));
 CREATE TRIGGER IF NOT EXISTS drop_voip AFTER DELETE ON life BEGIN DELETE FROM voip WHERE token=old.token; END;
 `);
	const clear = (token: string) => db.run("DELETE FROM voip WHERE token=?", [token]);
	function arm(input: z.infer<typeof voipCommand>, set: { status?: number | string }) {
		const { token, calls, apns } = input;
		if (!apns) {
			clear(token);
			return { ok: true };
		}
		if (!send) {
			set.status = 503;
			return { error: "disabled" };
		}
		const now = clock();
		if (
			calls.some(
				(c, i) =>
					c.at <= now - ringWindow ||
					c.at > now + 366 * 86400000 ||
					(i > 0 && c.at - calls[i - 1].at < 60000),
			) ||
			new Set(calls.map((c) => c.id)).size !== calls.length
		) {
			set.status = 400;
			return { error: "timing" };
		}
		db.transaction(() => {
			policy.set(token, input.silence);
			db.run("DELETE FROM voip WHERE apns=? AND token<>?", [apns, token]);
			const old = db
				.query<{ id: string }, [string]>("SELECT id FROM voip WHERE token=?")
				.all(token);
			for (const c of old)
				if (!calls.some((a) => a.id === c.id))
					db.run("DELETE FROM voip WHERE token=? AND id=?", [token, c.id]);
			for (const c of calls)
				db.run(
					"INSERT INTO voip(token,id,apns,at,due) VALUES(?,?,?,?,?) ON CONFLICT(token,id) DO UPDATE SET apns=excluded.apns",
					[token, c.id, apns, c.at, c.at],
				);
		})();
		return { ok: true };
	}
	async function tick() {
		if (!send) return;
		const now = clock();
		db.run("DELETE FROM voip WHERE at<=?", [now - ringWindow]);
		const batch = db
			.query<Invite & { token: string; attempt: number }, [number]>(
				"SELECT * FROM voip WHERE due<=? ORDER BY due LIMIT 8",
			)
			.all(now);
		await Promise.all(
			batch.map(async (row) => {
				const args = [row.token, row.id, row.at, row.apns];
				const match = " WHERE token=? AND id=? AND at=? AND apns=?";
				if (
					!db.run(`UPDATE voip SET due=?,attempt=attempt+1${match} AND due<=?`, [
						now + ringWindow,
						...args,
						now,
					]).changes
				)
					return;
				if (policy.muted(row.token, row.at, now)) {
					db.run(`DELETE FROM voip${match}`, args);
					return;
				}
				const code = await send({ id: row.id, at: row.at, apns: row.apns }).catch(() => 503);
				if (code === 410) db.run("DELETE FROM voip WHERE apns=?", [row.apns]);
				else if ((code >= 500 || code === 429) && row.attempt < 2)
					db.run(`UPDATE voip SET due=?${match}`, [clock() + 12000, ...args]);
			}),
		);
	}
	return { arm, tick, clear };
}
