type RecognitionResults = ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }>;

export type Recognition = {
	lang: string;
	continuous: boolean;
	interimResults: boolean;
	start: (track?: MediaStreamTrack) => void;
	stop: () => void;
	abort: () => void;
	onspeechstart: (() => void) | null;
	onresult: ((event: { results: RecognitionResults }) => void) | null;
	onend: (() => void) | null;
	onerror: ((event: { error: string }) => void) | null;
};

type VoiceWindow = Window & {
	SpeechRecognition?: new () => Recognition;
	webkitSpeechRecognition?: new () => Recognition;
};

export function createSpeechRecognition(locale: string) {
	const voiceWindow = window as VoiceWindow;
	const Speech = voiceWindow.SpeechRecognition ?? voiceWindow.webkitSpeechRecognition;
	if (!Speech) return;
	const recognition = new Speech();
	recognition.lang = locale;
	return recognition;
}
