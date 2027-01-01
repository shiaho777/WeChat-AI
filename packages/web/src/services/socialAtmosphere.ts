import { appDB, messageKey } from "@/db/appDatabase";
import { directThread, groupMessageById, visibleDirect } from "@/db/messageRepository";
import type { Bond } from "@/pages/wechat/characters/independentSocial";
import { accountKey, activeAccount } from "@/stateV2/identity";
import { worldNow } from "@/stateV2/world";
import { socialFeeling } from "./emotionalContinuity";
import { directOriginal } from "./messageFacts";
import { type StoryMark, feelingNames } from "./socialStory";

export async function socialAtmosphere(actor: string, purpose?: string, now = worldNow()) {
	const personal = !purpose || purpose === "reply" || purpose === "initiative";
	if (!actor || (!personal && purpose !== "moment")) return "";
	const rooms = await appDB.rooms
		.filter(
			(r) =>
				!!r.enabled &&
				r.circle?.owner === activeAccount &&
				(r.creatorId === actor || r.memberIds.includes(actor)),
		)
		.toArray();
	const hour = 3600000;
	const newest = (marks?: StoryMark[]) =>
		marks
			?.slice()
			.reverse()
			.find((m) => m.actor === actor && m.feeling && m.at <= now);
	const moods: StoryMark[] = [];
	let topic = "";
	let topicAt = 0;
	for (const room of rooms) {
		const m = personal && newest(room.circle?.marks);
		if (m) {
			const row = await groupMessageById(m.id);
			if (row?.kind === "group" && row.roomId === room.id && row.actorId === actor) moods.push(m);
		}
		const at = room.lastSpoken?.[actor] ?? 0;
		if (
			(personal || room.circle?.sharing !== "chat") &&
			room.circle?.publicTopic &&
			at > topicAt &&
			at <= now &&
			now - at < 24 * hour
		) {
			topic = room.circle.publicTopic;
			topicAt = at;
		}
	}
	if (personal) {
		const bonds = ((await appDB.state.get(accountKey("peerBonds")))?.value ?? []) as Bond[];
		for (const b of bonds) {
			if (
				!b.enabled ||
				!b.members.includes(actor) ||
				(b.origin &&
					!rooms.some(
						(r) =>
							r.id === b.origin &&
							r.circle?.sideChats &&
							b.members.every((p) => r.creatorId === p || r.memberIds.includes(p)),
					))
			)
				continue;
			const mark = newest(b.marks);
			if (!mark) continue;
			const peer = b.members.find((id) => id !== actor)!;
			const row = await appDB.messages.get(messageKey(directThread(peer, actor), mark.id));
			if (
				row?.kind === "direct" &&
				visibleDirect(row.message, actor) &&
				visibleDirect(row.message, peer) &&
				directOriginal(row.message) &&
				!(await appDB.ignored.get([accountKey(actor, peer), `direct:${mark.id}`]))
			)
				moods.push(mark);
		}
	}
	const recent = moods.sort((a, b) => b.at - a.at);
	const mood = recent[0] && socialFeeling(recent[0], now) ? recent[0] : undefined;
	const earlier = mood && recent.find((m) => m.feeling !== mood.feeling && socialFeeling(m, now));
	const feeling =
		mood?.feeling &&
		[earlier?.feeling && feelingNames[earlier.feeling], feelingNames[mood.feeling]]
			.filter(Boolean)
			.join(" → ");
	return [
		feeling &&
			`你自己在别处的情绪变化：${feeling}（最近一次在${new Date(mood.at).toLocaleString("zh-CN")}）。结合近况判断余韵，别把它说出来。不归因于聊天对象，不虚构原因，不要求对方安慰。`,
		topic &&
			`还可以对外提起这个话题 ${JSON.stringify(topic)}。合适才提，不推测人物、私下对话或结果。`,
	]
		.filter(Boolean)
		.join("\n");
}
