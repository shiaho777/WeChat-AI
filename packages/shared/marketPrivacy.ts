import type { RefinementCtx } from "zod";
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

