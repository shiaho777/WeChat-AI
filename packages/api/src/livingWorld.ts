import { nanoid } from "nanoid";
import { z } from "zod";
import { hostedDecision, hostedRequest } from "../../shared/hostedActions";
import { insideHours } from "../../shared/hours";
import {
	type LifeResult,
	type LifeStream,
	type LifeTask,
	lifeRequest,
} from "../../shared/offlineLife";
import {
	type RoleplayRequest,
	chosenRest,
	contactChoice,
	reconsideration,
} from "../../shared/roleplayContext";
import { hours, zone } from "./noticeHours";

const minute = 60000;
export const lane = z.object({
	room: z.number().int().positive().optional(),
	peer: z.string().max(120).optional(),
	bonded: z.boolean().optional(),
	awake: hours.optional(),
	actions: z
		.array(z.enum(["comment", "like"]))
		.max(2)
		.optional(),
});
const limit = z.number().int().min(0).max(1000000);
const used = z.number().int().nonnegative().safe();
const worldAt = z.number().int().min(-8e15).max(8e15).optional();
export const allowance = z.object({ zone, worldAt, awake: hours.optional(), limit, used });
export const stream = z
	.object({
		zone,
		worldAt,
		personal: z
			.array(z.object({ actor: z.string().max(120), limit, used }))
			.max(256)
			.optional(),
		quiet: hours.optional(),
		daily: limit,
		used,
	})
	.refine((s) => (s.personal !== undefined ? s.daily === 0 : s.daily > 0));
type Timer = { actor: string; next: number; restUntil?: number; failures: number };
export type World = LifeStream & { day: string; timers: Timer[] };
export function shortStayAvailable(
	task: LifeTask,
	tasks: LifeTask[],
	done: LifeResult[],
	from: number,
	now: number,
) {
	const quota = task.allowance;
	if (
		done.some((r) => {
			if (!r.restMinutes) return false;
			const previous = tasks.find((t) => t.id === r.id);
			return (
				previous?.actor === task.actor &&
				from + (r.delay ?? previous.delay) + Math.ceil(r.restMinutes * minute) > now
			);
		})
	)
		return false;
	if (!quota) return true;
	const format = formatter(quota.zone);
	const local = (at: number) => format.format((quota.worldAt ?? from) + (at - from));
	if (
		quota.awake &&
		quota.awake.start !== quota.awake.end &&
		!insideHours(local(now).slice(11), quota.awake)
	)
		return false;
	if (!quota.limit) return true;
	const date = (at: number) => local(at).slice(0, 10);
	const today = date(now);
	let count = today === date(from) ? quota.used : 0;
	for (const result of done) {
		const previous = tasks.find((t) => t.id === result.id);
		if (
			previous?.actor === task.actor &&
			!result.uncharged &&
			date(from + (result.delay ?? previous.delay)) === today
		)
			count++;
	}
	return count < quota.limit;
}
const formatter = (zone: string) =>
	new Intl.DateTimeFormat("sv-SE", {
		timeZone: zone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
	});
export function startWorld(config: LifeStream, tasks: LifeTask[], now: number): World {
	return {
		...config,
		day: formatter(config.zone)
			.format(config.worldAt ?? now)
			.slice(0, 10),
		timers: [...new Set(tasks.map((t) => t.actor))].map((actor) => ({
			actor,
			next: now + Math.min(...tasks.filter((t) => t.actor === actor).map((t) => t.delay)),
			failures: 0,
		})),
	};
}
const sent = (r: LifeResult) => !r.failed && r.text !== "[[SKIP]]" && !!r.text;
type Option = {
	task: LifeTask;
	action: string;
	detail: string;
	parent?: string;
	exchange?: [string, string];
};
export function nextTurn(
	world: World,
	tasks: LifeTask[],
	done: LifeResult[],
	from: number,
	now: number,
) {
	const fmt = formatter(world.zone);
	const origin = world.worldAt ?? from;
	const when = fmt.format(origin + (now - from));
	const day = when.slice(0, 10);
	if (world.day !== day) {
		world.day = day;
		world.used = 0;
		for (const budget of world.personal ?? []) budget.used = 0;
	}
	const time = when.slice(11);
	if (!world.personal && world.used >= world.daily) return;
	const source = new Map(tasks.map((t) => [t.id, t]));
	const history = done.filter(sent).flatMap((r) => {
		const t = source.get(r.template!);
		return t ? [{ t, r }] : [];
	});
	const local = (r: LifeResult) => fmt.format(origin + r.delay!);
	const due = tasks.filter(
		(t) =>
			from + t.delay <= now &&
			(!t.lane?.awake ||
				t.lane.awake.start === t.lane.awake.end ||
				insideHours(time, t.lane.awake)),
	);
	for (const timer of world.timers.sort((a, b) => a.next - b.next)) {
		if (timer.next > now) break;
		const actor = timer.actor;
		const budget = world.personal?.find((p) => p.actor === actor);
		if (world.personal && (!budget || (budget.limit > 0 && budget.used >= budget.limit))) continue;
		const own = due.filter((t) => t.actor === actor);
		if (!own.length) continue;
		const mine = history.filter((h) => h.t.actor === actor);
		const id = nanoid();
		const charge = mine.reduce((s, h) => s + (h.r.cost ?? 0), 0);
		const actual = (t: LifeTask): LifeTask => ({
			...t,
			id,
			when,
			delay: now - from,
			parent: undefined,
			exchange: undefined,
			tools: t.tools ? { ...t.tools, cents: Math.max(0, t.tools.cents - charge) } : undefined,
		});
		const options: Option[] = [];
		const visible = history.filter(
			({ t }) =>
				t.actor === actor ||
				t.lane?.peer === actor ||
				(t.kind === "group" &&
					own.some((o) => o.kind === "group" && o.lane?.room === t.lane?.room)),
		);
		const routine = mine.findLast((h) => h.t.kind === "routine");
		const log = visible
			.filter(({ t }) => !["routine", "circle"].includes(t.kind))
			.slice(-20)
			.map(({ t, r }) => [
				local(r),
				t.actor === actor ? "自己" : t.name,
				t.kind,
				t.lane?.room ?? (t.lane?.peer && tasks.find((p) => p.actor === t.lane?.peer)?.name),
				t.kind === "meeting"
					? contactChoice(r.text)?.text
					: r.liked
						? "已经点了赞"
						: r.text.slice(0, 600),
				t.kind === "comment" && t.actor === actor
					? r.parent
						? history.find((h) => h.r.id === r.parent)?.r.text
						: t.context
					: undefined,
				t.actor === actor ? r.command : r.cost ? ["收到卡片", r.cost / 100] : undefined,
			]);
		let scene = "";
		if (routine) {
			const scenes = contactChoice(routine.r.text)?.scenes;
			if (Array.isArray(scenes))
				scene = JSON.stringify(
					scenes
						.filter(
							(s) =>
								s?.share === true &&
								typeof s.time === "string" &&
								s.time <= time &&
								local(routine.r).startsWith(day),
						)
						.slice(-3),
				).slice(0, 800);
		}
		for (const t of own) {
			const task = actual(t);
			const last = history.findLast((h) => h.t.id === t.id);
			if (
				(t.kind === "circle" || t.kind === "routine") &&
				done.some(
					(r) =>
						r.template === t.id &&
						r.text === "[[SKIP]]" &&
						!r.failed &&
						(t.kind === "circle" || local(r).startsWith(day)),
				)
			)
				continue;
			if (t.kind === "routine" || t.kind === "circle") {
				if (t.kind === "routine" ? last && local(last.r).startsWith(day) : last) continue;
				const previous = t.parent && history.findLast((h) => h.t.id === t.parent);
				if (t.parent && !previous) continue;
				if (t.kind === "routine" && last)
					task.context = JSON.stringify({
						上次生活: [local(last.r), last.r.text.slice(0, 1300)],
						最近互动: log.slice(-4),
					});
				if (previous) task.parent = previous.r.id;
				const request = lifeRequest(
					task,
					previous ? [{ ...previous.t, id: previous.r.id }] : [],
					previous ? [previous.r] : [],
				);
				if (!request) continue;
				return {
					id,
					timer,
					request,
					resolve(raw: string) {
						const text = raw.trim().slice(0, 3000);
						const valid =
							t.kind === "routine"
								? Array.isArray(contactChoice(text)?.scenes)
								: contactChoice(text)?.action === "speak";
						return {
							task: t,
							result: { id, template: t.id, text: valid ? text : "[[SKIP]]", parent: task.parent },
							minutes: valid ? 0 : undefined,
						};
					},
				};
			}
			if (t.kind === "group") {
				const previous = history.findLast(
					(h) => h.t.kind === "group" && h.t.lane?.room === t.lane?.room,
				);
				options.push({
					task: t,
					action: "group",
					detail: t.context,
					parent: previous && previous.t.actor !== actor ? previous.r.id : undefined,
				});
			} else if (t.kind === "meeting" || t.kind === "dialogue") {
				const peer = t.lane?.peer;
				const pair = history.filter(
					(h) =>
						h.t.kind === "meeting" &&
						((h.t.actor === actor && h.t.lane?.peer === peer) ||
							(h.t.actor === peer && h.t.lane?.peer === actor)),
				);
				const accepted = pair.find((h) => h.t.answering);
				if (t.kind === "dialogue") {
					if (!t.lane?.bonded && !accepted) continue;
					const prior = history.findLast(
						(h) => h.t.kind === "dialogue" && h.t.actor === peer && h.t.lane?.peer === actor,
					);
					options.push({
						task: t,
						action: "peer",
						detail: t.context,
						parent: prior?.r.id ?? accepted?.r.id,
						exchange: accepted?.r.exchange,
					});
				} else {
					if (accepted || pair.some((h) => h.t.actor === actor)) continue;
					const ask = pair.find((h) => !h.t.answering);
					if (t.answering && t.parent && (!ask || ask.t.id !== t.parent)) continue;
					if (ask && !t.answering) continue;
					let exchange = ask?.r.exchange;
					if (ask && now - from - ask.r.delay! < minute) continue;
					if (t.exchange && !exchange) {
						const room = source.get(t.exchange[0])?.lane?.room;
						const lines = history
							.filter((h) => h.t.kind === "group" && h.t.lane?.room === room)
							.slice(-2);
						if (
							lines.length !== 2 ||
							now - from - lines[1].r.delay! < minute ||
							lines[0].t.id !== t.exchange[0] ||
							lines[1].t.id !== t.exchange[1] ||
							lines[0].t.actor !== peer ||
							lines[1].t.actor !== actor
						)
							continue;
						exchange = [lines[0].r.id, lines[1].r.id];
					}
					options.push({
						task: t,
						action: "meet",
						detail: t.context + (ask ? contactChoice(ask.r.text)?.text : ""),
						parent: ask?.r.id,
						exchange,
					});
				}
			} else if (t.kind === "comment") {
				if (t.parent) {
					const post = history.findLast((h) => h.t.id === t.parent);
					if (post && !mine.some((h) => h.r.parent === post.r.id))
						options.push({
							task: t,
							action: "comment",
							detail: `${post.t.name}：${post.r.text}`,
							parent: post.r.id,
						});
				} else
					for (const action of t.lane?.actions ?? []) {
						if (!mine.some((h) => h.t.id === t.id && !!h.r.liked === (action === "like")))
							options.push({ task: t, action, detail: t.context });
					}
			} else if (!t.call || !last)
				options.push({
					task: t,
					action: t.call ? "call" : t.kind === "moment" ? "moment" : "send",
					detail: t.context,
				});
		}
		if (!options.length) continue;
		const first = options[0].task;
		const menu = options.map(({ task, action, detail }, i) => ({
			target: i + 1,
			action,
			资料时间: task.when,
			资料: detail,
			群编号: task.lane?.room,
			可选操作: task.tools
				? hostedRequest(
						{ ...actual(task), kind: task.kind === "dialogue" ? "initiative" : task.kind },
						[],
						[],
					)
						.request?.wechatTools?.replace("speak 群消息", "group 群消息")
						.replace("send 私聊", task.kind === "dialogue" ? "peer 私聊" : "send 私聊")
				: undefined,
		}));
		const request: RoleplayRequest = {
			purpose: "initiative",
			contactDecision: true,
			living: true,
			name: first.name,
			persona: first.persona,
			background: first.background,
			voice: first.voice,
			outputLimit: 320,
			messages: [
				{
					role: "user",
					content: JSON.stringify({
						现在: when,
						日常活跃时段: first.lane?.awake,
						已发生的日常: scene,
						你亲历的事: log,
						可选行动: menu,
					}),
				},
			],
		};
		return {
			id,
			timer,
			request,
			resolve(raw: string) {
				const c = contactChoice(raw);
				const minutes = reconsideration(c);
				const selected = Number.isInteger(c?.target)
					? options[c.target - 1]
					: options.filter((o) => o.action === c?.action).length === 1
						? options.find((o) => o.action === c.action)
						: undefined;
				const skip = {
					task: first,
					result: { id, template: first.id, text: "[[SKIP]]", restMinutes: chosenRest(c) },
					minutes: minutes || undefined,
				};
				if (!selected || selected.action !== c?.action) return skip;
				const { task: t, action, parent, exchange } = selected;
				const task = { ...actual(t), parent, answering: t.kind === "dialogue" && !!parent };
				const speak = ["group", "peer", "meet"].includes(action);
				const prepared: RoleplayRequest = {
					...request,
					offlineActions: speak
						? undefined
						: [action === "moment" || action === "like" || action === "comment" ? action : "send"],
				};
				const decision = hostedDecision(
					task,
					prepared,
					JSON.stringify({
						...c,
						action: speak ? "speak" : action === "call" ? "send" : action,
						add: action === "meet",
						engaged: c.engaged === true,
					}),
					task.tools,
				);
				if (
					(action === "meet" && contactChoice(decision.text)?.add !== true) ||
					!sent({ ...decision, id }) ||
					mine.slice(-12).some((h) => h.t.id === t.id && h.r.text === decision.text)
				)
					return skip;
				const result: LifeResult = {
					...decision,
					id,
					template: t.id,
					parent,
					exchange,
					publishedAs: undefined,
					reconsiderInMinutes: undefined,
				};
				return { task: t, result, minutes };
			},
		};
	}
}
export function afterTurn(
	world: World,
	tasks: LifeTask[],
	timer: Timer,
	task: LifeTask,
	r: LifeResult,
	now: number,
	minutes?: number,
) {
	world.used++;
	const budget = world.personal?.find((p) => p.actor === timer.actor);
	if (budget) budget.used++;
	timer.failures = r.failed ? timer.failures + 1 : 0;
	const fallback = r.failed
		? Math.min(360, 2 ** timer.failures)
		: budget
			? Math.ceil(1440 / (budget.limit || 12))
			: Math.max(1, Math.ceil((1440 * world.timers.length) / world.daily));
	const delay =
		minutes !== undefined && Number.isSafeInteger(Math.ceil(minutes * minute) + now)
			? minutes
			: fallback;
	timer.next = now + Math.max(15000, Math.ceil(delay * minute));
	timer.restUntil = r.restMinutes ? timer.next : undefined;
	if (!sent(r)) return;
	for (const other of world.timers) {
		if (other === timer || (other.restUntil ?? 0) > now) continue;
		if (
			task.lane?.peer === other.actor ||
			(task.kind === "group" &&
				tasks.some(
					(t) => t.actor === other.actor && t.kind === "group" && t.lane?.room === task.lane?.room,
				)) ||
			(task.kind === "moment" &&
				tasks.some((t) => t.actor === other.actor && t.parent === task.id && t.kind === "comment"))
		)
			other.next = Math.min(other.next, task.kind === "meeting" ? now + minute : now);
	}
}
