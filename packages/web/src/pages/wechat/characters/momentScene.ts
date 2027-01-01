import { appDB } from "@/db/appDatabase";
import { plainChatContent } from "@/services/chatStickers";
import { postMomentComment } from "@/services/moments";
import {
	type Exchange,
	composePublicTurn,
	exchangeFor,
	recordPublicTurn,
	targetOf,
} from "@/services/publicScene";
import { type HeardEvent, sceneEvents } from "@/services/sceneReports";
import { shareableComment } from "@/services/sceneWitness";
import { activeAccount } from "@/stateV2/identity";
import type { IStateFeed } from "@/stateV2/moments";
import { worldNow } from "@/stateV2/world";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import { getAgentChannel, localSettings } from "./automationPreferences";

const commentsOn = (id: string) => getAgentChannel(localSettings(), id, "comment").enabled;

export function momentExchange(scene: HeardEvent, now: number) {
	if (scene.kind !== "moment" || !commentsOn(scene.to)) return;
	const exchange = exchangeFor(scene, now);
	if (!exchange || !commentsOn(exchange.members[0])) return;
	const last =
		exchange.step === "reaction"
			? scene.at
			: exchange.step === "answer"
				? scene.reaction!.at
				: scene.answer!.at;
	return {
		...exchange,
		publicComment: true as const,
		next: last + (exchange.step === "reaction" ? 90000 : 60000),
		minutes: 60,
	};
}

function openThread(post: IStateFeed, exchange: Exchange, now: number) {
	const {
		scene,
		members: [actor],
	} = exchange;
	const parent = targetOf(exchange);
	const comments = post.comments ?? [];
	const index = comments.findIndex((c) => c.id === parent);
	if (index < 0 || post.id !== scene.source || comments[index].fromUserId === actor) return false;
	const last = comments[index];
	if (
		last.sendTimestamp > now ||
		comments
			.slice(index + 1)
			.some(
				(c) =>
					c.sendTimestamp <= now &&
					(c.fromUserId === activeAccount ||
						exchange.members.includes(c.fromUserId) ||
						c.replyCommentId === parent),
			)
	)
		return false;
	return !comments.some((c) => c.fromUserId === actor && c.replyCommentId === parent);
}

async function readPost(id: string) {
	return ((await appDB.state.get("feedList"))?.value as IStateFeed[] | undefined)?.find(
		(p) => p.id === id,
	);
}

export async function momentExchangeReady(exchange: Exchange, now: number) {
	const post = await readPost(exchange.scene.source);
	return !!post && openThread(post, exchange, now);
}

export async function reservedCommentThreads(actor: string, now: number, posts: IStateFeed[]) {
	const held = new Set<string>();
	if (!commentsOn(actor)) return held;
	for (const e of await sceneEvents(actor, now)) {
		if (e.kind !== "moment") continue;
		const post = posts.find((p) => p.id === e.source);
		if (!post) continue;
		const active = momentExchange(e, now);
		if (active && active.members[0] === actor && openThread(post, active, now)) held.add(e.source);
		if (
			e.to === actor &&
			e.reaction &&
			now - e.reaction.at < 15 * 60000 &&
			!post.comments?.some(
				(c) => c.fromUserId === activeAccount && c.sendTimestamp > e.at && c.sendTimestamp <= now,
			)
		)
			held.add(e.source);
	}
	return held;
}

export async function runMomentExchange(
	exchange: Exchange,
	id: string,
	signal: AbortSignal,
	allowed: () => Promise<boolean>,
) {
	const {
		scene,
		members: [actor],
	} = exchange;
	const load = () => readPost(scene.source);
	const post = await load();
	if (!post || !openThread(post, exchange, worldNow())) return false;
	const parent = post.comments!.find((c) => c.id === targetOf(exchange))!;
	const snapshot = (p: IStateFeed) =>
		JSON.stringify([p.userId, p.sendTimestamp, p.content, p.audience]);
	const valid = async () => {
		const current = await load();
		return (
			!signal.aborted &&
			!!current &&
			!!momentExchange(scene, worldNow()) &&
			snapshot(current) === snapshot(post) &&
			openThread(current, exchange, worldNow()) &&
			(await allowed())
		);
	};
	const original = getSlateText(post.content.text ?? []);
	const turn = await composePublicTurn(exchange, signal, valid, {
		动态配文:
			original &&
			[activeAccount, ...exchange.members].includes(post.userId) &&
			shareableComment(original) &&
			!scene.sighting?.lines.includes(original)
				? original.slice(0, 160)
				: undefined,
		回复位置: "原评论下，接住最后一句，不另发动态",
	});
	if (!turn || !(await valid())) return false;
	const at = worldNow();
	if (!turn.text) {
		const recorded = await appDB.transaction(
			"rw",
			[appDB.state, appDB.messages, appDB.rooms, appDB.ignored, appDB.leases],
			async () => {
				return (await valid()) && recordPublicTurn(turn, id, at);
			},
		);
		return recorded && turn.privateMessage ? "private" : false;
	}
	if (post.comments?.some((c) => getSlateText(c.text) === turn.text)) return false;
	return postMomentComment(
		post.id,
		{
			id,
			fromUserId: actor,
			generated: true,
			sceneReply: true,
			replyUserId: parent.fromUserId,
			replyCommentId: parent.id,
			sendTimestamp: at,
			text: plainChatContent(turn.text),
		},
		(current) => openThread(current, exchange, at),
		undefined,
		async () => (await valid()) && (await recordPublicTurn(turn, id, at)),
	);
}
