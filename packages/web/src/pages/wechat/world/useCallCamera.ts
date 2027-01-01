import { ENV_API_BASE_URL } from "@/consts";
import type { CameraFrame } from "@/services/callTurn";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { useAtomValue } from "jotai";
import { useEffect, useRef, useState } from "react";

function sample(video: HTMLVideoElement, size: number) {
	const scale = Math.min(1, size / Math.max(video.videoWidth, video.videoHeight));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
	canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
	const ctx = canvas.getContext("2d");
	if (!ctx) throw Error();
	ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
	return ctx;
}

function differs(a: Uint8ClampedArray, b?: Uint8ClampedArray) {
	if (!b || a.length !== b.length) return true;
	let changed = 0;
	for (let i = 0; i < a.length; i += 4) {
		if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 105)
			changed++;
	}
	return changed > a.length * 0.045;
}

export function useCallCamera(
	peer: string,
	pip: { open: boolean; showing: () => boolean },
	background: boolean,
) {
	const allow = useRef(false);
	allow.current = background;
	const canCapture = () => !document.hidden || (allow.current && pip.showing());
	const model = resolveRoleplayModel(useAtomValue(apiSettingsAtom), peer);
	const inputs = model?.capabilities?.inputModalities;
	const supported = model ? !inputs?.length || inputs.includes("image") : !!ENV_API_BASE_URL;
	const destination = model?.name || model?.model;
	const video = useRef<HTMLVideoElement>(null);
	const stream = useRef<MediaStream>();
	const session = useRef<AbortController>();
	const snapshot = useRef<Uint8ClampedArray>();
	const next = useRef(0);
	const count = useRef(0);
	const [back, setBack] = useState(false);
	const [state, setState] = useState<"off" | "starting" | "ready">("off");
	const [problem, setProblem] = useState("");
	const [auto, setAuto] = useState(true);
	const [shared, setShared] = useState(false);
	const [sent, setSent] = useState(0);

	function stop() {
		session.current?.abort();
		session.current = undefined;
		for (const track of stream.current?.getTracks() ?? []) track.stop();
		stream.current = undefined;
		snapshot.current = undefined;
		if (video.current) video.current.srcObject = null;
		setState("off");
		setShared(false);
		setProblem("");
	}
	function fail(code = "visualFailed") {
		stop();
		setProblem(code);
	}
	async function start(environment = false) {
		stop();
		if (document.hidden) return;
		if (!navigator.mediaDevices?.getUserMedia) return fail("cameraMissing");
		const owner = new AbortController();
		session.current = owner;
		setState("starting");
		try {
			const media = await navigator.mediaDevices.getUserMedia({
				video: {
					facingMode: environment ? { exact: "environment" } : "user",
					width: { ideal: 960 },
					height: { ideal: 720 },
				},
				audio: false,
			});
			if (owner.signal.aborted || !canCapture() || !video.current) {
				for (const t of media.getTracks()) t.stop();
				if (!owner.signal.aborted) stop();
				return;
			}
			stream.current = media;
			const track = media.getVideoTracks()[0];
			if (!track) throw Error();
			track.onended = () => {
				if (!owner.signal.aborted) fail("cameraStopped");
			};
			setBack(
				(track.getSettings().facingMode ?? (environment ? "environment" : "user")) ===
					"environment",
			);
			video.current.srcObject = media;
			await video.current.play();
			if (owner.signal.aborted) return;
			next.current = Math.max(next.current, performance.now() + 4500);
			setState("ready");
			setShared(supported);
		} catch (e) {
			if (!owner.signal.aborted)
				fail(
					e instanceof DOMException && e.name === "NotAllowedError"
						? "cameraDenied"
						: environment
							? "noRear"
							: "cameraMissing",
				);
		}
	}
	function capture(source: CameraFrame["source"]): CameraFrame | undefined {
		const el = video.current;
		const signal = session.current?.signal;
		const track = stream.current?.getVideoTracks()[0];
		if (
			!shared ||
			!supported ||
			!signal ||
			signal.aborted ||
			!canCapture() ||
			!el ||
			el.readyState < 2 ||
			!el.videoWidth ||
			!track ||
			track.readyState !== "live" ||
			track.muted
		)
			return;
		const now = performance.now();
		if (source === "auto" && (!auto || count.current >= 8 || now < next.current)) return;
		try {
			const small = sample(el, 32);
			const pixels = small.getImageData(0, 0, small.canvas.width, small.canvas.height).data;
			if (source === "auto" && !differs(pixels, snapshot.current)) return;
			const image = sample(el, 640).canvas.toDataURL("image/jpeg", 0.7).split(",")[1];
			if (!image || image.length > 360000) throw Error();
			snapshot.current = pixels;
			if (source === "auto" && ++count.current >= 8) setAuto(false);
			next.current = now + 18000;
			setSent((n) => n + 1);
			return { image, source, signal, model };
		} catch {
			fail();
		}
	}
	useEffect(() => {
		if (!canCapture()) stop();
	}, [pip.open, background]);
	useEffect(() => {
		const hide = () => {
			if (!canCapture()) stop();
		};
		document.addEventListener("visibilitychange", hide);
		window.addEventListener("pagehide", stop);
		return () => {
			document.removeEventListener("visibilitychange", hide);
			window.removeEventListener("pagehide", stop);
			stop();
		};
	}, [model?.id, model?.baseUrl, model?.model, supported]);
	return {
		video,
		start,
		stop,
		fail,
		state,
		problem,
		back,
		shared,
		supported,
		auto,
		sent,
		destination,
		capture,
		toggleAuto: () => {
			if (!auto) count.current = 0;
			setAuto(!auto);
		},
	};
}
export type CallCamera = ReturnType<typeof useCallCamera>;
