import { dictationTextLimit } from "@/services/chatAttachments";
import { createSpeechRecognition } from "@/services/speechRecognition";
import { useCallback, useEffect, useRef, useState } from "react";

export type DictationAction = "send" | "edit" | "cancel";

export type DictationPreview = {
	text: string;
	phase: "dictationListening" | "dictationFinishing" | "dictationReady";
};

type DictationError =
	| "dictationUnavailable"
	| "dictationPermission"
	| "dictationMicrophone"
	| "dictationNetwork"
	| "dictationFailed"
	| "dictationEmpty";

const recognitionErrors: Partial<Record<string, DictationError>> = {
	"not-allowed": "dictationPermission",
	"service-not-allowed": "dictationPermission",
	"audio-capture": "dictationMicrophone",
	network: "dictationNetwork",
	"no-speech": "dictationEmpty",
};
type Session = {
	recognition: NonNullable<ReturnType<typeof createSpeechRecognition>>;
	text: string;
	ended: boolean;
	action?: Exclude<DictationAction, "cancel">;
	timer: number;
};

export default function useDictation(
	locale: string,
	onText: (text: string, action: Exclude<DictationAction, "cancel">) => void,
	limit = dictationTextLimit,
) {
	const active = useRef<Session>();
	const [preview, setPreview] = useState<DictationPreview>();
	const [error, setError] = useState<DictationError>();

	const dispose = useCallback((session: Session) => {
		const { recognition, timer } = session;
		window.clearTimeout(timer);
		active.current = undefined;
		recognition.onresult = null;
		recognition.onerror = null;
		recognition.onend = null;
		if (!session.ended) recognition.abort();
	}, []);

	const cancel = useCallback(() => {
		if (active.current) dispose(active.current);
		setPreview(undefined);
	}, [dispose]);

	useEffect(() => {
		const onVisibilityChange = () => {
			if (document.hidden) cancel();
		};
		document.addEventListener("visibilitychange", onVisibilityChange);
		return () => {
			document.removeEventListener("visibilitychange", onVisibilityChange);
			if (active.current) dispose(active.current);
		};
	}, [cancel, dispose]);

	const complete = (session: Session) => {
		if (active.current !== session) return;
		const { action, text } = session;
		dispose(session);
		setPreview(undefined);
		if (text && action) onText(text, action);
		else setError("dictationEmpty");
	};

	const start = () => {
		if (active.current) return false;
		setError(undefined);
		const recognition = createSpeechRecognition(locale);
		if (!recognition) {
			setError("dictationUnavailable");
			return false;
		}
		recognition.continuous = true;
		recognition.interimResults = true;
		const session: Session = { recognition, text: "", ended: false, timer: 0 };
		active.current = session;
		const fail = (message: DictationError) => {
			if (active.current !== session) return;
			dispose(session);
			setPreview(undefined);
			setError(message);
		};
		recognition.onresult = ({ results }) => {
			if (active.current !== session) return;
			const text = Array.from(results, (entry) => entry[0]?.transcript ?? "")
				.join("")
				.trim()
				.slice(0, limit);
			session.text = text;
			setPreview({
				text,
				phase: session.action ? "dictationFinishing" : "dictationListening",
			});
			if (text.length === limit && !session.action) recognition.stop();
		};
		recognition.onend = () => {
			if (active.current !== session) return;
			session.ended = true;
			window.clearTimeout(session.timer);
			if (session.action || !session.text) complete(session);
			else setPreview({ text: session.text, phase: "dictationReady" });
		};
		recognition.onerror = ({ error: reason }) => {
			fail(recognitionErrors[reason] ?? "dictationFailed");
		};
		try {
			setPreview({ text: "", phase: "dictationListening" });
			recognition.start();
			session.timer = window.setTimeout(() => {
				if (!session.ended) recognition.stop();
			}, 60_000);
			return true;
		} catch {
			fail("dictationFailed");
			return false;
		}
	};

	const finish = (action: DictationAction) => {
		const session = active.current;
		if (!session) return;
		if (action === "cancel") {
			cancel();
			return;
		}
		if (session.action) return;
		session.action = action;
		if (session.ended) {
			complete(session);
			return;
		}
		setPreview({ text: session.text, phase: "dictationFinishing" });
		window.clearTimeout(session.timer);
		session.timer = window.setTimeout(() => complete(session), 5000);
		session.recognition.stop();
	};

	return { start, finish, preview, error, clearError: () => setError(undefined), cancel };
}
