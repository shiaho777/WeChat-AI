import type { ReceiveCode } from "@/services/receiveCode";
import { profilePath } from "./ProfilePage";

export type ShareCode =
	| { kind: "contact"; name: string; handle: string; area?: string }
	| ReceiveCode;

export type { ReceiveCode } from "@/services/receiveCode";

export const scanPath = `${profilePath}/qr/scan`;
const tokenPattern = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

export function shareLink(code: ShareCode) {
	const url = new URL(scanPath, window.location.origin);
	url.hash = encodeURIComponent(JSON.stringify(code));
	return url.href;
}

export function parseShareCode(raw: string): ShareCode | undefined {
	if (raw.length > 8192) return;
	const previous = raw
		.trim()
		.match(/^([^\r\n]{1,100})\r?\n(?:微信号|微信號|WeChat ID) ([^\r\n]{1,80})$/i);
	if (previous?.[1].trim() && previous[2].trim())
		return { kind: "contact", name: previous[1].trim(), handle: previous[2].trim() };
	try {
		const url = new URL(raw.trim(), window.location.origin);
		if (url.pathname !== scanPath) return;
		const data = JSON.parse(decodeURIComponent(url.hash.slice(1)));
		if (!data || typeof data !== "object") return;
		if (
			data.kind === "contact" &&
			typeof data.name === "string" &&
			data.name.trim() &&
			data.name.length <= 100 &&
			typeof data.handle === "string" &&
			data.handle.trim() &&
			data.handle.length <= 80
		) {
			return {
				kind: "contact",
				name: data.name.trim(),
				handle: data.handle.trim(),
				area: typeof data.area === "string" ? data.area.slice(0, 80) : undefined,
			};
		}
		if (
			(data.kind === "files" || data.kind === "gifts") &&
			typeof data.token === "string" &&
			tokenPattern.test(data.token)
		)
			return {
				kind: data.kind,
				token: data.token,
				owner: typeof data.owner === "string" && data.owner.length <= 100 ? data.owner : undefined,
			};
	} catch {}
}
