import { chatFileLimit } from "@/services/chatAttachments";
import { beginMediaPlayback } from "@/services/media";
import { createSpeechRecognition } from "@/services/speechRecognition";
import PhoneMedia from "@/wechatComponents/PhoneMedia";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import RecordingOverlay from "./RecordingOverlay";

type Clip = { file: File; text: string };
type Capture = {
	pointer: number;
	y: number;
	recorder?: MediaRecorder;
	recognition?: ReturnType<typeof createSpeechRecognition>;
	timer?: number;
	start?: number;
	cancel?: boolean;
	stopped?: boolean;
	duration?: number;
};
function stop(c: Capture, discard: boolean) {
	if (c.stopped) return;
	c.stopped = true;
	if (c.start) c.duration = Math.min(60000, Math.round(performance.now() - c.start));
	clearInterval(c.timer);
	try {
		if (discard) c.recognition?.abort();
		else c.recognition?.stop();
	} catch {}
	if (c.recorder?.state === "recording") c.recorder.stop();
	c.recorder?.stream.getTracks().forEach((track) => track.stop());
}

export default function VoiceRecorder({
	send,
	visible,
	sending,
	limit = 2000,
}: {
	visible: boolean;
	send: (text: string, file: File) => Promise<boolean>;
	sending: boolean;
	limit?: number;
}) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "chatTools" });
	const [review, setReview] = useState(false);
	const [transcribe, setTranscribe] = useState(false);
	const [live, setLive] = useState<MediaStream>();
	const [seconds, setSeconds] = useState<number>();
	const [cancel, setCancel] = useState(false);
	const [error, setError] = useState("");
	const [clip, setClip] = useState<Clip>();
	const [url, setUrl] = useState("");
	const current = useRef<Capture>();
	const sendingRef = useRef(false);
	const abort = () => {
		const c = current.current;
		current.current = undefined;
		if (c) stop(c, true);
		setSeconds(undefined);
		setLive(undefined);
	};
	useEffect(() => {
		if (!visible) abort();
	}, [visible]);
	useEffect(() => {
		if (!visible) return;
		const hide = () => {
			if (document.hidden) abort();
		};
		const onEscape = (e: KeyboardEvent) => {
			if (e.key === "Escape") abort();
		};
		document.addEventListener("visibilitychange", hide);
		window.addEventListener("keydown", onEscape);
		return () => {
			document.removeEventListener("visibilitychange", hide);
			window.removeEventListener("keydown", onEscape);
			if (current.current) stop(current.current, true);
			current.current = undefined;
		};
	}, [visible]);
	useEffect(() => {
		if (!clip || !visible) {
			setUrl("");
			return;
		}
		const src = URL.createObjectURL(clip.file);
		setUrl(src);
		return () => URL.revokeObjectURL(src);
	}, [clip?.file, visible]);
	const publish = async (value: Clip) => {
		if (sendingRef.current) return;
		sendingRef.current = true;
		try {
			if (await send(value.text, value.file)) {
				setClip(undefined);
				setError("");
			} else setClip(value);
		} finally {
			sendingRef.current = false;
		}
	};
	const finish = (c: Capture) => {
		if (current.current !== c || c.stopped) return;
		if (c.cancel) return abort();
		if (!c.start || performance.now() - c.start < 450) {
			abort();
			setError(t("short"));
			return;
		}
		stop(c, false);
	};
	const start = async (pointer: number, y: number) => {
		if (current.current || sending || sendingRef.current) return;
		setError("");
		if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
			setError(t("unsupported"));
			return;
		}
		const c: Capture = { pointer, y };
		current.current = c;
		setSeconds(0);
		setCancel(false);
		let stream: MediaStream | undefined;
		try {
			beginMediaPlayback(() => {})();
			stream = await navigator.mediaDevices.getUserMedia({ audio: true });
			if (current.current !== c) {
				stream.getTracks().forEach((track) => track.stop());
				return;
			}
			const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find(
				(type) => MediaRecorder.isTypeSupported(type),
			);
			const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
			c.recorder = recorder;
			const parts: Blob[] = [];
			let text = "";
			let transcriptEnd: Promise<void> | undefined;
			if (transcribe) {
				try {
					const recognition = createSpeechRecognition(i18n.resolvedLanguage ?? "zh-CN");
					if (recognition) {
						c.recognition = recognition;
						recognition.interimResults = true;
						recognition.continuous = true;
						recognition.onresult = (e) => {
							text = Array.from(e.results, (r) => r[0]?.transcript ?? "")
								.join("")
								.trim();
						};
						transcriptEnd = new Promise<void>((resolve) => {
							recognition.onend = () => resolve();
							recognition.onerror = () => resolve();
						});
						recognition.start();
					}
				} catch {}
			}
			recorder.ondataavailable = (e) => {
				if (e.data.size) parts.push(e.data);
			};
			recorder.onerror = () => {
				if (current.current === c) {
					abort();
					setError(t("micError"));
				}
			};
			recorder.onstop = async () => {
				if (current.current !== c) return;
				if (!c.stopped) {
					abort();
					setError(t("micError"));
					return;
				}
				if (transcriptEnd) {
					await Promise.race([transcriptEnd, new Promise((resolve) => setTimeout(resolve, 1200))]);
					if (current.current !== c) return;
				}
				current.current = undefined;
				setSeconds(undefined);
				setLive(undefined);
				const type = parts[0]?.type || recorder.mimeType;
				const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
				const file = new File(parts, `voice-${Date.now()}-${c.duration ?? 0}.${ext}`, { type });
				if (!file.size || file.size > chatFileLimit) {
					setError(t("micError"));
					return;
				}
				if (transcribe && !text) setError(t("noTranscript"));
				const value = { file, text: text.slice(0, limit) };
				if (review || transcribe) setClip(value);
				else void publish(value);
			};
			recorder.start();
			setLive(stream);
			c.start = performance.now();
			c.timer = window.setInterval(() => {
				const elapsed = Math.floor((performance.now() - c.start!) / 1000);
				setSeconds(elapsed);
				if (elapsed >= 60) finish(c);
			}, 200);
		} catch {
			stream?.getTracks().forEach((track) => track.stop());
			if (current.current === c) {
				abort();
				setError(t("micError"));
			}
		}
	};
	return (
		<div className="wx-recorder space-y-1 text-sm">
			{visible && seconds !== undefined && (
				<RecordingOverlay
					stream={live}
					cancel={cancel}
					review={review || transcribe}
					seconds={seconds}
				/>
			)}
			{error && (
				<p role="alert" className="text-red-700 text-xs">
					{error}
				</p>
			)}
			{clip ? (
				<>
					{visible && url && <PhoneMedia key={url} source={url} video={false} />}
					{transcribe && (
						<textarea
							className="w-full p-1"
							aria-label={t("transcript")}
							maxLength={limit}
							value={clip.text}
							onChange={(e) => setClip({ ...clip, text: e.target.value })}
						/>
					)}
					<div className="wx-review-actions flex justify-between">
						<button
							type="button"
							disabled={sending}
							onClick={() => {
								setClip(undefined);
								setError("");
							}}
						>
							{t("discard")}
						</button>
						<button
							type="button"
							disabled={sending}
							className="rounded bg-wechatBrand px-3 py-2 text-white"
							onClick={() => void publish(clip)}
						>
							{t("sendVoice")}
						</button>
					</div>
				</>
			) : (
				<>
					<div className="wx-record-opts flex flex-wrap justify-between text-neutral-600 text-xs">
						{!transcribe && (
							<label>
								<input
									type="checkbox"
									disabled={seconds !== undefined}
									checked={review}
									onChange={(e) => setReview(e.target.checked)}
								/>{" "}
								{t("review")}
							</label>
						)}
						<label>
							<input
								type="checkbox"
								disabled={seconds !== undefined}
								checked={transcribe}
								onChange={(e) => setTranscribe(e.target.checked)}
							/>{" "}
							{t("transcribe")}
						</label>
					</div>
					{transcribe && <p className="text-neutral-500 text-xs">{t("speechPrivacy")}</p>}
					<button
						type="button"
						disabled={sending}
						className={`min-h-11 w-full touch-none select-none rounded-md font-medium [-webkit-touch-callout:none] ${seconds === undefined ? "bg-white" : cancel ? "bg-red-500 text-white" : "bg-wechatBrand text-white"}`}
						onContextMenu={(e) => e.preventDefault()}
						onPointerDown={(e) => {
							if (e.isPrimary && e.button === 0) {
								e.currentTarget.setPointerCapture(e.pointerId);
								void start(e.pointerId, e.clientY);
							}
						}}
						onPointerMove={(e) => {
							const c = current.current;
							if (c?.pointer === e.pointerId) {
								c.cancel = c.y - e.clientY >= 48;
								setCancel(c.cancel);
							}
						}}
						onPointerUp={(e) => {
							const c = current.current;
							if (c?.pointer === e.pointerId) {
								c.cancel = c.y - e.clientY >= 48;
								finish(c);
							}
						}}
						onPointerCancel={(e) => {
							if (current.current?.pointer === e.pointerId) abort();
						}}
						onLostPointerCapture={(e) => {
							const c = current.current;
							if (c?.pointer === e.pointerId && !c.stopped) abort();
						}}
						onKeyDown={(e) => {
							if (e.key === " " || e.key === "Enter") {
								e.preventDefault();
								if (!e.repeat) void start(-1, 0);
							}
						}}
						onKeyUp={(e) => {
							const c = current.current;
							if (c?.pointer === -1 && (e.key === " " || e.key === "Enter")) finish(c);
						}}
						onBlur={() => {
							if (current.current?.pointer === -1) abort();
						}}
					>
						{seconds === undefined
							? t("hold")
							: `${seconds}s · ${t(cancel ? "releaseCancel" : "slide")}`}
					</button>
				</>
			)}
		</div>
	);
}
