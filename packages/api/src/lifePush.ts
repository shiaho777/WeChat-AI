import type { Database } from "bun:sqlite";
import { env } from "bun";
import { generateRequestDetails } from "web-push";
import { z } from "zod";
import {
	type CallAlarm,
	type LifeResult,
	type LifeTask,
	ringWindow,
} from "../../shared/offlineLife";
import type { NoticePolicy } from "./noticeHours";

const id = z.string().regex(/^[\w-]{12,64}$/);
function trustedEndpoint(value: string) {
	try {
		const url = new URL(value);
		if (
			url.protocol !== "https:" ||
			url.username ||
			url.password ||
			url.hash ||
			url.port ||
			url.pathname.length < 2
		)
			return false;
		const host = url.hostname;
		return (
			host === "fcm.googleapis.com" ||
			host === "updates.push.services.mozilla.com" ||
			host === "web.push.apple.com" ||
			host.endsWith(".push.apple.com") ||
			host.endsWith(".notify.windows.com")
		);
	} catch {
		return false;
	}
}
const subscription = z.object({
	endpoint: z.string().max(2048).refine(trustedEndpoint),
	keys: z.object({
		p256dh: z.string().regex(/^B[\w-]{86}$/),
		auth: z.string().regex(/^[\w-]{22}$/),
	}),
});
const settings = z.object({
	scope: id,
	preview: z.boolean(),
	moments: z.boolean(),
	subscription,
});
export const pushCommands = [
	z.object({ op: z.literal("pushKey"), token: id }),
	z.object({ op: z.literal("subscribe"), token: id, settings }),
	z.object({ op: z.literal("unsubscribe"), token: id }),
	z.object({ op: z.literal("test"), token: id }),
] as const;
type PushSettings = z.infer<typeof settings>;
type Notice = {
	kind: "call" | "test" | "group" | "initiative" | "moment" | "comment";
	scope: string;
	id: string;
	actor?: string;
	name?: string;
	body?: string;
	scheduled?: boolean;
	video?: boolean;
	at: number;
};
export type Transport = {
	publicKey: string;
	send: (sub: PushSettings["subscription"], payload: Notice) => Promise<number>;
};
export function webPushTransport(
	keys = {
		publicKey: env.WEB_PUSH_PUBLIC_KEY,
		privateKey: env.WEB_PUSH_PRIVATE_KEY,
		subject: env.WEB_PUSH_SUBJECT,
	},
	request = fetch,
): Transport | undefined {
	const { publicKey, privateKey, subject } = keys;
	if (
		!publicKey ||
		!privateKey ||
		!subject ||
		!/^B[\w-]{86}$/.test(publicKey) ||
		!/^[-\w]{43}$/.test(privateKey) ||
		!/^(mailto:|https:\/\/)/.test(subject)
	)
		return;
	return {
		publicKey,
		send: async (sub, payload) => {
			const details = generateRequestDetails(sub, JSON.stringify(payload), {
				vapidDetails: { publicKey, privateKey, subject },
				TTL: payload.kind === "call" ? ringWindow / 1000 : payload.kind === "test" ? 60 : 1800,
				urgency: payload.kind === "call" || payload.kind === "initiative" ? "high" : "normal",
			});
			const response = await request(sub.endpoint, {
				method: "POST",
				headers: details.headers as HeadersInit,
				body: details.body,
				redirect: "error",
				signal: AbortSignal.timeout(9000),
			});
			await response.body?.cancel();
			return response.status;
		},
	};
}
function invite(
	target: PushSettings,
	task: Pick<CallAlarm, "actor" | "id" | "name" | "video">,
	at: number,
): Notice {
	return {
		kind: "call",
		...(task.video ? { video: true } : {}),
		id: task.id,
		scope: target.scope,
		actor: task.actor,
		at,
		...(target.preview ? { name: task.name.slice(0, 60) } : {}),
	};
}
function notice(
	target: PushSettings,
	task: LifeTask,
	entry: LifeResult,
	at: number,
): Notice | undefined {
	const text = entry.text.trim();
	const kind = entry.publishedAs ?? task.kind;
	if (
		!task.notify ||
		entry.liked ||
		entry.failed ||
		!text ||
		text.includes("[[SKIP]]") ||
		text.includes("[状态:") ||
		/^[\[{]/.test(text) ||
		text.length > (kind === "comment" ? 160 : 600)
	)
		return;
	if (
		kind !== "initiative" &&
		kind !== "group" &&
		!(target.moments && (kind === "moment" || kind === "comment"))
	)
		return;
	if (task.call) return invite(target, task, at);
	return {
		kind,
		id: task.id,
		scope: target.scope,
		actor: task.actor,
		at,
		...(target.preview
			? {
					name: (task.tools?.group?.name ?? task.name).slice(0, 60),
					body: (kind === "group" ? `${task.name}：${text}` : text)
						.replace(/\s+/g, " ")
						.slice(0, 100),
				}
			: {}),
	};
}
type Pending = {
	token: string;
	revision: string;
	id: string;
	at: number;
	attempt: number;
	alarm: string | null;
	settings: string;
	tasks: string;
	results: string;
};
export function lifePush(
	db: Database,
	clock: () => number,
	policy: NoticePolicy,
	transport?: Transport,
) {
	db.exec(`
 CREATE TABLE IF NOT EXISTS life_push (token TEXT PRIMARY KEY,settings TEXT NOT NULL,lastTest INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS life_alert (token TEXT,revision TEXT,id TEXT,at INTEGER,due INTEGER,attempt INTEGER DEFAULT 0, PRIMARY KEY(token,revision,id));
 CREATE TRIGGER IF NOT EXISTS remove_push AFTER DELETE ON life BEGIN
 DELETE FROM life_push WHERE token=old.token;
 DELETE FROM life_alert WHERE token=old.token;
 END;
 DROP TRIGGER IF EXISTS remove_alert;
 CREATE TRIGGER remove_alert AFTER UPDATE OF tasks ON life WHEN old.revision<>new.revision OR new.tasks='[]' BEGIN
 DELETE FROM life_alert WHERE token=old.token;
 END;
 `);
	if (
		!db
			.query<{ name: string }, []>("PRAGMA table_info(life_alert)")
			.all()
			.some((c) => c.name === "alarm")
	)
		db.exec("ALTER TABLE life_alert ADD COLUMN alarm TEXT");
	function schedule(token: string, revision: string, alarms: CallAlarm[]) {
		if (!transport || !read(token)) return;
		for (const alarm of alarms) {
			const at = clock() + alarm.delay;
			db.run(
				"INSERT OR IGNORE INTO life_alert(token,revision,id,at,due,alarm) VALUES (?,?,?,?,?,?)",
				[token, revision, alarm.id, at, at, JSON.stringify(alarm)],
			);
		}
	}
	const clear = (token: string) => {
		db.run("DELETE FROM life_push WHERE token=?", [token]);
		db.run("DELETE FROM life_alert WHERE token=?", [token]);
	};
	const read = (token: string) =>
		db
			.query<{ settings: string; lastTest: number }, [string]>(
				"SELECT * FROM life_push WHERE token=?",
			)
			.get(token);
	async function deliver(token: string, raw: string, payload: Notice) {
		if (!transport) return 503;
		const target: PushSettings = JSON.parse(raw);
		const code = await transport.send(target.subscription, payload).catch(() => 503);
		if ((code === 404 || code === 410) && read(token)?.settings === raw) clear(token);
		return code;
	}
	async function handle(
		input: z.infer<(typeof pushCommands)[number]>,
		set: { status?: number | string },
	) {
		const { token, op } = input;
		if (op === "unsubscribe") {
			clear(token);
			return { ok: true };
		}
		if (!transport) {
			set.status = 503;
			return { error: "disabled" };
		}
		if (op === "pushKey") return { publicKey: transport.publicKey, subscribed: !!read(token) };
		if (op === "subscribe") {
			db.run(
				"INSERT INTO life_push(token,settings) VALUES(?,?) ON CONFLICT(token) DO UPDATE SET settings=excluded.settings",
				[token, JSON.stringify(input.settings)],
			);
			return { ok: true };
		}
		const prior = read(token);
		if (!prior) {
			set.status = 410;
			return { error: "expired" };
		}
		if (prior.lastTest && clock() - prior.lastTest < 15000) {
			set.status = 429;
			return { error: "wait" };
		}
		db.run("UPDATE life_push SET lastTest=? WHERE token=?", [clock(), token]);
		const response = await deliver(token, prior.settings, {
			kind: "test",
			id: "test",
			at: clock(),
			scope: JSON.parse(prior.settings).scope,
		});
		if (response < 200 || response >= 300) {
			set.status = response === 410 || response === 404 ? 410 : 502;
			return { error: "delivery" };
		}
		return { ok: true };
	}
	function enqueue(token: string, revision: string, task: LifeTask, result: LifeResult) {
		const target = read(token);
		if (
			!transport ||
			!target ||
			policy.muted(token, clock(), clock()) ||
			!notice(JSON.parse(target.settings), task, result, clock())
		)
			return;
		db.run("INSERT OR IGNORE INTO life_alert(token,revision,id,at,due) VALUES (?,?,?,?,?)", [
			token,
			revision,
			task.id,
			clock(),
			clock(),
		]);
	}
	async function dispatch() {
		if (!transport) return;
		const pending = db
			.query<Pending, [number]>(
				"SELECT q.*,p.settings,l.results,l.tasks FROM life_alert q JOIN life_push p ON q.token=p.token JOIN life l ON l.token=q.token AND l.revision=q.revision WHERE q.due<=? ORDER BY q.due LIMIT 6",
			)
			.all(clock());
		await Promise.all(
			pending.map(async (row) => {
				const params = [row.token, row.revision, row.id];
				const match = " WHERE token=? AND revision=? AND id=?";
				if (
					!db.run(`UPDATE life_alert SET due=?,attempt=attempt+1${match} AND attempt=?`, [
						clock() + 60000,
						...params,
						row.attempt,
					]).changes
				)
					return;
				const result = (JSON.parse(row.results) as LifeResult[]).find((t) => t.id === row.id);
				const template = (JSON.parse(row.tasks) as LifeTask[]).find(
					(t) => t.id === (result?.template ?? row.id),
				);
				const task = template && { ...template, id: row.id };
				const target = JSON.parse(row.settings);
				const payload = row.alarm
					? { ...invite(target, JSON.parse(row.alarm), row.at), scheduled: true }
					: task && result && notice(target, task, result, row.at);
				if (
					payload &&
					!policy.muted(row.token, row.at, clock()) &&
					clock() - row.at < (payload.kind === "call" ? ringWindow : 10 * 60000)
				) {
					const code = await deliver(row.token, row.settings, payload);
					if ((code >= 500 || code === 429) && row.attempt < 2) {
						if (payload.kind === "call")
							db.run(`UPDATE life_alert SET due=?${match}`, [clock() + 15000, ...params]);
						return;
					}
				}
				db.run(`DELETE FROM life_alert${match}`, params);
			}),
		);
	}
	return { schedule, enqueue, dispatch, handle, subscribed: (token: string) => !!read(token) };
}
