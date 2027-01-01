import { appDB, type AssetRow } from "./appDatabase";
import { isMD5 } from "@/utils";

const mediaFields = new Set([
	"imageInfo",
	"imagesInfo",
	"audioInfo",
	"videoInfo",
	"avatarInfo",
	"momentsBackgroundInfo",
	"thumbnailInfo",
	"narration",
	"source",
	"coverInfo",
	"backgroundInfo",
]);

export function collectMedia(value: unknown, ids: Set<string>, field = "") {
	if (typeof value === "string") {
		if (mediaFields.has(field) && isMD5(value)) ids.add(value);
	} else if (Array.isArray(value)) {
		for (const item of value) collectMedia(item, ids, field);
	} else if (value && typeof value === "object") {
		for (const [key, child] of Object.entries(value)) {
			if (field === "attachment" && key === "id" && typeof child === "string") ids.add(child);
			else collectMedia(child, ids, key);
		}
	}
}

export function assetKind(file: File) {
	if (file.type.startsWith("image/")) return "images";
	if (file.type.startsWith("video/")) return "videos";
	if (file.type.startsWith("audio/")) return "audio";
	return "files";
}

function protectReferences(value: unknown, ids: Set<string>) {
	if (typeof value === "string") {
		if (isMD5(value)) ids.add(value);
	} else if (value && typeof value === "object") {
		for (const child of Object.values(value)) protectReferences(child, ids);
	}
}

export async function inspectStorage(clean?: "images" | "all") {
	const sizes = { images: 0, videos: 0, audio: 0, files: 0 };
	const referenced = new Set<string>();
	for (let i = 0; i < localStorage.length; i++) {
		const raw = localStorage.getItem(localStorage.key(i) ?? "");
		for (const id of raw?.match(/\b[a-f0-9]{32}\b/gi) ?? []) referenced.add(id);
	}
	const quota = await navigator.storage?.estimate?.().catch(() => undefined);
	const tables = appDB.tables.filter((table) => table.name !== "assets");
	return appDB.transaction(clean ? "rw" : "r", appDB.tables, async () => {
		let messages = 0;
		for (const table of tables) {
			await table.each((row) => {
				if (table.name === "messages") messages++;
				protectReferences(row, referenced);
				collectMedia(row, referenced);
			});
		}
		const cutoff = Date.now() - 60_000;
		const unused: string[] = [];
		let reclaimable = 0;
		let count = 0;
		await appDB.assets.each(({ id, file, storedAt }: AssetRow) => {
			const kind = assetKind(file);
			if (
				!referenced.has(id) &&
				(storedAt ?? 0) < cutoff &&
				(!clean || clean === "all" || kind === "images")
			) {
				unused.push(id);
				reclaimable += file.size;
				if (clean) return;
			}
			sizes[kind] += file.size;
			count++;
		});
		if (clean && unused.length) await appDB.assets.bulkDelete(unused);
		return { sizes, messages, count, quota, reclaimable, unused: unused.length };
	});
}
