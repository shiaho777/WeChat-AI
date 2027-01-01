import { holdCallSession } from "@/services/virtualCalls";
import { useEffect, useRef } from "react";

type CallMedia = MediaSession & {
	setMicrophoneActive?: (active: boolean) => void;
	setCameraActive?: (active: boolean) => void;
};
type Options = {
	active: boolean;
	mic: boolean;
	camera: boolean;
	title: string;
	hang: () => void;
	toggleMic: () => void;
	stopCamera: () => void;
};
function tryMedia(run: () => unknown) {
	try {
		const result = run();
		if (result instanceof Promise) void result.catch(() => {});
	} catch {}
}
export function useSystemCall(options: Options) {
	const latest = useRef(options);
	latest.current = options;
	const { active, mic, camera, title } = options;
	useEffect(() => {
		if (!active) return;
		const release = holdCallSession();
		const audio = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
		const previous = audio?.type;
		if (audio)
			tryMedia(() => {
				audio.type = "play-and-record";
			});
		const media = navigator.mediaSession as CallMedia | undefined;
		const handlers: Record<string, () => void> = {
			hangup: () => latest.current.hang(),
			stop: () => latest.current.hang(),
			togglemicrophone: () => latest.current.toggleMic(),
			togglecamera: () => {
				if (latest.current.camera) latest.current.stopCamera();
			},
		};
		if (media) {
			tryMedia(() => {
				media.playbackState = "playing";
			});
			for (const [action, handler] of Object.entries(handlers))
				tryMedia(() => media.setActionHandler(action as MediaSessionAction, handler));
		}
		let cleared = false;
		const clear = () => {
			if (cleared) return;
			cleared = true;
			release();
			if (audio && previous && audio.type === "play-and-record")
				tryMedia(() => {
					audio.type = previous;
				});
			if (!media) return;
			for (const action of Object.keys(handlers))
				tryMedia(() => media.setActionHandler(action as MediaSessionAction, null));
			tryMedia(() => media.setMicrophoneActive?.(false));
			tryMedia(() => media.setCameraActive?.(false));
			tryMedia(() => {
				media.metadata = null;
				media.playbackState = "none";
			});
		};
		window.addEventListener("pagehide", clear);
		return () => {
			window.removeEventListener("pagehide", clear);
			clear();
		};
	}, [active]);
	useEffect(() => {
		const media = navigator.mediaSession as CallMedia | undefined;
		if (!active || !media) return;
		tryMedia(() => {
			media.metadata = new MediaMetadata({ title, artist: "Small iPhone" });
		});
	}, [active, title]);
	useEffect(() => {
		const media = navigator.mediaSession as CallMedia | undefined;
		if (!active || !media) return;
		tryMedia(() => media.setMicrophoneActive?.(mic));
		tryMedia(() => media.setCameraActive?.(camera));
	}, [active, mic, camera]);
}
