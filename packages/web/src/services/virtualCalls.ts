import { appDB } from "@/db/appDatabase";
import { saveImageToDB } from "@/db/hashAssets";
import { assetReference, storeAttachment } from "@/db/messageRepository";
import {
	localSettings,
	notificationsQuiet,
	privateFollowUpsEnabled,
} from "@/pages/wechat/characters/automationPreferences";
import { isCharacterAwake } from "@/pages/wechat/characters/card";
import { getDialogueListValueSnapshot } from "@/stateV2/dialogueList";
import { accountKey, activeAccount } from "@/stateV2/identity";
import { getModeValueSnapshot } from "@/stateV2/mode";
import { canMessage, getProfileValueSnapshot } from "@/stateV2/profile";
import { pausedWorld, worldNow, worldSpeed } from "@/stateV2/world";
import { nanoid } from "nanoid";
import { messageBubbles } from "../../../shared/characterVoice";
import { ringWindow } from "../../../shared/offlineLife";
import { readLife } from "./characterLife";
import { decodeChatSticker } from "./chatStickers";
import {
	type LegacyLook,
	type Portrait,
	portraitAvatar,
	portraitForName,
	portraitFromAvatar,
	portraitImage,
	portraits,
	starterPortraits,
} from "./portraits";

export type CallLine = { role: "user" | "assistant"; content: string };
export type Call = {
	id: string;
	peer: string;
	incoming: boolean;
	video?: boolean;
	mediaMode?: "audio" | "video";
	answeredAs?: "audio" | "text";
	at: number;
	state: "scheduled" | "ringing" | "active" | "ended" | "missed" | "declined" | "cancelled";
	session?: string;
	since?: number;
	ping?: number;
	seconds?: number;
	lines: CallLine[];
	reason?: string;
	opener?: string;
	dismissed?: boolean;
	expires?: number;
};
const isLegacyLook = (key: unknown): key is LegacyLook =>
	typeof key === "string" && Object.prototype.hasOwnProperty.call(starterPortraits, key);

export type VideoLook = {
	peer: string;
	style?: Portrait | LegacyLook | "custom";
	imageInfo?: string;
	portraitOnly?: boolean;
	videoInfo?: string;
	talking?: { videoInfo: string };
};
export type Calls = { auto: string[]; records: Call[]; video?: string[]; looks?: VideoLook[] };
const key = accountKey("virtualCalls");
export const session = nanoid();
export const readCalls = async () =>
	((await appDB.state.get(key))?.value ?? { auto: [], records: [] }) as Calls;
export function spokenLine(value: string) {
	if (value.includes("[[SKIP]]")) return "";
	return messageBubbles(decodeChatSticker(value).text).join(" ").trim();
}
export function callExcerpt(call: Call) {
	return call.lines.slice(-4).map((l) => [l.role, l.content.slice(0, 160)]);
}
export function pastCalls(book: Calls, at = worldNow(), peer?: string) {
	return book.records
		.filter(
			(c) =>
				(peer === undefined || c.peer === peer) &&
				c.at <= at &&
				(c.state === "ended" || c.state === "missed" || c.state === "declined"),
		)
		.sort((a, b) => b.at - a.at);
}
export async function recentPhoneConversation(peer: string, at: number) {
	const last = (await readCalls()).records.reduce<Call | undefined>(
		(recent, c) =>
			c.peer === peer &&
			c.at <= at &&
			c.state !== "cancelled" &&
			c.state !== "scheduled" &&
			(!recent || c.at > recent.at)
				? c
				: recent,
		undefined,
	);
	if (!last || at - last.at > 86400000 || last.state === "active" || last.state === "ringing")
		return;
	return {
		时间: new Date(last.at).toLocaleString(),
		发起人: last.incoming ? "assistant" : "user",
		方式: isVideoSession(last) ? "视频" : last.answeredAs === "text" ? "文字接听" : "语音",
		状态: last.state,
		已接通的片段: last.state === "ended" ? callExcerpt(last) : undefined,
	};
}
export const isVideoSession = (call: Call) =>
	call.mediaMode ? call.mediaMode === "video" : !!call.video && !call.answeredAs;
export const liveCall = (call: Call) => call.state === "active" || call.state === "ringing";
export const currentCall = (calls: Calls) =>
	calls.records.find((c) => liveCall(c) && c.session === session);
export function validCalls(value: unknown) {
	const book = value as Calls;
	return (
		Array.isArray(book?.auto) &&
		book.auto.every((v) => typeof v === "string") &&
		(book.video === undefined ||
			(Array.isArray(book.video) &&
				book.video.every((id) => typeof id === "string" && book.auto.includes(id)))) &&
		(book.looks === undefined ||
			(Array.isArray(book.looks) &&
				book.looks.every(
					(l) =>
						l &&
						typeof l.peer === "string" &&
						(l.style === undefined ||
							(l.style === "custom" && !!l.imageInfo) ||
							isLegacyLook(l.style) ||
							portraits.some((id) => id === l.style)) &&
						(l.portraitOnly === undefined || typeof l.portraitOnly === "boolean") &&
						[l.imageInfo, l.videoInfo, l.talking?.videoInfo].every(
							(id) => id === undefined || (typeof id === "string" && /^[a-f0-9]{32}$/i.test(id)),
						),
				))) &&
		Array.isArray(book.records) &&
		book.records.every(
			(c) =>
				c &&
				typeof c.id === "string" &&
				typeof c.peer === "string" &&
				Number.isFinite(c.at) &&
				typeof c.incoming === "boolean" &&
				(c.video === undefined || typeof c.video === "boolean") &&
				(c.mediaMode === undefined || c.mediaMode === "audio" || c.mediaMode === "video") &&
				(c.answeredAs === undefined || c.answeredAs === "audio" || c.answeredAs === "text") &&
				(c.opener === undefined || (typeof c.opener === "string" && c.opener.length <= 600)) &&
				(c.expires === undefined || Number.isFinite(c.expires)) &&
				["scheduled", "ringing", "active", "ended", "missed", "declined", "cancelled"].includes(
					c.state,
				) &&
				Array.isArray(c.lines) &&
				c.lines.every(
					(l) => l && ["user", "assistant"].includes(l.role) && typeof l.content === "string",
				),
		)
	);
}
async function update(edit: (book: Calls) => boolean, notify = true) {
	const changed = await appDB.transaction("rw", appDB.state, async () => {
		const book = await readCalls();
		if (!edit(book)) return false;
		await appDB.state.put({ key, value: book });
		return true;
	});
	if (changed && notify) window.dispatchEvent(new Event("life-change"));
	return changed;
}
const muted = (peer: string) =>
	getDialogueListValueSnapshot().some((d) => d.friendId === peer && d.isMuted);
export function canInvite(book: Calls, peer: string, at: number) {
	return (
		canMessage(peer) &&
		book.auto.includes(peer) &&
		privateFollowUpsEnabled(peer) &&
		!book.records.some(
			(c) =>
				liveCall(c) ||
				(c.state === "scheduled" && Math.abs(c.at - at) < 3600000) ||
				(c.state !== "scheduled" &&
					c.state !== "cancelled" &&
					c.at <= at &&
					at - c.at < (c.peer === peer ? 12 : 1) * 3600000),
		)
	);
}
export function scheduledCallAllowed(book: Calls, call: Call) {
	if (!canMessage(call.peer)) return false;
	return (
		!call.reason ||
		(book.auto.includes(call.peer) &&
			privateFollowUpsEnabled(call.peer) &&
			!!call.video === !!book.video?.includes(call.peer))
	);
}
function silentCall(peer: string, at: number) {
	const now = Date.now();
	const speed = worldSpeed();
	return muted(peer) || notificationsQuiet(speed ? now + (at - worldNow()) / speed : now);
}
export async function availableForCall(peer: string, at: number) {
	const p = getProfileValueSnapshot(peer);
	return (
		!!p &&
		!localSettings().paused &&
		!silentCall(peer, at) &&
		isCharacterAwake(p.roleplay, at) &&
		((await readLife(peer))?.current.busyUntil ?? 0) <= at
	);
}
export async function receiveCall(
	id: string,
	peer: string,
	at: number,
	opener: string,
	video = false,
) {
	const now = worldNow();
	const greeting = spokenLine(opener);
	if (!greeting || greeting.length > 600) return false;
	if (document.hidden || pausedWorld() || getModeValueSnapshot() !== "preview" || now < at)
		return false;
	const age = now - at;
	const ring = age < ringWindow && !silentCall(peer, at) && (await availableForCall(peer, now));
	return update((book) => {
		if (
			book.records.some((c) => c.id === id) ||
			!canInvite(book, peer, at) ||
			video !== !!book.video?.includes(peer) ||
			document.hidden
		)
			return false;
		book.records.unshift({
			id,
			peer,
			at,
			incoming: true,
			reason: "offline",
			video,
			opener: greeting,
			lines: [],
			state: ring ? "ringing" : "missed",
			session: ring ? session : undefined,
			ping: Date.now(),
			expires: Date.now() + ringWindow - age,
		});
		return true;
	});
}
export function toggleIncoming(peer: string, on: boolean) {
	return update((book) => {
		book.auto = book.auto.filter((id) => id !== peer);
		if (on) book.auto.push(peer);
		else {
			book.video = book.video?.filter((id) => id !== peer);
			for (const c of book.records)
				if (c.state === "scheduled" && c.reason && c.peer === peer) c.state = "cancelled";
		}
		return true;
	});
}
export function preferVideo(peer: string, on: boolean) {
	return update((book) => {
		if (!book.auto.includes(peer)) return false;
		book.video = book.video?.filter((id) => id !== peer) ?? [];
		if (on) book.video.push(peer);
		return true;
	});
}
export function callPortrait(
	profile?: { avatarInfo?: string; nickname: string },
	look?: VideoLook,
) {
	const avatar = profile?.avatarInfo;
	const style = look?.style;
	if (style === "custom" && look?.imageInfo)
		return { source: look.imageInfo, avatar: look.imageInfo, id: style };
	const id =
		style && isLegacyLook(style)
			? starterPortraits[style]
			: portraits.find((p) => p === style) ??
				portraitFromAvatar(avatar) ??
				(!avatar ? portraitForName(profile?.nickname ?? "") : undefined);
	return id
		? { source: portraitImage(id), avatar: portraitAvatar(id), id }
		: { source: avatar, avatar };
}
export const clipEnabled = (look?: VideoLook) => !!look?.videoInfo && !look.portraitOnly;

export async function saveCallPortrait(peer: string, file: File) {
	if (
		!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(file.type) ||
		!file.size ||
		file.size > 10 * 1024 * 1024
	)
		return false;
	const url = URL.createObjectURL(file);
	try {
		const image = new Image();
		image.src = url;
		await image.decode();
		if (!image.naturalWidth || !image.naturalHeight) return false;
	} finally {
		URL.revokeObjectURL(url);
	}
	return setVideoLook(peer, {
		style: "custom",
		imageInfo: await saveImageToDB(file),
		portraitOnly: true,
	});
}

export function setVideoLook(peer: string, patch: Partial<Omit<VideoLook, "peer">>) {
	return update((book) => {
		if (!getProfileValueSnapshot(peer)) return false;
		const old = book.looks?.find((l) => l.peer === peer);
		book.looks = [
			{ ...old, ...patch, peer },
			...(book.looks?.filter((l) => l.peer !== peer) ?? []),
		];
		return true;
	}, false);
}
export async function saveVideoClip(peer: string, file: File, talking: boolean) {
	if (!file.type.startsWith("video/") || !file.size || file.size > 24 * 1024 * 1024) return false;
	const url = URL.createObjectURL(file);
	const element = document.createElement("video");
	element.muted = true;
	element.playsInline = true;
	try {
		const valid = await new Promise<boolean>((resolve) => {
			const timer = setTimeout(() => resolve(false), 8000);
			const finish = (ok: boolean) => {
				clearTimeout(timer);
				resolve(ok);
			};
			element.onloadedmetadata = () => finish(element.videoWidth > 0 && element.videoHeight > 0);
			element.onerror = () => finish(false);
			element.src = url;
		});
		if (!valid) return false;
	} finally {
		element.removeAttribute("src");
		element.load();
		URL.revokeObjectURL(url);
	}
	const ref = await assetReference(file);
	await storeAttachment(ref, file);
	return setVideoLook(peer, {
		portraitOnly: false,
		...(talking ? { talking: { videoInfo: ref.id } } : { videoInfo: ref.id }),
	});
}
export function markMissedCallsRead(peer: string, ids: Set<string>) {
	return update((book) => {
		let changed = false;
		for (const call of book.records) {
			if (call.peer === peer && ids.has(call.id) && call.state === "missed" && !call.dismissed) {
				call.dismissed = true;
				changed = true;
			}
		}
		return changed;
	}, false);
}
export function startCall(peer: string, at?: number, reason?: string, video = false) {
	if (
		peer === activeAccount ||
		!canMessage(peer) ||
		!getProfileValueSnapshot(peer) ||
		(at !== undefined && (!Number.isFinite(at) || at <= worldNow()))
	)
		return Promise.resolve(false);
	return update((book) => {
		if (!at && book.records.some(liveCall)) return false;
		if (
			reason &&
			(!canInvite(book, peer, worldNow()) || (at !== undefined && !canInvite(book, peer, at)))
		)
			return false;
		if (!at && !reason) {
			for (const c of book.records)
				if (c.peer === peer && c.at <= worldNow() && c.state === "missed") c.dismissed = true;
		}
		const state = at
			? "scheduled"
			: !reason
				? "active"
				: silentCall(peer, worldNow())
					? "missed"
					: "ringing";
		book.records.unshift({
			id: nanoid(),
			peer,
			at: at ?? worldNow(),
			state,
			incoming: !!(at || reason),
			video: reason ? book.video?.includes(peer) : video,
			lines: [],
			session: at ? undefined : session,
			ping: at ? undefined : Date.now(),
			since: state === "active" ? Date.now() : undefined,
			expires: state === "ringing" ? Date.now() + ringWindow : undefined,
			reason,
		});
		return true;
	});
}
export function changeCall(
	id: string,
	action:
		| "dismiss"
		| "accept"
		| "switchAudio"
		| "switchVideo"
		| "acceptAudio"
		| "acceptText"
		| "hangup"
		| "decline"
		| "cancel"
		| "delete"
		| "ping"
		| "miss"
		| "append",
	lines?: CallLine[],
) {
	return update(
		(book) => {
			const call = book.records.find((c) => c.id === id);
			if (!call) return false;
			if (action === "dismiss" && call.state === "missed") {
				call.dismissed = true;
				return true;
			}
			if (action === "delete" && !liveCall(call)) {
				book.records = book.records.filter((c) => c.id !== id);
				return true;
			}
			if (action === "cancel" && call.state === "scheduled") {
				call.state = "cancelled";
				return true;
			}
			if (call.session !== session || !liveCall(call)) return false;
			if (call.state === "ringing") {
				const accepting =
					action === "accept" || action === "acceptAudio" || action === "acceptText";
				if (accepting && Date.now() < (call.expires ?? (call.ping ?? 0) + 30000)) {
					call.state = "active";
					if (action !== "accept") call.answeredAs = action === "acceptText" ? "text" : "audio";
					if (call.opener) call.lines.push({ role: "assistant", content: call.opener });
					call.ping = call.since = Date.now();
				} else if (action === "decline" || action === "miss" || accepting)
					call.state = action === "decline" ? "declined" : "missed";
				else return false;
			} else if (action === "switchAudio" || action === "switchVideo") {
				call.mediaMode = action === "switchVideo" ? "video" : "audio";
			} else if (action === "hangup") {
				call.state = "ended";
				call.seconds = Math.max(0, Math.floor((Date.now() - (call.since ?? Date.now())) / 1000));
			} else if (action === "ping") call.ping = Date.now();
			else if (action === "append" && lines) call.lines.push(...lines);
			else return false;
			return true;
		},
		action !== "append" && action !== "ping" && action !== "dismiss",
	).then((changed) => {
		if (changed && ["decline", "miss", "hangup"].includes(action))
			window.dispatchEvent(new Event("world-present"));
		return changed;
	});
}
export async function claimRinging(id: string) {
	if (document.hidden || pausedWorld() || getModeValueSnapshot() !== "preview") return;
	return update((book) => {
		const live = book.records.find((c) => c.id === id && c.state === "ringing");
		if (
			!live ||
			live.session === session ||
			Date.now() >= (live.expires ?? (live.ping ?? 0) + 30000)
		)
			return false;
		live.session = session;
		return true;
	}, false);
}
const sessionLock = (owner: string) => `small-iphone-call:${owner}`;
let holding = 0;
export function holdCallSession() {
	holding++;
	let release: () => void = () => {};
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	if (navigator.locks)
		void navigator.locks.request(sessionLock(session), () => held).catch(() => {});
	return () => {
		holding--;
		release();
	};
}
export async function checkIncoming() {
	const book = await readCalls();
	const live = book.records.find(liveCall);
	if (live) {
		const elapsed = Date.now() - (live.ping ?? 0);
		if (live.state === "active" && live.session) {
			const name = sessionLock(live.session);
			if (live.session === session && holding) return;
			if ((elapsed >= 30000 || elapsed < 0) && navigator.locks?.query) {
				const locks = await navigator.locks.query().catch(() => undefined);
				if (locks?.held?.some((lock) => lock.name === name)) return;
			}
		}
		if (
			(live.state === "ringing" && silentCall(live.peer, worldNow())) ||
			(live.state === "ringing" && live.expires ? Date.now() >= live.expires : elapsed >= 30000) ||
			elapsed < 0
		) {
			await update((data) => {
				const item = data.records.find((c) => c.id === live.id);
				if (!item || !liveCall(item) || item.ping !== live.ping) return false;
				item.state = item.state === "active" ? "ended" : "missed";
				item.seconds = Math.max(
					0,
					Math.round(((item.ping ?? 0) - (item.since ?? item.ping ?? 0)) / 1000),
				);
				return true;
			});
		}
		return;
	}
	if (document.hidden || pausedWorld() || getModeValueSnapshot() !== "preview") return;
	const now = worldNow();
	const pending = book.records
		.filter((c) => c.state === "scheduled" && c.at <= now)
		.sort((a, b) => a.at - b.at);
	if (!pending.length) return;
	for (const c of pending) {
		const missed = now - c.at >= ringWindow || silentCall(c.peer, c.at) || silentCall(c.peer, now);
		if (!missed && !(await availableForCall(c.peer, now))) continue;
		await update((data) => {
			const item = data.records.find((r) => r.id === c.id);
			if (!item || item.state !== "scheduled" || data.records.some(liveCall)) return false;
			if (!scheduledCallAllowed(data, item)) {
				item.state = "cancelled";
				return true;
			}
			item.state = missed ? "missed" : "ringing";
			item.expires = Date.now() + ringWindow - (now - c.at);
			item.ping = Date.now();
			item.session = session;
			return true;
		});
		if (!missed) return;
	}
}
