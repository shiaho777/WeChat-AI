import { appDB } from "@/db/appDatabase";
import { assetReference, storeAttachment } from "@/db/messageRepository";
import { conversationMessagePath, momentPath } from "@/router/paths";
import { flushDatabaseWrites, publishDurableSnapshot } from "@/stateV2/databaseAtom";
import { accountKey } from "@/stateV2/identity";
import { readFeedList } from "@/stateV2/moments";
import type { FavoriteAttachment, FavoriteItem, FavoriteKind } from "@/stateV2/myLibrary";
import { readProfiles } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import { chatFileKind } from "./chatAttachments";
import { isVideoSource, mediaAttachment } from "./media";

const key = accountKey("myFavorites");
export const favoriteFileLimit = 30 * 1024 * 1024;

export function favoriteKind(attachment?: FavoriteAttachment): FavoriteKind {
	const kind =
		attachment && chatFileKind({ name: attachment.name ?? "", type: attachment.mime ?? "" });
	if (kind === "image" || kind === "video") return "media";
	return kind === "audio" ? "voice" : attachment ? "file" : "chat";
}

export async function updateFavorites(update: (items: FavoriteItem[]) => FavoriteItem[]) {
	await flushDatabaseWrites();
	const next = await appDB.transaction("rw", appDB.state, async () => {
		const current = (await appDB.state.get(key))?.value as FavoriteItem[] | undefined;
		const items = update(current ?? []);
		await appDB.state.put({ key, value: items });
		return items;
	});
	publishDurableSnapshot(key, next);
}

export async function saveFavorite(item: FavoriteItem, file?: File, replace = false) {
	if (file && file.size > favoriteFileLimit) return false;
	await flushDatabaseWrites();
	const ref = file && (await assetReference(file));
	const attachment = ref ? { ...mediaAttachment(ref), size: file?.size } : item.attachment;
	const next = await appDB.transaction("rw", appDB.state, appDB.assets, async () => {
		const current = ((await appDB.state.get(key))?.value as FavoriteItem[] | undefined) ?? [];
		const exists = current.some(({ id }) => id === item.id);
		if (exists && !replace) return current;
		if (ref && file) await storeAttachment(ref, file);
		const entry = { ...item, attachment, kind: file ? favoriteKind(attachment) : item.kind };
		const items = exists
			? current.map((previous) => (previous.id === item.id ? entry : previous))
			: [entry, ...current];
		await appDB.state.put({ key, value: items });
		return items;
	});
	publishDurableSnapshot(key, next);
	return true;
}

export function favoriteSources(item: FavoriteItem) {
	if (item.references?.length) return item.references;
	const reference = item.reference;
	const match = reference?.match(/^\/wechat\/conversation\/([^/?]+)$/);
	if (match) {
		try {
			const id = decodeURIComponent(match[1]);
			const prefix = `chat:${id}:`;
			if (item.id.startsWith(prefix)) {
				const messages = item.id.slice(prefix.length).split(",").filter(Boolean);
				if (messages.length) return messages.map((message) => conversationMessagePath(id, message));
			}
		} catch {}
	}
	return reference ? [reference] : [];
}

export async function saveMomentFavorite(id: string, title: string) {
	const [feeds, profiles] = await Promise.all([readFeedList(), readProfiles()]);
	const feed = feeds.find((post) => post.id === id);
	if (!feed) return false;
	const author = profiles.find((profile) => profile.id === feed.userId);
	const content = feed.content;
	const sources =
		content.type === "textWithImages"
			? content.imagesInfo
			: content.type === "video"
				? [content.videoInfo]
				: [];
	const assets = await appDB.assets.bulkGet(sources);
	const attachments = sources.map((source, index) => {
		const file = assets[index]?.file;
		const video = content.type === "video" && isVideoSource(source, file);
		return {
			source,
			mime: file?.type || (video ? "video/*" : "image/*"),
			name: file?.name,
			size: file?.size,
		};
	});
	return saveFavorite({
		id: `moment:${id}`,
		kind: attachments.length ? "media" : "note",
		savedAt: worldNow(),
		source: author?.remark || author?.nickname,
		attachment: attachments[0],
		attachments,
		title,
		detail: getSlateText(content.text ?? []),
		reference: momentPath(id),
	});
}
