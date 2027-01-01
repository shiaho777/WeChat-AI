import { type MarketPack, packBytes, thumbnailBytes } from "./schema.ts";
import type { MarketPackV2 } from "./market-v2.ts";
import { submission, submissionV2 } from "./review.ts";

const bytes = (value: string) => new TextEncoder().encode(value).byteLength;

export function prepareExport(source: MarketPack | MarketPackV2, slots = source.members.map((_, i) => i)) {
	if (!slots.length || new Set(slots).size !== slots.length || slots.some(i => !Number.isInteger(i) || !source.members[i]))
		throw Error("请选择有效且不重复的成员序号，从 0 开始");
	const order = new Map(slots.map((slot, i) => [slot, i]));
	let pack;
	if (source.version === 1) {
		const members = slots.map(i => source.members[i]);
		const bonds = source.bonds.filter(r => order.has(r.a) && order.has(r.b))
			.map(r => ({ ...r, a: order.get(r.a), b: order.get(r.b) }));
		pack = submission.parse({ ...source, members, bonds });
	} else {
		const members = slots.map(i => source.members[i]);
		const ids = new Set(members.map(m => m.memberId));
		const bonds = source.bonds.filter(r => ids.has(r.a) && ids.has(r.b));
		const subset = members.length !== source.members.length;
		pack = submissionV2.parse({
			...source, members, bonds,
			legacySlots: subset ? undefined : source.legacySlots,
			cover: subset ? undefined : source.cover,
		});
	}
	const json = JSON.stringify(pack, null, 2) + "\n";
	const size = bytes(json);
	if (size > packBytes) throw Error(`导出后 ${size} 字节，超过 ${packBytes} 字节，请精简内容或压缩头像`);
	const avatars = pack.members.map((m, i) => {
		const size = bytes(m.avatar ?? "");
		const kind = !m.avatar ? "无头像" : m.avatar.startsWith("/") ? "客户端内置头像" : "内嵌 JPEG";
		const omitted = i === 0 && pack.version === 1 && size > thumbnailBytes;
		return { kind, size, omitted };
	});
	return { pack, json, size, avatars };
}
