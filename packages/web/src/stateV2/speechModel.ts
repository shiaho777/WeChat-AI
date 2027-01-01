import { atomWithStorage } from "jotai/utils";
import { EConversationType } from "./conversation/typing";
import { mainStore } from "./store";
import { worldKey } from "./world";

export type SpeechProvider = "minimax" | "openai";
export type SpeechEngine = {
	baseUrl: string;
	apiKey: string;
	model: string;
	voice: string;
	speed: number;
	voices: Record<string, string>;
};
export type SpeechSettings = {
	enabled: boolean;
	voiceReplies: boolean;
	provider: SpeechProvider;
	engines: Record<SpeechProvider, SpeechEngine>;
	modes: Record<string, "voice" | "text">;
};

export const speechDefaults: SpeechSettings = {
	enabled: false,
	voiceReplies: true,
	provider: "minimax",
	engines: {
		minimax: {
			baseUrl: "https://api.minimax.io/v1",
			model: "speech-2.8-hd",
			voice: "female-shaonv",
			apiKey: "",
			speed: 1,
			voices: {},
		},
		openai: {
			baseUrl: "https://api.openai.com/v1",
			model: "gpt-4o-mini-tts",
			voice: "coral",
			apiKey: "",
			speed: 1,
			voices: {},
		},
	},
	modes: {},
};

export const speechSettingsAtom = atomWithStorage<SpeechSettings>(
	worldKey("smallIPhone.speechSettings.v1"),
	speechDefaults,
	undefined,
	{ getOnInit: true },
);

export const fitsSpeechRequest = (text: string) => !!text.trim() && text.length <= 4096;

export function sendsVoiceReplies(id: string, text: string) {
	const settings = mainStore.get(speechSettingsAtom);
	return (
		settings.enabled &&
		fitsSpeechRequest(text) &&
		(settings.modes[id] ? settings.modes[id] === "voice" : settings.voiceReplies)
	);
}

export function speechEndpoint(provider: SpeechProvider, base: string) {
	try {
		const url = new URL(base.trim());
		const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
		if (
			(url.protocol !== "https:" && !(loopback && url.protocol === "http:")) ||
			url.username ||
			url.password ||
			url.search ||
			url.hash
		)
			return;
		const route = provider === "openai" ? "/audio/speech" : "/t2a_v2";
		const path = url.pathname.replace(/\/+$/, "");
		url.pathname = path.endsWith(route) ? path : path + route;
		return url;
	} catch {
		return;
	}
}

export function speechConfigError(settings: SpeechSettings) {
	const engine = settings.engines[settings.provider];
	const url = speechEndpoint(settings.provider, engine.baseUrl);
	if (
		!url ||
		!engine.model.trim() ||
		!engine.voice.trim() ||
		!(engine.speed >= 0.5 && engine.speed <= 2)
	)
		return "invalidConfig";
	if (
		["api.openai.com", "api.minimax.io", "api.minimaxi.com"].includes(url.hostname) &&
		!engine.apiKey.trim()
	)
		return "missingKey";
}

export function characterVoiceContent(actor: string, text: string) {
	if (!sendsVoiceReplies(actor, text)) return;
	return { type: EConversationType.voice, synthesized: true, stt: text, duration: 0 } as const;
}
