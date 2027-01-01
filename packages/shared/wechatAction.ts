const options = ["all", "chatsOnly", "hideFriendPosts", "hideMyPosts"] as const;
export type Catalog = {
	actor: string;
	intro?: string;
	rooms: { id: string; revision: number; manager: boolean }[];
	friends: string[];
	group?: string;
	available: number;
	prior: string[];
};
export type RoleAction = { actor: string; group?: string } & (
	| { op: "card"; contact: string }
	| { op: "remark"; value: string }
	| { op: "privacy"; value: (typeof options)[number] }
	| { op: "block" }
	| { op: "connect"; contact: string; words: string }
	| { op: "announcement" | "alias" | "invite"; room: string; revision: number; value: string }
	| { op: "transfer" | "redPacket" | "expense"; cents: number; note: string; shares: number }
);
const walletCents = (value: string) =>
	/^\d{1,10}(?:\.\d{0,2})?$/.test(value) ? Math.round(Number(value) * 100) : 0;
export const priorTags = (messages: { content: string }[]) =>
	messages.flatMap((m) => [...m.content.matchAll(tagPattern)].map((t) => normalizeTag(t[1])));
const tagPattern = /[【［\[]\s*微信\s*[:：]([^\]］】\n]*)[\]］】]/g;
const normalizeTag = (s: string) => s.normalize("NFKC").replace(/\s/g, "");
export const commandTag = (raw: string) => raw.match(tagPattern)?.[0];
export function takeAction(raw: string, catalog?: Catalog): { text: string; action?: RoleAction } {
	const tags = [...raw.matchAll(tagPattern)];
	const text = raw.replace(/[【［\[]\s*微信\s*[:：][^\]］】\n]*(?:[\]］】]|$)/gm, "").trim();
	if (!tags.length) return { text };
	if (
		tags.length !== 1 ||
		!catalog ||
		!text ||
		!raw.trimEnd().endsWith(tags[0][0]) ||
		catalog.prior.includes(normalizeTag(tags[0][1]))
	)
		return { text };
	const [op, v = "", arg = "", count = "", ...extra] = tags[0][1]
		.split(/[|｜]/)
		.map((v) => v.trim());
	const { actor, group } = catalog;
	if (extra.length) return { text };
	const room = catalog.rooms[Number(v) - 1];
	if (op === "connect" && catalog.intro && v && v.length <= 120 && !arg && !count)
		return { text, action: { op, actor, contact: catalog.intro, words: v } };
	if (op === "block" && !group && !v && !arg && !count) return { text, action: { op, actor } };
	if (op === "remark" && !group && v && v.length <= 32 && !arg && !count)
		return { text, action: { op, actor, value: v } };
	if (op === "privacy" && !group && !arg && !count) {
		const value = options.find((s) => s === v);
		if (value) return { text, action: { op, actor, value } };
	}
	if (op === "card" && !arg && !count) {
		const contact = catalog.friends[Number(v) - 1];
		if (contact) return { text, action: { actor, op, contact, group } };
	}
	if (
		room &&
		arg &&
		!count &&
		(op === "alias" || (room.manager && (op === "invite" || op === "announcement")))
	) {
		const value = op === "invite" ? catalog.friends[Number(arg) - 1] : arg;
		if (value && value.length <= (op === "announcement" ? 300 : 36))
			return { text, action: { actor, op, room: room.id, revision: room.revision, value, group } };
	}
	if (op === "redPacket" || (!group && (op === "transfer" || op === "expense"))) {
		const cents = walletCents(v);
		const shares = count && group ? Number(count) : 1;
		if (
			cents > 0 &&
			cents <= catalog.available &&
			(op !== "redPacket" || cents <= 20000) &&
			arg.length <= 60 &&
			(op !== "expense" || !!arg) &&
			(!count || group) &&
			Number.isSafeInteger(shares) &&
			shares >= 1 &&
			shares <= cents
		)
			return { text, action: { op, actor, cents, note: arg, shares, group } };
	}
	return { text };
}
