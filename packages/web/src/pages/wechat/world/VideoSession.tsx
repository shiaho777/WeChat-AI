import { type Call, type VideoLook, clipEnabled } from "@/services/virtualCalls";
import {
	AudioMutedOutlined,
	AudioOutlined,
	CameraOutlined,
	DownOutlined,
	EyeOutlined,
	MessageOutlined,
	PhoneFilled,
	RetweetOutlined,
	SoundOutlined,
	VideoCameraOutlined,
} from "@ant-design/icons";
import { type ReactNode, Suspense, lazy, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CallCamera } from "./useCallCamera";
import { useCallFloat } from "./useCallFloat";
import type { useCallVoice } from "./useCallVoice";
import type { useSystemVideo } from "./useSystemVideo";

const CharacterStage = lazy(() => import("./CharacterStage"));

type Voice = ReturnType<typeof useCallVoice>;
function Tool({
	icon,
	label,
	onClick,
	selected,
	disabled,
	hang,
}: {
	icon: ReactNode;
	label: string;
	onClick: () => void;
	selected?: boolean;
	disabled?: boolean;
	hang?: boolean;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			disabled={disabled}
			aria-pressed={selected}
			aria-label={label}
			className="wx-video-key flex min-w-0 flex-1 flex-col items-center gap-1.5 text-[11px] disabled:opacity-50"
		>
			<span
				className={`grid size-[50px] place-items-center rounded-full text-[22px] transition active:scale-95 ${hang ? "bg-[#fa5151]" : selected ? "bg-white text-[#1a2225]" : "bg-white/20"}`}
			>
				{icon}
			</span>
			{label}
		</button>
	);
}
export default function VideoSession({
	compact,
	pip,
	backgroundControl,
	call,
	look,
	name,
	elapsed,
	camera,
	voice,
	hang,
	toVoice,
}: {
	compact: boolean;
	backgroundControl: ReactNode;
	pip: ReturnType<typeof useSystemVideo>;
	call: Call;
	look?: VideoLook;
	name?: string;
	elapsed: string;
	camera: CallCamera;
	voice: Voice;
	hang: () => void;
	toVoice: () => void;
}) {
	const { t } = useTranslation(undefined, { keyPrefix: "world" });
	const { t: ui } = useTranslation(undefined, { keyPrefix: "cardUI" });
	const [hidden, hide] = useState(false);
	const [ratio, setRatio] = useState(0.75);
	const [swap, setSwap] = useState(false);
	const [typing, type] = useState(false);
	const [history, expand] = useState(false);
	const output = useRef<HTMLDivElement>(null);
	const focused = useRef<HTMLInputElement>(null);
	const { caption, input, busy, viewing, speaking, listening, handsFree, muted, error, retry } =
		voice;
	const on = camera.state === "ready";
	const opening = camera.state === "starting";
	const local = !compact && swap && on;
	const last = call.lines.at(-1);
	const status = viewing
		? "watching"
		: busy
			? "thinking"
			: speaking
				? "playing"
				: listening
					? "listening"
					: handsFree
						? "turn"
						: "micOff";
	const previewClass = "wx-video-pip";
	const clean = hidden && !error && !camera.problem && !input && !typing && !history;
	const float = useCallFloat(on && !compact, true, local);
	useEffect(() => {
		if (error || camera.problem) hide(false);
	}, [error, camera.problem]);
	useEffect(() => {
		if (!on) setSwap(false);
	}, [on]);
	useEffect(() => {
		if (typing) focused.current?.focus();
	}, [typing]);
	useEffect(() => {
		if (output.current) output.current.scrollTop = output.current.scrollHeight;
	}, [history, caption, call.lines.length, compact]);
	const information = t(camera.supported ? "cameraHint" : "localHint", {
		name: camera.destination || t("serverModel"),
	});
	return (
		<div
			data-clean={clean}
			aria-hidden={compact}
			className="wx-video absolute inset-0 isolate flex flex-col overflow-hidden bg-[#141618] text-white"
		>
			<div
				ref={local ? float.ref : undefined}
				className={local ? `${previewClass} aspect-[3/4]` : "-z-20 absolute inset-0"}
			>
				<div className="absolute inset-0" ref={pip.stage}>
					<Suspense fallback={<div className="size-full bg-[#373548]" />}>
						<CharacterStage peer={call.peer} look={look} speaking={speaking} />
					</Suspense>
				</div>
				{local && (
					<button
						type="button"
						className="absolute inset-0"
						{...float.bind}
						aria-label={t("swap")}
						onClick={() => setSwap(false)}
					/>
				)}
			</div>
			<div
				ref={on && !local && !compact ? float.ref : undefined}
				style={on && !local ? { aspectRatio: ratio } : undefined}
				className={
					!on
						? "pointer-events-none absolute size-px opacity-0"
						: local
							? "-z-20 absolute inset-0 bg-black"
							: compact
								? "wx-mini-preview"
								: previewClass
				}
			>
				<video
					ref={camera.video}
					onResize={(e) => {
						const el = e.currentTarget;
						if (el.videoHeight) setRatio(el.videoWidth / el.videoHeight);
					}}
					playsInline
					autoPlay
					muted
					disablePictureInPicture
					className={`size-full object-contain ${camera.back ? "" : "-scale-x-100"}`}
				/>
				{on && !local && !compact && (
					<button
						type="button"
						className="absolute inset-0"
						{...float.bind}
						aria-label={t("swap")}
						onClick={() => setSwap(true)}
					/>
				)}
			</div>
			{!compact && (
				<>
					<button
						type="button"
						className="wx-stage-hit"
						disabled={!!error || !!camera.problem || !!input}
						aria-label={ui(clean ? "show" : "hide")}
						onClick={() => {
							if (typing || history) {
								type(false);
								expand(false);
								return;
							}
							hide(!clean);
						}}
					/>
					<header className="pointer-events-none shrink-0 bg-gradient-to-b from-black/75 to-transparent px-5 pt-[max(22px,env(safe-area-inset-top))] pb-8">
						<div className="flex items-center gap-2">
							<VideoCameraOutlined />
							<h2 className="max-w-[50%] truncate font-medium text-lg">{name}</h2>
							<span className="text-sm tabular-nums">{elapsed}</span>
							<span className="ml-auto text-white/85 text-xs">
								{t(clipEnabled(look) ? "clip" : "portrait")}
							</span>
						</div>
						<p className="mt-1 flex items-center gap-1.5 text-[13px]">
							<span
								className={`size-2 rounded-full ${on && camera.shared ? "bg-[#57f0ad]" : "bg-white/50"}`}
							/>
							{t(
								opening ? "opening" : on ? (camera.shared ? "visible" : "localOnly") : "cameraOff",
							)}
						</p>
						<div className="wx-system-tools">
							{backgroundControl}
							{pip.supported && (
								<button
									type="button"
									className="wx-pip-button"
									aria-pressed={pip.open}
									disabled={pip.pending}
									onClick={pip.toggle}
								>
									<svg width="18" height="16" viewBox="0 0 22 18" fill="none" aria-hidden="true">
										<rect
											x="1"
											y="1"
											width="20"
											height="16"
											rx="3"
											stroke="currentColor"
											strokeWidth="1.6"
										/>
										<rect x="10" y="8" width="9" height="7" rx="1.4" fill="currentColor" />
									</svg>
									{t(pip.open ? "exitPip" : "pip")}
								</button>
							)}
						</div>
					</header>
					<div className="min-h-0 flex-1" />
					<div
						className={`wx-video-panel flex max-h-[82%] shrink-0 flex-col gap-3 overflow-y-auto px-4 pb-[max(24px,env(safe-area-inset-bottom))] ${history ? "bg-black/80 pt-4" : "bg-gradient-to-t from-[#101517] via-black/75 to-transparent pt-14"}`}
					>
						<div className="flex shrink-0 items-center gap-2 text-[13px] text-white/90">
							<span className="mr-auto flex items-center gap-1.5 drop-shadow-md" role="status">
								{(listening || speaking) && (
									<span className="flex items-center gap-0.5" aria-hidden="true">
										{[6, 13, 9, 15, 6].map((h, i) => (
											<i
												key={i}
												className="w-[3px] rounded-full bg-emerald-200 motion-safe:animate-pulse"
												style={{ height: h, animationDelay: `${80 * i}ms` }}
											/>
										))}
									</span>
								)}
								{t(status)}
							</span>
							<button type="button" onClick={toVoice} className="wx-to-voice">
								{ui("toVoice")}
							</button>
							{on && (
								<button
									type="button"
									aria-label={t("flip")}
									onClick={() => void camera.start(!camera.back)}
									className="grid size-9 place-items-center rounded-full bg-black/40 text-lg"
								>
									<RetweetOutlined />
								</button>
							)}
							<button
								type="button"
								aria-label={t("transcript")}
								aria-expanded={history}
								onClick={() => expand(!history)}
								className="min-h-9 rounded-full bg-black/40 px-3"
							>
								{history ? t("collapse") : t("transcript")}
							</button>
						</div>
						<div
							ref={output}
							className={`shrink-0 space-y-2 overflow-y-auto break-words leading-relaxed ${history ? "max-h-[30vh]" : "max-h-24 text-[17px]"}`}
							aria-live="polite"
						>
							{call.lines.slice(history ? 0 : -1).map((line, i) => (
								<p
									key={i}
									className={line.role === "user" ? "pl-6 text-right text-emerald-200" : "pr-2"}
								>
									{line.content}
								</p>
							))}
							{caption && <p className="pl-5 text-right text-emerald-200">{caption}</p>}
						</div>
						{pip.failed && (
							<p role="alert" className="text-sm">
								{t("pipFailed")}
							</p>
						)}
						{(camera.problem || error) && (
							<p role="alert" className="text-amber-100 text-sm">
								{camera.problem && t(camera.problem)} {error && t(error)}
								{retry !== undefined && retry === input && (
									<button
										className="ml-2 min-h-9 underline"
										type="button"
										onClick={() => void voice.send(input)}
									>
										{t("retry")}
									</button>
								)}
								{error === "audioError" && last?.role === "assistant" && (
									<button className="ml-2 min-h-9 underline" type="button" onClick={voice.replay}>
										{t("replay")}
									</button>
								)}
							</p>
						)}
						{history && camera.shared && (
							<p className="shrink-0 text-white/85 text-xs leading-relaxed">
								{t("frames", { total: camera.sent })} · {t("cameraHelp")}
							</p>
						)}
						{!opening && !on && (
							<p className="shrink-0 text-white/85 text-xs leading-relaxed">{information}</p>
						)}
						{typing || !!input ? (
							<form
								className="flex shrink-0 items-center gap-3 rounded-xl bg-white/15 px-3"
								onSubmit={(e) => {
									e.preventDefault();
									if (input.trim()) void voice.send(input.trim());
								}}
							>
								<input
									ref={focused}
									maxLength={600}
									disabled={busy}
									value={input}
									placeholder={t("say")}
									aria-label={t("say")}
									onFocus={voice.pause}
									onChange={(e) => voice.setInput(e.target.value)}
									className="min-h-11 min-w-0 flex-1 bg-transparent text-base text-white outline-none placeholder:text-white/65"
								/>
								<button
									disabled={busy || !input.trim()}
									type="submit"
									className="min-h-11 text-emerald-200 disabled:opacity-40"
								>
									{t("send")}
								</button>
								{!input && (
									<button
										type="button"
										aria-label={t("collapse")}
										onClick={() => type(false)}
										className="min-h-11"
									>
										<DownOutlined />
									</button>
								)}
							</form>
						) : (
							<div className="wx-camera-actions flex min-h-10 shrink-0 items-center justify-center gap-2 text-[13px]">
								{camera.shared && (
									<>
										<button
											type="button"
											aria-pressed={camera.auto}
											onClick={camera.toggleAuto}
											className="min-h-10 rounded-full bg-white/10 px-3 aria-pressed:text-emerald-200"
										>
											{t(camera.auto ? "autoOn" : "autoOff")}
										</button>
										<button
											type="button"
											disabled={busy || speaking || !!caption}
											onClick={() => void voice.send("", "look")}
											className="flex min-h-10 items-center gap-1 rounded-full bg-white/10 px-3 disabled:opacity-45"
										>
											<EyeOutlined aria-hidden />
											{t("look")}
										</button>
									</>
								)}
								<button
									type="button"
									className="flex min-h-10 items-center gap-1 rounded-full bg-white/10 px-3"
									onClick={() => {
										voice.pause();
										type(true);
									}}
								>
									<MessageOutlined aria-hidden />
									{t("type")}
								</button>
							</div>
						)}
						<div className="wx-video-bar flex shrink-0 items-start gap-1">
							<Tool
								label={t(speaking && handsFree ? "interrupt" : handsFree ? "stop" : "talk")}
								selected={handsFree}
								disabled={!handsFree && (busy || !!input)}
								icon={handsFree ? <AudioOutlined /> : <AudioMutedOutlined />}
								onClick={() => {
									type(false);
									voice.talk();
								}}
							/>
							<Tool
								label={t(on || opening ? "closeCamera" : "openCamera")}
								selected={on}
								icon={on ? <VideoCameraOutlined /> : <CameraOutlined />}
								onClick={() => (on || opening ? camera.stop() : void camera.start())}
							/>
							<Tool
								label={t(muted ? "unmute" : "mute")}
								selected={!muted}
								icon={<SoundOutlined />}
								onClick={() => voice.mute(!muted)}
							/>
							<Tool
								label={t("hangup")}
								icon={<PhoneFilled className="rotate-[135deg]" />}
								onClick={hang}
								hang
							/>
						</div>
					</div>
				</>
			)}
		</div>
	);
}
