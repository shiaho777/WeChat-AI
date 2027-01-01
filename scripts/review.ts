import { isDeepStrictEqual } from "node:util";
import type { RefinementCtx } from "zod";
import { marketPack, type MarketPack } from "./schema.ts";
import { marketPackV2, type MarketPackV2 } from "./market-v2.ts";

const sensitive = [
	[/[\w.+-]{1,64}@[\w.-]{1,253}\.[a-z]{2,}/i, "邮箱"],
	[/(?<!\d)1[3-9]\d[- ]?\d{4}[- ]?\d{4}(?!\d)/, "手机号"],
	[/(?:微信号?|微信ID|QQ号?|WeChat|wxid)\s*[:：=]\s*[a-z0-9_-]{5,}/i, "联系方式"],
	[/(?:api[ _-]?key|access[ _-]?token|密钥)\s*[:：=]\s*\S{6,}|\b(?:sk-|ghp_|github_pat_|Bearer\s+)[\w.-]{12,}/i, "访问密钥"],
] as const;

export function inspectPublicText(pack: unknown, ctx: RefinementCtx) {
	function inspect(value: unknown, path: (string | number)[]) {
		if (typeof value === "string") {
			const text = value.normalize("NFKC");
			for (const [pattern, label] of sensitive) {
				if (pattern.test(text)) ctx.addIssue({ code: "custom", path, message: `疑似${label}，请删除或改写后再公开` });
			}
		} else if (Array.isArray(value)) {
			value.forEach((v, i) => inspect(v, [...path, i]));
		} else if (value && typeof value === "object") {
			for (const [key, v] of Object.entries(value)) {
				if (key !== "avatar") inspect(v, [...path, key]);
			}
		}
	}
	inspect(pack, []);
}

export const submission = marketPack.superRefine(inspectPublicText);
export const submissionV2 = marketPackV2.superRefine(inspectPublicText);

export function reviewV2Update(before: MarketPackV2, after: MarketPackV2) {
	const errors: string[] = [];
	const warnings: string[] = [];
	const { updatedAt: oldTime, ...oldContent } = before;
	const { updatedAt: newTime, ...newContent } = after;
	if (isDeepStrictEqual(oldContent, newContent)) {
		if (newTime !== oldTime) errors.push("updatedAt：内容未变，请保留原更新时间");
	} else if (newTime <= oldTime) errors.push("updatedAt：内容已变，请记录新的 UTC 更新时间");
	before.legacySlots?.forEach((id, slot) => {
		if (after.legacySlots?.[slot] !== id) errors.push(`legacySlots[${slot}]：不能改绑或删除旧序号`);
	});
	for (const old of before.members) {
		const current = after.members.find(m => m.memberId === old.memberId);
		if (!current) errors.push(`members：不能移除或改写已有 ID ${old.memberId}，替换人物请换分享码`);
		else if (old.name !== current.name || old.persona !== current.persona || old.background !== current.background)
			warnings.push(`members：请核对 ${old.memberId} 的身份未被替换`);
	}
	return { errors, warnings };
}

export function reviewUpdate(before: MarketPack, after: MarketPack) {
	const errors: string[] = [];
	const warnings: string[] = [];
	if (after.members.length < before.members.length)
		errors.push("members：不可删除原成员；需要缩减阵容时请使用新分享码");

	before.members.forEach((old, i) => {
		const current = after.members[i];
		if (!current || isDeepStrictEqual(old, current)) return;
		// V1 没有稳定成员 ID；不能仅靠姓名认定改名或换人。
		const uniqueName = before.members.filter(m => m.name === old.name).length === 1;
		const moved = after.members.findIndex((member, j) => {
			if (j === i) return false;
			if (isDeepStrictEqual(member, old)) return true;
			return uniqueName && current.name !== old.name && member.name === old.name;
		});
		if (moved !== -1) {
			errors.push(`members[${i}]：原成员疑似移至 members[${moved}]，只可末尾追加；重排请使用新分享码`);
		} else if (current.name !== old.name || current.persona !== old.persona || current.background !== old.background) {
			warnings.push(`members[${i}]：${current.name !== old.name ? "改名" : "人设或背景改变"}，请人工核对是否仍为同一人；替换人物须使用新分享码`);
		}
	});

	const endpoints = (p: MarketPack) => p.bonds.map(({ a, b }) => `${a}→${b}`).sort();
	const previous = endpoints(before);
	const next = endpoints(after);
	if (!isDeepStrictEqual(previous, next))
		warnings.push(`bonds：关系端点从 [${previous.join(", ")}] 变为 [${next.join(", ")}]，请核对 view 和 other 的方向`);
	return { errors, warnings };
}
