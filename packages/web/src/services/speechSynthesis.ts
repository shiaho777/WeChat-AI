import i18n from "@/i18n";
import { fitsSpeechRequest, speechEndpoint, speechConfigError, type SpeechSettings } from "@/stateV2/speechModel";

const maxBytes = 12 * 1024 * 1024;
export const speechError = (reason: string) => new Error(i18n.t("speech." + reason));

async function readLimited(response: Response, max: number) {
	const reader = response.body?.getReader();
	if (!reader) throw speechError("invalidAudio");
	const chunks: Uint8Array[] = [];
	let size = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > max) {
				await reader.cancel();
				throw speechError("tooLarge");
			}
			chunks.push(new Uint8Array(value));
		}
	} finally {
		reader.releaseLock();
	}
	return new Blob(chunks);
}

export async function synthesizeSpeech(
	settings: SpeechSettings,
	characterId: string,
	text: string,
	signal: AbortSignal,
) {
	const provider = settings.provider;
	const engine = settings.engines[provider];
	const endpoint = speechEndpoint(provider, engine.baseUrl);
	const invalid = speechConfigError(settings);
	if (invalid || !endpoint) throw speechError(invalid ?? "configure");
	if (!fitsSpeechRequest(text)) throw speechError("textLimit");
	const voice = engine.voices[characterId]?.trim() || engine.voice.trim();
	const model = engine.model.trim();
	const body =
		provider === "openai"
			? { model, input: text, voice, speed: engine.speed, response_format: "mp3" }
			: {
					model,
					text,
					stream: false,
					output_format: "hex",
					voice_setting: { voice_id: voice, speed: engine.speed },
					audio_setting: { format: "mp3" },
				};
	const headers: Record<string, string> = { "Content-Type": "application/json" };
	if (engine.apiKey.trim()) headers.Authorization = "Bearer " + engine.apiKey.trim();
	const request = new AbortController();
	const cancel = () => request.abort();
	signal.throwIfAborted();
	signal.addEventListener("abort", cancel, { once: true });
	let timedOut = false;
	const timer = window.setTimeout(() => {
		timedOut = true;
		cancel();
	}, 30_000);
	try {
		const result = await fetch(endpoint, {
			method: "POST",
			headers,
			body: JSON.stringify(body),
			signal: request.signal,
			redirect: "error",
			credentials: "omit",
			referrerPolicy: "no-referrer",
		});
		if (!result.ok) {
			if ([401, 403].includes(result.status)) throw speechError("credentials");
			if (result.status === 429) throw speechError("rateLimit");
			throw new Error(i18n.t("speech.httpError", { status: result.status }));
		}
		if (provider === "openai") {
			const raw = await readLimited(result, maxBytes);
			const mime = result.headers.get("content-type")?.split(";")[0] ?? "";
			if (!raw.size || (mime && !mime.startsWith("audio/") && mime !== "application/octet-stream"))
				throw speechError("invalidAudio");
			return new File([raw], mime.includes("wav") ? "voice.wav" : "voice.mp3", {
				type: mime.startsWith("audio/") ? mime : "audio/mpeg",
			});
		}
		const json = JSON.parse(await (await readLimited(result, 2 * maxBytes + 65536)).text());
		const code = json?.base_resp?.status_code;
		if (code === 1004) throw speechError("credentials");
		if (code !== 0)
			throw new Error(
				i18n.t("speech.providerError", { code: Number.isInteger(code) ? code : "?" }),
			);
		const hex = json.data?.audio;
		if (
			typeof hex !== "string" ||
			!hex.length ||
			hex.length > 2 * maxBytes ||
			hex.length % 2 ||
			/[^0-9a-f]/i.test(hex)
		)
			throw speechError("invalidAudio");
		const bytes = new Uint8Array(hex.length / 2);
		for (let i = 0; i < bytes.length; i++)
			bytes[i] = Number.parseInt(hex.slice(2 * i, 2 * i + 2), 16);
		return new File([bytes], "voice.mp3", { type: "audio/mpeg" });
	} catch (error) {
		signal.throwIfAborted();
		if (timedOut) throw speechError("timeout");
		if (error instanceof TypeError) throw speechError("network");
		if (error instanceof SyntaxError) throw speechError("invalidAudio");
		throw error;
	} finally {
		window.clearTimeout(timer);
		signal.removeEventListener("abort", cancel);
	}
}

export async function decodeSpeech(context: AudioContext, file: Blob) {
	try {
		const audio = await context.decodeAudioData(await file.arrayBuffer());
		if (!audio.length || !Number.isFinite(audio.duration) || audio.duration <= 0) throw new Error();
		return audio;
	} catch {
		throw speechError("invalidAudio");
	}
}
