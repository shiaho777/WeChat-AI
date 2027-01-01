import { callTimer, native, nativePlatform, systemEvents } from "@/services/nativeVoice";
import "./call.css";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import { ringPhone } from "@/services/callAudio";
import {
	type Call,
	type VideoLook,
	callPortrait,
	changeCall,
	checkIncoming,
	currentCall,
	isVideoSession,
	readCalls,
} from "@/services/virtualCalls";
import { accountKey } from "@/stateV2/identity";
import { profileAtom } from "@/stateV2/profile";
import { worldKey } from "@/stateV2/world";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { FullscreenExitOutlined } from "@ant-design/icons";
import {
	AudioMutedOutlined,
	AudioOutlined,
	PhoneFilled,
	RedoOutlined,
	SoundOutlined,
	VideoCameraOutlined,
} from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import VideoSession from "./VideoSession";
import { useCallCamera } from "./useCallCamera";
import { useCallFloat } from "./useCallFloat";
import { useCallVoice } from "./useCallVoice";
import { useSystemCall } from "./useSystemCall";
import { useSystemVideo } from "./useSystemVideo";

import { duration } from "./callSummary";
export default function PhoneCall() {
	const calls = useLiveQueryResult(readCalls)?.value;
	const call = calls && currentCall(calls);
	const monitor = calls?.records.some(
		(c) => c.state === "scheduled" || c.state === "ringing" || c.state === "active",
	);
	useEffect(() => {
		if (!monitor) return;
		const check = () => void checkIncoming().catch(() => {});
		check();
		const timer = setInterval(check, 3000);
		window.addEventListener("world-change", check);
		window.addEventListener("life-change", check);
		document.addEventListener("visibilitychange", check);
		return () => {
			clearInterval(timer);
			window.removeEventListener("world-change", check);
			window.removeEventListener("life-change", check);
			document.removeEventListener("visibilitychange", check);
		};
	}, [monitor]);
	if (!call) return null;
	return (
		<Session key={call.id} call={call} look={calls?.looks?.find((l) => l.peer === call.peer)} />
	);
}

function Control({
	label,
	icon,
	style,
	click,
	disabled = false,
	pressed,
}: {
	label: string;
	icon: ReactNode;
	style: string;
	click: () => void;
	disabled?: boolean;
	pressed?: boolean;
}) {
	return (
		<button
			type="button"
			className="wx-voice-key flex min-w-0 flex-1 flex-col items-center gap-2 text-[13px] disabled:opacity-50"
			onClick={click}
			disabled={disabled}
			aria-label={label}
			aria-pressed={pressed}
		>
			<span
				className={`grid size-[62px] place-items-center rounded-full text-[27px] transition active:scale-95 ${style}`}
			>
				{icon}
			</span>
			{label}
		</button>
	);
}

function Session({ call, look }: { call: Call; look?: VideoLook }) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "world" });
	const profile = useAtomValue(profileAtom(call.peer));
	const name = profile?.remark || profile?.nickname;
	const active = call.state === "active";
	const artwork = callPortrait(profile, look);
	const [now, setNow] = useState(Date.now);
	const [quiet, setQuiet] = useState(false);
	const output = useRef<HTMLDivElement>(null);

	const video = isVideoSession(call);
	const [background, setBackground] = useState(true);
	const pip = useSystemVideo(active && video);
	const camera = useCallCamera(call.peer, pip, background);
	const backgroundControl = (
		<button
			type="button"
			className="wx-call-background"
			role="switch"
			aria-checked={background}
			onClick={() => setBackground((current) => !current)}
		>
			{t("backgroundCall")}
			<span aria-hidden="true" />
		</button>
	);
	const [mini, setMini] = useState(false);
	const float = useCallFloat(mini);
	const { t: ui } = useTranslation(undefined, { keyPrefix: "cardUI" });
	const elapsed = duration(Math.max(0, Math.floor((now - (call.since ?? now)) / 1000)));

	const requested = useRef(false);
	const voice = useCallVoice(call, i18n.resolvedLanguage ?? "zh-CN", camera, background);
	useEffect(() => {
		if (active && requested.current && video) {
			requested.current = false;
			void camera.start();
		}
	}, [active, video]);
	const { busy, listening, speaking, muted, handsFree, input, caption, error, retry } = voice;
	const status = busy
		? call.lines.length
			? "thinking"
			: "think"
		: speaking
			? "playing"
			: listening
				? "listening"
				: handsFree
					? "turn"
					: "micOff";
	const expires = call.expires ?? (call.ping ?? 0) + 30000;
	useEffect(() => {
		const interval = setInterval(() => setNow(Date.now()), 1000);
		const timer = active
			? window.setInterval(
					() => void changeCall(call.id, "ping").catch(() => voice.setError("failed")),
					8000,
				)
			: window.setTimeout(
					() => void changeCall(call.id, "miss").catch(() => {}),
					Math.max(0, expires - Date.now()),
				);
		return () => {
			clearInterval(interval);
			clearInterval(timer);
		};
	}, [active]);
	useEffect(() => {
		if (
			!active &&
			!quiet &&
			(!nativePlatform ||
				localStorage.getItem(worldKey(accountKey("nativeCallPlan.enabled"))) !== "yes")
		)
			return ringPhone();
	}, [active, quiet]);
	useEffect(() => {
		if (output.current) output.current.scrollTop = output.current.scrollHeight;
	}, [call.lines.length, caption, busy, mini]);

	const minimize = () => setMini(true);
	useEffect(() => {
		if (mini) return;
		const root = float.ref.current;
		if (!root) return;
		root.focus({ preventScroll: true });
		const keepFocus = (event: KeyboardEvent) => {
			if (event.key === "Escape" && active) {
				event.preventDefault();
				minimize();
				return;
			}
			if (event.key !== "Tab") return;
			const items = Array.from(
				root.querySelectorAll<HTMLElement>("button:not(:disabled),input:not(:disabled)"),
			).filter((el) => el.offsetHeight && getComputedStyle(el).visibility !== "hidden");
			if (!items.length) return;
			const i = items.findIndex((el) => document.activeElement === el);
			if (i < 0 || (event.shiftKey && i === 0) || (!event.shiftKey && i === items.length - 1)) {
				event.preventDefault();
				items[event.shiftKey ? items.length - 1 : 0].focus();
			}
		};
		root.addEventListener("keydown", keepFocus);
		return () => root.removeEventListener("keydown", keepFocus);
	}, [mini, active, video]);
	const switchMedia = async () => {
		pip.close();
		camera.stop();
		if (!(await changeCall(call.id, video ? "switchAudio" : "switchVideo").catch(() => false)))
			voice.setError("failed");
	};
	const action = async (kind: "hangup" | "accept" | "decline", audio = true, withVideo = false) => {
		if (kind === "accept") {
			requested.current = withVideo;
			voice.accept(audio);
		} else {
			pip.close();
			camera.stop();
			voice.stop();
		}
		try {
			const answer = kind !== "accept" || withVideo ? kind : audio ? "acceptAudio" : "acceptText";
			if (!(await changeCall(call.id, answer))) {
				voice.stop();
				voice.setError("failed");
			}
		} catch {
			voice.stop();
			voice.setError("failed");
		}
	};

	useEffect(() => {
		if (!nativePlatform) return;
		const off = systemEvents((event) => {
			if (event.id !== call.id) return;
			if (event.op === "answer" && !active) void action("accept", true, false);
			if (event.op === "miss" && !active) void changeCall(call.id, "miss");
			if (event.op === "hang") void action(active ? "hangup" : "decline");
			if (event.op === "mute" && active) {
				if (event.muted) voice.pause();
				else if (!handsFree && !busy && !input) voice.talk();
			}
		});
		return off;
	});
	useEffect(() => {
		if (nativePlatform)
			native("state", {
				id: call.id,
				active,
				incoming: call.incoming,
				expires,
				background,
				fault: error ? t(error) : "",
				phase: t(status),
				mic: handsFree,
				video,
			});
	}, [active, background, handsFree, video, error, status]);
	useEffect(() => {
		if (!nativePlatform) return;
		const id = call.id;
		const cancel = callTimer(() => native("bound", { id }), 0);
		return () => {
			cancel();
			callTimer(() => {
				void readCalls().then((book) => {
					if (currentCall(book)?.id !== id) native("end", { id });
				});
			}, 0);
		};
	}, []);
	const cameraOn = video && camera.state !== "off";
	const cameraStatus =
		camera.state === "starting"
			? "opening"
			: cameraOn
				? camera.shared
					? "visible"
					: "localOnly"
				: "cameraOff";
	pip.info.current = {
		elapsed,
		name: name ?? "",
		label: [t(cameraStatus), !handsFree ? t("micOff") : ""].filter(Boolean).join(" · "),
	};
	useSystemCall({
		active,
		mic: handsFree,
		camera: camera.state === "ready",
		title: t(video ? "videoCall" : "call"),
		hang: () => void action("hangup"),
		toggleMic: () => {
			if (handsFree) voice.pause();
			else if (!busy && !input && !document.hidden) voice.talk();
		},
		stopCamera: camera.stop,
	});
	return (
		<div
			ref={float.ref}
			tabIndex={mini ? undefined : -1}
			role={mini ? "group" : "dialog"}
			aria-modal={mini ? undefined : true}
			aria-label={t(video ? "videoCall" : "call")}
			className={
				mini
					? "wx-call-mini"
					: "wx-call absolute inset-0 isolate z-[2000] flex flex-col items-center overflow-y-auto px-6 pt-[max(36px,env(safe-area-inset-top))] pb-[max(32px,env(safe-area-inset-bottom))] text-white outline-none"
			}
			data-active={active}
			data-video={video}
		>
			{active && !mini && (
				<button className="wx-call-min" type="button" aria-label={ui("mini")} onClick={minimize}>
					<FullscreenExitOutlined />
				</button>
			)}
			{active && video ? (
				<VideoSession
					compact={mini}
					pip={pip}
					backgroundControl={backgroundControl}
					call={call}
					look={look}
					name={name}
					elapsed={elapsed}
					toVoice={switchMedia}
					camera={camera}
					voice={voice}
					hang={() => void action("hangup")}
				/>
			) : (
				!mini && (
					<>
						{artwork.avatar && (
							<div
								aria-hidden="true"
								className="-z-10 pointer-events-none absolute inset-0 overflow-hidden"
							>
								<UserAvatar
									id={call.peer}
									src={artwork.avatar}
									className="size-full scale-125 blur-3xl"
								/>
								<div className="absolute inset-0 bg-gradient-to-b from-black/45 via-black/60 to-black/85" />
							</div>
						)}
						<div className="wx-call-title flex items-center gap-2 text-[13px] text-white/90">
							{video ? (
								<VideoCameraOutlined aria-hidden="true" className="text-emerald-200" />
							) : (
								<PhoneFilled aria-hidden="true" className="text-emerald-200" />
							)}
							{t(video ? "videoCall" : "call")}
							{active && <span className="pl-1 tabular-nums">{elapsed}</span>}
						</div>
						{active && (
							<button
								type="button"
								className="wx-to-video"
								aria-label={t("videoCall")}
								onClick={switchMedia}
							>
								<VideoCameraOutlined />
							</button>
						)}
						<div className="wx-call-face">
							<div className="relative">
								{!active && !quiet && <span aria-hidden="true" className="wx-ring" />}
								<UserAvatar
									id={call.peer}
									src={video ? artwork.avatar : undefined}
									className={active ? "size-20 rounded-[19px]" : "size-28 rounded-3xl"}
								/>
							</div>
						</div>
						<h2 className="mt-5 max-w-full shrink-0 truncate font-medium text-[24px]">{name}</h2>
						<p
							aria-live="polite"
							className="mt-1 flex items-center gap-2 text-[15px] text-white/80"
						>
							{active && (listening || speaking) && (
								<span aria-hidden="true" className="flex h-4 items-center gap-[3px]">
									{[6, 13, 19, 10, 6].map((h, i) => (
										<span
											key={i}
											className="w-[3px] rounded-full bg-emerald-200 motion-safe:animate-pulse"
											style={{
												height: h,
												animationDelay: `${i * 120}ms`,
												animationDuration: "800ms",
											}}
										/>
									))}
								</span>
							)}
							{t(active ? status : video ? "videoRing" : "ringing")}
						</p>
						{active ? (
							<div
								ref={output}
								className="wx-call-lines my-4 min-h-16 w-full flex-1 overflow-y-auto py-2"
								aria-live="polite"
							>
								{call.lines.map((l, i) => (
									<p
										key={i}
										className={`mb-3 break-words text-[17px] leading-relaxed ${i < call.lines.length - 2 ? "opacity-60" : ""}${l.role === "user" ? "pl-6 text-right text-emerald-200" : "pr-5"}`}
									>
										{l.content}
										{i === call.lines.length - 1 &&
											l.role === "assistant" &&
											!busy &&
											!speaking &&
											!listening && (
												<button
													className="ml-1 inline-grid size-8 place-items-center rounded-full bg-white/10 align-middle text-sm"
													aria-label={t("replay")}
													type="button"
													onClick={voice.replay}
												>
													<RedoOutlined />
												</button>
											)}
									</p>
								))}
								{caption && <p className="break-words text-right text-emerald-100/80">{caption}</p>}
							</div>
						) : (
							<div className="flex min-h-20 flex-1 items-center justify-center">
								<button
									type="button"
									className="flex min-h-11 items-center gap-2 px-5 text-sm text-white/75"
									aria-pressed={quiet}
									onClick={() => setQuiet(!quiet)}
								>
									<SoundOutlined />
									{t(quiet ? "ringOn" : "ringOff")}
								</button>
							</div>
						)}
						{error && (
							<div role="alert" className="mb-3 text-center text-amber-100 text-sm">
								{t(error)}
								{retry !== undefined && retry === input && (
									<button
										type="button"
										className="ml-3 min-h-9 underline"
										onClick={() => void voice.send(input)}
									>
										{t("retry")}
									</button>
								)}
							</div>
						)}
						{active ? (
							<>
								<form
									className="wx-speak flex w-full items-center gap-3 rounded-xl bg-white/10 px-3"
									onSubmit={(e) => {
										e.preventDefault();
										if (input.trim()) void voice.send(input.trim());
									}}
								>
									<input
										aria-label={t("say")}
										placeholder={t("say")}
										className="min-h-11 min-w-0 flex-1 bg-transparent text-base text-white outline-none placeholder:text-white/60"
										disabled={busy}
										maxLength={600}
										value={input}
										onFocus={voice.pause}
										onChange={(e) => {
											voice.pause();
											voice.setInput(e.target.value);
										}}
									/>
									<button
										disabled={busy || !input.trim()}
										className="min-h-11 text-emerald-200 disabled:opacity-50"
										type="submit"
									>
										{t("send")}
									</button>
								</form>
								<div className="wx-call-options">
									{backgroundControl}
									<p>{t("micHint")}</p>
								</div>
							</>
						) : (
							<>
								<p className="max-w-80 text-center text-white/70 text-xs leading-relaxed">
									{video
										? t(camera.supported ? "videoHint" : "videoLocalHint", {
												name: camera.destination || t("serverModel"),
											})
										: t("answerHint")}
								</p>
								<div className="flex items-center gap-2">
									{video && (
										<button
											type="button"
											className="my-3 min-h-11 px-4 text-sm"
											onClick={() => void action("accept")}
										>
											{t("audioAnswer")}
										</button>
									)}
									<button
										type="button"
										className="my-3 min-h-11 px-4 text-sm"
										onClick={() => void action("accept", false)}
									>
										{t("textAnswer")}
									</button>
								</div>
							</>
						)}
						<div className="wx-voice-bar flex w-full shrink-0 items-start justify-around gap-1">
							{active && (
								<Control
									label={t(speaking && handsFree ? "interrupt" : handsFree ? "stop" : "talk")}
									icon={handsFree ? <AudioOutlined /> : <AudioMutedOutlined />}
									disabled={!handsFree && (busy || !!input)}
									pressed={handsFree}
									style={handsFree ? "bg-white text-[#1b3730]" : "bg-white/15"}
									click={voice.talk}
								/>
							)}
							<Control
								label={t(active ? "hangup" : "decline")}
								icon={<PhoneFilled className="rotate-[135deg]" />}
								style="bg-[#fa5151]"
								click={() => void action(active ? "hangup" : "decline")}
							/>
							{active ? (
								<Control
									label={t(muted ? "unmute" : "mute")}
									icon={<SoundOutlined />}
									style={muted ? "bg-white/10" : "bg-white text-[#1b3730]"}
									pressed={!muted}
									click={() => voice.mute(!muted)}
								/>
							) : (
								<Control
									label={t(video ? "videoAnswer" : "accept")}
									icon={video ? <VideoCameraOutlined /> : <PhoneFilled />}
									style="bg-[#07c160]"
									click={() => void action("accept", true, video)}
								/>
							)}
						</div>
					</>
				)
			)}
			{mini && (
				<>
					<button
						type="button"
						className="wx-call-restore"
						{...float.bind}
						aria-label={ui("restore")}
						onClick={() => setMini(false)}
					>
						{!video && (
							<UserAvatar id={call.peer} className="pointer-events-none size-10 rounded-xl" />
						)}
						<span className="wx-mini-info">
							<strong>{name}</strong>
							<span className="wx-mini-timer">
								{video ? <VideoCameraOutlined /> : <PhoneFilled />}
								{elapsed}
							</span>
						</span>
						<span className="wx-mini-state" role="status">
							{camera.problem || error
								? t(camera.problem || error)
								: video
									? t(cameraStatus)
									: t(status)}
						</span>
					</button>
					<div className="wx-mini-actions">
						<button
							type="button"
							aria-label={t(handsFree ? "stop" : "talk")}
							aria-pressed={handsFree}
							disabled={!handsFree && (busy || !!input)}
							onClick={handsFree ? voice.pause : voice.talk}
						>
							{handsFree ? <AudioOutlined /> : <AudioMutedOutlined />}
						</button>
						{cameraOn && (
							<button
								type="button"
								aria-label={t("closeCamera")}
								aria-pressed={true}
								onClick={() => camera.stop()}
							>
								<VideoCameraOutlined />
							</button>
						)}
						<button
							type="button"
							className="wx-mini-end"
							aria-label={t("hangup")}
							onClick={() => void action("hangup")}
						>
							<PhoneFilled className="rotate-[135deg]" />
						</button>
					</div>
				</>
			)}
		</div>
	);
}
