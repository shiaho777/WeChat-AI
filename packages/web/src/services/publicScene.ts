import {
	localSettings,
	privateFollowUpsEnabled,
} from "@/pages/wechat/characters/automationPreferences";
import { characterContext } from "@/pages/wechat/characters/card";
import { getMyProfileValueSnapshot, getProfileValueSnapshot } from "@/stateV2/profile";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { mainStore } from "@/stateV2/store";
import { worldNow } from "@/stateV2/world";
import SparkMD5 from "spark-md5";
import { executeAgentRequest } from "./agentRequest";
import { type PeerExchange, peerSnapshot, savePeerExchange } from "./peerConversation";
import { refusesInquiry, revisitDelay } from "./sceneFollowUp";
import { lastingDirection } from "./sceneMemory";
import {
	type HeardEvent,
	type Reaction,
	groupTone,
	reports,
	safeView,
	saveReports,
	sceneEvents,
	sceneEvidence,
} from "./sceneReports";
import { decodeSocialTurn, feelingNames } from "./socialStory";
import { castTie } from "./starterTies";

export type PublicStep = "reaction" | "answer" | "follow";
export type Exchange = { scene: HeardEvent; step: PublicStep; members: [string, string] };
export type PublicTurn = Exchange & {
	text: string;
	result: Reaction;
	privateMessage?: PeerExchange;
	revisitIn?: number;
};

export function exchangeFor(scene: HeardEvent, now: number): Exchange | undefined {
	if (!scene.sighting || now < scene.at) return;
	const { reaction, answer, follow } = scene;
	if (!reaction && now - scene.at < 6 * 3600000)
		return { scene, step: "reaction", members: [scene.to, scene.from] };
	if (!reaction?.publication || follow) return;
	if (!answer && now - reaction.at < 20 * 60000)
		return { scene, step: "answer", members: [scene.from, scene.to] };
	if (answer?.publication?.invite && now - answer.at < 20 * 60000)
		return { scene, step: "follow", members: [scene.to, scene.from] };
}

export function targetOf({ scene, step }: Exchange) {
	const prev = step === "answer" ? scene.reaction : step === "follow" ? scene.answer : undefined;
	return prev?.publication?.seq ?? prev?.mark?.id ?? scene.sighting!.anchor;
}

export async function exchangeCurrent(exchange: Exchange, now: number) {
	const { scene, step } = exchange;
	const events = await sceneEvents(scene.to, now);
	const current = events.find((e) => e.from === scene.from && e.reply === scene.reply);
	return (
		!!current &&
		exchangeFor(current, now)?.step === step &&
		JSON.stringify(current) === JSON.stringify(scene)
	);
}

export async function composePublicTurn(
	exchange: Exchange,
	signal: AbortSignal,
	allowed: () => Promise<boolean>,
	context: unknown,
) {
	const {
		scene,
		step,
		members: [actorId, peerId],
	} = exchange;
	const actor = getProfileValueSnapshot(actorId);
	const peer = getProfileValueSnapshot(peerId);
	const me = getMyProfileValueSnapshot();
	const sighting = scene.sighting;
	if (!actor?.roleplay || !peer?.roleplay || !me || !sighting) return;
	const canAsk = step === "reaction" && localSettings().characters[actorId]?.inquiry;
	const canRevisit =
		step !== "reaction" &&
		!!localSettings().characters[actorId]?.inquiry &&
		!refusesInquiry(sighting.responses.at(-1)?.text ?? "");
	const chat = canAsk ? await peerSnapshot(actorId, peerId, []) : undefined;
	const canContact = step === "reaction" && privateFollowUpsEnabled(actorId);
	const subject = me.nickname === "我" ? "共同朋友" : me.nickname;
	const venue = scene.kind === "moment" ? "朋友圈评论区" : "共同群聊";
	const task =
		step === "reaction"
			? "你看见共同朋友和同伴的互动。想想你的第一反应。若自然，可以就地加入，打趣、关心、问一句或帮人解围。不预设暧昧或吃醋，也可以只留意，保持沉默。"
			: step === "answer"
				? "同伴刚在大家面前接了话。你是原本参与互动的人。结合对方的措辞和你的性格重新判断，自己决定如何接话、澄清、维护对方、转移话题或不回应。不要代替共同朋友解释。"
				: "对方接住了你的话。确实需要回答才简短回应一次，给共同朋友留出接话空间，不追问。";
	const addressee = step === "reaction" && !sighting.userFirst ? subject : peer.nickname;
	const feeling = step === "follow" ? scene.reaction?.mark?.feeling : undefined;
	const history = [...sighting.lines, ...sighting.responses.map((r) => r.text)];
	const readTone = () => groupTone(actorId, [peerId], worldNow());
	const tone = await readTone();
	const { text: raw, usage } = await executeAgentRequest(
		resolveRoleplayModel(mainStore.get(apiSettingsAtom), actorId),
		{
			name: actor.nickname,
			purpose: "social",
			...characterContext(
				actor.roleplay,
				actor.nickname,
				subject,
				history,
				`此刻在${venue}，只能使用在场的人可见的内容。`,
			),
			messages: [
				{
					role: "user",
					content: JSON.stringify({
						场合: venue,
						共同朋友: subject,
						同伴: peer.nickname,
						原有交情:
							actor.roleplay.relationships?.[peerId]?.slice(0, 400) || castTie(actor, peer)?.view,
						以往相处: tone,
						其他选择: [
							canRevisit &&
								"如果同伴这句话让你在意，但当众不方便接，想等心情平复后再决定是否私下问同伴，选 pass 并用 revisitAfter 填等待的分钟数（15 至 2880）。现在不写消息。普通沉默、已经说清或对方不想再谈时省略。",
							chat &&
								"允许单独联系同伴。想避开大家私下和这位同伴说一句才用 action 为 private，to 为 1，text 只发给同伴。不要同时公开接话。",
							canContact &&
								"若选择 pass 或 private，而且确有理由稍后自己联系共同朋友，可填 contact 为 true。",
						].filter(Boolean),
						现场: context,
						公开回复对象: addressee,
						你上次开口时的心情: feeling && feelingNames[feeling],
						互动顺序: sceneEvidence(scene, actorId, subject),
						任务: task,
						长期影响: lastingDirection,
						格式: `只输出 JSON。愿意公开接话才用 speak，text 仅一句自然的公开回复。界面会标出回复对象，不要加说话人或回复前缀。不要重复原话，不转述私聊、内心或猜测，不点破隐私。不接话就用 pass。无论是否接话，view 可写自己对共同朋友的新印象，peerView 可写对同伴的新看法，分别限40字，仅自己知道。仅当这次公开发言实际改变了你和同伴的相处时才填 shift。${step === "answer" ? "确实向同伴提问、希望对方继续时可另填 invite 为 true。" : ""}`,
					}),
				},
			],
			outputLimit: 340,
		},
		signal,
		{
			actorId,
			peer: true,
			validate: async () =>
				!signal.aborted &&
				actor === getProfileValueSnapshot(actorId) &&
				peer === getProfileValueSnapshot(peerId) &&
				me === getMyProfileValueSnapshot() &&
				(await allowed()) &&
				tone === (await readTone()) &&
				(await exchangeCurrent(exchange, worldNow())),
		},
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
		return;
	}
	if (
		!data ||
		(data.action !== "speak" &&
			data.action !== "pass" &&
			!(chat && data.action === "private" && data.to === 1))
	)
		return;
	const line = decodeSocialTurn(raw, actorId, [peerId], [], worldNow());
	const normalize = (s: string) =>
		s
			.normalize("NFKC")
			.replace(/[\p{P}\s]/gu, "")
			.toLowerCase();
	const text = line?.text.trim() ?? "";
	if (
		data.action !== "pass" &&
		(!line ||
			line.invite ||
			(line.whisper && chat?.lines.some((l) => normalize(l.text) === normalize(text))) ||
			!text ||
			text.length > 240 ||
			/[\n\r]|[【［\[]\s*(?:印象|转告|轉告|状态|下一条|邀群)|\[\[SKIP\]\]/.test(text) ||
			history.some((t) => normalize(t) === normalize(text)))
	)
		return;
	const at = worldNow();
	const result: Reaction = {
		at,
		lasting: typeof data.lasting === "boolean" ? data.lasting : undefined,
		contact: canContact && data.action !== "speak" && data.contact === true,
		view: safeView(data.view),
		peerView: safeView(data.peerView),
	};
	if (line) {
		result.mark = line.mark("", false);
		result.stamp = SparkMD5.hash(text);
		if (!line.whisper)
			result.publication = {
				invite:
					step === "answer" &&
					result.mark.shift !== "distance" &&
					!/别问|别再|算了|不提了|到此为止|別再|別問/.test(text) &&
					(data.invite === true || (data.invite !== false && /[?？]$/.test(text))),
			};
	}
	const privateMessage =
		line?.whisper && chat
			? { sender: actorId, recipient: peerId, tail: chat.tail, text }
			: undefined;
	const revisitIn =
		canRevisit && data.action === "pass" ? revisitDelay(data.revisitAfter) : undefined;
	return { ...exchange, text: line?.whisper ? "" : text, result, usage, privateMessage, revisitIn };
}

export async function recordPublicTurn(turn: PublicTurn, id: string, at: number, seq?: number) {
	const { scene, step, result } = turn;
	if (!(await exchangeCurrent(turn, at))) return false;
	const list = await reports(scene.from);
	let record = list.find((r) => r.to === scene.to && r.reply === scene.reply);
	if (!record && step === "reaction") {
		const { to, kind, source, reply, stamp, sequences, at, heardAt } = scene;
		record = { to, kind, source, reply, stamp, sequences, at, heardAt, word: "" };
		list.unshift(record);
	}
	if (!record || record[step]) return false;
	if (turn.privateMessage) {
		if (
			!localSettings().characters[scene.to]?.inquiry ||
			!(await savePeerExchange(turn.privateMessage, id, at))
		)
			return false;
	}
	record[step] = {
		...result,
		at,
		mark: result.mark && { ...result.mark, id: turn.privateMessage ? `peer:${id}` : id, at },
		publication: result.publication && { ...result.publication, seq },
	};
	const [actor, peer] = turn.members;
	const prefs = localSettings().characters;
	if (turn.revisitIn && !result.mark && step !== "reaction" && prefs[actor]?.inquiry)
		record.later = { after: step === "answer" ? "reaction" : "answer", dueAt: at + turn.revisitIn };
	if (
		step === "reaction" &&
		result.publication &&
		scene.kind === "moment" &&
		prefs[peer]?.inquiry &&
		!prefs[peer]?.comment?.enabled &&
		!refusesInquiry(turn.text)
	) {
		record.answer = { at, contact: false };
		record.later = { after: "reaction", dueAt: at + 45 * 60000 };
	}
	await saveReports(scene.from, list, at);
	return true;
}
