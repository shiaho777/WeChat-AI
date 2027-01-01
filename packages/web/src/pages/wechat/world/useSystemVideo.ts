import { useEffect, useRef, useState } from "react";

type Player = HTMLVideoElement & {
	webkitSupportsPresentationMode?: (mode: string) => boolean;
	webkitSetPresentationMode?: (mode: string) => void;
	webkitPresentationMode?: string;
};

function presentation(video: Player) {
	return (
		document.pictureInPictureElement === video ||
		video.webkitPresentationMode === "picture-in-picture"
	);
}

function paint(
	ctx: CanvasRenderingContext2D,
	source: HTMLImageElement | HTMLVideoElement,
	width: number,
	height: number,
) {
	const [w, h] =
		source instanceof HTMLVideoElement
			? [source.videoWidth, source.videoHeight]
			: [source.naturalWidth, source.naturalHeight];
	if (!w || !h || (source instanceof HTMLVideoElement && source.readyState < 2)) return false;
	const scale = Math.max(width / w, height / h);
	ctx.drawImage(source, (width - w * scale) / 2, (height - h * scale) * 0.3, w * scale, h * scale);
	return true;
}

export function useSystemVideo(active: boolean) {
	const stage = useRef<HTMLDivElement>(null);
	const player = useRef<Player>();
	const dispose = useRef<() => void>();
	const [open, setOpen] = useState(false);
	const [pending, setPending] = useState(false);
	const [failed, setFailed] = useState(false);
	const info = useRef({ elapsed: "", label: "", name: "" });
	const supported = !!(
		(document.pictureInPictureEnabled && HTMLVideoElement.prototype.requestPictureInPicture) ||
		(HTMLVideoElement.prototype as Player).webkitSetPresentationMode
	);
	const showing = () => !!player.current && presentation(player.current);
	const close = () => dispose.current?.();
	useEffect(() => {
		if (!active) return;
		window.addEventListener("pagehide", close);
		return () => {
			window.removeEventListener("pagehide", close);
			close();
		};
	}, [active]);
	function toggle() {
		if (player.current) {
			close();
			return;
		}
		if (!active || !stage.current || !supported) return;
		const stageEl = stage.current;
		const canvas = document.createElement("canvas");
		canvas.width = 360;
		canvas.height = 480;
		const ctx = canvas.getContext("2d");
		const video: Player = document.createElement("video");
		video.className = "wx-system-video";
		video.playsInline = true;
		video.muted = true;
		video.setAttribute("aria-hidden", "true");
		let stream: MediaStream | undefined;
		let timer: number | undefined;
		let timeout: number | undefined;
		let disposed = false;
		let entering = false;
		const end = () => {
			if (disposed) return;
			disposed = true;
			clearTimeout(timeout);
			clearInterval(timer);
			video.removeEventListener("enterpictureinpicture", entered);
			video.removeEventListener("leavepictureinpicture", end);
			video.removeEventListener("webkitpresentationmodechanged", modeChanged);
			video.removeEventListener("loadedmetadata", enter);
			video.removeEventListener("error", fail);
			if (document.pictureInPictureElement === video)
				void document.exitPictureInPicture().catch(() => {});
			if (video.webkitPresentationMode === "picture-in-picture")
				try {
					video.webkitSetPresentationMode?.("inline");
				} catch {}
			video.pause();
			video.srcObject = null;
			video.removeAttribute("src");
			video.remove();
			for (const track of stream?.getTracks() ?? []) track.stop();
			player.current = undefined;
			dispose.current = undefined;
			setOpen(false);
			setPending(false);
		};
		const fail = () => {
			if (!disposed) {
				end();
				setFailed(true);
			}
		};
		const entered = () => {
			if (disposed) return;
			clearTimeout(timeout);
			setOpen(true);
			setPending(false);
		};
		const modeChanged = () => (presentation(video) ? entered() : end());
		const enter = async () => {
			if (disposed || entering) return;
			entering = true;
			try {
				if (video.requestPictureInPicture && document.pictureInPictureEnabled) {
					await video.requestPictureInPicture();
					if (disposed && document.pictureInPictureElement === video)
						void document.exitPictureInPicture().catch(() => {});
					else entered();
				} else if (video.webkitSupportsPresentationMode?.("picture-in-picture")) {
					video.webkitSetPresentationMode?.("picture-in-picture");
				} else fail();
			} catch {
				fail();
			}
		};
		function draw() {
			if (!ctx || disposed) return;
			const visual = stageEl.querySelectorAll<HTMLImageElement | HTMLVideoElement>("img,video");
			ctx.fillStyle = "#232830";
			ctx.fillRect(0, 0, 360, 480);
			let drawn = false;
			for (let i = visual.length - 1; i >= 0 && !drawn; i--)
				drawn = paint(ctx, visual[i], 360, 480);
			if (!drawn) {
				ctx.fillStyle = "#fff";
				ctx.font = "500 34px sans-serif";
				ctx.fillText(info.current.name, 24, 235, 312);
			}
			const shade = ctx.createLinearGradient(0, 350, 0, 480);
			shade.addColorStop(0, "transparent");
			shade.addColorStop(1, "#000d");
			ctx.fillStyle = shade;
			ctx.fillRect(0, 350, 360, 130);
			ctx.fillStyle = "#acffd8";
			ctx.font = "500 22px sans-serif";
			ctx.fillText(info.current.elapsed, 18, 454, 94);
			ctx.fillStyle = "white";
			ctx.font = "20px sans-serif";
			ctx.fillText(info.current.label, 119, 454, 224);
		}
		setFailed(false);
		setPending(true);
		player.current = video;
		dispose.current = end;
		try {
			video.addEventListener("enterpictureinpicture", entered);
			video.addEventListener("leavepictureinpicture", end);
			video.addEventListener("webkitpresentationmodechanged", modeChanged);
			video.addEventListener("loadedmetadata", enter, { once: true });
			video.addEventListener("error", fail);
			document.body.append(video);
			timeout = window.setTimeout(fail, 6000);
			const clip = stageEl.querySelector("video");
			if (clip?.currentSrc && video.webkitSetPresentationMode) {
				video.loop = true;
				video.src = clip.currentSrc;
			} else {
				if (!ctx || !canvas.captureStream) throw Error();
				draw();
				stream = canvas.captureStream(15);
				video.srcObject = stream;
				timer = window.setInterval(
					() => {
						try {
							draw();
						} catch {
							fail();
						}
					},
					clip ? 80 : 500,
				);
			}
			void video.play().catch(fail);
		} catch {
			fail();
		}
	}
	return { stage, info, open, pending, failed, supported, showing, toggle, close };
}
