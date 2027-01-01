import { appDB } from "@/db/appDatabase";
import { memoryTerms, priorityExperiences } from "@/stateV2/contactMemory";
import { activeAccount } from "@/stateV2/identity";
import { withheldOriginals } from "@/stateV2/memoryLayers";
import { readFeedList } from "@/stateV2/moments";
import { getProfileValueSnapshot } from "@/stateV2/profile";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import SparkMD5 from "spark-md5";
import { type LifeLog, type Recollection, lifeKey, readLife } from "./characterLife";
import { type Scene, elapsedScenes, localDay } from "./dailyRoutine";
import { detailsForScene, similarity } from "./memoryClues";
import { day, lastingOutcome, memoryIdentity, perspective } from "./sceneMemory";
import { personalRecords, sceneEvents } from "./sceneReports";

type Occasion = {
	at: number;
	event: string;
	mood?: string;
	share: boolean;
	impulse?: Scene["impulse"];
};
type Experience = {
	id: string;
	at: number;
	text: string;
	focus?: string;
	impression?: string;
	searchText?: string;
	social?: boolean;
};
export type Reminiscence = {
	kind: "reminiscence";
	at: number;
	key: string;
	route: "initiative" | "moment";
	thought: string;
	privateFocus?: string;
	focus?: string;
	scene: string;
	topic: string;
	recollection: Recollection;
};
const hash = (value: unknown) => SparkMD5.hash(JSON.stringify(value));
const hour = 3600000;
const sensitive =
	/保密|秘密|不要再|别再|別再|别提|別提|别联系|別聯絡|密码|密碼|病历|病歷|地址|住址|转账|轉帳|验证码|驗證碼|账号|帳號|身份证|身份證|[\[【{}@]|https?:|\d{5}|secret|password|don't mention|do not mention/i;
export function occasions(log: LifeLog, daily: boolean, at: number) {
	const routine = daily
		? elapsedScenes(
				log.days?.find((d) => d.day === localDay(at)),
				at,
			)
		: [];
	const current = log.current;
	const event = [current.location, current.event].filter(Boolean).join("，");
	const choices: Occasion[] = [...routine];
	if (event && current.at <= at && localDay(current.at) === localDay(at))
		choices.push({ at: current.at, event, mood: current.mood, share: !!current.share });
	return choices.sort((a, b) => b.at - a.at);
}

async function experiences(actor: string, now: number) {
	const [personal, priorities, events] = await Promise.all([
		personalRecords(actor, now),
		priorityExperiences(actor),
		sceneEvents(actor, now, true),
	]);
	const records = new Map<string, Experience>();
	for (const p of priorities) records.set(p.focus, { ...p, id: p.focus });
	for (const { record, lasting, text, answer } of personal) {
		if (!lasting) continue;
		const focus = `direct:${record.source}`;
		records.set(focus, {
			id: focus,
			focus,
			text,
			searchText: [text, answer, record.associations].filter(Boolean).join("\n"),
			at: record.at,
			impression: record.impression,
		});
	}
	for (const event of events) {
		const sight = event.sighting;
		if (!sight) continue;
		const own = perspective(event, event.to === actor)
			.reverse()
			.find((v) => v.view && lastingOutcome(event, v));
		if (!own) continue;
		records.set(event.reply, {
			id: event.reply,
			at: event.at,
			text: sight.lines.join(" "),
			impression: own.view,
			social: true,
		});
	}
	return [...records.values()];
}

const unmatched = new Map<string, { cue: string; at: number }>();

export async function recallOccasion(
	actor: string,
	log: LifeLog,
	now: number,
	daily: boolean,
	chat: boolean,
	post: boolean,
	polling = false,
): Promise<Reminiscence | null | undefined> {
	const profile = getProfileValueSnapshot(actor);
	const role = profile?.roleplay;
	if (
		!role?.enabled ||
		(role.sceneIdentity && role.sceneIdentity.owner !== activeAccount) ||
		!(chat || post)
	)
		return;
	const scene = occasions(log, daily, now)[0];
	if (!scene || now - scene.at >= 3 * hour) return;
	const cue = hash([scene.at, scene.event]);
	const recent = log.recollections?.filter((r) => r.at <= now && now - r.at < 45 * day) ?? [];
	if (recent.some((r) => r.cue === cue)) return null;
	if ((!chat && !scene.share) || sensitive.test(scene.event)) return;
	const terms = detailsForScene(scene.event);
	if (!terms.terms.size && !terms.single.size) return;
	const scan = polling ? hash([cue, activeAccount, memoryIdentity(role)]) : undefined;
	const miss = unmatched.get(actor);
	if (scan && miss?.cue === scan && now >= miss.at && now - miss.at < 5 * 60000) return;
	const choices = (await experiences(actor, now)).flatMap((item) => {
		if (scene.at - item.at < 7 * day || sensitive.test(item.text) || !item.text.trim()) return [];
		const match = similarity(terms, {
			text: item.searchText ?? item.text,
			impression: item.impression,
		});
		if (!match) return [];
		const memoryId = hash(item.id);
		return [{ item, match, memoryId }];
	});
	if (!choices.length) {
		if (scan) unmatched.set(actor, { cue: scan, at: now });
		return;
	}
	unmatched.delete(actor);

	const best = choices
		.filter((c) => !recent.some((r) => r.memoryId === c.memoryId))
		.sort((a, b) => b.match.score - a.match.score || b.item.at - a.item.at)[0];
	if (!best) return null;
	const { item, match, memoryId } = best;
	const canPost = post && scene.share;

	const route = canPost && scene.impulse !== "chat" ? "moment" : "initiative";
	const context = JSON.stringify({
		此刻: scene.event,
		心情: scene.mood,
		触动你的细节: match.clues,
	});
	const thought = `眼前的细节和过去的经历有相似之处。它对你有什么意义，要不要做点什么，由你自己判断。\n${context}\n${JSON.stringify({ 当时: new Date(item.at).toLocaleDateString("zh-CN"), 曾亲眼见过的公开互动: item.social ? item.text : undefined, 留给你的影响: item.impression })}`;
	const scenePrompt =
		route === "moment"
			? `这件小事对你有点特别。随手发条朋友圈，写此刻在做什么就够了。大家都能看到，不提任何人、过去的事或话外音，别写成谜语。平常不会发就只输出 [[SKIP]]。\n${context}`
			: thought;
	return {
		kind: "reminiscence",
		key: hash([actor, memoryId, cue, item.at, item.text, item.impression, route, scene.mood]),
		at: scene.at,
		route,
		scene: scenePrompt,
		thought,
		privateFocus: item.focus,
		topic: scene.event,
		focus: route === "initiative" ? item.focus : undefined,
		recollection: { at: now, cue, memoryId },
	};
}

const momentStamp = (id: string, text: string) => hash([id, text.trim()]);

export async function momentOrigin(actor: string, at: number, query: string, focus?: string) {
	const explicit = focus?.startsWith("moment:");
	if (focus && !explicit) return;
	const asksAboutPost =
		/你(?:刚|那|这|新|最[近新])?(?:[条條篇次]|的)?(?:朋友圈|动态|動態|配文|发的|發的)|(?:那|这)[条條](?:朋友圈|动态|動態|配文|下面|底下)|你在(?:朋友圈|动态|動態)|your (?:post|moment)/i.test(
			query,
		);
	if (!explicit && !asksAboutPost && query.trim().length < 5) return;
	if (!explicit && /(?:我|她|他)(?:的|发的|發的)?(?:朋友圈|动态|動態)/.test(query)) return;
	const role = getProfileValueSnapshot(actor)?.roleplay;
	if (!role?.enabled || (role.sceneIdentity && role.sceneIdentity.owner !== activeAccount)) return;
	const log = await readLife(actor);
	const notes = log?.recollections?.filter((r) => r.momentStamp && r.at <= at);
	if (!notes?.length) return;
	const posts = (await readFeedList([actor])).filter(
		(p) => p.userId === actor && p.sendTimestamp <= at && (!explicit || `moment:${p.id}` === focus),
	);
	const terms = memoryTerms(query);
	const compact = (s: string) =>
		s
			.normalize("NFKC")
			.toLowerCase()
			.replace(/[\p{P}\s]/gu, "");
	const subject = compact(query);
	const phrases = new Set<string>();
	for (let i = 0; i + 5 <= subject.length; i++) phrases.add(subject.slice(i, i + 5));
	const repeats = (text: string) => {
		for (let i = 0; i + 5 <= text.length; i++) if (phrases.has(text.slice(i, i + 5))) return true;
		return false;
	};
	const candidates = posts
		.map((p) => {
			const text = getSlateText(p.content.text ?? []);
			const quoted = repeats(compact(text));
			const hits = [...memoryTerms(text)].filter(
				(t) => t.length >= 2 && !t.startsWith("#") && terms.has(t),
			).length;
			return { p, text, hits: hits + Number(quoted) * 6, quoted };
		})
		.sort((a, b) => b.hits - a.hits || b.p.sendTimestamp - a.p.sendTimestamp);
	const choice = candidates[0];
	if (
		!choice ||
		(!explicit && !asksAboutPost && !choice.quoted) ||
		(!explicit && candidates[1]?.hits === choice.hits && choice.hits > 0) ||
		(!explicit &&
			!choice.hits &&
			(at - choice.p.sendTimestamp > day ||
				candidates.some((c, i) => i > 0 && at - c.p.sendTimestamp < day)))
	)
		return;
	const post = `moment:${choice.p.id}`;
	const stamp = momentStamp(choice.p.id, choice.text);
	const match = notes.find((r) => r.momentStamp === stamp);
	if (!match || (await withheldOriginals([actor], [post], at)).size) return;
	const direct = (await personalRecords(actor, at)).find(
		({ record, lasting }) =>
			lasting && record.at <= match.at && hash(`direct:${record.source}`) === match.memoryId,
	);
	if (direct)
		return {
			post,
			source: `direct:${direct.record.source}`,
			response: `direct:${direct.record.reply}`,
			preceding: direct.record.preceding?.map((id) => `direct:${id}`),
			text: choice.text,
		};
	const priority = (await priorityExperiences(actor)).find(
		(e) => e.at <= match.at && hash(e.focus) === match.memoryId,
	);
	if (!priority || (await withheldOriginals([actor], [priority.focus], at)).size) return;
	return { post, source: priority.focus, text: choice.text };
}

export async function rememberedMoment(actor: string, id: string, text: string, daily: boolean) {
	const log = await readLife(actor);
	const stamp = momentStamp(id, text);
	const record = log?.recollections?.find((r) => r.momentStamp === stamp);
	if (!log || !record) return;
	const shared = occasions(log, daily, record.at).find(
		(s) => s.share && hash([s.at, s.event]) === record.cue,
	);
	return { mood: shared?.mood && !sensitive.test(shared.mood) ? shared.mood : undefined };
}

export async function rememberOccasion(
	actor: string,
	record: Recollection,
	post?: { id: string; text: string },
) {
	await appDB.transaction("rw", appDB.state, async () => {
		const log = await readLife(actor);
		if (!log) return;
		const entry = post ? { ...record, momentStamp: momentStamp(post.id, post.text) } : record;
		let unposted = 0;
		const recollections = [
			entry,
			...(log.recollections ?? []).filter((r) =>
				r.momentStamp
					? r.momentStamp !== entry.momentStamp
					: r.cue !== record.cue && r.memoryId !== record.memoryId && record.at - r.at < 45 * day,
			),
		].filter((r) => !!r.momentStamp || ++unposted <= 16);
		await appDB.state.put({ key: lifeKey(actor), value: { ...log, recollections } });
	});
}
