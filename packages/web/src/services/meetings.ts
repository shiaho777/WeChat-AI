import { z } from "zod";

const short = z.string().trim().min(1).max(120);
export const meetingLog = z
	.array(
		z
			.object({
				members: z.tuple([z.string().min(1), z.string().min(1)]),
				stamp: z.string().length(32),
				at: z.number().finite().nonnegative(),
				state: z.enum(["asked", "declined", "passed"]),
				request: z.object({ text: short, view: short.optional() }).optional(),
			})
			.refine((m) => m.members[0] !== m.members[1] && (m.state === "asked") === !!m.request),
	)
	.max(128);
export type Meeting = z.infer<typeof meetingLog>[number];

const time = z.number().finite().nonnegative();
export const acquaintance = z
	.object({
		kind: z.enum(["moment", "group"]),
		source: z.string().min(1),
		first: z.string().min(1),
		second: z.string().min(1),
		sequences: z.tuple([z.number().int().positive(), z.number().int().positive()]).optional(),
		at: time,
		accepted: time,
	})
	.strict()
	.refine(
		(m) => m.at <= m.accepted && m.first !== m.second && (m.kind === "group") === !!m.sequences,
	);
export type Acquaintance = z.infer<typeof acquaintance>;
export const momentAction = z.enum(["keep", "delete", "private", "anonymize"]);
export type MomentAction = z.infer<typeof momentAction>;
export const momentOutcomes = z
	.array(
		z
			.object({
				actor: z.string().min(1),
				id: z.string().min(1),
				at: time,
				published: time,
				op: momentAction,
			})
			.strict(),
	)
	.max(64);
const followUp = z
	.object({
		message: z.string().min(1),
		at: time,
		reply: z.string().min(1).optional(),
		handled: z.literal(true).optional(),
	})
	.strict();
export const momentResponse = z
	.object({
		at: time,
		message: z.string().min(1).optional(),
		reply: z.string().min(1).optional(),
		resolution: z.object({ op: momentAction, at: time }).strict().optional(),
		followUp: followUp.optional(),
		view: short.optional(),
		lasting: z.literal(true).optional(),
		preference: z.enum(["ask", "omit", "fine"]).optional(),
	})
	.strict()
	.refine(
		(r) =>
			(!!r.message || (!r.reply && !r.preference && !r.resolution)) &&
			(!r.resolution || r.resolution.at >= r.at) &&
			(!r.followUp || (!!r.reply && r.followUp.at >= r.at && !!r.resolution)),
	);
export type MomentResponse = z.infer<typeof momentResponse>;
export const sharedMoment = z
	.object({
		id: z.string().min(1),
		actor: z.string().min(1),
		at: time,
		stamp: z.string().length(32),
		anonymous: z.literal(true).optional(),
		reviewAt: time.optional(),
		response: momentResponse.optional(),
	})
	.strict()
	.refine(
		(m) =>
			(m.reviewAt === undefined || m.reviewAt >= m.at) && (!m.response || m.response.at >= m.at),
	);
export type SharedMoment = z.infer<typeof sharedMoment>;

const momentNotice = z
	.object({
		at: time,
		state: z.enum(["missing", "edited", "returned"]),
		question: z.string().min(1).optional(),
		declined: z.literal(true).optional(),
		answer: z.string().min(1).optional(),
		considered: time.optional(),
		view: short.optional(),
		lasting: z.literal(true).optional(),
	})
	.strict()
	.refine(
		(n) =>
			(!n.declined || (!!n.question && !n.answer)) &&
			(!n.answer || n.question) &&
			(!n.considered || (n.answer && n.considered >= n.at)),
	);
export const momentSightings = z
	.array(
		z
			.object({
				id: z.string().min(1),
				actor: z.string().min(1),
				published: time,
				seen: time,
				via: z.enum(["read", "comment", "like"]),
				comment: z.string().min(1).optional(),
				stamp: z.string().length(32),
				changed: time.optional(),
				notice: momentNotice.optional(),
			})
			.strict()
			.refine(
				(m) =>
					m.published <= m.seen &&
					(m.via === "comment") === !!m.comment &&
					(m.changed === undefined || m.changed >= m.seen) &&
					(!m.notice || m.notice.at >= m.seen),
			),
	)
	.max(32);
export type MomentSighting = z.infer<typeof momentSightings>[number];
