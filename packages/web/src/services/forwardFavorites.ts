import { type AssetReference, appDB, type ThreadRef } from "@/db/appDatabase";
import { assetReference } from "@/db/messageRepository";
import { appendGroupMessage, groupMessageLimit } from "@/pages/wechat/group/groupState";
import { appendNotebookItem, notebookTextLimit } from "@/pages/wechat/index/notebookStore";
import type { FavoriteAttachment, FavoriteItem } from "@/stateV2/myLibrary";
import { isMD5 } from "@/utils";
import { sendDirectMessages } from "./chat";
import { chatFileLimit } from "./chatAttachments";
import { plainChatContent } from "./chatStickers";
import { demoMediaSource } from "./demoMedia";

async function resolveAttachment(asset: FavoriteAttachment) {
	if (isMD5(asset.source)) {
		const stored = await appDB.assets.get(asset.source);
		if (!stored || stored.file.size > chatFileLimit) throw new Error("Attachment unavailable");
		const ref: AssetReference = {
			id: asset.source,
			name: asset.name || stored.file.name,
			type: asset.mime || stored.file.type,
			lastModified: stored.file.lastModified,
		};
		return { ref, file: stored.file };
	}
	const source = demoMediaSource(asset.source);
	if (!source) throw new Error("Missing attachment");
	const url = new URL(source, window.location.origin);
	if (!["https:", "http:", "data:"].includes(url.protocol))
		throw new Error("Unsupported media address");
	const controller = new AbortController();
	const timer = window.setTimeout(() => controller.abort(), 15000);
	try {
		const response = await fetch(url, {
			signal: controller.signal,
			credentials: "omit",
			referrerPolicy: "no-referrer",
		});
		if (
			!response.ok ||
			!response.body ||
			Number(response.headers.get("content-length")) > chatFileLimit
		)
			throw new Error("Attachment unavailable");
		const reader = response.body.getReader();
		const chunks: Uint8Array[] = [];
		let size = 0;
		for (;;) {
			const result = await reader.read();
			if (result.done) break;
			size += result.value.length;
			if (size > chatFileLimit) {
				await reader.cancel();
				throw new Error("Attachment too large");
			}
			chunks.push(result.value);
		}
		const type =
			response.headers.get("content-type")?.split(";")[0] ||
			asset.mime ||
			"application/octet-stream";
		const file = new File(chunks, asset.name || url.pathname.split("/").pop() || "attachment", {
			type,
		});
		return { ref: await assetReference(file), file };
	} finally {
		clearTimeout(timer);
	}
}

export async function forwardFavorites(
	thread: ThreadRef,
	entries: FavoriteItem[],
	sender: string,
	title: string,
	request: string,
) {
	if (!entries.length) return false;
	const drafts = entries.flatMap((item) => {
		const media = item.attachments?.length
			? item.attachments
			: item.attachment
				? [item.attachment]
				: [];
		return (media.length ? media : [undefined]).map((asset, index) => ({
			id: [request, encodeURIComponent(item.id), index].join(":"),
			asset,
			text: index ? "" : [item.title, item.detail].filter(Boolean).join("\n"),
		}));
	});
	if (thread.kind === "direct") {
		for (const draft of drafts) {
			if (draft.asset && isMD5(draft.asset.source)) await resolveAttachment(draft.asset);
		}
		return sendDirectMessages(
			thread.id,
			drafts.map((d) => ({
				id: d.id,
				content: plainChatContent(d.text),
				attachment: d.asset,
				emojiPreview: title,
			})),
		);
	}
	const limit = thread.kind === "group" ? groupMessageLimit : notebookTextLimit;
	if (drafts.some((d) => d.text.length > limit || (!d.text.trim() && !d.asset))) return false;
	const prepared: {
		id: string;
		text: string;
		attachment?: Awaited<ReturnType<typeof resolveAttachment>>;
	}[] = [];
	for (const draft of drafts)
		prepared.push({
			...draft,
			attachment: draft.asset ? await resolveAttachment(draft.asset) : undefined,
		});
	await appDB.transaction("rw", [appDB.rooms, appDB.messages, appDB.assets], async () => {
		for (const { id, text, attachment } of prepared) {
			const ok =
				thread.kind === "group"
					? await appendGroupMessage(
							thread.id,
							sender,
							text,
							id,
							undefined,
							attachment?.ref,
							attachment?.file,
						)
					: await appendNotebookItem(text, id, undefined, attachment?.ref, attachment?.file);
			if (!ok) throw new Error("Forwarding failed");
		}
	});
	return true;
}
