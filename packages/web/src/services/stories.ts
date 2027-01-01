import { appDB } from "@/db/appDatabase";
import { characterContext } from "@/pages/wechat/characters/card";
import { sceneRule, sceneUser } from "@/pages/wechat/characters/starters";
import { accountKey, activeAccount, primaryAccount } from "@/stateV2/identity";
import { readProfiles } from "@/stateV2/profile";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { mainStore } from "@/stateV2/store";
import { worldNow } from "@/stateV2/world";
import { nanoid } from "nanoid";
import { beginForegroundAgentJob } from "./agentJobs";
import { executeAgentRequest } from "./agentRequest";

export type StoryLine = { id: string; authorId: string; text: string };
export type Story = { id: string; title: string; at: number; parent?: string; lines: StoryLine[] };
function storyKeys(contact: string) {
	const pair = [activeAccount, contact].sort();
	if (pair[1] === primaryAccount) pair.reverse();
	return [accountKey(`stories-${pair[1]}`, pair[0]), accountKey(`stories-${pair[0]}`, pair[1])];
}
export async function readStories(contact: string): Promise<Story[]> {
	const rows = await appDB.state.bulkGet(storyKeys(contact));
	const stories = new Map<string, Story>();
	for (const row of rows) {
		for (const story of (row?.value as Story[] | undefined) ?? []) {
			if ((stories.get(story.id)?.at ?? Number.NEGATIVE_INFINITY) < story.at)
				stories.set(story.id, story);
		}
	}
	return [...stories.values()].sort((a, b) => b.at - a.at);
}

async function changeStories(contact: string, edit: (stories: Story[]) => Story[] | undefined) {
	const [key, previousKey] = storyKeys(contact);
	return appDB.transaction("rw", appDB.state, async () => {
		const next = edit(await readStories(contact));
		if (!next) return false;
		await appDB.state.put({ key, value: next });
		if (previousKey !== key) await appDB.state.delete(previousKey);
		return true;
	});
}

export async function startStory(contact: string, title: string, opening: string) {
	if (!title.trim() || !opening.trim() || title.length > 80 || opening.length > 2000) return;
	const story: Story = {
		id: nanoid(),
		title: title.trim(),
		at: worldNow(),
		lines: [{ id: nanoid(), text: opening, authorId: activeAccount }],
	};
	await changeStories(contact, (stories) => [story, ...stories]);
	return story;
}

export async function forkStory(contact: string, storyId: string, lineId: string, title: string) {
	if (!title.trim() || title.length > 80) return;
	const id = nanoid();
	const saved = await changeStories(contact, (stories) => {
		const original = stories.find((story) => story.id === storyId);
		const index = original?.lines.findIndex((line) => line.id === lineId) ?? -1;
		if (!original || index < 0) return;
		return [
			{
				id,
				title: title.trim(),
				parent: original.id,
				at: worldNow(),
				lines: original.lines.slice(0, index + 1),
			},
			...stories,
		];
	});
	return saved ? id : undefined;
}

async function append(contact: string, story: Story, text: string, authorId: string) {
	if (!text.trim() || text.length > 2000) return false;
	return changeStories(contact, (stories) => {
		const current = stories.find((item) => item.id === story.id);
		if (!current || current.lines.at(-1)?.id !== story.lines.at(-1)?.id) return;
		const line = { id: nanoid(), authorId, text };
		return [
			{ ...current, at: worldNow(), lines: [...current.lines, line] },
			...stories.filter((item) => item.id !== current.id),
		];
	});
}

export const writeStoryLine = (contact: string, story: Story, text: string) =>
	append(contact, story, text, activeAccount);

export function removeStory(contact: string, story: Story) {
	return changeStories(contact, (stories) => {
		const current = stories.find((item) => item.id === story.id);
		if (current?.lines.at(-1)?.id !== story.lines.at(-1)?.id) return;
		return stories.filter((item) => item.id !== story.id);
	});
}

export async function continueStory(contact: string, id: string, signal: AbortSignal) {
	const [stories, profiles] = await Promise.all([readStories(contact), readProfiles()]);
	const story = stories.find((item) => item.id === id);
	const profile = profiles.find((item) => item.id === contact);
	const own = profiles.find((item) => item.id === activeAccount);
	if (!story || !profile || !own) return false;
	const release = await beginForegroundAgentJob(
		JSON.stringify(["story", storyKeys(contact)[0], id, story.lines.at(-1)?.id]),
	);
	if (!release) return false;
	try {
		const first = story.lines[0];
		const recent: StoryLine[] = [];
		let remaining = 7000;
		for (const line of story.lines.slice(1).reverse()) {
			if (line.text.length + 60 > remaining) break;
			remaining -= line.text.length + 60;
			recent.unshift(line);
		}
		const participant = sceneUser(profile.roleplay, own.nickname);
		const lines = [first, ...recent].map((line) => ({
			author: line.authorId === contact ? profile.nickname : participant,
			text: line.text,
		}));
		const context = characterContext(
			profile.roleplay ?? { persona: profile.nickname, enabled: false },
			profile.nickname,
			participant,
			lines.map((line) => line.text),
			sceneRule(profile.roleplay),
		);
		const model = resolveRoleplayModel(mainStore.get(apiSettingsAtom), contact);
		const { text } = await executeAgentRequest(
			model,
			{
				name: profile.nickname,
				purpose: "story",
				...context,
				messages: [{ role: "user", content: JSON.stringify({ title: story.title, lines }) }],
				outputLimit: 700,
			},
			signal,
			{ actorId: contact },
		);
		signal.throwIfAborted();
		return append(contact, story, text, contact);
	} finally {
		await release();
	}
}
