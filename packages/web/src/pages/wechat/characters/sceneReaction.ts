import { appDB } from "@/db/appDatabase";
import { executeAgentRequest } from "@/services/agentRequest";
import { readLife } from "@/services/characterLife";
import { circleConnection, sharedPosts } from "@/services/circleStore";
import { perspectiveRule } from "@/services/hearsay";
import { peerSnapshot, savePeerExchange } from "@/services/peerConversation";
import {
	type PrivateStep,
	nextPrivateStep,
	participantsOf,
	refusesInquiry,
	threadOutcomes,
} from "@/services/sceneFollowUp";
import { lastingDirection } from "@/services/sceneMemory";
import {
	type HeardEvent,
	type Reaction,
	peerViews,
	personalViews,
	reports,
	safeView,
	saveReports,
	sceneEvents,
	sceneEvidence,
} from "@/services/sceneReports";
import { decodeSocialTurn } from "@/services/socialStory";
import { castTie } from "@/services/starterTies";
import { getMyProfileValueSnapshot, getProfileValueSnapshot } from "@/stateV2/profile";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { mainStore } from "@/stateV2/store";
import { worldNow } from "@/stateV2/world";
import { nanoid } from "nanoid";
import SparkMD5 from "spark-md5";
import { localSettings } from "./automationPreferences";
import { characterContext, isCharacterAwake } from "./card";
import { originActive, readBonds } from "./independentSocial";
import { momentExchange, momentExchangeReady } from "./momentScene";
import { readyForRoutine } from "./routineJob";

const minute = 60000;
const readyAt = (e: HeardEvent) => e.heardAt + (e.sighting ? 90000 : 0);
export type SceneJob = NonNullable<ReturnType<typeof momentExchange>> | PrivateSceneJob;
type PrivateSceneJob = {
	publicComment?: false;
	scene: HeardEvent;
	step: "reaction" | "answer" | PrivateStep;
	members: [string, string];
	next: number;
	minutes: number;
};
const jobOwner = (job: PrivateSceneJob) =>
	job.scene.later ? participantsOf(job.scene)[0] : job.scene.to;

export function sceneContactAt(event: HeardEvent, now: number) {
	const reaction = event.reaction;
	if (!reaction && momentExchange(event, now)) return;
	if (!reaction) return localSettings().characters[event.to]?.inquiry ? undefined : readyAt(event);
	if (!reaction.contact || event.answer?.advice === "stop") return;
	if (reaction.mark && !event.answer && now - reaction.at < 20 * minute) return;
	return (event.answer?.at ?? reaction.at) + minute;
}

export async function awaitingScene(id: string, now: number) {
	const events = await sceneEvents(id, now);
	return events.some((event) => {
		if (
			event.later?.question?.mark &&
			nextPrivateStep(event, now) &&
			now - (event.later.response?.at ?? event.later.question.at) < 15 * minute
		)
			return true;
		if (event.to !== id || (now - event.heardAt >= 30 * minute && !event.reaction)) return false;
		if (!event.reaction) return true;
		if (event.reaction.publication) return false;
		return (
			(!!event.reaction.mark && !event.answer && now - event.reaction.at < 20 * minute) ||
			(sceneContactAt(event, now) ?? 0) > now
		);
	});
}

function waiting(event: HeardEvent, now: number): PrivateSceneJob | undefined {
	if (event.later) return nextPrivateStep(event, now);
	if (event.reaction?.publication) return;
	if (now - event.heardAt > 1440 * minute) return;
	if (!event.reaction)
		return {
			scene: event,
			step: "reaction",
			members: [event.to, event.from],
			next: readyAt(event),
			minutes: 60,
		};
	if (event.reaction.mark && !event.answer && now - event.reaction.at < 20 * minute)
		return {
			scene: event,
			step: "answer",
			members: [event.from, event.to],
			next: event.reaction.at + 2 * minute,
			minutes: 60,
		};
}

export function sceneToken(job: SceneJob) {
	return JSON.stringify([
		job.publicComment ? "comment" : "inquiry",
		job.scene.from,
		job.scene.reply,
		job.step,
	]);
}

async function available(job: SceneJob, now: number) {
	const { scene, members, next } = job;
	if (
		next > now ||
		(job.publicComment
			? !momentExchange(scene, now) || !(await momentExchangeReady(job, now))
			: !localSettings().characters[jobOwner(job)]?.inquiry) ||
		!readyForRoutine(members[0])
	)
		return false;
	if (!isCharacterAwake(getProfileValueSnapshot(members[0])?.roleplay, now)) return false;
	const pair = (await readBonds()).find((b) => members.every((id) => b.members.includes(id)));
	if (pair && (!pair.enabled || !(await originActive(pair)))) return false;
	return ((await readLife(members[0]))?.current.busyUntil ?? 0) <= now;
}

export async function nextSceneJob(
	now: number,
	seen: string[] = [],
	eligible: (id: string) => boolean = () => true,
) {
	const { characters } = localSettings();
	const pending: SceneJob[] = [];
	for (const [id, settings] of Object.entries(characters)) {
		if (!settings?.inquiry && !settings?.comment?.enabled) continue;
		const events = await sceneEvents(id, now);
		if (settings?.inquiry) {
			for (const e of events) {
				if (!e.later || participantsOf(e)[0] !== id) continue;
				const next = nextPrivateStep(e, now);
				if (next) pending.push(next);
			}
		}
		const incoming = events.filter((e) => e.to === id);
		const used = new Set<string>();
		for (const event of incoming) {
			const job = event.later
				? undefined
				: momentExchange(event, now) ?? (settings?.inquiry ? waiting(event, now) : undefined);
			if (job && job.step !== "reaction") pending.push(job);
			if (used.has(event.from)) continue;
			used.add(event.from);
			if (
				job?.step === "reaction" &&
				!incoming.some(
					(e) => e.from === event.from && e.reaction && now - e.reaction.at < 60 * minute,
				)
			)
				pending.push(job);
		}
	}
	for (const job of pending.sort(
		(a, b) => Number(a.step === "reaction") - Number(b.step === "reaction") || a.next - b.next,
	)) {
		if (eligible(job.members[0]) && !seen.includes(sceneToken(job)) && (await available(job, now)))
			return job;
	}
}

export async function runSceneJob(
	job: PrivateSceneJob,
	signal: AbortSignal,
	allowed: () => Promise<boolean>,
) {
	const [sender, recipient] = job.members;
	const { scene, step } = job;
	const actor = getProfileValueSnapshot(sender);
	const peer = getProfileValueSnapshot(recipient);
	const me = getMyProfileValueSnapshot();
	if (!actor?.roleplay || !peer?.roleplay || !me) return false;
	const now = worldNow();
	const answering = step === "answer" || step === "response" || step === "closing";
	const later = scene.later;
	const origin = later && scene[later.after];
	const parentId =
		step === "response"
			? later?.question?.mark?.id
			: step === "closing"
				? later?.response?.mark?.id
				: step === "answer"
					? scene.reaction?.mark?.id
					: undefined;
	const subject = me.nickname === "我" ? "共同认识的那位朋友" : me.nickname;
	const anchors = later
		? threadOutcomes(scene).flatMap((o) => (o.mark ? [o.mark.id] : []))
		: parentId
			? [parentId]
			: [];
	const snapshot = () => peerSnapshot(sender, recipient, anchors);
	const chat = await snapshot();
	if (
		step === "question" &&
		origin &&
		chat.lines.some((l) => l.at >= origin.at && l.actor === recipient && refusesInquiry(l.text))
	)
		return false;
	const outlook = async (at: number) => {
		const [events, group, posts] = await Promise.all([
			sceneEvents(sender, at, true),
			circleConnection(sender, recipient),
			sharedPosts([sender, recipient]),
		]);
		return {
			你们共同的群聊: group,
			彼此可见的公开动态: posts.slice(0, 2),
			相处后你对同伴的看法: peerViews(events, sender, recipient, at),
			你对共同朋友的看法从早到晚: await personalViews(sender, at, events),
			你此前所见或听到的互动: events
				.filter((e) => e.reply !== scene.reply && (e.to === recipient || e.from === recipient))
				.slice(0, 3)
				.reverse()
				.map((e) => sceneEvidence(e, sender, subject)),
		};
	};
	const history = await outlook(now);
	const valid = async () => {
		const at = worldNow();
		if (
			signal.aborted ||
			!(await allowed()) ||
			!(await available(job, at)) ||
			getProfileValueSnapshot(sender) !== actor ||
			getProfileValueSnapshot(recipient) !== peer ||
			getMyProfileValueSnapshot() !== me
		)
			return false;
		const current = (await sceneEvents(jobOwner(job), at)).find(
			(e) => e.reply === scene.reply && e.from === scene.from,
		);
		if (
			!current ||
			waiting(current, at)?.step !== step ||
			JSON.stringify(current) !== JSON.stringify(scene)
		)
			return false;
		return (
			JSON.stringify(await snapshot()) === JSON.stringify(chat) &&
			JSON.stringify(await outlook(at)) === JSON.stringify(history)
		);
	};
	const parent = chat.lines.find((l) => l.id === parentId);
	if (answering && (!parent || parent.actor !== recipient)) return false;
	const previous = chat.lines.filter((l) => l.at <= now).slice(-6);
	const privateLine = (l: (typeof chat.lines)[number]) => [
		l.actor === sender
			? `${actor.nickname}（你）→${peer.nickname}（同伴）`
			: `${peer.nickname}（同伴）→${actor.nickname}（你）`,
		l.text,
	];
	const model = resolveRoleplayModel(mainStore.get(apiSettingsAtom), sender);
	const task =
		step === "question"
			? "你当时看见同伴在公开场合接了一句话，没有当众回应。现在才有空再想起它。结合当时原话和后来发生的事，先判断自己是否还在意、有没有误会、对方是否已解释或拒绝了。如果还想知道，可以在你们的私聊里自然问一句，带一个恰当的小细节。已经说开、没必要或不合适就 pass。不要预设对方的感情。"
			: step === "response"
				? "你当时在大家面前说过那句话。同伴隔了一阵子才私下来问。看清对方真正问的是什么，再结合你当时的想法决定是否愿意解释、承认犹豫、开玩笑带过，或者保持沉默。别替共同朋友表态。"
				: step === "closing"
					? "同伴私下回应了你之前的疑问。根据真实答复重新理解那次互动，想想自己对同伴和共同朋友的看法有没有改变。可以只在心里想明白，选 pass，也可以用一句话自然收尾。不要继续追问。"
					: answering
						? "对方私下来找你。结合之前的交情和对方这句话，你可以解释、反问、维护边界，或者不回。只说自己愿意说的部分，不替共同朋友表态。"
						: `${
								scene.sighting
									? `你自己在${scene.kind === "moment" ? "朋友圈" : "群里"}看到了这位同伴和共同朋友的互动。没人向你转述。只根据看得见的内容判断，玩笑、默契或靠近都有不同解释。不要复读原话，不假装知道他们私下的事。`
									: "这位同伴刚向你提起一件与共同朋友有关的事。"
							}比较之前和现在，结合自己的性格、你跟同伴的关系、你对共同朋友的印象，判断这件事对你们各自意味着什么。你可以私下问这位同伴一句、表示支持或选择沉默。也可以稍后直接找共同朋友。亲近不等于恋爱，不预设嫉妒，不为制造冲突强行追问。`;
	const guidance = later
		? `只写自己的主观变化，不抄私聊原话，不把猜测当事实。若确实要求对方到此为止，填advice为stop。${step === "question" ? "" : "只有这次谈话让你确有理由稍后单独找共同朋友时才填contact为true，不要转述这段私聊。"}`
		: answering
			? "只有当你的回话明确劝对方自己联系共同朋友时填advice为ask，要求别再过问时填stop，其他省略。"
			: "只有当你自己有理由随后主动找共同朋友时才填contact为true，愿意私下询问不代表一定要联系本人。";
	const { text: raw } = await executeAgentRequest(
		model,
		{
			name: actor.nickname,
			purpose: "social",
			...characterContext(
				actor.roleplay,
				actor.nickname,
				subject,
				[...previous.map((l) => l.text), ...(scene.sighting?.lines ?? [scene.word])],
				"你正与同伴私聊，遵循你们原有的关系和之后的变化。",
			),
			messages: [
				...previous.map((l) => ({
					role: l.actor === sender ? ("assistant" as const) : ("user" as const),
					content: l.text,
				})),
				{
					role: "user",
					content: JSON.stringify({
						当前交谈对象: peer.nickname,
						共同朋友: subject,
						你们的关系:
							actor.roleplay.relationships?.[recipient]?.slice(0, 400) ||
							castTie(actor, peer)?.view,
						...history,
						这次的来由: sceneEvidence(scene, sender, subject),
						你知道的范围: !scene.sighting && sender === scene.to ? perspectiveRule : undefined,
						对方刚才说: parent && privateLine(parent),
						当时的时间: origin && new Date(origin.at).toLocaleString("zh-CN"),
						这次私聊的来回:
							later && chat.lines.filter((l) => anchors.includes(l.id)).map(privateLine),
						任务: task,
						长期影响: lastingDirection,
						格式: `只输出JSON。action取speak或pass。仅speak时text为发给当前同伴的一句话，不得泄露共同朋友私聊、个人资料或内心看法；仅在实际有变化时填shift。无论是否开口，都可用view记录你对共同朋友的新看法、peerView记录你对同伴的新看法，各一句40字以内，仅自己知道，不是事实。${guidance}`,
					}),
				},
			],
			outputLimit: 360,
		},
		signal,
		{ actorId: sender, peer: true, validate: valid },
	);
	let data: Record<string, unknown>;
	try {
		data = JSON.parse(
			raw
				.trim()
				.replace(/^```(?:json)?\s*/i, "")
				.replace(/\s*```$/, ""),
		);
	} catch {
		return false;
	}
	if (!data || !["speak", "pass"].includes(String(data.action))) return false;
	const turn = decodeSocialTurn(raw, sender, [recipient], [], worldNow());
	if (
		data.action === "speak" &&
		(!turn ||
			turn.whisper ||
			turn.invite ||
			previous.some((l) => l.text === turn.text) ||
			(later &&
				(turn.text.length > 240 ||
					/[\n\r]/.test(turn.text) ||
					scene.sighting?.responses.some((r) => r.text === turn.text))) ||
			/\[(?:转告|印象|状态)[:：]/.test(turn.text))
	)
		return false;
	return appDB.transaction(
		"rw",
		[appDB.state, appDB.messages, appDB.ignored, appDB.leases, appDB.rooms],
		async () => {
			if (!(await valid())) return false;
			const list = await reports(scene.from);
			let record = list.find((r) => r.reply === scene.reply && r.to === scene.to);
			if (!record && scene.sighting && step === "reaction") {
				const { to, kind, source, reply, stamp, sequences, at, heardAt } = scene;
				record = { to, kind, source, reply, stamp, sequences, at, heardAt, word: "" };
				list.unshift(record);
			}
			if (!record || signal.aborted) return false;
			if (step === "reaction" || step === "answer") {
				if (record[step]) return false;
			} else if (!record.later || record.later[step]) return false;
			const at = worldNow();
			const thought = (value: unknown) => {
				const note = safeView(value);
				if (!later || !note) return note;
				const words = note.replace(/[\s\p{P}]/gu, "");
				const lines = [...chat.lines.map((l) => l.text), turn?.text];
				return lines.some((line) => {
					const source = line?.replace(/[\s\p{P}]/gu, "");
					return (
						source &&
						(source === words ||
							(source.length >= 6 && words.includes(source)) ||
							(words.length >= 6 && source.includes(words)))
					);
				})
					? undefined
					: note;
			};
			const result: Reaction = {
				at,
				lasting: typeof data.lasting === "boolean" ? data.lasting : undefined,
				contact:
					data.contact === true &&
					(step === "reaction" ||
						(step === "response" && !!turn) ||
						(step === "closing" && !record.later?.response?.contact)),
				view: thought(data.view),
				peerView: thought(data.peerView),
			};
			if (turn) {
				const token = nanoid();
				if (
					!(await savePeerExchange(
						{ sender, recipient, text: turn.text, tail: chat.tail },
						token,
						at,
					))
				)
					return false;
				if (answering || later) {
					if (data.advice === "stop" || refusesInquiry(turn.text)) result.advice = "stop";
					else if (data.advice === "ask") result.advice = "ask";
				}
				result.mark = { ...turn.mark(`peer:${token}`, false), at };
				result.stamp = SparkMD5.hash(turn.text);
			}
			if (step === "reaction" || step === "answer") record[step] = result;
			else record.later![step] = result;
			await saveReports(scene.from, list, at);
			return !!turn;
		},
	);
}
