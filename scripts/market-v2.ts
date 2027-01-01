import { z } from "zod";
import { listing, packShape } from "./schema.ts";

const memberId = listing.shape.id;
const metadata = {
	tags: z.array(z.enum(["日常", "校园", "职场", "音乐", "旅行", "奇幻", "科幻", "历史", "悬疑", "运动"]))
		.max(4).refine(tags => new Set(tags).size === tags.length, "标签不能重复"),
	updatedAt: z.string().datetime({ precision: 0 }),
	cover: z.string().regex(/^covers\/[a-f0-9]{64}\.jpg$/).optional(),
};

export const marketPackV2 = packShape.extend({
	version: z.literal(2),
	...metadata,
	legacySlots: z.array(memberId).min(1).max(8).optional(),
	members: z.array(packShape.shape.members.element.extend({ memberId })).min(1).max(8),
	bonds: z.array(packShape.shape.bonds.element.extend({ a: memberId, b: memberId })).max(28),
}).superRefine((pack, ctx) => {
	if (pack.members.length > 1 && !pack.world)
		ctx.addIssue({ code: "custom", path: ["world"], message: "多人作品必须填写共同世界" });
	const ids = new Set<string>();
	pack.members.forEach(({ memberId }, i) => {
		if (ids.has(memberId)) ctx.addIssue({ code: "custom", path: ["members", i, "memberId"], message: "成员 ID 重复" });
		ids.add(memberId);
	});
	pack.legacySlots?.forEach((id, i, slots) => {
		if (!ids.has(id) || slots.indexOf(id) !== i)
			ctx.addIssue({ code: "custom", path: ["legacySlots", i], message: "旧序号须指向唯一且存在的成员 ID" });
	});
	const pairs = new Set<string>();
	pack.bonds.forEach((bond, i) => {
		for (const end of ["a", "b"] as const) {
			if (!ids.has(bond[end])) ctx.addIssue({ code: "custom", path: ["bonds", i, end], message: "未找到关系端点的成员 ID" });
		}
		const key = [bond.a, bond.b].sort().join(":");
		if (bond.a === bond.b || pairs.has(key))
			ctx.addIssue({ code: "custom", path: ["bonds", i], message: "不能与自己建立关系或重复关联同一对成员" });
		pairs.add(key);
	});
});

export type MarketPackV2 = z.infer<typeof marketPackV2>;
export const listingV2 = listing.omit({ avatar: true }).extend({
	...metadata,
	memberCount: z.number().int().min(1).max(8),
}).strict().refine(item => item.memberCount === item.faces.length, "人数与角色列表不一致");
export const catalogueV2 = z.object({
	version: z.literal(2),
	items: z.array(listingV2).max(5000),
}).strict().refine(v => new Set(v.items.map(item => item.id)).size === v.items.length, "分享码重复");

export function overviewV2(pack: MarketPackV2) {
	const { title, summary, author, world, tags, updatedAt, cover, members, bonds } = pack;
	return {
		title, summary, author, world, tags, updatedAt, cover,
		faces: members.map(member => member.name), memberCount: members.length, count: bonds.length,
	};
}
