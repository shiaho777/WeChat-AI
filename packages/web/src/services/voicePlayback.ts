import bundledVoice from "@/assets/demo/red-packet-voice.m4a";

import { beginMediaPlayback } from "./media";

const demoVoiceTranscript = "我要给你发一个大红包！！";

export function voiceSource(audioInfo?: string, transcript?: string) {
	return audioInfo || (transcript === demoVoiceTranscript ? bundledVoice : undefined);
}

export function playVoice(
	element: HTMLAudioElement | null,
	transcript: string,
	language: string,
	started: () => void,
	finished: (failed: boolean) => void,
) {
	let active = true;
	let utterance: SpeechSynthesisUtterance | undefined;
	const finish = (failed = false) => {
		if (!active) return;
		active = false;
		release();
		if (element) {
			element.onplaying = element.onended = element.onerror = null;
			element.pause();
		}
		if (utterance) {
			utterance.onstart = utterance.onend = utterance.onerror = null;
			speechSynthesis.cancel();
		}
		finished(failed);
	};
	const stop = () => finish();
	const release = beginMediaPlayback(stop);
	try {
		if (element) {
			element.currentTime = 0;
			element.onplaying = started;
			element.onended = stop;
			element.onerror = () => finish(true);
			void element.play().catch(() => finish(true));
		} else if (transcript.trim() && "speechSynthesis" in window) {
			utterance = new SpeechSynthesisUtterance(transcript);
			utterance.lang = /[\u3400-\u9fff]/u.test(transcript)
				? language === "zh-TW"
					? "zh-TW"
					: "zh-CN"
				: language;
			utterance.onstart = started;
			utterance.onend = stop;
			utterance.onerror = () => finish(true);
			speechSynthesis.speak(utterance);
		} else finish(true);
	} catch {
		finish(true);
	}
	return stop;
}
