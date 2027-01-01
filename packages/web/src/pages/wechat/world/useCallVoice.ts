import { callSpeaker } from "@/services/callAudio";
import type { CameraFrame } from "@/services/callTurn";
import {
	callTimer,
	callRecognition as createSpeechRecognition,
	nativePlatform,
} from "@/services/nativeVoice";
import { type Call, changeCall, isVideoSession } from "@/services/virtualCalls";
import { speechSettingsAtom } from "@/stateV2/speechModel";
import { useAtomValue } from "jotai";
import { useEffect, useRef, useState } from "react";
import { callMicrophone } from "./callMicrophone";
import type { CallCamera } from "./useCallCamera";

export function useCallVoice(
	call: Call,
	language: string,
	camera: CallCamera,
	background: boolean,
) {
	const settings = useAtomValue(speechSettingsAtom);
	const [speaker] = useState(callSpeaker);
	const [source] = useState(callMicrophone);
	useEffect(() => source.release, [source]);
	const allowBackground = useRef(background);
	allowBackground.current = background;
	const suspended = () => document.hidden && !allowBackground.current;
	const interrupted = useRef(false);
	const didListen = useRef(false);
	const [viewing, setViewing] = useState(false);
	const [busy, setBusy] = useState(false);
	const [speaking, setSpeaking] = useState(false);
	const [listening, setListening] = useState(false);
	const [handsFree, setHandsFree] = useState(false);
	const [muted, setMuted] = useState(false);
	const [error, setError] = useState("");
	const [input, setInput] = useState("");
	const [caption, setCaption] = useState("");
	const [retry, setRetry] = useState<string>();
	const automatic = useRef(false);
	const silent = useRef(false);
	const mic = useRef<ReturnType<typeof createSpeechRecognition>>();
	const voice = useRef<AbortController>();
	const pending = useRef<AbortController>();
	const next = useRef<() => void>();
	const failures = useRef(0);
	const hearing = useRef(false);
	const video = isVideoSession(call);
	const active = call.state === "active";
	const latest = useRef({ listen, send, play });
	latest.current = { listen, send, play };
	function stopInput() {
		next.current?.();
		source.pause();
		const current = mic.current;
		mic.current = undefined;
		if (current) {
			current.onspeechstart = null;
			current.onend = null;
			current.onresult = null;
			current.onerror = null;
			try {
				current.abort();
			} catch {}
		}
		hearing.current = false;
		setCaption("");
		setListening(false);
	}
	function stopAudio() {
		voice.current?.abort();
		voice.current = undefined;
		setSpeaking(false);
	}
	function enable(on: boolean) {
		automatic.current = on;
		setHandsFree(on);
		if (!on) {
			stopInput();
			source.release();
			didListen.current = false;
			interrupted.current = false;
		}
		failures.current = 0;
	}
	function stop() {
		enable(false);
		stopAudio();
		pending.current?.abort();
		pending.current = undefined;
		speaker.close();
	}
	function resume(delay = 350) {
		next.current?.();
		if (automatic.current && !suspended())
			next.current = callTimer(() => latest.current.listen(), delay);
	}
	async function play(text: string) {
		stopAudio();
		stopInput();
		if (suspended() || silent.current) {
			resume();
			return;
		}
		const controller = new AbortController();
		voice.current = controller;
		setSpeaking(true);
		try {
			await speaker.play(settings, call.peer, text, language, controller.signal);
		} catch {
			if (!controller.signal.aborted) setError("audioError");
		} finally {
			if (voice.current === controller) {
				voice.current = undefined;
				setSpeaking(false);
				resume();
			}
		}
	}
	async function send(text: string, source: CameraFrame["source"] = "turn") {
		if (!active || pending.current || suspended()) return;
		if (
			source !== "turn" &&
			(input ||
				caption ||
				voice.current ||
				(source === "auto" &&
					(hearing.current ||
						retry !== undefined ||
						document.activeElement?.matches(".wx-call input"))))
		)
			return;
		const frame = video && (text || source !== "turn") ? camera.capture(source) : undefined;
		if (!frame && source !== "turn") return;
		setViewing(!!frame);
		stopInput();
		stopAudio();
		setBusy(true);
		if (source === "turn") setError("");
		setRetry(undefined);
		setInput("");
		setCaption(text);
		const controller = new AbortController();
		pending.current = controller;
		const cancel = () => controller.abort();
		frame?.signal.addEventListener("abort", cancel, { once: true });
		try {
			const { callTurn } = await import("@/services/callTurn");
			controller.signal.throwIfAborted();
			const answer = await callTurn(call, text, controller.signal, frame);
			controller.signal.throwIfAborted();
			if (answer) void latest.current.play(answer);
			else resume();
		} catch (e) {
			if (frame && pending.current === controller) {
				if (!frame.signal.aborted) camera.fail();
				if (text) {
					if (frame.signal.aborted && document.hidden && !suspended()) resume();
					else enable(false);
					setInput(text);
					setRetry(text);
					setError("cameraRetry");
				} else resume();
			} else if (!controller.signal.aborted) {
				enable(false);
				setError(e instanceof Error && e.message === "persona" ? "configure" : "failed");
				setInput(text);
				setRetry(text);
			}
		} finally {
			frame?.signal.removeEventListener("abort", cancel);
			if (controller === pending.current) {
				setViewing(false);
				pending.current = undefined;
				setCaption("");
				setBusy(false);
			}
		}
	}
	function listen() {
		if (
			!active ||
			!automatic.current ||
			suspended() ||
			voice.current ||
			mic.current ||
			pending.current
		)
			return;
		const started = performance.now();
		const failed = (code: string) => {
			stopInput();
			if (code === "no-speech" && performance.now() - started >= 2500) failures.current = 0;
			if (code === "no-speech" && ++failures.current <= 2) {
				resume(650);
				return;
			}
			if (
				nativePlatform &&
				["network", "audio-capture", "aborted"].includes(code) &&
				++failures.current <= 3
			) {
				setError("reconnecting");
				resume(1000 * 2 ** (failures.current - 1));
				return;
			}
			if (
				!nativePlatform &&
				document.hidden &&
				["aborted", "audio-capture", "no-speech"].includes(code)
			) {
				source.release();
				interrupted.current = true;
				setError("backgroundInterrupted");
				return;
			}
			enable(false);
			setError(
				code === "no-speech"
					? "quietMic"
					: code === "not-allowed" || code === "service-not-allowed"
						? "permission"
						: code === "network"
							? "voiceNetwork"
							: "micError",
			);
		};
		try {
			const current = createSpeechRecognition(language);
			if (!current) return failed("unsupported");
			mic.current = current;
			current.continuous = false;
			current.interimResults = true;
			current.onspeechstart = () => {
				if (current === mic.current) hearing.current = true;
			};
			current.onresult = (event) => {
				if (current !== mic.current || suspended()) return;
				const results = Array.from(event.results);
				const text = results
					.map((r) => r[0]?.transcript)
					.join("")
					.trim()
					.slice(0, 600);
				setCaption(text);
				if (!text || results.some((r) => r.isFinal === false)) return;
				failures.current = 0;
				void latest.current.send(text);
			};
			current.onerror = (e) => {
				if (mic.current === current) failed(e.error);
			};
			current.onend = () => {
				if (mic.current === current) failed("no-speech");
			};
			void source
				.start(current, !!nativePlatform || didListen.current)
				.then((ok) => {
					if (mic.current !== current) return;
					if (!ok) {
						stopInput();
						interrupted.current = true;
						setError("backgroundInterrupted");
						return;
					}
					didListen.current = true;
					interrupted.current = false;
					setListening(true);
					setError((current) =>
						current === "backgroundInterrupted" || current === "reconnecting" ? "" : current,
					);
				})
				.catch((err) => {
					if (mic.current === current)
						failed(
							err instanceof DOMException && err.name === "NotAllowedError"
								? "not-allowed"
								: "audio-capture",
						);
				});
		} catch {
			failed("unsupported");
		}
	}
	function talk() {
		if (automatic.current && !speaking) {
			enable(false);
			return;
		}
		stopAudio();
		setError("");
		enable(true);
		if (settings.enabled) speaker.unlock();
		listen();
	}
	function mute(on: boolean) {
		silent.current = on;
		setMuted(on);
		if (on && voice.current) {
			stopAudio();
			resume();
		}
		if (!on && settings.enabled) speaker.unlock();
	}
	function accept(audio: boolean) {
		enable(audio);
		mute(!audio);
		if (!audio || !allowBackground.current) return;
		try {
			const recognizer = createSpeechRecognition(language);
			if (recognizer) source.prepare(recognizer);
		} catch {}
	}
	function replay() {
		const line = call.lines.at(-1);
		if (!line || line.role !== "assistant") return;
		setError("");
		mute(false);
		void play(line.content);
	}
	useEffect(() => {
		if (!active || !video || !camera.shared || !camera.auto) return;
		const timer = window.setInterval(() => void latest.current.send("", "auto"), 1200);
		return () => clearInterval(timer);
	}, [active, video, camera.shared, camera.auto]);
	useEffect(() => {
		if (!active) return;
		const start = callTimer(() => {
			if (call.opener && call.lines.length === 1) void latest.current.play(call.opener);
			else if (!call.lines.length) void latest.current.send("");
		}, 70);
		const visibility = () => {
			if (suspended()) {
				enable(false);
				stopAudio();
				return;
			}
			if (!document.hidden && automatic.current && !voice.current && !pending.current) {
				if (interrupted.current) failures.current = 0;
				if (!mic.current) resume(0);
			}
		};
		const leave = () => {
			stop();
			void changeCall(call.id, "hangup").catch(() => {});
		};
		document.addEventListener("visibilitychange", visibility);
		window.addEventListener("pagehide", leave);
		return () => {
			start();
			document.removeEventListener("visibilitychange", visibility);
			window.removeEventListener("pagehide", leave);
			stop();
		};
	}, [active]);
	return {
		viewing,
		busy,
		speaking,
		listening,
		muted,
		handsFree,
		caption,
		input,
		error,
		retry,
		setInput,
		send,
		setError,
		stop,
		talk,
		mute,
		accept,
		replay,
		pause: () => enable(false),
	};
}
