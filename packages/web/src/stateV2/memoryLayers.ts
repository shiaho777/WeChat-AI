import { appDB } from "@/db/appDatabase";
import { worldNow } from "@/stateV2/world";
import { commitmentTopic, pledgeIn } from "../../../shared/speechAttribution";
import type { ContactMemoryRecord } from "./contactMemory";
import { accountKey } from "./identity";

export const layers = [
	"fact",
	"preference",
	"relationship",
	"emotion",
	"event",
	"promise",
	"self",
	"original",
] as const;
export type Layer = (typeof layers)[number];
export const topics = {
	commitment: commitmentTopic,
 recording: /现场盘|現場盤|演出录音|演出錄音|演唱会录音|live recording/i,
	drink: /奶茶|饮料|飲料|糖度|咖啡|喝|饮品|飲品|coffee|drink|tea\b/i,
	pet: /猫|貓|狗|宠物|寵物|猫粮|遛弯|kitten|puppy|\b(?:dog|cat|pet)s?\b/i,
	bond: /我们俩|我們倆|关系|關係|第一次|还记得|還記得|纪念日|紀念日|当初|當初|remember|anniversary|relationship/i,
	address: /称呼|稱呼|叫我|喊我|名字|绰号|暱稱|nickname|call me/i,
	food: /吃|口味|香菜|点餐|點餐|饮食|飲食|外[卖賣]|过敏|過敏|忌口|餐厅|餐廳|food|dinner|order lunch|cilantro|coriander|allerg/i,
	home: /搬到|搬来|搬來|现居|現居|住在|住哪|搬家|居住|住址|城市|住处|住處|moved to|live in|where.*live/i,
	work: /工作|公司|职业|職業|加班|面试|入职|面試|入職|项目|專案|上班|job|office|work|career/i,
	study: /考试|考試|答辩|答辯|作业|作業|复习|複習|成绩|成績|exam|test score|homework/i,
	birthday: /生日|生辰|出生日期|birthday|date of birth/i,
	care: /心情|难过|難過|伤心|傷心|压力|壓力|失眠|好累|低落|焦虑|焦慮|委屈|崩溃|崩潰|难受|難受|沮丧|沮喪|孤单|孤單|不开心|不開心|stress|sad|upset|anxious/i,
	travel: /旅行|旅游|旅遊|度假|出游|出遊|行程|出发|出發|出差|travel|trip|vacation/i,
};
export const conceptTerms = (text: string) =>
	Object.entries(topics).flatMap(([name, pattern]) => (pattern.test(text) ? [`#${name}`] : []));
export function relationshipSignal(text: string) {
	if (/[?？]|如果|假如|要是|曾经|曾經|以前|used to|what if/i.test(text)) return;
	if (
		/^(?:以后|以後|从现在起|從現在起|请|請|你|就|还是|還是|可以){0,3}(?:叫我|喊我|称呼我|稱呼我)[^，。！!?？]{1,20}$|^(?:please )?call me [^,.!?]{1,32}$/i.test(
			text.replace(/[吧啊啦哦呀。！!~～]+$/, ""),
		)
	)
		return "address";
	if (
		/^我们(?:现在|还是|就|已经|正式|只是|先|暂时|决定){0,3}(?:在一起了|分手了|是朋友|做朋友|普通朋友|是恋人|是情侣|复合了|分开了)|^我們(?:現在|還是|就|已經|正式|只是|先){0,3}(?:在一起了|分手了|是朋友|做朋友|普通朋友|是戀人|是情侶|復合了|分開了)|^we(?:'re| are) (?:just friends|dating|together|no longer together)\b/i.test(
			text,
		)
	)
		return "bond";
	if (
		/^(?:(?:我|我们|我們|请|請|你|以后|以後|暂时|暫時|今天|先|还是|還是|能不能){0,3}(?:别再叫我|不要叫我|別再叫我|別叫我|别叫我|不要喊我|别喊我|別喊我)|(?:please )?(?:don't|do not|stop) call(?:ing)? me )/i.test(
			text,
		)
	)
		return "avoidAddress";
}
export function factSlot(text: string) {
	if (
		/[?？]|以前|过去|過去|曾经|曾經|打算|想搬|如果|计划|計畫|可能|used to|want to|planning/i.test(
			text,
		)
	)
		return;
	if (
		/^(?:我|本人)(?:现在|現在|目前|已经|已經|刚|剛|最近|已)?(?:住在|搬到|搬来|搬來|现居|現居)[^，。！\s]{1,30}[了。！!]*$|^i (?:now live in|live in|moved to) /i.test(
			text.trim(),
		)
	)
		return "home";
	const relation = relationshipSignal(text.trim());
	if (relation) return relation === "avoidAddress" ? "address" : relation;
	const preference = text
		.trim()
		.match(
			/^(?:我|本人)(?:现在|現在|已经|已經|最近|其实|其實|最|很|也|真的){0,3}(?:不再喜欢|不再喜歡|不喜欢|不喜歡|喜欢|喜歡|讨厌|討厭|不爱|不愛|爱|愛)(?:吃|喝)?([\p{L}\d]{1,14}?)(?:了|啦)?[。！!]*$/u,
		);
	if (preference && !/但是|或者|还是|還是|因为|因為|和|也|又|吗|嗎|的话|的話/.test(preference[1]))
		return `like:${preference[1].toLowerCase()}`;
	if (/^(?:我的生日是|我生日是|my birthday is )/i.test(text.trim())) return "birthday";
}
export function sharedMilestone(text: string) {
	return (
		/我们(?:俩)?(?:第一次|初次|一起|上次一起)|我們(?:倆)?(?:第一次|初次|一起)|认识那天|相识那天|紀念日|纪念日|初次见面|our first|when we met/i.test(
			text,
		) && !/[?？]|如果|假如|想象|想像|计划|計畫|以后|以後|希望/.test(text)
	);
}
export function layerOf(
	record: Pick<ContactMemoryRecord, "event" | "originals" | "source">,
): Layer {
	const item = record.originals[0];
	const text = item?.text ?? "";
	if (
		record.event?.scheduledFor ||
		(item?.role && !item.quotedRole && pledgeIn(text)) ||
		/约好|约定|提醒我|说好了|約定|說好了|remind me/i.test(text)
	)
		return "promise";
	if (item?.role === "character") return "self";
	if (record.event) return "event";
	if (relationshipSignal(text) || sharedMilestone(text)) return "relationship";
	if (/喜欢|喜歡|不吃|过敏|過敏|偏好|讨厌|討厭|爱吃|愛吃|prefer|allerg|like /i.test(text))
		return "preference";
	if (topics.care.test(text)) return "emotion";
	if (/认识|認識|我们一起|我們一起|朋友|恋人|戀人|相遇|初次|friend|met you/i.test(text))
		return "relationship";
	if (factSlot(text) || /职业|職業|我是|我叫|生日|现居|現居|my name/i.test(text)) return "fact";
	if (/昨天|上周|上週|刚刚|剛剛|发生|發生|yesterday/i.test(text)) return "event";
	return "original";
}
export type MemoryEdit = {
	layer: Layer;
	importance: number;
	correction: string;
	expires?: number;
	mergedInto?: string;
	at: number;
};
export type MemoryRules = Record<string, MemoryEdit[]>;
const key = (contact: string, owner?: string) => accountKey(`memoryRules-${contact}`, owner);
export async function memoryRules(contact: string, owner?: string) {
	return ((await appDB.state.get(key(contact, owner)))?.value ?? {}) as MemoryRules;
}
export async function withheldOriginals(contacts: string[], ids: string[], now = worldNow()) {
	const withheld = new Set<string>();
	if (!ids.length) return withheld;
	const [records, ignored] = await Promise.all([
		appDB.state.bulkGet(contacts.map((id) => key(id))),
		appDB.ignored.bulkGet(
			contacts.flatMap((contact) => ids.map((id): [string, string] => [accountKey(contact), id])),
		),
	]);
	for (const item of ignored) if (item) withheld.add(item.recordId);
	for (const record of records) {
		const rules = record?.value as MemoryRules | undefined;
		if (!rules) continue;
		for (const id of ids) {
			const edit = rules[id]?.at(-1);
			if (edit?.mergedInto || edit?.correction?.trim() || (edit?.expires && edit.expires <= now))
				withheld.add(id);
		}
	}
	return withheld;
}

export async function reviseMemory(
	contact: string,
	id: string,
	edit: MemoryEdit,
	expected: number,
) {
	return appDB.transaction("rw", appDB.state, async () => {
		const rules = await memoryRules(contact);
		const past = rules[id] ?? [];
		if (
			expected !== past.length ||
			!layers.includes(edit.layer) ||
			![0, 1, 2].includes(edit.importance) ||
			edit.correction.length > 1000 ||
			(edit.expires !== undefined && !Number.isFinite(edit.expires))
		)
			return false;
		const target = edit.mergedInto;
		if (
			target &&
			(target === id ||
				!target.startsWith("direct:") ||
				!id.startsWith("direct:") ||
				rules[target]?.at(-1)?.mergedInto ||
				Object.entries(rules).filter(([key, v]) => key !== id && v.at(-1)?.mergedInto === target)
					.length >= 7 ||
				Object.values(rules).some((v) => v.at(-1)?.mergedInto === id))
		)
			return false;
		await appDB.state.put({
			key: key(contact),
			value: { ...rules, [id]: [...past, { ...edit, at: worldNow() }] },
		});
		return true;
	});
}
