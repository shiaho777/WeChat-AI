import { createSpeechRecognition } from "@/services/speechRecognition";
import { useEffect, useRef, useState } from "react";

export default function useVoiceSearch(locale: string, onText: (text: string) => void) {
	const recognition = useRef<ReturnType<typeof createSpeechRecognition>>();
	const [listening, setListening] = useState(false);
	const [error, setError] = useState<"voiceUnavailable" | "voiceFailed">();
	useEffect(
		() => () => {
			const current = recognition.current;
			if (!current) return;
			current.onend = null;
			current.onresult = null;
			current.onerror = null;
			current.abort();
		},
		[],
	);
	const toggle = () => {
		setError(undefined);
		if (recognition.current) {
			recognition.current.abort();
			return;
		}
		const next = createSpeechRecognition(locale);
		if (!next) {
			setError("voiceUnavailable");
			return;
		}
		next.onresult = (event) => {
			const text = event.results[0]?.[0]?.transcript.trim();
			if (text) onText(text);
		};
		next.onend = () => {
			recognition.current = undefined;
			setListening(false);
		};
		next.onerror = () => setError("voiceFailed");
		try {
			recognition.current = next;
			next.start();
			setListening(true);
		} catch {
			recognition.current = undefined;
			setError("voiceFailed");
		}
	};
	return { listening, error, toggle };
}
