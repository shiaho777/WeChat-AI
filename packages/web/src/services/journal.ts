import { type ThreadRef, appDB, threadKey } from "@/db/appDatabase";
import { directThread, orientDirectMessage } from "@/db/messageRepository";
import { characterContext } from "@/pages/wechat/characters/card";
import { readGroupRooms } from "@/pages/wechat/group/groupState";
import { conversationMessagePath, groupMessagePath, momentPath } from "@/router/paths";
import { accountKey, activeAccount } from "@/stateV2/identity";
import { readFeedList } from "@/stateV2/moments";
import { readProfiles } from "@/stateV2/profile";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { mainStore } from "@/stateV2/store";
import { worldNow } from "@/stateV2/world";
import { getSlateOriginal } from "@/wechatComponents/SlateText/utils";
import type { RoleplayOriginal } from "../../../shared/roleplayContext";
import { executeAgentRequest } from "./agentRequest";
import { updateContact } from "./contacts";
import { directOriginal, groupOriginal, momentOriginal } from "./messageFacts";

export type JournalSource = RoleplayOriginal & {
	href: string;
	at: number;
	author: string;
	authorId?: string;
	place: string;
};
export type JournalEntry = {
	day: string;
	text: string;
	sources: JournalSource[];
	revision: string;
};
const key = accountKey("journal");
export const journalToday = () => new Date(worldNow()).toLocaleDateString("sv-SE");
export async function readJournal(): Promise<JournalEntry[]> {
	return ((await appDB.state.get(key))?.value as JournalEntry[] | undefined) ?? [];
}

export async function saveJournal(
	day: string,
	text: string,
	sources: JournalSource[],
	expected?: string,
) {
	return appDB.transaction("rw", appDB.state, async () => {
		const entries = await readJournal();
		if (entries.find((entry) => entry.day === day)?.revision !== expected) return false;
		const next = entries.filter((entry) => entry.day !== day);
		if (text.trim()) next.push({ day, text, sources, revision: crypto.randomUUID() });
		await appDB.state.put({ key, value: next.sort((a, b) => b.day.localeCompare(a.day)) });
		return true;
	});
}

export async function journalSources(day: string): Promise<JournalSource[]> {
	const start = new Date(`${day}T00:00:00`);
	if (!Number.isFinite(start.valueOf())) return [];
	const from = start.getTime();
	const until = start.setDate(start.getDate() + 1);
	const [profiles, rooms, feeds] = await Promise.all([
		readProfiles(),
		readGroupRooms(),
		readFeedList(),
	]);
	const own = profiles.find((profile) => profile.id === activeAccount);
	const threadRows = (thread: ThreadRef) =>
		appDB.messages
			.where("[thread+at]")
			.between([threadKey(thread), from], [threadKey(thread), until], true, false)
			.reverse()
			.toArray();
	const direct = await Promise.all(
		profiles
			.filter((profile) => profile.id !== activeAccount)
			.map(async (peer) =>
				(await threadRows(directThread(peer.id))).flatMap((row) => {
					if (row.kind !== "direct" || !row.at) return [];
					const message = orientDirectMessage(peer.id, row.message);
					const original = directOriginal(message);
					return original
						? [
								{
									href: conversationMessagePath(peer.id, row.id),
									at: row.at,
									...original,
									authorId: message.role === "mine" ? activeAccount : peer.id,
									author: message.role === "mine" ? own?.nickname ?? "" : peer.nickname,
									place: peer.nickname,
								},
							]
						: [];
				}),
			),
	);
	const groups = await Promise.all(
		rooms.map(async (room) =>
			(await threadRows({ kind: "group", id: room.id })).flatMap((row) =>
				row.kind === "group" && (row.text || row.card || row.attachment || row.textContent?.length)
					? [
							{
								href: groupMessagePath(room.id, row.seq),
								at: row.at,
								authorId: row.actorId,
								author: row.actorName,
								...groupOriginal(row),
								place: room.name,
							},
						]
					: [],
			),
		),
	);
	const moments = feeds.flatMap((feed) => {
		const href = momentPath(feed.id);
		const ownPost =
			feed.userId === activeAccount
				? [{ href, at: feed.sendTimestamp, ...momentOriginal(feed.content) }]
				: [];
		const comments = (feed.comments ?? [])
			.filter((comment) => comment.fromUserId === activeAccount)
			.map((comment) => ({
				href: momentPath(feed.id, comment.id),
				at: comment.sendTimestamp,
				...getSlateOriginal(comment.text),
			}));
		return [...ownPost, ...comments]
			.filter(
				(item) =>
					item.at >= from &&
					item.at < until &&
					(item.text || item.emoji?.length || ("fact" in item && item.fact)),
			)
			.map((item) => ({
				...item,
				authorId: activeAccount,
				author: own?.nickname ?? "",
				place: "朋友圈",
			}));
	});
	return [...direct.flat(), ...groups.flat(), ...moments].sort((a, b) => b.at - a.at);
}

export function canSaveVoiceOriginal(source: JournalSource) {
	return (
		source.authorId === activeAccount &&
		!!source.text.trim() &&
		source.text.length <= 350 &&
		(!source.fact || source.fact.kind === "voice")
	);
}

export async function saveVoiceOriginal(source: JournalSource) {
	if (!canSaveVoiceOriginal(source)) return false;
	let added = false;
	await updateContact(activeAccount, (profile) => {
		const originals = profile.roleplay?.voiceOriginals ?? [];
		if (originals.includes(source.text)) {
			added = true;
			return {};
		}
		if (originals.length >= 4) return {};
		added = true;
		return {
			roleplay: {
				enabled: false,
				persona: profile.nickname,
				...profile.roleplay,
				voiceOriginals: [...originals, source.text],
			},
		};
	});
	return added;
}

export async function generateJournal(day: string, signal: AbortSignal) {
	const [all, profiles] = await Promise.all([journalSources(day), readProfiles()]);
	const profile = profiles.find((item) => item.id === activeAccount);
	if (!profile) return;
	let remaining = 5500;
	const sources = all
		.filter((source) => {
			const size = JSON.stringify(source).length;
			if (size > remaining) return false;
			remaining -= size;
			return true;
		})
		.slice(0, 24)
		.reverse();
	if (!sources.length) return;
	const input = sources.map(({ at, author, text, place, fact, emoji, sticker }, index) => ({
		id: index + 1,
		time: new Date(at).toLocaleTimeString(),
		author,
		text,
		place,
		fact,
		emoji,
		sticker,
	}));
	const config = resolveRoleplayModel(mainStore.get(apiSettingsAtom), profile.id);
	const { text } = await executeAgentRequest(
		config,
		{
			name: profile.nickname,
			purpose: "journal",
			...characterContext(
				profile.roleplay ?? { persona: profile.nickname, enabled: true },
				profile.nickname,
				profile.nickname,
				sources.map((item) => item.text),
			),
			messages: [{ role: "user", content: JSON.stringify({ day, records: input }) }],
			outputLimit: 1000,
		},
		signal,
		{ actorId: profile.id },
	);
	const answer = JSON.parse(text.replace(/^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/i, "$1"));
	if (
		typeof answer.text !== "string" ||
		!answer.text.trim() ||
		answer.text.length > 3000 ||
		!Array.isArray(answer.sources) ||
		!answer.sources.length
	)
		throw new Error("Invalid journal");
	const cited = [...new Set<number>(answer.sources)].map((id) => {
		if (!Number.isInteger(id) || !sources[id - 1]) throw new Error("Invalid journal source");
		return sources[id - 1];
	});
	const current = await journalSources(day);
	if (
		!cited.every((source) =>
			current.some(
				(item) =>
					item.href === source.href &&
					item.text === source.text &&
					JSON.stringify([item.fact, item.emoji, item.sticker]) ===
						JSON.stringify([source.fact, source.emoji, source.sticker]) &&
					item.at === source.at &&
					item.author === source.author,
			),
		)
	)
		throw new Error("Journal source changed");
	return { text: answer.text as string, sources: cited };
}
