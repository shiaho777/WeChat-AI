import { Database } from "bun:sqlite";
import { generateText } from "ai";
import { env } from "bun";
import { Elysia } from "elysia";
import { rateLimit } from "elysia-rate-limit";
import { nanoid } from "nanoid";
import { z } from "zod";
import { hostedDecision, hostedRequest } from "../../shared/hostedActions";
import {
	type LifeResult,
	type LifeTask,
	lifeDelay,
	lifeHorizon,
	lifeLimit,
	type lifeRequest,
	nextLifeTask,
} from "../../shared/offlineLife";
import { compileRoleplaySystem } from "../../shared/roleplayContext";
import { type Transport, lifePush, pushCommands, webPushTransport } from "./lifePush";
import {
	stream,
	type World,
	afterTurn,
	allowance,
	lane,
	nextTurn,
	shortStayAvailable,
	startWorld,
} from "./livingWorld";
import { noticeHours, silence } from "./noticeHours";
import { openai } from "./provider";
import { type Delivery, voipCommand, voipQueue } from "./voip";

const id = z.string().regex(/^[\w-]{12,64}$/);
const offset = z
	.number()
	.int()
	.min(lifeDelay)
	.max(lifeHorizon + 1);
const follow = z
	.object({
		ids: z.array(id).max(lifeLimit - 1),
		limit: z.number().int().min(1).max(lifeLimit),
		actions: z
			.array(z.enum(["like", "comment", "send", "moment"]))
			.min(1)
			.max(4),
		windows: z
			.array(z.tuple([offset, offset]))
			.min(1)
			.max(16),
	})
	.strict();
const task = z
	.object({
		lane: lane.optional(),
		allowance: allowance.optional(),
		id,
		delay: z.number().int().min(0).max(8000000000000000),
		kind: z.enum([
			"dialogue",
			"group",
			"meeting",
			"initiative",
			"moment",
			"circle",
			"comment",
			"routine",
		]),
		name: z.string().min(1).max(120),
		actor: z.string().max(120),
		persona: z.string().min(1).max(4000),
		background: z.string().max(2000).optional(),
		voice: z.string().max(1200).optional(),
		when: z.string().max(40),
		context: z.string().max(8000),
		parent: id.optional(),
		exchange: z.tuple([id, id]).optional(),
		answering: z.boolean().optional(),
		tools: z
			.object({
				social: z.boolean(),
				friends: z.array(z.string().max(50)).max(12),
				cents: z.number().int().min(0).max(100000000),
				group: z
					.object({
						name: z.string().max(120),
						manager: z.boolean(),
						seats: z.number().int().min(1).max(8),
					})
					.strict()
					.optional(),
			})
			.strict()
			.optional(),
		follow: follow.optional(),
		share: z.enum(["both", "chat"]).optional(),
		notify: z.boolean().optional(),
		call: z.boolean().optional(),
		video: z.boolean().optional(),
	})
	.strict();
const alarm = z.object({
	video: z.boolean().optional(),
	id,
	actor: z.string().min(1).max(120),
	name: z.string().max(120),
	delay: z.number().int().positive().max(lifeHorizon),
});
const command = z.discriminatedUnion("op", [
	z.object({ op: z.literal("pair"), code: z.string().max(256) }),
	z.object({
		op: z.literal("arm"),
		token: id,
		revision: id,
		tasks: z.array(task).max(256),
		stream: stream.optional(),
		silence: silence.optional(),
		alarms: z.array(alarm).max(lifeLimit).optional(),
	}),
	z.object({ op: z.literal("depart"), token: id, revision: id }),
	z.object({ op: z.literal("collect"), token: id }),
	z.object({ op: z.literal("clear"), token: id }),
	z.object({ op: z.literal("ack"), token: id, revision: id }),
	z.object({ op: z.literal("revoke"), token: id }),
	voipCommand,
	...pushCommands,
]);
type Device = {
	expires: number;
	token: string;
	revision: string;
	armed: number;
	tasks: string;
	results: string;
	running: string;
	updated: number;
};
type Generate = (
	request: NonNullable<ReturnType<typeof lifeRequest>>,
	signal: AbortSignal,
) => Promise<Omit<LifeResult, "id">>;
const generate: Generate = async (request, signal) => {
	const model = env.OPENAI_model ?? "gpt-3.5-turbo";
	const reply = await generateText({
		model: openai(model),
		system: compileRoleplaySystem(request),
		messages: request.messages,
		maxTokens: request.outputLimit,
		maxRetries: 0,
		abortSignal: signal,
	});
	return {
		text: reply.text,
		model,
		input: reply.usage.promptTokens,
		output: reply.usage.completionTokens,
	};
};

export function lifeService(
	file: string,
	code: string,
	complete = generate,
	clock = Date.now,
	injectServer?: () => Elysia["server"],
	transport?: Transport,
	deliver?: Delivery,
) {
	const db = new Database(file, { create: true });
	db.exec(
		"PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS life (token TEXT PRIMARY KEY,revision TEXT DEFAULT '',armed INTEGER DEFAULT 0,tasks TEXT DEFAULT '[]',results TEXT DEFAULT '[]',running TEXT DEFAULT '',expires INTEGER DEFAULT 0,updated INTEGER)",
	);
	db.exec(`CREATE TABLE IF NOT EXISTS life_world(token TEXT PRIMARY KEY, state TEXT, ready INTEGER);
 CREATE TRIGGER IF NOT EXISTS erase_world AFTER DELETE ON life BEGIN DELETE FROM life_world WHERE token=old.token; END;
 CREATE TRIGGER IF NOT EXISTS reset_world AFTER UPDATE OF tasks ON life WHEN old.revision<>new.revision OR new.tasks='[]' BEGIN DELETE FROM life_world WHERE token=old.token; END;`);
	const alerts = noticeHours(db);
	const voip = voipQueue(db, clock, alerts.voip, deliver);
	const push = lifePush(db, clock, alerts.push, transport);
	const get = (token: string) =>
		db.query<Device, [string]>("SELECT * FROM life WHERE token=?").get(token);
	const active = new Map<string, AbortController>();
	function clear(token: string) {
		active.get(token)?.abort();
		db.run(
			"UPDATE life SET armed=0,tasks='[]',results='[]',revision='',running='',expires=0,updated=? WHERE token=?",
			[clock(), token],
		);
	}
	function purge() {
		db.run("DELETE FROM life WHERE expires<>-1 AND updated<?", [clock() - 30 * lifeHorizon]);
		db.run(
			"UPDATE life SET armed=0,tasks='[]',results='[]',revision='',running='' WHERE revision<>'' AND expires>=0 AND expires<=?",
			[clock()],
		);
	}
	async function live(row: Device, now: number, state: string) {
		const world = JSON.parse(state) as World;
		const tasks = JSON.parse(row.tasks) as LifeTask[];
		const done = JSON.parse(row.results) as LifeResult[];
		const turn = nextTurn(world, tasks, done, row.armed, now);
		if (!turn) {
			db.run("UPDATE life_world SET ready=? WHERE token=? AND state=?", [
				Math.max(
					now + 15000,
					Math.min(Math.ceil((now + 1) / 60000) * 60000, ...world.timers.map((t) => t.next)),
				),
				row.token,
				state,
			]);
			return false;
		}
		const { timer, id, request } = turn;
		if (
			!db.run(
				"UPDATE life SET running=?,updated=? WHERE token=? AND revision=? AND updated=? AND armed>0 AND running=?",
				[id, now, row.token, row.revision, row.updated, row.running],
			).changes
		)
			return false;
		const controller = new AbortController();
		active.set(row.token, controller);
		const timeout = setTimeout(() => controller.abort(), 40000);
		let task = tasks.find((t) => t.actor === timer.actor)!;
		let result: LifeResult = { id, template: task.id, text: "[[SKIP]]", failed: true };
		let minutes: number | undefined;
		try {
			const reply = await complete(request, controller.signal);
			if (!controller.signal.aborted) {
				const choice = turn.resolve(reply.text);
				task = choice.task;
				result = { model: reply.model, input: reply.input, output: reply.output, ...choice.result };
				minutes = choice.minutes;
			}
		} catch {
		} finally {
			clearTimeout(timeout);
			active.delete(row.token);
		}
		result.elapsed = clock() - now;
		result.delay = now - row.armed;
		afterTurn(world, tasks, timer, task, result, now, minutes);
		db.transaction(() => {
			const saved = db.run(
				"UPDATE life SET running='',updated=?,results=json_insert(results,'$[#]',json(?)) WHERE token=? AND revision=? AND running=?",
				[clock(), JSON.stringify(result), row.token, row.revision, id],
			);
			if (!saved.changes) return;
			db.run("UPDATE life_world SET state=?,ready=? WHERE token=?", [
				JSON.stringify(world),
				Math.min(...world.timers.map((t) => t.next), Math.ceil((clock() + 1) / 60000) * 60000),
				row.token,
			]);
			push.enqueue(row.token, row.revision, { ...task, id }, result);
		})();
		await push.dispatch();
		return true;
	}
	async function tick() {
		purge();
		await Promise.all([voip.tick(), push.dispatch()]);
		if (active.size >= 3) return;
		const now = clock();
		const rows = db
			.query<Device & { state?: string }, [number, number]>(
				"SELECT l.*,w.state FROM life l LEFT JOIN life_world w ON w.token=l.token WHERE l.armed>0 AND ((w.state IS NULL AND l.armed<=?) OR w.ready<=?) ORDER BY l.updated LIMIT 128",
			)
			.all(now - lifeDelay, now);
		for (const row of rows) {
			if (active.has(row.token) || (row.running && row.updated > now - 90000)) continue;
			if (row.state) {
				if (await live(row, now, row.state)) return;
				continue;
			}
			const tasks: LifeTask[] = JSON.parse(row.tasks);
			const done: LifeResult[] = JSON.parse(row.results);
			const next = tasks[done.length];
			if (!next || row.armed + next.delay > now) continue;
			if (row.running && row.updated > now - 90000) continue;
			const reserved = { id: next.id, text: "", failed: true };
			const { request, tools } = hostedRequest(next, tasks, done);
			const inside = (at: number) =>
				!next.follow ||
				next.follow.windows.some(([a, b]) => at - row.armed >= a && at - row.armed < b);
			const stale = !inside(now) || now - row.armed - next.delay > 20 * 60000 || !!row.running;
			const result = db.run(
				"UPDATE life SET running=?,updated=? WHERE token=? AND revision=? AND updated=? AND armed>0",
				[next.id, now, row.token, row.revision, row.updated],
			);
			if (!result.changes) continue;
			const controller = new AbortController();
			active.set(row.token, controller);
			const timer = setTimeout(() => controller.abort(), 40000);
			let entry: LifeResult = reserved;
			try {
				if (!request || !shortStayAvailable(next, tasks, done, row.armed, now))
					entry = { id: next.id, text: "[[SKIP]]", uncharged: true };
				else if (stale && !row.running) entry = { ...reserved, uncharged: true };
				else if (!stale) {
					const reply = await complete(request, controller.signal);
					if (!controller.signal.aborted)
						entry = {
							...reply,
							...hostedDecision(next, request, reply.text, tools),
							id: next.id,
							elapsed: clock() - now,
						};
				}
			} catch {
			} finally {
				clearTimeout(timer);
				active.delete(row.token);
			}
			if (next.allowance) entry.delay = now - row.armed;
			if (next.follow) {
				if (!inside(clock())) entry = reserved;
				entry.delay = clock() - row.armed;
				entry.previous = next.previous;
			}
			if (next.call && !entry.failed) entry.rangAfter = clock() - row.armed;
			done.push(entry);
			const child = nextLifeTask(next, entry);
			if (
				child &&
				next.follow &&
				done.length < next.follow.limit &&
				shortStayAvailable(child, tasks, done, row.armed, row.armed + child.delay)
			) {
				const pending = tasks.splice(done.length);
				if (pending.length + done.length >= next.follow.limit) {
					const index = pending.findLastIndex(
						(t) => !t.call && !t.previous && !pending.some((p) => p.parent === t.id),
					);
					if (index >= 0) pending.splice(index, 1);
				}
				if (pending.length + done.length < next.follow.limit) pending.push(child);
				tasks.push(...pending.sort((a, b) => a.delay - b.delay));
			}
			db.transaction(() => {
				const saved = db.run(
					"UPDATE life SET tasks=?,results=?,updated=?,running='',armed=CASE WHEN ? THEN 0 ELSE armed END WHERE token=? AND revision=? AND running=?",
					[
						JSON.stringify(tasks),
						JSON.stringify(done),
						clock(),
						Number(done.length >= tasks.length),
						row.token,
						row.revision,
						next.id,
					],
				);
				if (saved.changes) push.enqueue(row.token, row.revision, next, entry);
			})();
			await push.dispatch();
			return;
		}
	}
	const api = new Elysia({ name: "offline-life" })
		.use(
			rateLimit({
				max: 40,
				duration: 60000,
				scoping: "scoped",
				injectServer,
				generator: (request, server) => server?.requestIP(request)?.address ?? "shared",
			}),
		)
		.post("/api/v1/life", ({ body, set }) => {
			set.headers["cache-control"] = "no-store";
			const parsed = command.safeParse(body);
			if (!parsed.success) {
				set.status = 400;
				return { error: "request" };
			}
			const input = parsed.data;
			if (input.op === "pair") {
				if (!code || code !== input.code) {
					set.status = 403;
					return { error: "denied" };
				}
				purge();
				if (db.query<{ n: number }, []>("SELECT COUNT(*) as n FROM life").get()!.n >= 128) {
					set.status = 429;
					return { error: "full" };
				}
				const token = nanoid(40);
				db.run("INSERT INTO life(token,updated) VALUES(?,?)", [token, clock()]);
				return { token };
			}
			if (input.op === "collect") purge();
			const row = get(input.token);
			if (!row) {
				set.status = 403;
				return { error: "denied" };
			}
			if (input.op === "depart") {
				if (row.revision === input.revision && row.armed)
					db.run("UPDATE life_world SET ready=? WHERE token=?", [clock(), row.token]);
				return { ok: true };
			}
			if (input.op === "voip") return voip.arm(input, set);
			if (input.op === "clear") voip.clear(input.token);
			if (
				input.op === "pushKey" ||
				input.op === "subscribe" ||
				input.op === "unsubscribe" ||
				input.op === "test"
			)
				return push.handle(input, set);
			if (input.op === "revoke") {
				active.get(row.token)?.abort();
				db.run("DELETE FROM life WHERE token=?", [row.token]);
			} else if (input.op === "clear" || (input.op === "ack" && input.revision === row.revision))
				clear(row.token);
			else if (input.op === "arm") {
				if (row.running || row.results !== "[]") {
					set.status = 409;
					return { error: "pending" };
				}
				const ids = input.tasks.flatMap((t) => [t.id, ...(t.follow?.ids ?? [])]);
				if (
					new Set(ids).size !== ids.length ||
					(input.stream?.personal &&
						(new Set(input.stream.personal.map((b) => b.actor)).size !==
							input.stream.personal.length ||
							input.tasks.some(
								(t) => !input.stream?.personal?.some((b) => b.actor === t.actor),
							))) ||
					(input.stream
						? input.tasks.some(
								(t) =>
									!t.lane ||
									t.follow ||
									(t.kind === "group" && !t.lane.room) ||
									(["meeting", "dialogue"].includes(t.kind) && !t.lane.peer),
							)
						: input.tasks.length > lifeLimit ||
							input.tasks.some((t) => t.delay < lifeDelay || t.delay > lifeHorizon || t.lane)) ||
					input.tasks.some(
						(t, i) =>
							(t.tools &&
								(t.call ||
									!!t.tools.group !== (t.kind === "group") ||
									!["dialogue", "group", "initiative", "comment"].includes(t.kind))) ||
							(t.kind === "group" && !t.tools?.group) ||
							(t.exchange &&
								(!["meeting", "dialogue"].includes(t.kind) ||
									t.exchange.some(
										(id) => !input.tasks.slice(0, i).some((r) => r.kind === "group" && r.id === id),
									))) ||
							(t.follow &&
								(t.call ||
									!["initiative", "comment"].includes(t.kind) ||
									t.follow.limit < input.tasks.length ||
									!t.follow.windows.some(([a, b]) => a <= t.delay && t.delay < b) ||
									t.follow.windows.some(
										([a, b], j, list) => b <= a || (j > 0 && list[j - 1][1] > a),
									) ||
									t.follow.actions.some((a) =>
										a === "moment"
											? t.kind !== "initiative" || t.share !== "both"
											: a !== "send" && t.kind !== "comment",
									))) ||
							(t.video && !t.call) ||
							(t.call && (t.kind !== "initiative" || !t.notify)) ||
							(!input.stream && i > 0 && t.delay - input.tasks[i - 1].delay < 60000),
					) ||
					(!input.stream && input.tasks.filter((t) => t.call).length > 1) ||
					input.alarms?.some((a, i, all) => i > 0 && a.delay - all[i - 1].delay < 60000)
				) {
					set.status = 400;
					return { error: "spacing" };
				}
				db.transaction(() => {
					db.run("UPDATE life SET revision=?,armed=?,tasks=?,updated=?,expires=? WHERE token=?", [
						input.revision,
						input.tasks.length ? clock() : 0,
						JSON.stringify(input.tasks),
						clock(),
						input.stream && input.tasks.length ? -1 : clock() + 2 * lifeHorizon,
						row.token,
					]);
					if (input.stream && input.tasks.length) {
						const state = startWorld(input.stream, input.tasks, clock());
						db.run("INSERT OR REPLACE INTO life_world(token,state,ready) VALUES (?,?,?)", [
							row.token,
							JSON.stringify(state),
							clock() + 120000,
						]);
					}
					alerts.push.set(
						row.token,
						input.silence ??
							(input.stream?.quiet
								? { zone: input.stream.zone, ...input.stream.quiet }
								: undefined),
					);
					push.schedule(row.token, input.revision, input.alarms ?? []);
				})();
			} else if (input.op === "collect") {
				active.get(row.token)?.abort();
				const results: LifeResult[] = JSON.parse(row.results);
				if (row.running && row.expires !== -1)
					results.push({ id: row.running, text: "", failed: true });
				db.run(
					"UPDATE life SET armed=0,tasks='[]',running='',results=?,expires=CASE WHEN expires=-1 AND ?=0 THEN ? ELSE expires END WHERE token=?",
					[JSON.stringify(results), results.length, clock() + 2 * lifeHorizon, row.token],
				);
				return { revision: row.revision, results };
			}
			return {
				ok: true,
				continuous: (input.op === "arm" && !!input.stream) || undefined,
				subscribed: push.subscribed(row.token),
			};
		});
	return { api, tick, close: () => db.close() };
}
export function offlineLife(injectServer: () => Elysia["server"]) {
	const hosted =
		env.OFFLINE_PAIR_CODE &&
		env.OFFLINE_PAIR_CODE.length >= 12 &&
		(env.OPENAI_apiKey || env.OPENAI_API_KEY)
			? lifeService(
					env.OFFLINE_DB_PATH || "offline-life.sqlite",
					env.OFFLINE_PAIR_CODE,
					generate,
					Date.now,
					injectServer,
					webPushTransport(),
				)
			: undefined;
	const plugin =
		hosted?.api ??
		new Elysia({ name: "offline-disabled" }).post("/api/v1/life", ({ set }) => {
			set.status = 503;
			return { error: "disabled" };
		});
	if (hosted)
		setInterval(
			() => void hosted.tick().catch(() => console.error("Offline life queue unavailable")),
			15000,
		);

	return plugin;
}
