import type { SpeechSettings } from "@/stateV2/speechModel";
import { nativePlatform, nativePlayback } from "./nativeVoice";
import { decodeSpeech, synthesizeSpeech } from "./speechSynthesis";

export function callSpeaker() {
	let context: AudioContext | undefined;
	function unlock() {
		if (nativePlatform || !window.AudioContext) return;
		try {
			context ??= new AudioContext();
			void context.resume().catch(() => {});
		} catch {}
	}
	function close() {
		void context?.close().catch(() => {});
		context = undefined;
	}
	async function play(
		settings: SpeechSettings,
		peer: string,
		text: string,
		language: string,
		signal: AbortSignal,
	) {
		const audio = settings.enabled
			? await synthesizeSpeech(settings, peer, text, signal).catch((error) => {
					if (nativePlatform && !signal.aborted) return undefined;
					throw error;
				})
			: undefined;
		signal.throwIfAborted();
		if (nativePlatform) return nativePlayback(text, language, signal, audio);
		if (audio) unlock();
		const output = context;
		const buffer = audio && output ? await decodeSpeech(output, audio) : null;
		signal.throwIfAborted();
		await new Promise<void>((resolve, reject) => {
			let stop = () => {};
			let done = false;
			const finish = (error = false) => {
				if (done) return;
				done = true;
				clearTimeout(timer);
				signal.removeEventListener("abort", cancel);
				try {
					stop();
				} catch {}
				if (error) reject(Error("playback"));
				else resolve();
			};
			const cancel = () => finish();
			const timer = window.setTimeout(() => finish(true), 60000);
			signal.addEventListener("abort", cancel, { once: true });
			try {
				if (audio) {
					if (!output || !buffer || output.state !== "running") throw Error();
					const source = output.createBufferSource();
					source.buffer = buffer;
					source.connect(output.destination);
					source.onended = cancel;
					stop = () => {
						source.onended = null;
						source.stop();
						source.disconnect();
					};
					source.start();
				} else {
					if (!window.speechSynthesis) throw Error();
					const phrase = new SpeechSynthesisUtterance(text);
					phrase.lang = language;
					phrase.onend = cancel;
					phrase.onerror = () => finish(true);
					stop = () => {
						phrase.onend = null;
						phrase.onerror = null;
						window.speechSynthesis.cancel();
					};
					window.speechSynthesis.speak(phrase);
				}
			} catch {
				finish(true);
			}
		});
	}
	return { unlock, play, close };
}

export function ringPhone() {
	let context: AudioContext | undefined;
	try {
		if (window.AudioContext) context = new AudioContext();
	} catch {}
	const ring = () => {
		if (document.hidden) return;
		navigator.vibrate?.([180, 140, 180]);
		if (!context || context.state !== "running") return;
		for (const delay of [0, 0.36]) {
			const at = context.currentTime + delay;
			const tone = context.createOscillator();
			const volume = context.createGain();
			tone.frequency.value = 520;
			volume.gain.setValueAtTime(0, at);
			volume.gain.linearRampToValueAtTime(0.045, at + 0.035);
			volume.gain.linearRampToValueAtTime(0, at + 0.31);
			tone.connect(volume).connect(context.destination);
			tone.start(at);
			tone.stop(at + 0.32);
		}
	};
	ring();
	const timer = window.setInterval(ring, 3100);
	return () => {
		clearInterval(timer);
		navigator.vibrate?.(0);
		void context?.close().catch(() => {});
	};
}
