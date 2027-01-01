import { appDB } from "@/db/appDatabase";
import type { Bond } from "@/pages/wechat/characters/independentSocial";
import { accountKey } from "@/stateV2/identity";
import { withheldOriginals } from "@/stateV2/memoryLayers";
import { type TStateFeedLst, canReadMoment } from "@/stateV2/moments";
import { type IStateProfile, getProfileValueSnapshot, momentAudience } from "@/stateV2/profile";
import type { MomentResponse, MomentSighting } from "./meetings";
import { recentMomentActions } from "./momentActions";
import { captionStamp } from "./momentSightings";
import { peerSnapshot } from "./peerConversation";
import { canTellTogether } from "./peerStories";
import { localTime } from "./privateFollowUp";
import { recentSpan } from "./sceneMemory";
import { sharedSince } from "./sceneWorld";

type Change = NonNullable<MomentSighting["notice"]>["state"];
const evidence = (m: MomentSighting) => [
	`moment:${m.id}`,
	...(m.comment ? [`comment:${m.id}:${m.comment}`] : []),
];

async function eligible(b: Bond, now: number) {
	if (!b.sightings?.length || !(await canTellTogether(b))) return [];
	const since = sharedSince(
		getProfileValueSnapshot(b.members[0])!,
		getProfileValueSnapshot(b.members[1])!,
	);
	const rows = b.sightings.filter(
		(m) =>
			m.seen <= now &&
			m.published >= since &&
			(m.changed ?? 0) <= now &&
			(m.notice?.at ?? 0) <= now,
	);
	const hidden = await withheldOriginals(b.members, rows.flatMap(evidence), now);
	return rows.filter((m) => !evidence(m).some((key) => hidden.has(key)));
}

async function changes(b: Bond, available: MomentSighting[]) {
	const rows = available.filter(
		(m) => !m.notice?.question || m.notice.declined || m.notice.considered !== undefined,
	);
	if (!rows.length) return [];
	const [feeds, people] = await appDB.state.bulkGet(["feedList", "allProfiles"]);
	if (!feeds || !people) return [];
	const posts = new Map((feeds.value as TStateFeedLst).map((p) => [p.id, p]));
	const audience = momentAudience(people.value as IStateProfile[]);
	return rows.flatMap((m) => {
		const viewer = b.members.find((id) => id !== m.actor)!;
		const p = posts.get(m.id);
		if (p && (p.userId !== m.actor || p.sendTimestamp !== m.published)) return [];
		const stamp = p && canReadMoment(p, viewer, audience) ? captionStamp(p) : undefined;
		const state: Change | undefined = !stamp
			? m.notice?.state === "missing"
				? undefined
				: "missing"
			: m.notice?.state === "missing"
				? "returned"
				: stamp !== m.stamp
					? "edited"
					: undefined;
		return state ? [{ id: m.id, viewer, state, stamp }] : [];
	});
}

export async function nextPerception(b: Bond, now: number) {
	if (!b.enabled || b.responding || !b.sightings?.length) return;
	return (await changes(b, await eligible(b, now)))[0];
}

export type Perception = NonNullable<Awaited<ReturnType<typeof nextPerception>>>;

const memory = (m: MomentSighting) => ({
	发于: localTime(m.published),
	你亲历的事: [
		localTime(m.seen),
		{
			read: "你看过对方这条朋友圈",
			comment: "你在对方这条朋友圈下留过言",
			like: "你给对方这条朋友圈点过赞",
		}[m.via],
	],
});

const observed = (state: Change) =>
	state === "returned"
		? "之前找不到的那条朋友圈又能看到了。你不确定先前的猜测是否成立。"
		: state === "missing"
			? "你回头找这条朋友圈时找不到了。你看不出是什么原因，也不知道别人现在看不看得到。"
			: "你认出这条朋友圈，配文和上次看到的不一样了。你不知道对方为什么改。";

export async function perceptionContext(
	b: Bond,
	sender: string,
	tail: string | null,
	now: number,
	event?: Perception,
) {
	if (!b.sightings?.length) return;
	const rows = await eligible(b, now);
	const old = rows
		.filter((m) => m.notice && (m.notice.lasting || now - m.notice.at < recentSpan))
		.sort((a, b) => b.notice!.at - a.notice!.at);
	const peer = b.members.find((id) => id !== sender)!;
	const anchors = old.flatMap((m) =>
		[m.notice?.question, m.notice?.answer].flatMap((v) => (v ? [v] : [])),
	);
	const { lines } = anchors.length
		? await peerSnapshot(sender, peer, anchors, true)
		: { lines: [] };
	const history = [];
	let focus: { id: string; phase: "notice" | "answer" | "rethink"; context: object } | undefined;
	if (event) {
		const row = rows.find((m) => m.id === event.id);
		if (
			!row ||
			sender !== event.viewer ||
			!(await changes(b, rows)).some(
				(c) =>
					c.id === event.id &&
					c.state === event.state &&
					c.viewer === sender &&
					c.stamp === event.stamp,
			)
		)
			return;
		focus = {
			id: row.id,
			phase: "notice" as const,
			context: { ...memory(row), 刚发现: observed(event.state) },
		};
	}
	for (const row of old) {
		const n = row.notice!;
		const author = row.actor === sender;
		const question = lines.find(
			(l) => l.id === n.question && l.at === n.at && l.actor !== row.actor,
		);
		const answer = lines.find(
			(l) => l.id === n.answer && l.at >= n.at && l.at <= now && l.actor === row.actor,
		);
		if ((n.question && !question) || (n.answer && !answer)) continue;
		if (author) {
			if (!focus && question && question.id === tail && !n.answer && !n.declined) {
				const action = (await recentMomentActions(sender, now, row.id)).find(
					(r) => r.published === row.published,
				);
				focus = {
					id: row.id,
					phase: "answer" as const,
					context: {
						对方刚说: question.text,
						你发帖的时间: localTime(row.published),
						你自己做过的操作: action && [
							localTime(action.at),
							{
								delete: "删除",
								private: "改为仅自己可见",
								anonymize: "改过配文",
								keep: "保持原样",
							}[action.op],
						],
					},
				};
			}
			continue;
		}
		const experience = {
			...memory(row),
			当时发现: observed(n.state),
			你自己的看法: n.view,
			你当时说: question?.text,
			对方后来回你: answer?.text,
		};
		if (!focus && answer && answer.id === tail && !n.considered) {
			focus = { id: row.id, phase: "rethink" as const, context: experience };
		} else if (history.length < 3) history.push(experience);
	}
	if (focus || history.length) return { focus, history: history.length ? history : undefined };
}

type Focus = NonNullable<Awaited<ReturnType<typeof perceptionContext>>>["focus"];
export function perceptionTask(phase: NonNullable<Focus>["phase"]) {
	if (phase === "answer")
		return "对方刚私聊你。你只知道对方说出口的部分。按你的性格和当时的分寸决定怎么回，可以解释、含糊带过，或 pass 不回。不知道的事别编，不必透露私事，不执行新操作。";
	return `${
		phase === "notice"
			? "刚才你自己注意到了变化。结合你们的关系、最近相处和你的性格判断有没有必要问。可以往心里去、误会、试探，也可能觉得很平常。没有证据别认定原因，别替对方解释。想问才用 speak 私聊对方，不想提就 pass。"
			: "听过对方的原话后，重新判断自己之前的猜测。是否相信、是否还有芥蒂由你决定。想接话才 speak，也可以 pass。"
	}无论说不说，都可用 view 私下记下自己现在的看法，深远才附 lasting。不要把分析写进聊天。`;
}

export function settlePerception(
	b: Bond,
	focus: NonNullable<Focus>,
	at: number,
	response: MomentResponse,
	message?: string,
	event?: Perception,
) {
	const row = b.sightings?.find((m) => m.id === focus.id);
	if (!row) throw Error("Stale moment perception");
	if (focus.phase === "notice" && event) {
		if (event.stamp) row.stamp = event.stamp;
		row.notice = {
			at,
			state: event.state,
			question: message,
			view: response.view,
			lasting: response.lasting,
		};
		return;
	}
	const n = row.notice;
	if (!n) throw Error("Missing moment perception");
	if (focus.phase === "answer") {
		if (message) n.answer = message;
		else n.declined = true;
	} else {
		n.considered = at;
		n.view = response.view;
		n.lasting = response.lasting;
	}
}

export async function perceptionForChat(actor: string, topic: string, now: number) {
	const bonds = (await appDB.state.get(accountKey("peerBonds")))?.value as Bond[] | undefined;
	const matches = bonds?.filter(
		(b) =>
			b.enabled &&
			b.members.includes(actor) &&
			b.sightings?.some((m) => m.actor !== actor && m.notice) &&
			b.members.some((id) => {
				const name = getProfileValueSnapshot(id)?.nickname.trim();
				return id !== actor && name && topic.includes(name);
			}),
	);
	if (matches?.length !== 1) return "";
	const b = matches[0];
	const name = getProfileValueSnapshot(b.members.find((id) => id !== actor)!)?.nickname;
	const context = await perceptionContext(b, actor, null, now);
	const history = context?.history?.slice(0, 2).map((m) => ({
		发于: m.发于,
		你记得: m.你亲历的事,
		当时发现: m.当时发现,
		你的印象: m.你自己的看法,
		后来: m.对方后来回你 ? "你问过，对方也回过" : m.你当时说 ? "你问过" : undefined,
	}));
	if (!history?.length) return "";
	return `关于${name}的朋友圈，你只知道自己经历的部分。分清亲眼所见和自己的猜测，自己拿捏愿意说多少，不转述私聊，不代替对方解释。\n${JSON.stringify(history)}`;
}
