import type { RoleplayRequest, Speaker } from "./roleplayContext";

export const commitmentTopic =
	/承诺|承諾|答应|答應|保证|保證|说好|說好|失信|兑现|兌現|守信|食言|发誓|發誓|约定|約定|promis(?:e|ed|es)|(?:give|gave) (?:you|me) (?:my|your) word/i;

const uncertain =
	/[「」『』“”‘’"'<>《》:：?？【】[\]{}]|(?:如果|假如|要是|假设|假設|比如|万一|萬一|的话|的話|听说|聽說|转述|轉述|据说|據說|原话|原話|开玩笑|開玩笑|照着说|说过|說過|你说|你說|他说|他說|她说|她說|有人说|有人說|难道|難道|是不是|有没有|有沒有)|(?:吗|嗎|么|麼|呢)(?:[。！!]|$)|\b(?:if|suppose|said|quoted|whether)\b/i;
const direct =
	/^(?:我(?:(?:向|跟|对|對)你(?:承诺|承諾|保证|保證|发誓|發誓)|(?:答应|答應|承诺|承諾)(?:过|過|了)?你(?=[，,。！!、\s]|$))|i (?:promised? you|give you my word)\b)/i;
const named =
	/^(?:我(?:向|跟|对|對)([^，,。！!\s]{1,24}?)(?:承诺|承諾|保证|保證|发誓|發誓)|我(?:答应|答應)(?:过|過|了)([^，,。！!\s]{1,24}))(?=[，,。！!]|$)/;
const personal =
	/^(?:我(?:保证|保證|承诺|承諾|发誓|發誓)(?!金|书|書|人|不?了|不起)|i promised?\b)/i;

export function pledgeIn(text: string) {
	if (!commitmentTopic.test(text) || uncertain.test(text)) return;
	for (const clause of text.trim().split(/(?<=[。！!\n])\s*|\.\s+/)) {
		const toListener = direct.exec(clause);
		const mention = !toListener ? named.exec(clause) : null;
		const target = mention?.[1] ?? mention?.[2];
		if (target && /^(?:你|您|我|什么|什麼|谁|誰|啥|没|沒|才怪|个鬼|個鬼)/.test(target)) continue;
		const match = toListener ?? mention ?? personal.exec(clause);
		if (
			!match ||
			clause.endsWith("…") ||
			/^(?:了?吗|了?嗎|了?没有|了?沒有|了?什么|了?什麼|了?啥|了?么|了?麼|才怪|个鬼|個鬼|才有鬼)/.test(
				clause.slice(match[0].length),
			)
		)
			continue;
		return {
			addressed: !!toListener,
			possibleName: target,
			clause,
			detail: clause.slice(match[0].length).replace(/^[，,。！!\s]+/, ""),
		};
	}
}

export function directCommitments(request: RoleplayRequest) {
	const partner = request.partner?.name;
	if (!partner) return;
	const ledger = new Map<string, string>();
	const add = (role: Speaker["role"], text: string) => {
		const pledge = role && pledgeIn(text);
		if (!pledge) return;
		const mine = role === "character";
		const self = partner === request.name ? `${request.name}（你本人）` : request.name;
		const other = partner === request.name ? `${partner}（对方）` : partner;
		const source = mine ? self : other;
		const recipient = mine ? other : self;
		const actor = mine ? "我" : "你";
		const target = pledge.addressed
			? `，向${recipient}承诺`
			: pledge.possibleName
				? `，对象以原句为准 ${JSON.stringify(pledge.clause.slice(0, 96))}`
				: "";
		const detail =
			!pledge.possibleName && pledge.detail
				? `。原句后半段 ${JSON.stringify(pledge.detail.length <= 80 ? pledge.detail : `${pledge.detail.slice(0, 79)}…`)}`
				: "";
		ledger.set(
			JSON.stringify([role, pledge.clause]),
			`作承诺的是${source}${target}${detail}。从${request.name}的口吻，承诺人称作“${actor}”。`,
		);
	};
	for (const m of request.memories ?? []) {
		if (typeof m !== "string" && m.source === "direct")
			for (const o of m.originals)
				if (!o.edited && !o.quotedRole && (!o.fact || o.fact.kind === "voice")) add(o.role, o.text);
	}
	if (!request.purpose || request.purpose === "reply")
		for (const m of request.messages) add(m.role === "assistant" ? "character" : "user", m.content);
	if (!ledger.size) return;
	return [...ledger.values()].slice(-4).join("\n");
}
