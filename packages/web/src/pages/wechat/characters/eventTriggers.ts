import { type LifeLog, lifeToday, readLife } from "@/services/characterLife";
import { type StoryTicket, storyOpportunity } from "@/services/circleStories";
import { elapsedScenes, localDay } from "@/services/dailyRoutine";
import { directOriginal } from "@/services/messageFacts";
import { type Reminiscence, recallOccasion } from "@/services/reminiscence";
import { participantsOf, privateOutreach } from "@/services/sceneFollowUp";
import { sceneEvents } from "@/services/sceneReports";
import { ignoredContactMemory } from "@/stateV2/contactMemory";
import {
	type TConversationItem,
	readDirectMatches,
	readDirectMessage,
	readDirectTail,
} from "@/stateV2/conversation";
import { activeAccount } from "@/stateV2/identity";
import { factSlot, memoryRules, sharedMilestone, topics } from "@/stateV2/memoryLayers";
import { readFeedList } from "@/stateV2/moments";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import { privateMessages } from "../conversation/roleplay";
import { readGroupEvents, readGroupRooms } from "../group/groupState";
import { type AutomationAction, findAgentCommentTarget } from "./agentWorkspace";
import { getAgentChannel, localSettings, reactsToEvents } from "./automationPreferences";
import { sceneContactAt } from "./sceneReaction";

export type Trigger = {
	recollection?: Reminiscence["recollection"];
	heard?: boolean;
	key: string;
	story?: StoryTicket;
	focus?: string;
	post?: string;
	kind:
		| "birthday"
		| "exam"
		| "care"
		| "newPost"
		| "lifeChange"
		| "reconnect"
		| "sharedGroup"
		| "goodNews"
		| "checkIn"
		| "dailyScene"
		| "circleStory"
		| "throwback"
		| "reminiscence"
		| "milestone";
	scene: string;
	topic?: string;
	at: number;
};
export async function memoryOccasion(id: string, log: LifeLog, now: number, polling = false) {
	const settings = localSettings();
	if (!reactsToEvents(settings, id)) return;
	const recall = await recallOccasion(
		id,
		log,
		now,
		!!settings.characters[id]?.daily,
		getAgentChannel(settings, id, "initiative").enabled,
		getAgentChannel(settings, id, "moment").enabled,
		polling,
	);
	if (!recall) return recall;
	const history = await readDirectTail(id, 16);
	const latest = (await privateMessages(id, history)).filtered
		.reverse()
		.find((m) => m.role === "user");
	if (history.some((m) => (m.sendTimestamp ?? 0) > now) || (await askedForSpace(id, now, latest)))
		return null;
	return recall;
}

export async function eventFor(
	id: string,
	action: AutomationAction,
	since: number,
	now: number,
	sceneOnly = false,
	lookup?: () => ReturnType<typeof memoryOccasion>,
): Promise<Trigger | undefined> {
	const fresh = (at: number) => at > since && at <= now && now - at < 86400000;
	if (action === "comment") {
		const target = await findAgentCommentTarget(id, now, new Set());
		if (!target) return;
		const post = (await readFeedList([id])).find((p) => p.id === target.id);
		const at = target.reply?.at ?? post?.sendTimestamp;
		if (at && fresh(at))
			return {
				key: JSON.stringify([id, action, target.id, target.reply?.id]),
				at,
				post: target.id,
				kind: "newPost",
				scene: "",
			};
		return;
	}
	const ignored = action === "initiative" ? await ignoredContactMemory(id) : new Set<string>();
	const last = action === "initiative" ? (await readDirectTail(id, 1))[0] : undefined;
	const lastAt = last?.sendTimestamp ?? 0;
	if (action === "initiative") {
		const occasion = !sceneOnly && (await calendar(id, action, since, now, ignored, last?.id));
		if (occasion) return occasion;
		const events = await sceneEvents(id, now);
		const followUp = events
			.flatMap((event) => {
				const at = privateOutreach(event, id, now);
				if (
					!at ||
					!fresh(at) ||
					!event.later ||
					!localSettings().characters[participantsOf(event)[0]]?.inquiry ||
					lastAt >= (event.later.closing?.at ?? event.later.response!.at)
				)
					return [];
				return [{ at, event }];
			})
			.sort((a, b) => b.at - a.at)[0];
		if (followUp) {
			const { at, event } = followUp;
			const name = event.to === id ? event.sourceName : event.recipient;
			return {
				key: JSON.stringify([id, action, "later", event.reply]),
				kind: "circleStory",
				heard: true,
				at,
				scene: `你与${JSON.stringify(name)}后来聊过那次${event.kind === "moment" ? "朋友圈" : "群聊"}互动。想一想这是否改变了你对聊天对象的态度。只在真有理由时从自己愿意表达的关心或想法说起，不透露私聊经过，不替同伴表态，不追问。没有对应记忆或已聊过就跳过。`,
			};
		}
		const considered = new Set<string>();
		for (const heard of events) {
			if (heard.to !== id || heard.heardAt <= lastAt || considered.has(heard.from)) continue;
			considered.add(heard.from);
			const at = sceneContactAt(heard, now);
			if (!at || !fresh(at)) continue;
			return {
				key: JSON.stringify([id, action, "heard", heard.reply]),
				kind: "circleStory",
				heard: true,
				at,
				scene: heard.sighting
					? `你在${heard.kind === "moment" ? "朋友圈" : "共同群聊里"}亲眼看到了对方与${JSON.stringify(heard.sourceName)}的互动。想想这是否改变了你的看法，合适时自然开口，不照搬原话，不说是同伴告诉你的，不揣测私下经历。没看见对应内容或没有理由就跳过。`
					: "你从一位同伴处听到和对方有关的事。根据目前的看法自然开口，给对方选择，别泄露同伴私聊。没有对应经历、已聊过或不合时宜就跳过。",
			};
		}
		if (sceneOnly) return;
		const post = (await readFeedList([id]))
			.filter(
				(p) =>
					p.userId === activeAccount &&
					fresh(p.sendTimestamp) &&
					p.sendTimestamp > lastAt &&
					!ignored.has(`moment:${p.id}`) &&
					!p.likeUserIds?.includes(id) &&
					!p.comments?.some((c) => c.fromUserId === id),
			)
			.sort((a, b) => b.sendTimestamp - a.sendTimestamp)[0];
		if (post) {
			const edit = (await memoryRules(id))[`moment:${post.id}`]?.at(-1);
			const text = edit?.correction.trim() || getSlateText(post.content.text ?? []);
			const care = topics.care.test(text);
			if (!space.test(text) && !edit?.mergedInto && !(edit?.expires && edit.expires <= now))
				return {
					key: JSON.stringify([id, action, post.id, post.sendTimestamp]),
					post: post.id,
					focus: `moment:${post.id}`,
					topic: text,
					kind: care ? "care" : goodNews.test(text) ? "goodNews" : "newPost",
					at: post.sendTimestamp,
					scene:
						"你看到了对方的朋友圈。按原帖、自己的感受和你们的关系判断有没有想私聊的话。别替对方定义心情，不必为了回应而回应。",
				};
		}
		const check = await revisit(id, since, now, ignored);
		if (check) return check;
	}
	const log = await readLife(id);
	if (log) {
		const recalled = await (lookup ? lookup() : memoryOccasion(id, log, now));
		if (recalled === null) return;
		if (recalled) return recalled.route === action && fresh(recalled.at) ? recalled : undefined;
	}
	if (
		log &&
		fresh(log.current.at) &&
		!log.recollections?.some((r) => r.at >= log.current.at && r.at <= now)
	) {
		const life = lifeToday(log.current, now);
		if ((action === "moment" ? life.share : true) && (life.event || life.completed))
			return {
				key: JSON.stringify([id, action, log.current.at]),
				at: log.current.at,
				kind: "lifeChange",
				scene: "结合今天的新经历或已完成的目标，考虑是否值得分享。",
			};
	}
	if (action === "moment" && localSettings().characters[id]?.daily) {
		const latest = elapsedScenes(
			log?.days?.find((d) => d.day === localDay(now)),
			now,
		).at(-1);
		if (latest?.share && fresh(latest.at) && now - latest.at < 3 * 3600000)
			return {
				key: JSON.stringify([id, action, "scene", latest.at]),
				at: latest.at,
				kind: "dailyScene",
				scene: "如果刚经历的事值得发朋友圈，分享其中一个小细节。避免重复之前的动态。",
			};
	}
	if (action === "moment") return storyOpportunity(id, action, since, now);
	for (const room of await readGroupRooms()) {
		if (!room.memberIds.includes(id) || !fresh(room.lastAt) || room.lastAt <= lastAt) continue;
		const event = await readGroupEvents(room.id).last();
		if (
			event?.actorId === activeAccount &&
			event.seq > Math.max(room.joinedAfter?.[activeAccount] ?? 0, room.joinedAfter?.[id] ?? 0) &&
			!ignored.has(`group-line:${room.id}:${event.seq}`) &&
			event.at > lastAt &&
			fresh(event.at) &&
			!space.test(event.text)
		)
			return {
				key: JSON.stringify([id, action, room.id, event.seq]),
				kind: "sharedGroup",
				focus: `group-line:${room.id}:${event.seq}`,
				at: event.at,
				scene: "只根据你看见的群聊判断自己是否想私下联系，别替对方定义心情或转述他人发言。",
			};
	}
	if (
		lastAt &&
		last?.role === "mine" &&
		lastAt + 3 * 86400000 <= now &&
		lastAt + 3 * 86400000 > since &&
		!ignored.has(`direct:${last.id}`)
	)
		return {
			key: JSON.stringify([id, action, last.id]),
			at: lastAt + 3 * 86400000,
			kind: "reconnect",
			scene: "双方已经有几天没有联系。想一想是否有话想说，不催促，不默认沉默期间关系有了变化。",
		};
	return storyOpportunity(id, action, since, now);
}
export const space =
	/别来烦|不要打扰|别打扰|別打擾|不要打擾|先别联系|先別聯絡|让我静静|讓我靜靜|别找我|別找我|别问|別問|不要问|别联系|不要联系|不要聯絡|别理我|先别发|想静静|想靜靜|想一个人待|想一個人待|leave me alone|need (?:some )?space|don.t (?:ask|text|contact) me/i;
export async function askedForSpace(
	id: string,
	now: number,
	latest?: { at?: number; content: string },
) {
	const post = (await readFeedList([id]))
		.filter(
			(p) =>
				p.userId === activeAccount &&
				p.sendTimestamp <= now &&
				now - p.sendTimestamp < 86400000 &&
				p.sendTimestamp > (latest?.at ?? 0),
		)
		.sort((a, b) => b.sendTimestamp - a.sendTimestamp)[0];
	if (post) {
		const key = `moment:${post.id}`;
		const edit = (await memoryRules(id))[key]?.at(-1);
		if (
			!(edit?.expires && edit.expires <= now) &&
			!(await ignoredContactMemory(id)).has(key) &&
			space.test(edit?.correction.trim() || getSlateText(post.content.text ?? []))
		)
			return true;
	}
	return !!latest && now - (latest.at ?? 0) < 86400000 && space.test(latest.content);
}
const settled =
	/已经没事|已經沒事|没事了|沒事了|好起来了|好多了|解决了|解決了|不难过|不難過|不焦虑|不焦慮|取消|改期|延期|结束了|結束了|feeling better|all good now|cancelled/i;
export const goodNews =
	/通过了|成功了|拿到.{0,10}(?:offer|录取|錄取|奖|獎)|上岸了|被录取|被錄取|考上了|考过了|考過了|好开心|好開心|终于完成|終於完成|got the job|i passed|i made it/i;

async function revisit(
	id: string,
	since: number,
	now: number,
	ignored: Set<string>,
): Promise<Trigger | undefined> {
	const rules = await memoryRules(id);
	for (const item of (await readDirectTail(id, 40)).reverse()) {
		const at = item.sendTimestamp ?? 0;
		if (at <= since || now - at > 36 * 3600000) break;
		const focus = `direct:${item.id}`;
		const edit = rules[focus]?.at(-1);
		if (
			item.role !== "mine" ||
			ignored.has(focus) ||
			edit?.mergedInto ||
			(edit?.expires && edit.expires <= now)
		)
			continue;
		const text = edit?.correction.trim() || directOriginal(item)?.text || "";
		if (space.test(text) || settled.test(text) || goodNews.test(text)) break;
		if (/[?？]|^(?:你|他|她)|如果|要是|假如|提醒我|明天.*(?:考试|考試|答辩|答辯)/.test(text))
			continue;
		const milestone =
			/(?:今天|明天|下午|早上).{0,14}(?:面试|面試|复诊|複診|入职|入職|试镜|試鏡|演出|interview|audition)|(?:interview|audition).{0,10}(?:today|tomorrow)/i.test(
				text,
			);
		if (!milestone && !topics.care.test(text)) continue;
		const evening = new Date(at);
		if (/明天|tomorrow/i.test(text)) evening.setDate(evening.getDate() + 1);
		evening.setHours(19, 0, 0, 0);
		const due = milestone ? Math.max(at + 3 * 3600000, evening.getTime()) : at + 3 * 3600000;
		if (now < due || now - due > 14 * 3600000) break;
		return {
			key: JSON.stringify([id, "revisit", focus]),
			focus,
			at: due,
			topic: text,
			kind: milestone ? "milestone" : "checkIn",
			scene: milestone
				? "对方之前提到一件重要的事。根据原话和时间轻轻跟进，不假定事情已发生或已有结果。"
				: "对方早些时候说过心情不太好。现在可以自然地接续那件事或分享一点能让对方放松的日常，不预设现在的感受。如果已经聊开就不打扰。",
		};
	}
}
const dates = new Map<string, { fingerprint: string; birth?: string; shared?: string }>();
async function calendar(
	id: string,
	action: string,
	since: number,
	now: number,
	ignored: Set<string>,
	last?: string,
): Promise<Trigger | undefined> {
	const rules = await memoryRules(id);
	const today = new Date(now);
	const morning = today.setHours(8, 0, 0, 0);
	const evening = today.setHours(18, 0, 0, 0);
	const effective = (item: TConversationItem) => {
		const key = `direct:${item.id}`;
		const edit = rules[key]?.at(-1);
		if (
			item.role !== "mine" ||
			ignored.has(key) ||
			edit?.mergedInto ||
			(edit?.expires && edit.expires <= now)
		)
			return "";
		const original = directOriginal(item)?.text;
		return original ? edit?.correction.trim() || original : "";
	};
	const revisitOn = (m: TConversationItem) => {
		if (!m.sendTimestamp || m.sendTimestamp >= morning) return false;
		const then = new Date(m.sendTimestamp);
		const months =
			12 * (today.getFullYear() - then.getFullYear()) + today.getMonth() - then.getMonth();
		if (
			then.getDate() !== today.getDate() ||
			!([1, 6].includes(months) || (months > 0 && months % 12 === 0))
		)
			return false;
		const text = effective(m);
		return (
			sharedMilestone(text) &&
			!space.test(text) &&
			!topics.care.test(text) &&
			!/(?:明天|下次|下周|打算|将来|將來|想要|分手|吵架|取消|tomorrow|next week)/i.test(text)
		);
	};
	if (morning > since && now >= morning) {
		const fingerprint = JSON.stringify([
			morning,
			last,
			[...ignored],
			Object.entries(rules).map(([k, v]) => [k, v.length, v.at(-1)?.at]),
		]);
		if (dates.get(id)?.fingerprint !== fingerprint) {
			let birth: string | undefined;
			let shared: string | undefined;
			await readDirectMatches(
				id,
				(m) => {
					if (!birth && factSlot(effective(m)) === "birthday") birth = m.id;
					if (!shared && revisitOn(m)) shared = m.id;
					return !!birth && !!shared;
				},
				1,
			);
			dates.set(id, { fingerprint, birth, shared });
		}
		const birth = dates.get(id)?.birth;
		const source = birth && (await readDirectMessage(id, birth));
		const date =
			source &&
			effective(source).match(
				/(?:生日是|birthday is )\s*(?:\d{4}[-年/])?(\d{1,2})[月/-](\d{1,2})(?:日|号|號)?[。.!！]?$/i,
			);
		if (date && Number(date[1]) === today.getMonth() + 1 && Number(date[2]) === today.getDate())
			return {
				key: JSON.stringify([id, action, "birthday", morning]),
				kind: "birthday",
				focus: `direct:${birth}`,
				at: morning,
				scene: "今天是对方曾亲口告诉你的生日，结合关系送一句生日祝福。不要推断年龄。",
			};
		const key = dates.get(id)?.shared;
		const memory = key && (await readDirectMessage(id, key));
		if (
			memory &&
			revisitOn(memory) &&
			now < evening &&
			(await readDirectTail(id, 50)).some(
				(m) => m.role === "friend" && !!directOriginal(m)?.text && !ignored.has(`direct:${m.id}`),
			)
		) {
			return {
				key: JSON.stringify([id, action, "throwback", morning]),
				kind: "throwback",
				focus: `direct:${memory.id}`,
				at: morning,
				scene:
					"过去的今天，对方聊起过你们共同的一段经历。可以用当时的一处小细节接到自己的今天，别把聊天日期当作事情的发生日或擅自庆祝纪念日。若近期已经提过或关系变了就跳过。",
			};
		}
	}
	if (evening > since && now >= evening) {
		const yesterday = new Date(today);
		yesterday.setDate(yesterday.getDate() - 1);
		yesterday.setHours(0, 0, 0, 0);
		const midnight = today.setHours(0, 0, 0, 0);
		for (const item of (await readDirectTail(id, 48)).reverse()) {
			if ((item.sendTimestamp ?? 0) < yesterday.getTime()) break;
			const text = effective(item);
			if (/取消|延期|考完|考过|考過|cancelled|finished my exam/i.test(text)) break;
			if (
				(item.sendTimestamp ?? 0) < midnight &&
				/^(?:我)?明天.{0,10}(?:考试|考試|答辩|答辯)|^i have (?:an? )?exam tomorrow/i.test(text) &&
				!/[?？]/.test(text)
			)
				return {
					key: JSON.stringify([id, action, "exam", evening]),
					kind: "exam",
					topic: text,
					focus: `direct:${item.id}`,
					at: evening,
					scene: "对方昨天说今天有考试或答辩，体贴地问问是否顺利，不要假设结果。",
				};
		}
	}
}
