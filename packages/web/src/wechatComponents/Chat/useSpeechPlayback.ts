import { beginMediaPlayback } from "@/services/media";
import { speechError } from "@/services/speechSynthesis";
import { useEffect, useRef, useState } from "react";

export function useSpeechPlayback(identity: string) {
	const current = useRef<AbortController>();
	const [state, setState] = useState<"idle" | "loading" | "playing">("idle");
	const [error, setError] = useState("");
	useEffect(() => {
		setError("");
		return () => current.current?.abort();
	}, [identity]);
	const play = async (
		load: (context: AudioContext, signal: AbortSignal) => Promise<AudioBuffer>,
		started?: () => void,
	) => {
		if (current.current) {
			current.current.abort();
			return;
		}
		const controller = new AbortController();
		const { signal } = controller;
		current.current = controller;
		setError("");
		setState("loading");
		const release = beginMediaPlayback(() => controller.abort());
		let context: AudioContext | undefined;
		const finish = () => {
			release();
			if (context && context.state !== "closed") void context.close().catch(() => {});
			if (current.current === controller) {
				current.current = undefined;
				setState("idle");
			}
		};
		signal.addEventListener("abort", finish, { once: true });
		try {
			context = new AudioContext();
			await context.resume();
			signal.throwIfAborted();
			const buffer = await load(context, signal);
			signal.throwIfAborted();
			const source = context.createBufferSource();
			source.buffer = buffer;
			source.connect(context.destination);
			source.onended = () => controller.abort();
			source.start();
			setState("playing");
			started?.();
		} catch (err) {
			if (!signal.aborted)
				setError(
					err instanceof Error && err.name === "Error"
						? err.message
						: speechError("playFailed").message,
				);
			controller.abort();
		}
	};
	return { state, error, play };
}
