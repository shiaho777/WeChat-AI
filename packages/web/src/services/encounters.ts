import { appDB } from "@/db/appDatabase";
import { accountKey, activeAccount } from "@/stateV2/identity";
import { withheldOriginals } from "@/stateV2/memoryLayers";
import { type IStateFeed, canReadMoment } from "@/stateV2/moments";
import { type IStateProfile, momentAudience } from "@/stateV2/profile";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import SparkMD5 from "spark-md5";
import { type Meeting, meetingLog } from "./meetings";
import { refusesInquiry } from "./sceneFollowUp";
import { day } from "./sceneMemory";
import { type Exchange, commentExchanges, groupExchanges, shareableComment } from "./sceneWitness";
import { canMeet } from "./sceneWorld";

export const meetingsKey = accountKey("peerMeetings");
export const pairId = (members: string[]) => JSON.stringify([...members].sort());
export type Encounter = {
	meeting: string;
	members: [string, string];
	next: number;
	minutes: number;
	entry: Exchange;
	stamp: string;
	pending?: Meeting;
};

export const okayToMeet = (text: string) =>
	!!text.trim() &&
	shareableComment(text) &&
	!refusesInquiry(text) &&
	!/不加好友|别加我|不要加我|别私聊|别联系|別加我|別私聊|別聯絡|不要联系|don't (?:add|message|contact)|no dms/i.test(
		text,
	);

export async function recentEncounters(
	now: number,
	people: IStateProfile[],
	log: Meeting[],
	only?: string,
) {
	const known = new Map(
		people
			.filter(
				(p) =>
					p.roleplay?.sceneIdentity?.owner === activeAccount &&
					p.roleplay.sceneIdentity.discoverSince,
			)
			.map((p) => [p.id, p]),
	);
	if (known.size < 2 || ![...known.values()].some((p) => p.roleplay?.sceneIdentity?.world))
		return [];
	const [bonds, feeds, profiles] = await appDB.state.bulkGet([
		accountKey("peerBonds"),
		"feedList",
		"allProfiles",
	]);
	const linked = new Set(((bonds?.value ?? []) as { id: string }[]).map((b) => b.id));
	const since = now - 3 * day;
	const entries: Exchange[] = [];
	const add = (e: Exchange, eligible?: (id: string) => boolean) => {
		const { first, second } = e;
		const id = pairId([first.author, second.author]);
		if (
			(only && id !== only) ||
			linked.has(id) ||
			second.at < since ||
			second.at < first.at ||
			second.at > now ||
			!canMeet(known.get(first.author), known.get(second.author), first.at) ||
			(eligible && (!eligible(first.author) || !eligible(second.author))) ||
			![first, second].every((line) => line.text.length <= 500 && okayToMeet(line.text))
		)
			return;
		entries.push(e);
	};
	const audience = momentAudience((profiles?.value ?? []) as IStateProfile[]);
	for (const post of (feeds?.value ?? []) as IStateFeed[]) {
		if (
			post.userId !== activeAccount ||
			!post.comments?.length ||
			!shareableComment(getSlateText(post.content.text ?? []))
		)
			continue;
		const generated = new Set(
			post.comments
				.filter((c) => c.generated && !c.sceneReply)
				.map((c) => `comment:${post.id}:${c.id}`),
		);
		commentExchanges(post, since, now, (e) => {
			if (!generated.has(e.first.id) || !generated.has(e.second.id)) return;
			if (
				post.comments?.some(
					(c) =>
						c.sendTimestamp > e.second.at &&
						c.sendTimestamp <= now &&
						(c.fromUserId === e.first.author || c.fromUserId === e.second.author) &&
						!okayToMeet(getSlateText(c.text)),
				)
			)
				return;
			add(e, (id) => canReadMoment(post, id, audience) && audience(activeAccount, id, e.first.at));
		});
	}
	await groupExchanges(new Set(known.keys()), [], now, add, okayToMeet);
	const candidates: Encounter[] = [];
	const checked = new Set<string>();
	for (const entry of entries.sort((a, b) => b.second.at - a.second.at)) {
		const { first, second, kind, source } = entry;
		const pair = pairId([first.author, second.author]);
		if (checked.has(pair)) continue;
		const old = log.find((m) => pairId(m.members) === pair);
		const stamp = SparkMD5.hash(
			JSON.stringify([entry, known.get(first.author)?.roleplay?.sceneIdentity?.discoverSince]),
		);
		const pending = old?.state === "asked" && old.at >= since ? old : undefined;
		if (pending && stamp !== pending.stamp) continue;
		if (
			!pending &&
			old &&
			(second.at <= old.at ||
				old.stamp === stamp ||
				(old.state === "declined" && second.author === old.members[0]))
		)
			continue;
		const members: [string, string] = pending
			? [pending.members[1], pending.members[0]]
			: [second.author, first.author];
		if (pending && (second.author !== members[1] || first.author !== members[0])) continue;
		const next = (pending?.at ?? second.at) + 60000;
		if (next > now) continue;
		const ids = [first.id, second.id];
		if (kind === "moment") ids.push(`moment:${source}`);
		if ((await withheldOriginals(members, ids, now)).size) continue;
		checked.add(pair);
		candidates.push({
			meeting: JSON.stringify(["meet", stamp, !!pending]),
			members,
			next,
			minutes: 60,
			entry,
			stamp,
			pending,
		});
	}
	return candidates.sort((a, b) => Number(!!b.pending) - Number(!!a.pending) || a.next - b.next);
}

export async function meetingHistory() {
	return meetingLog.parse((await appDB.state.get(meetingsKey))?.value ?? []);
}
