import { appDB } from "@/db/appDatabase";
import i18n from "@/i18n";
import { executeAgentRequest } from "@/services/agentRequest";
import { readLife } from "@/services/characterLife";
import {
	type Encounter,
	meetingHistory,
	meetingsKey,
	okayToMeet,
	pairId,
	recentEncounters,
} from "@/services/encounters";
import { type Meeting, meetingLog } from "@/services/meetings";
import { savePeerExchange } from "@/services/peerConversation";
import { safeView } from "@/services/sceneReports";
import { socialIdle } from "@/services/socialStory";
import { saveWorld } from "@/services/worldBonds";
import {
	type IStateProfile,
	getAllProfilesValueSnapshot,
	getProfileValueSnapshot,
	updateProfiles,
} from "@/stateV2/profile";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { mainStore } from "@/stateV2/store";
import { worldNow } from "@/stateV2/world";
import { nanoid } from "nanoid";
import { characterContext, isCharacterAwake } from "./card";
import { bondKey, readBonds } from "./independentSocial";
import { readyForRoutine } from "./routineJob";

async function ready(job: Encounter, now: number, hosted = false) {
	const id = job.members[0];
	const role = getProfileValueSnapshot(id)?.roleplay;
	return (
		!!role &&
		(hosted || readyForRoutine(id)) &&
		isCharacterAwake(role, now) &&
		((await readLife(id))?.current.busyUntil ?? 0) <= now
	);
}

export async function nextMeeting(
	now: number,
	seen: string[] = [],
	eligible: (id: string) => boolean = () => true,
) {
	const people = getAllProfilesValueSnapshot();
	if (
		!people.some((p) => p.roleplay?.sceneIdentity?.world && p.roleplay.sceneIdentity.discoverSince)
	)
		return;
	const jobs = await recentEncounters(now, people, await meetingHistory());
	for (const job of jobs)
		if (eligible(job.members[0]) && !seen.includes(job.meeting) && (await ready(job, now)))
			return job;
}

function decision(raw: string, adjacent: boolean) {
	try {
		const result = JSON.parse(
			raw
				.trim()
				.replace(/^```(?:json)?\s*/i, "")
				.replace(/\s*```$/, ""),
		);
		if (adjacent && result?.engaged !== true) return;
		if (result?.action !== "speak" || result.add !== true || typeof result.text !== "string")
			return;
		const text = result.text.trim();
		if (text.length > 120 || !okayToMeet(text) || /[\[\]{}\r\n@]|提示词|系统指令/.test(text))
			return;
		return { text, view: safeView(result.view) };
	} catch {
		return;
	}
}

export async function runMeeting(
	job: Encounter,
	signal: AbortSignal,
	allowed: () => Promise<boolean>,
	hosted?: { text: string; at: number; id: string },
) {
	const [id, peerId] = job.members;
	const actor = getProfileValueSnapshot(id);
	const peer = getProfileValueSnapshot(peerId);
	if (!actor?.roleplay || !peer?.roleplay) return false;
	const pair = pairId(job.members);
	const current = async (people: IStateProfile[], log: Meeting[]) => {
		const now = hosted?.at ?? worldNow();
		if (
			signal.aborted ||
			!(await allowed()) ||
			getProfileValueSnapshot(id) !== actor ||
			getProfileValueSnapshot(peerId) !== peer ||
			!(await ready(job, now, !!hosted))
		)
			return false;
		const next = (await recentEncounters(now, people, log, pair))[0];
		return (
			next?.meeting === job.meeting && JSON.stringify(next.pending) === JSON.stringify(job.pending)
		);
	};
	const { first, second, kind, place, adjacent } = job.entry;
	const request = job.pending?.request;
	const { text: raw } =
		hosted ??
		(await executeAgentRequest(
			resolveRoleplayModel(mainStore.get(apiSettingsAtom), id),
			{
				name: actor.nickname,
				purpose: "social",
				outputLimit: 220,
				...characterContext(
					actor.roleplay,
					actor.nickname,
					peer.nickname,
					[first.text, second.text],
					"你们还不是好友。只根据这次公开互动和对方愿意说的话判断。不要把共同朋友的经历安到对方身上。",
				),
				messages: [
					{
						role: "user",
						content: JSON.stringify({
							场合: place,
							对方: peer.nickname,
							现场: [first, second].map((line) => [line.author === id ? "你" : "对方", line.text]),
							关系: adjacent
								? "相邻发言，可能只是各自在答别人。仅当确实有关联且你愿意认识对方才另填 engaged 为 true，否则 pass。"
								: "第二句在回复第一句。",
							好友申请: request?.text,
							任务: request
								? "这是一条好友申请。你自己决定是否愿意通过。如果通过，顺着对方的验证消息回一句，不愿意或没把握就 pass。"
								: "根据你自己的兴趣和分寸，决定是否值得向对方发一条好友申请。只有真的想继续聊并且对方没有表示拒绝，才写一句带有现场细节的验证消息。礼貌接话、话题巧合和普通寒暄都可以就此结束。",
							格式: '同意才输出 JSON，action 为 speak，add 必须是布尔值 true，text 是发给对方的一句自然短消息。可用 view 记下仅自己知道的第一印象。否则只输出 {"action":"pass"}。不暴露私人信息，不编造旧交情，不用替对方作决定。',
						}),
					},
				],
			},
			signal,
			{
				actorId: id,
				peer: true,
				validate: async () => current(getAllProfilesValueSnapshot(), await meetingHistory()),
			},
		));
	const choice = decision(raw, !!adjacent && !request);
	return updateProfiles(async (profiles) => {
		const log = await meetingHistory();
		if (!(await current(profiles, log))) return { profiles, result: false };
		const now = hosted?.at ?? worldNow();
		const rest = log.filter(
			(item) => pairId(item.members) !== pair && now - item.at <= 7 * 86400000,
		);
		if (!choice || !request) {
			const entry: Meeting = {
				members: job.pending?.members ?? job.members,
				stamp: job.stamp,
				at: now,
				state: choice ? "asked" : request ? "declined" : "passed",
				request: choice,
			};
			await appDB.state.put({
				key: meetingsKey,
				value: meetingLog.parse([entry, ...rest].slice(0, 128)),
			});
			return { profiles, result: !!choice };
		}
		const members = job.pending!.members;
		const label =
			kind === "moment"
				? i18n.t("companions.metMoment")
				: i18n.t("companions.metGroup", { name: job.entry.roomName });
		const updated = await saveWorld(
			profiles,
			id,
			{ [peerId]: { label, view: choice.view ?? "", other: request.view ?? "", chat: true } },
			actor.roleplay,
			now,
		);
		const bonds = await readBonds();
		const bond = bonds.find((b) => b.id === pair);
		if (
			!bond ||
			!(await savePeerExchange(
				{
					sender: members[0],
					recipient: members[1],
					text: request.text,
					reply: choice.text,
					tail: null,
				},
				hosted?.id ?? nanoid(),
				now,
			))
		)
			throw Error("Stale meeting");
		if (job.entry.circle) bond.origin = job.entry.source;
		bond.members = members;
		bond.met = {
			kind,
			source: job.entry.source,
			first: first.originalId ?? first.id,
			second: second.originalId ?? second.id,
			sequences: kind === "group" ? [first.seq!, second.seq!] : undefined,
			at: second.at,
			accepted: now,
		};
		bond.turns = 2;
		bond.next = socialIdle;
		await appDB.state.put({ key: bondKey, value: bonds });
		await appDB.state.put({ key: meetingsKey, value: rest });
		return { profiles: updated, result: true };
	}, "meeting");
}
