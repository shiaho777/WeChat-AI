import { appDB } from "@/db/appDatabase";
import { groupMessages } from "@/db/messageRepository";
import {
	type GroupRoom,
	groupNameLimit,
	maxGroupMembers,
	newGroup,
	participants,
} from "@/pages/wechat/group/groupState";
import { activeAccount, primaryAccount } from "@/stateV2/identity";
import { withheldOriginals } from "@/stateV2/memoryLayers";
import { type IStateFeed, readFeedList } from "@/stateV2/moments";
import { getProfileValueSnapshot, readProfiles } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import { type Circle, type Sharing, type StoryLine, relationshipChanges } from "./socialStory";

export type CircleRoom = GroupRoom & { circle: Circle };
export const circleIntervals = [60, 360, 1440];
export const socialPath = "/wechat/my/settings/agents/continuity?tab=social";
export const isOwnedCircle = (r?: GroupRoom): r is CircleRoom =>
	!!r?.circle &&
	r.circle.owner === activeAccount &&
	!participants(r).some((m) => m === activeAccount || m === primaryAccount);
export async function ownedCircles() {
	return (await appDB.rooms.toArray()).filter(isOwnedCircle).sort((a, b) => b.lastAt - a.lastAt);
}
export async function circleDirectory() {
	return (await ownedCircles()).map((r) => ({
		id: r.id,
		name: r.name,
		members: participants(r),
		minutes: r.minutes,
		enabled: r.enabled,
		head: r.head,
		lastAt: r.lastAt,
		revision: r.revision,
		premise: r.circle.premise,
		publicTopic: r.circle.publicTopic,
		sideChats: r.circle.sideChats,
		sharing: r.circle.sharing ?? "off",
		feedback: !!r.circle.feedback,
		next: r.circle.next,
	}));
}
export async function saveCircle(
	input: {
		name: string;
		members: string[];
		minutes: number;
		enabled: boolean;
		premise: string;
		publicTopic: string;
		sideChats: boolean;
		sharing?: Sharing;
		feedback?: boolean;
	},
	prior?: { id: string; revision: number },
) {
	const members = input.members;
	const name = input.name.trim();
	if (
		!name ||
		name.length > groupNameLimit ||
		members.length < (prior ? 2 : 3) ||
		members.length > maxGroupMembers ||
		new Set(members).size !== members.length ||
		members.some((id) => id === activeAccount || id === primaryAccount) ||
		!circleIntervals.includes(input.minutes)
	)
		return;
	const profiles = await readProfiles();
	if (
		!members.every((id) =>
			profiles.some(
				(p) =>
					p.id === id && (!input.enabled || (p.roleplay?.enabled && p.roleplay.persona.trim())),
			),
		)
	)
		return;
	return appDB.transaction("rw", appDB.rooms, async () => {
		const old = prior && (await appDB.rooms.get(prior.id));
		if (
			prior &&
			(!isOwnedCircle(old) ||
				old.revision !== prior.revision ||
				JSON.stringify(participants(old)) !== JSON.stringify(members))
		)
			return;
		const room = old ?? newGroup(name, members.slice(1), input.enabled, members[0]);
		const fresh = !old || !old.enabled;
		const circle: Circle = {
			owner: activeAccount,
			feedback: input.sharing === "both" && !!input.feedback,
			sharing: input.sharing ?? old?.circle?.sharing ?? "off",
			premise: input.premise.trim().slice(0, 500),
			publicTopic: input.publicTopic.trim().slice(0, 100),
			sideChats: input.sideChats,
			next: fresh ? worldNow() : old.circle!.next,
			excluded: old?.circle?.excluded,
			marks: (old?.circle?.marks ?? []).map((m) => {
				if (!m.detail || !input.sharing || input.sharing === "both") return m;
				return {
					...m,
					detail: input.sharing === "off" ? undefined : { ...m.detail, scope: "chat" as const },
				};
			}),
			remaining: fresh ? 0 : old.circle!.remaining,
			preferred: old?.circle?.preferred,
		};
		await appDB.rooms.put({
			...room,
			name,
			circle,
			minutes: input.minutes,
			enabled: input.enabled,
			revision: room.revision + 1,
			turnLease: undefined,
		});
		return room.id;
	});
}
export async function setCircleEnabled(id: string, enabled: boolean) {
	return appDB.transaction("rw", appDB.rooms, async () => {
		const room = await appDB.rooms.get(id);
		if (!isOwnedCircle(room) || participants(room).length < 2) return false;
		room.enabled = enabled;
		room.revision++;
		room.turnLease = undefined;
		if (enabled) room.circle.next = worldNow();
		await appDB.rooms.put(room);
		return true;
	});
}
export async function circleLines(room: CircleRoom) {
	const ids = new Set(participants(room));
	const rows = await groupMessages(room.id).reverse().limit(14).toArray();
	const seen = new Set(rows.map((r) => r.id));
	const missing = room.circle.marks.filter((m) => !seen.has(m.id)).map((m) => m.id);
	const extra = missing.length
		? await appDB.messages
				.where("[kind+id]")
				.anyOf(missing.map((id) => ["group", id]))
				.toArray()
		: [];
	const lines: StoryLine[] = [];
	for (const row of [...extra, ...rows.reverse()]) {
		if (
			row.kind !== "group" ||
			row.roomId !== room.id ||
			!ids.has(row.actorId) ||
			row.at > worldNow() ||
			row.card ||
			row.attachment ||
			!row.text.trim()
		)
			continue;
		lines.push({ id: row.id, at: row.at, text: row.text, actor: row.actorId });
	}
	return lines.sort((a, b) => a.at - b.at);
}
export async function circleConnection(id: string, peer: string) {
	const room = (await ownedCircles()).find(
		(r) => r.enabled && [id, peer].every((p) => participants(r).includes(p)),
	);
	if (!room) return;
	const lines = await circleLines(room);
	return {
		群名: room.name,
		两人在群里的相处: relationshipChanges(
			room.circle.marks.filter(
				(m) =>
					m.shift &&
					((m.actor === id && m.target === peer) || (m.actor === peer && m.target === id)),
			),
			worldNow(),
			3,
		).flatMap((m) => {
			const line = lines.find((l) => l.id === m.id && l.actor === m.actor);
			return line
				? [
						[
							new Date(m.at).toLocaleDateString("zh-CN"),
							getProfileValueSnapshot(line.actor)?.nickname,
							m.shift,
							line.text.slice(0, 120),
						],
					]
				: [];
		}),
		群里刚聊过: lines
			.filter((line) => worldNow() - line.at < 7 * 86400000)
			.slice(-4)
			.map((l) => [getProfileValueSnapshot(l.actor)?.nickname, l.text.slice(0, 140)]),
	};
}

function discussion(
	post: Awaited<ReturnType<typeof readFeedList>>[number],
	members: string[],
	withheld: ReadonlySet<string>,
	room?: CircleRoom,
) {
	if (
		room?.circle.sharing !== "both" ||
		!room.circle.marks.some(
			(m) =>
				m.actor === post.userId && m.detail?.told?.via === "moment" && m.detail.told.id === post.id,
		)
	)
		return;
	const replies = [];
	for (const c of (post.comments ?? []).slice(-10)) {
		const mine = c.fromUserId === activeAccount;
		if (mine ? !room.circle.feedback : !members.includes(c.fromUserId)) continue;
		if (
			c.sendTimestamp > worldNow() ||
			(c.replyUserId &&
				!members.includes(c.replyUserId) &&
				!(room.circle.feedback && c.replyUserId === activeAccount))
		)
			continue;
		const key = `comment:${post.id}:${c.id}`;
		if (
			withheld.has(key) ||
			(c.replyCommentId && withheld.has(`comment:${post.id}:${c.replyCommentId}`))
		)
			continue;
		const text = getSlateText(c.text).slice(0, 120);
		if (text.trim()) replies.push([getProfileValueSnapshot(c.fromUserId)?.nickname, text]);
	}
	return replies.slice(-4);
}

export async function sharedPostCue(members: string[], id?: string) {
	if (!id) return;
	const post = (await readFeedList(members)).find((p) => p.id === id);
	if (
		!post ||
		post.audience ||
		post.sendTimestamp > worldNow() ||
		(await withheldOriginals(members, [`moment:${id}`], worldNow())).size
	)
		return;
	const text = getSlateText(post.content.text ?? [])
		.trim()
		.slice(0, 240);
	if (!text) return;
	return `刚看到一条大家都能看到的朋友圈。你不知道别人有没有看过。只在合适时自然提起，不替别人发言。\n${JSON.stringify({ 作者: getProfileValueSnapshot(post.userId)?.nickname, 正文: text })}`;
}

export async function sharedPosts(
	members: string[],
	room?: CircleRoom,
	now = worldNow(),
	seen?: IStateFeed[],
) {
	const posts = (await readFeedList(members))
		.filter(
			(p) =>
				members.includes(p.userId) &&
				!p.audience &&
				p.sendTimestamp <= now &&
				now - p.sendTimestamp < 7 * 86400000 &&
				p.content.text?.length,
		)
		.slice(0, 3);
	const ids = posts.flatMap((post) => [
		`moment:${post.id}`,
		...(room?.circle.sharing === "both"
			? (post.comments ?? [])
					.slice(-10)
					.flatMap((c) =>
						[c.id, c.replyCommentId].filter(Boolean).map((id) => `comment:${post.id}:${id}`),
					)
			: []),
	]);
	const withheld = await withheldOriginals(members, ids, now);
	const visible = posts.filter((p) => !withheld.has(`moment:${p.id}`));
	seen?.push(...visible);
	return visible.map((p) => ({
		公开留言: discussion(p, members, withheld, room),
		作者: getProfileValueSnapshot(p.userId)?.nickname,
		原文: getSlateText(p.content.text ?? []).slice(0, 180),
		发布于: new Date(p.sendTimestamp).toLocaleString("zh-CN"),
	}));
}

export async function circlePeers(actor: string) {
	const peers = new Set<string>();
	for (const r of await ownedCircles()) {
		const ids = participants(r);
		if (!r.enabled || !ids.includes(actor)) continue;
		for (const id of ids) if (id !== actor) peers.add(id);
	}
	return peers;
}
