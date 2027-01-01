import VoiceIcon from "@/assets/voice.svg?react";
import { useAppNavigate } from "@/router/navigation";
import { useId } from "react";
import { useLocation } from "react-router-dom";
import VideoPreview from "./Chat/VideoPreview";
import "./media.css";
import { beginMediaPlayback } from "@/services/media";
import {
	FullscreenOutlined,
	MutedOutlined,
	PauseOutlined,
	PlayCircleOutlined,
	SoundOutlined,
} from "@ant-design/icons";
import { type SyntheticEvent, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

function clockLabel(seconds: number) {
	const total = Math.floor(seconds);
	return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

const buttonClass =
	"grid size-9 shrink-0 place-items-center rounded-md text-neutral-700 hover:bg-black/5 active:bg-black/10";

export default function PhoneMedia({
	source,
	video,
	recording,
	name,
	recordedSeconds,
	theater = false,
	enlarged = false,
}: {
	source: string;
	video: boolean;
	recording?: boolean;
	name?: string;
	recordedSeconds?: number;
	theater?: boolean;
	enlarged?: boolean;
}) {
	const { t: ui } = useTranslation(undefined, { keyPrefix: "chatUI" });
	const location = useLocation();
	const navigate = useAppNavigate();
	const identity = useId();
	const preview = location.state?.previewVideo === identity;
	const [speed, rate] = useState(1);
	const speedButton = (
		<button
			className="wx-playback-rate"
			type="button"
			aria-label={ui("rate")}
			onClick={() => {
				const next = speed === 1 ? 1.5 : speed === 1.5 ? 2 : speed === 2 ? 0.75 : 1;
				if (media.current) {
					media.current.playbackRate = next;
					rate(next);
				}
			}}
		>
			{speed}×
		</button>
	);
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.my.favoritePage.player" });
	const player = useRef<HTMLDivElement>(null);
	const media = useRef<HTMLMediaElement | null>(null);
	const attachMedia = useCallback((element: HTMLMediaElement | null) => {
		media.current = element;
	}, []);
	const [playing, setPlaying] = useState(false);
	const [muted, setMuted] = useState(false);
	const [currentTime, setCurrentTime] = useState(0);
	const [duration, setDuration] = useState(recordedSeconds ?? 0);
	const [error, setError] = useState<"unavailable" | "fullscreenUnavailable">();

	const release = useRef<() => void>();
	useEffect(() => {
		const element = media.current;
		return () => {
			release.current?.();
			element?.pause();
		};
	}, [source]);
	const stopped = () => {
		release.current?.();
		setPlaying(false);
	};
	const updateDuration = (event: SyntheticEvent<HTMLMediaElement>) => {
		const value = event.currentTarget.duration;
		setDuration(Number.isFinite(value) && value > 0 ? value : recordedSeconds ?? 0);
	};
	const togglePlayback = () => {
		const element = media.current;
		if (!element) return;
		setError(undefined);
		if (!element.paused) {
			element.pause();
			return;
		}
		void element.play().catch((reason: unknown) => {
			if (!(reason instanceof DOMException && reason.name === "AbortError"))
				setError("unavailable");
		});
	};
	const fullscreen = async () => {
		type Video = HTMLVideoElement & { webkitEnterFullscreen?: () => void };
		try {
			if (document.fullscreenElement === player.current) await document.exitFullscreen();
			else if (document.fullscreenEnabled && player.current?.requestFullscreen)
				await player.current.requestFullscreen();
			else {
				const element = media.current as Video | null;
				if (!element?.webkitEnterFullscreen) throw new Error();
				element.webkitEnterFullscreen();
			}
		} catch {
			setError("fullscreenUnavailable");
		}
	};
	const events = {
		src: source,
		preload: "metadata",
		onDurationChange: updateDuration,
		onTimeUpdate: (event: SyntheticEvent<HTMLMediaElement>) =>
			setCurrentTime(event.currentTarget.currentTime),
		onPlay: (event: SyntheticEvent<HTMLMediaElement>) => {
			const element = event.currentTarget;
			release.current = beginMediaPlayback(() => element.pause());
			setPlaying(true);
		},
		onPause: stopped,
		onEnded: (event: SyntheticEvent<HTMLMediaElement>) => {
			stopped();
			if (!recording || document.hidden) return;
			const element = event.currentTarget;
			const timeline = element.closest("[data-chat-timeline]");
			if (!timeline) return;
			const queue = Array.from(
				timeline.querySelectorAll<HTMLAudioElement>("audio[data-recording]"),
			);
			queue.sort(
				(a, b) =>
					(a.parentElement?.getBoundingClientRect().top ?? 0) -
					(b.parentElement?.getBoundingClientRect().top ?? 0),
			);
			const next = queue[queue.indexOf(element as HTMLAudioElement) + 1];
			if (next) void next.play().catch(() => {});
		},
		onVolumeChange: (event: SyntheticEvent<HTMLMediaElement>) =>
			setMuted(event.currentTarget.muted),
		onError: () => {
			stopped();
			setError("unavailable");
		},
	};
	if (video && theater)
		return (
			<>
				<button
					type="button"
					className="wx-video-thumb"
					aria-label={t("play")}
					onClick={(e) => {
						if (!e.currentTarget.contains(e.target as Node)) return;
						navigate(
							{ pathname: location.pathname, search: location.search, hash: location.hash },
							{ state: { ...location.state, previewVideo: identity }, preventScrollReset: true },
						);
					}}
				>
					<video
						src={source}
						preload="metadata"
						playsInline
						muted
						onLoadedMetadata={(e) => {
							updateDuration(e);
							if (e.currentTarget.duration > 0.12) e.currentTarget.currentTime = 0.1;
						}}
						onError={() => setError("unavailable")}
					>
						<track kind="captions" />
					</video>
					{error ? (
						<span role="status">{t(error)}</span>
					) : (
						<PlayCircleOutlined aria-hidden="true" />
					)}
					<time>{clockLabel(duration)}</time>
				</button>
				{preview && (
					<VideoPreview name={name} source={source} close={() => navigate(-1)}>
						<PhoneMedia source={source} video enlarged />
					</VideoPreview>
				)}
			</>
		);
	const seek = (
		<input
			type="range"
			aria-label={t("seek")}
			className="phone-media-progress"
			min={0}
			max={duration || 1}
			step={0.1}
			value={Math.min(currentTime, duration)}
			disabled={!duration}
			onChange={(event) => {
				const el = media.current;
				if (!el) return;
				el.currentTime = Number(event.target.value);
				setCurrentTime(el.currentTime);
			}}
		/>
	);
	if (recording)
		return (
			<div className="wx-voice-note" data-playing={playing}>
				<audio data-recording ref={attachMedia} {...events} hidden>
					<track kind="captions" />
				</audio>
				<button
					type="button"
					className="wx-note-main"
					style={{ width: Math.min(186, 76 + Math.sqrt(duration) * 14) }}
					aria-label={t(playing ? "pause" : "play")}
					aria-pressed={playing}
					onClick={togglePlayback}
				>
					<VoiceIcon aria-hidden="true" className="size-6" />
					<span>{duration ? `${Math.ceil(duration)}″` : t(playing ? "pause" : "play")}</span>
				</button>
				{(playing || currentTime > 0) && !media.current?.ended && (
					<div className="wx-note-progress">
						{seek}
						{speedButton}
					</div>
				)}
				{error && <p role="status">{t(error)}</p>}
			</div>
		);
	return (
		<div
			ref={player}
			className="phone-media fullscreen:flex min-w-0 fullscreen:flex-col overflow-hidden rounded-lg bg-[#f2f3f2] fullscreen:bg-black"
		>
			{video ? (
				<video
					ref={attachMedia}
					{...events}
					playsInline
					onClick={togglePlayback}
					className="max-h-72 w-full bg-black object-contain"
				>
					<track kind="captions" />
				</video>
			) : (
				<audio ref={attachMedia} {...events} hidden>
					<track kind="captions" />
				</audio>
			)}
			<div className="wx-player-controls flex shrink-0 items-center gap-1 bg-[#f2f3f2] p-1.5">
				<button
					type="button"
					className={buttonClass}
					onClick={togglePlayback}
					aria-label={t(playing ? "pause" : "play")}
				>
					{playing ? (
						<PauseOutlined aria-hidden="true" />
					) : (
						<PlayCircleOutlined aria-hidden="true" />
					)}
				</button>
				<div className="min-w-0 flex-1">
					{seek}
					<p className="text-neutral-600 text-xs tabular-nums">
						{clockLabel(currentTime)} / {clockLabel(duration)}
					</p>
				</div>
				<button
					type="button"
					className={buttonClass}
					aria-label={t(muted ? "unmute" : "mute")}
					onClick={() => {
						if (media.current) media.current.muted = !media.current.muted;
					}}
				>
					{muted ? <MutedOutlined aria-hidden="true" /> : <SoundOutlined aria-hidden="true" />}
				</button>
				{enlarged && speedButton}
				{video && (
					<button
						type="button"
						className={buttonClass}
						aria-label={t("fullscreen")}
						onClick={() => void fullscreen()}
					>
						<FullscreenOutlined aria-hidden="true" />
					</button>
				)}
			</div>
			{error && (
				<p role="status" className="px-3 pb-2 text-red-700 text-xs">
					{t(error)}
				</p>
			)}
		</div>
	);
}
