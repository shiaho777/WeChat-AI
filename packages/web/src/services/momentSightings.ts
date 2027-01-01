import { appDB } from "@/db/appDatabase";
import type { Bond } from "@/pages/wechat/characters/independentSocial";
import { accountKey, activeAccount, primaryAccount } from "@/stateV2/identity";
import { type IStateFeed, canReadMoment } from "@/stateV2/moments";
import { getMomentAudience, getProfileValueSnapshot } from "@/stateV2/profile";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import { nanoid } from "nanoid";
import type { MomentSighting } from "./meetings";
import { storyStamp } from "./peerStories";
import { connected } from "./sceneReports";
import { sharedSince } from "./sceneWorld";

export const captionStamp = (p: IStateFeed) => storyStamp(getSlateText(p.content.text ?? []));

export function rememberVisit(
	b: Bond,
	p: IStateFeed,
	viewer: string,
	seen: number,
	via: MomentSighting["via"],
	comment?: string,
) {
	const author = getProfileValueSnapshot(p.userId);
	const reader = getProfileValueSnapshot(viewer);
	if (
		!b.enabled ||
		viewer === p.userId ||
		!b.members.includes(viewer) ||
		!b.members.includes(p.userId) ||
		!author ||
		!reader ||
		!connected(author, reader) ||
		p.sendTimestamp < sharedSince(author, reader) ||
		seen < p.sendTimestamp ||
		!canReadMoment(p, viewer, getMomentAudience())
	)
		return;
	const old = b.sightings?.find((m) => m.id === p.id);
	if (
		old &&
		(old.seen > seen ||
			old.changed !== undefined ||
			old.notice ||
			via === "read" ||
			(old.via === "comment" && via === "like"))
	)
		return;
	const row: MomentSighting = {
		id: p.id,
		actor: p.userId,
		published: p.sendTimestamp,
		stamp: captionStamp(p),
		seen,
		via,
		comment,
	};
	b.sightings = [row, ...(b.sightings ?? []).filter((m) => m.id !== p.id)].slice(0, 32);
	return true;
}

export async function recordInteraction(
	p: IStateFeed,
	viewer: string,
	at: number,
	comment?: string,
) {
	if (
		viewer === p.userId ||
		[activeAccount, primaryAccount].some((id) => id === viewer || id === p.userId)
	)
		return;
	const key = accountKey("peerBonds");
	const bonds = (await appDB.state.get(key))?.value as Bond[] | undefined;
	const b = bonds?.find((b) => b.members.includes(viewer) && b.members.includes(p.userId));
	if (b && rememberVisit(b, p, viewer, at, comment ? "comment" : "like", comment)) {
		b.version = nanoid();
		await appDB.state.put({ key, value: bonds });
	}
}

export function changingMoment(b: Bond, p: IStateFeed, now: number) {
	if (!b.enabled || !b.members.includes(p.userId)) return false;
	const viewer = b.members.find((id) => id !== p.userId)!;
	const comment = p.comments?.find((c) => c.fromUserId === viewer && c.sendTimestamp <= now);
	const like = p.likeTimes?.[viewer];
	const receipt = b.sharedMoments?.find(
		(m) => m.id === p.id && m.actor === p.userId && m.at === p.sendTimestamp,
	);
	if (comment) rememberVisit(b, p, viewer, comment.sendTimestamp, "comment", comment.id);
	else if (like && like <= now && p.likeUserIds?.includes(viewer))
		rememberVisit(b, p, viewer, like, "like");
	else if (receipt?.response && receipt.response.at <= now)
		rememberVisit(b, p, viewer, receipt.response.at, "read");
	const row = b.sightings?.find(
		(m) =>
			m.id === p.id && m.actor === p.userId && m.published === p.sendTimestamp && m.seen <= now,
	);
	if (!row) return false;
	row.changed = now;
	return true;
}
