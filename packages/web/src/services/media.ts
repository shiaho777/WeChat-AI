import { type AssetReference, appDB } from "@/db/appDatabase";
import type { FavoriteAttachment } from "@/stateV2/myLibrary";
import { isMD5 } from "@/utils";
import { liveQuery } from "dexie";
import { useEffect, useState } from "react";
import { demoMediaSource } from "./demoMedia";
import { chatFileKind } from "./chatAttachments";

export function isVideoSource(source: string, file?: File) {
	return file
		? chatFileKind(file) === "video"
		: /^(?:data:video\/)|\.(?:mp4|webm|mov|m4v)(?:[?#]|$)/i.test(source);
}

export function mediaAttachment(reference: AssetReference): FavoriteAttachment {
	const { id, name, type } = reference;
	const kind = chatFileKind({ name, type });
	const mime =
		kind && kind !== "file" && !type.startsWith(`${kind}/`)
			? `${kind}/*`
			: type || "application/octet-stream";
	return { source: id, name, mime };
}

export function useMediaSource(source?: string, input?: File) {
	const [resolved, setResolved] = useState<{
		source?: string;
		input?: File;
		url?: string;
		file?: File;
	}>();
	const local = isMD5(source);
	useEffect(() => {
		if (!input && !local) return;
		let url: string | undefined;
		const show = (file?: File) => {
			if (url) URL.revokeObjectURL(url);
			url = file && URL.createObjectURL(file);
			setResolved({ source, input, url, file });
		};
		if (input) show(input);
		const subscription =
			source && !input && local
				? liveQuery(() => appDB.assets.get(source)).subscribe({
						next: (record) => show(record?.file),
						error: () => show(),
					})
				: undefined;
		return () => {
			subscription?.unsubscribe();
			if (url) URL.revokeObjectURL(url);
		};
	}, [source, local, input]);
	if (!local && !input) return { url: demoMediaSource(source), file: undefined, missing: false };
	if (!resolved || resolved.source !== source || resolved.input !== input)
		return { url: undefined, file: undefined, missing: false };
	return { url: resolved.url, file: resolved.file, missing: !resolved.url };
}

let stopPlayback: (() => void) | undefined;

export function beginMediaPlayback(stop: () => void) {
	stopPlayback?.();
	stopPlayback = stop;
	return () => {
		if (stopPlayback === stop) stopPlayback = undefined;
	};
}
