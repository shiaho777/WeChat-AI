import { Elysia, t } from "elysia";

type FileItem = { id: string; file: File };
type GiftItem = { id: string; amount: number; note: string };
type ShareSession = {
	kind: "files" | "gifts";
	publicId: string;
	ownerId: string;
	expires: number;
	files: FileItem[];
	gifts: GiftItem[];
};

const sessions = new Map<string, ShareSession>();
const owners = new Map<string, ShareSession>();
const lifetime = 20 * 60_000;
const fileLimit = 5 * 1024 * 1024;
const maxStoredBytes = 32 * 1024 * 1024;

function purgeExpired() {
	const now = Date.now();
	for (const [id, entry] of sessions) {
		if (entry.expires <= now) {
			sessions.delete(id);
			owners.delete(entry.ownerId);
		}
	}
}

export const profileShare = new Elysia({ name: "profile-share", prefix: "/api/v1/profile-share" })
	.post(
		"/session",
		({ body, set }) => {
			purgeExpired();
			const previous = body.previousOwner ? owners.get(body.previousOwner) : undefined;
			const replacing = previous?.kind === body.kind ? previous : undefined;
			if (sessions.size >= 100 && !replacing) {
				set.status = 429;
				return { error: "No share sessions available" };
			}
			const entry: ShareSession = {
				kind: body.kind,
				publicId: crypto.randomUUID(),
				ownerId: crypto.randomUUID(),
				expires: Date.now() + lifetime,
				files: [],
				gifts: [],
			};
			if (replacing) {
				sessions.delete(replacing.publicId);
				owners.delete(replacing.ownerId);
			}
			sessions.set(entry.publicId, entry);
			owners.set(entry.ownerId, entry);
			set.headers["cache-control"] = "no-store";
			return { publicId: entry.publicId, ownerId: entry.ownerId, expires: entry.expires };
		},
		{
			body: t.Object({
				kind: t.Union([t.Literal("files"), t.Literal("gifts")]),
				previousOwner: t.Optional(t.String({ maxLength: 36 })),
			}),
		},
	)
	.get("/session/:owner", ({ params, set }) => {
		purgeExpired();
		const entry = owners.get(params.owner);
		set.headers["cache-control"] = "no-store";
		if (!entry) {
			set.status = 404;
			return { error: "Share session not found" };
		}
		return {
			files: entry.files.map(({ id, file }) => ({ id, name: file.name, size: file.size })),
			gifts: entry.gifts,
		};
	})
	.get("/session/:owner/file/:id", ({ params, set }) => {
		purgeExpired();
		const item = owners.get(params.owner)?.files.find(({ id }) => id === params.id);
		if (!item) {
			set.status = 404;
			return { error: "Shared file not found" };
		}
		return new Response(item.file, {
			headers: {
				"cache-control": "no-store",
				"content-type": "application/octet-stream",
				"content-disposition": "attachment",
				"x-content-type-options": "nosniff",
			},
		});
	})
	.post(
		"/:token/file",
		({ params, body, set }) => {
			purgeExpired();
			const entry = sessions.get(params.token);
			if (!entry || entry.kind !== "files") {
				set.status = 404;
				return { error: "File share not found" };
			}
			const stored = [...sessions.values()].reduce(
				(total, item) => total + item.files.reduce((sum, { file }) => sum + file.size, 0),
				0,
			);
			if (entry.files.length >= 12 || stored + body.file.size > maxStoredBytes) {
				set.status = 429;
				return { error: "Share session full" };
			}
			entry.files.push({ id: crypto.randomUUID(), file: body.file });
			return { ok: true };
		},
		{ body: t.Object({ file: t.File({ maxSize: fileLimit, minSize: 1 }) }) },
	)
	.post(
		"/:token/gift",
		({ params, body, set }) => {
			purgeExpired();
			const entry = sessions.get(params.token);
			if (!entry || entry.kind !== "gifts") {
				set.status = 404;
				return { error: "Gift share not found" };
			}
			if (entry.gifts.length >= 30) {
				set.status = 429;
				return { error: "Share session full" };
			}
			entry.gifts.push({ id: crypto.randomUUID(), amount: body.amount, note: body.note.trim() });
			return { ok: true };
		},
		{
			body: t.Object({
				amount: t.Integer({ minimum: 1, maximum: 20000 }),
				note: t.String({ maxLength: 80 }),
			}),
		},
	);
