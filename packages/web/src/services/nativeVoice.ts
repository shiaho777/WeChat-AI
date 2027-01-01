import { nanoid } from "nanoid";
import { type Recognition, createSpeechRecognition } from "./speechRecognition";

type Bridge = { postMessage: (json: string) => void };
const host = window as Window & {
	SmallCalls?: Bridge;
	webkit?: { messageHandlers?: { SmallCalls?: Bridge } };
};
const apple = host.webkit?.messageHandlers?.SmallCalls;
const bridge = apple ?? host.SmallCalls;
export const nativePlatform = apple ? "ios" : bridge ? "android" : "";
export const native = (op: string, data: object = {}) =>
	bridge?.postMessage(JSON.stringify({ op, ...data }));
export type SystemEvent = {
	op: string;
	id: string;
	text?: string;
	error?: string;
	final?: boolean;
	muted?: boolean;
	token?: string;
	enabled?: boolean;
	exact?: boolean;
	full?: boolean;
};
export function systemEvents(handle: (data: SystemEvent) => void) {
	const fn = (event: Event) => handle((event as CustomEvent<SystemEvent>).detail);
	window.addEventListener("small-call", fn);
	return () => window.removeEventListener("small-call", fn);
}
export function callRecognition(lang: string) {
	if (!bridge) return createSpeechRecognition(lang);
	const id = nanoid();
	let off: (() => void) | undefined;
	const r: Recognition = {
		lang,
		continuous: false,
		interimResults: true,
		onspeechstart: null,
		onresult: null,
		onend: null,
		onerror: null,
		start() {
			off = systemEvents((e) => {
				if (e.id !== id) return;
				if (e.op === "speech") r.onspeechstart?.();
				if (e.op === "input") {
					if (e.error) r.onerror?.({ error: e.error });
					else if (e.text)
						r.onresult?.({
							results: [Object.assign([{ transcript: e.text }], { isFinal: e.final })],
						});
					else r.onend?.();
				}
			});
			native("listen", { id, lang });
		},
		stop() {
			r.abort();
		},
		abort() {
			off?.();
			off = undefined;
			native("cancelInput", { id });
		},
	};
	return r;
}
export async function nativePlayback(
	text: string,
	lang: string,
	signal: AbortSignal,
	audio?: Blob,
) {
	const id = nanoid();
	let sound: string | undefined;
	if (audio) {
		sound = await new Promise<string>((resolve, reject) => {
			const reader = new FileReader();
			reader.onerror = () => reject(Error("audio"));
			reader.onload = () => resolve(String(reader.result).split(",")[1]);
			reader.readAsDataURL(audio);
		});
	}
	signal.throwIfAborted();
	return new Promise<void>((resolve, reject) => {
		const cancel = () => {
			native("cancelOutput", { id });
			finish();
		};
		const timer = window.setTimeout(() => {
			native("cancelOutput", { id });
			finish("timeout");
		}, 65000);
		const off = systemEvents((e) => {
			if (e.op === "output" && e.id === id) finish(e.error);
		});
		function finish(error?: string) {
			off();
			clearTimeout(timer);
			signal.removeEventListener("abort", cancel);
			if (error) reject(Error(error));
			else resolve();
		}
		signal.addEventListener("abort", cancel, { once: true });
		native("speak", { id, text, lang, sound });
	});
}

export function callTimer(run: () => void, delay: number) {
	if (!bridge) {
		const timer = window.setTimeout(run, delay);
		return () => clearTimeout(timer);
	}
	const id = nanoid();
	let done = false;
	const finish = () => {
		if (done) return;
		cancel();
		run();
	};
	const off = systemEvents((e) => {
		if (e.op === "tick" && e.id === id) finish();
	});
	const backup = window.setTimeout(finish, delay + 100);
	function cancel() {
		done = true;
		off();
		clearTimeout(backup);
	}
	native("timer", { id, delay });
	return cancel;
}
