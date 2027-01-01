import { z } from "zod";
const text = (max: number) => z.string().trim().max(max);
const required = (max: number) => text(max).min(1);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const keys = z.array(required(120)).max(32);
const lore = z
	.object({
		content: required(1200),
		keys,
		constant: z.boolean().optional(),
		caseSensitive: z.boolean().optional(),
		secondaryKeys: keys.optional(),
	})
	.strict();
const avatar = z
	.string()
	.max(65000)
	.regex(
		/^(?:data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*|\/portraits\/anime\/(?:levi|mikasa|eren|rem|light|l|sasuke)-avatar\.webp)$/,
	);
const member = z
	.object({
		name: required(80),
		avatar: avatar.optional(),
		persona: required(4000),
		background: text(1200).optional(),
		examples: text(2500).optional(),
		voice: z.enum(["natural", "dry", "lively", "warm", "deadpan", "affectionate"]).optional(),
		voiceCustom: text(800).optional(),
		voiceOriginals: z.array(text(350)).max(12).optional(),
		activeHours: z.object({ start: time, end: time }).strict().optional(),
		worldBook: z.array(lore).max(24).optional(),
	})
	.strict();
const index = z.number().int().min(0).max(7);
const bond = z
	.object({
		a: index,
		b: index,
		label: required(350),
		view: text(400),
		other: text(400),
		chat: z.boolean(),
	})
	.strict();
export const packShape = z
	.object({
		version: z.literal(1),
		title: required(50),
		author: required(30),
		summary: required(240),
		world: required(40).optional(),
		setting: text(400).optional(),
		members: z.array(member).min(1).max(8),
		bonds: z.array(bond).max(28),
	})
	.strict();
export const marketPack = packShape
	.superRefine((p, ctx) => {
		if (p.members.length > 1 && !p.world)
			ctx.addIssue({ code: "custom", path: ["world"], message: "多人作品必须填写共同世界" });
		const pairs = new Map<string, number>();
		p.bonds.forEach((relation, i) => {
			const { a, b } = relation;
			for (const end of ["a", "b"] as const) {
				if (relation[end] >= p.members.length)
					ctx.addIssue({ code: "custom", path: ["bonds", i, end], message: "成员编号越界，从 0 开始编号" });
			}
			if (a === b)
				ctx.addIssue({ code: "custom", path: ["bonds", i, "b"], message: "不能与自己建立关系" });
			const key = [a, b].sort().join("-");
			if (pairs.has(key))
				ctx.addIssue({ code: "custom", path: ["bonds", i], message: `与 bonds[${pairs.get(key)}] 重复，双方视角写在同一条关系内` });
			else pairs.set(key, i);
		});
	});
export type MarketPack = z.infer<typeof marketPack>;
export type Member = MarketPack["members"][number];
export const packBytes = 900000;
export const thumbnailBytes = 16 * 1024;
export function overview(pack: MarketPack) {
	return {
		title: pack.title,
		summary: pack.summary,
		author: pack.author,
		world: pack.world,
		faces: pack.members.map((m) => m.name),
		avatar: (pack.members[0].avatar?.length ?? 0) <= thumbnailBytes ? pack.members[0].avatar : undefined,
		count: pack.bonds.length,
	};
}
export const listing = z.object({
	id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/),
	revision: z.string().regex(/^[a-f0-9]{64}$/),
	title: required(50),
	summary: required(240),
	author: required(30),
	world: required(40).optional(),
	faces: z.array(required(80)).min(1).max(8),
	avatar: avatar.optional(),
	count: z.number().int().min(0).max(28),
});
export const catalogueBytes = 8 * 1024 * 1024;
export const catalogue = z
	.object({ version: z.literal(1), items: z.array(listing.strict()).max(5000) })
	.strict()
	.superRefine(({ items }, ctx) => {
		const ids = new Set<string>();
		items.forEach(({ id }, i) => {
			if (ids.has(id)) ctx.addIssue({ code: "custom", path: ["items", i, "id"], message: "分享码重复" });
			ids.add(id);
		});
	});
export type Listing = Omit<z.infer<typeof listing>, "revision">;
