import { companionAtom } from "@/services/companion";
import { useAtomValue } from "jotai";
import VoiceSVG from "@/assets/voice.svg?react";
import { markVoicePlayed } from "@/services/chat";
import { useMediaSource } from "@/services/media";
import { playVoice, voiceSource } from "@/services/voicePlayback";
import type { IConversationTypeVoice } from "@/stateV2/conversation";
import { getModeValueSnapshot } from "@/stateV2/mode";
import type { IStateProfile } from "@/stateV2/profile";
import { showToast } from "@/wechatComponents/Toast";
import { memo, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { twJoin } from "tailwind-merge";
import CommonBlock, { textBubbleClass } from "./CommonBlock";

type Props = {
	contactId: string;
	messageId: string;
	audioInfo?: string;
	duration: IConversationTypeVoice["duration"];
	senderId: IStateProfile["id"];
	upperText: IConversationTypeVoice["upperText"];
	isRead: IConversationTypeVoice["isRead"];
	role: IConversationTypeVoice["role"];
	showStt: IConversationTypeVoice["showStt"];
	stt: IConversationTypeVoice["stt"];
};

const Voice = ({
	senderId,
	upperText,
	duration,
	role,
	isRead,
	showStt,
	stt,
	messageId,
	contactId,
	audioInfo,
}: Props) => {
	const { t, i18n } = useTranslation();
	const { url, missing } = useMediaSource(voiceSource(audioInfo, stt));
	const readTranscript = (!audioInfo || missing) && !!stt?.trim();
	const [metadata, setMetadata] = useState<{ source: string; seconds: number }>();
	const seconds = metadata && metadata.source === url ? metadata.seconds : duration;
	const audio = useRef<HTMLAudioElement>(null);
	const stop = useRef<() => void>();
	const [progress, seek] = useState(0);
	const [playing, setPlaying] = useState(false);
 const {silent}=useAtomValue(companionAtom(contactId));
 const [unplayable, fallback]=useState(false);
 useEffect(()=>{if(silent)stop.current?.();},[silent]);
	useEffect(
		() => () => {
			stop.current?.();
		},
		[messageId, contactId, url, stt],
	);
	const toggle = () => {
		if (getModeValueSnapshot() === "edit") return;
		if (stop.current) {
			stop.current();
			return;
		}
		const failed = () => {fallback(true); showToast({ type: "error", content: t("wechatPage.messageActions.voiceMissing") });};
		if (!audioInfo && !stt?.trim()) {
			showToast({ type: "text", content: t("wechatPage.messageActions.voiceNoSource") });
			return;
		}
		if (audioInfo && !url && !readTranscript) {
			failed();
			return;
		}
		let ended = false;
		const cancel = playVoice(
			audio.current,
			stt ?? "",
			i18n.language,
			() => {
				setPlaying(true);
				if (role === "friend" && !isRead)
					void markVoicePlayed(contactId, messageId).catch(() =>
						showToast({ type: "error", content: t("base.storageWriteError") }),
					);
			},
			(error) => {
				ended = true;
				stop.current = undefined;
				setPlaying(false);
				if (error) failed();
			},
		);
		if (!ended) stop.current = cancel;
	};
	return (
		<>
			{url && (
				<audio
					ref={audio}
					src={url}
					preload="metadata"
					onTimeUpdate={(e) => seek(e.currentTarget.currentTime)}
					hidden
					onLoadedMetadata={(event) => {
						const length = event.currentTarget.duration;
						if (Number.isFinite(length) && length > 0)
							setMetadata({ source: url, seconds: Math.ceil(length) });
					}}
				>
					<track kind="captions" />
				</audio>
			)}
			<CommonBlock
				innerBlockComponent="button"
				innerBlockProps={{
					type: "button",
					onClick: toggle, disabled:silent,
					"aria-pressed": playing,
					"aria-label": t(
						`wechatPage.messageActions.${playing ? "stopVoice" : readTranscript ? "readVoice" : "playVoice"}`,
					),
				}}
				senderId={senderId}
				upperText={upperText}
				innerBlockClassName={twJoin("min-w-[112px] w-full", textBubbleClass)}
				blockStyle={{
					width: `${seconds <= 10 ? 30 + seconds * 2.2 : 52}%`,
					maxWidth: "52%",
				}}
				extraElement={
					!isRead &&
					role === "friend" && (
						<div className="-right-5 -translate-y-1/2 absolute top-1/2">
							<div className="h-2 w-2 rounded-full bg-wechatRed-3" />
						</div>
					)
				}
			>
				<div className={twJoin("flex h-6", role === "mine" ? "flex-row-reverse" : "flex-row")}>
					<VoiceSVG
						width={28}
						height={28}
						className={twJoin(
							"self-center",
							playing && "motion-safe:animate-pulse",
							role === "mine" && "rotate-180",
						)}
					/>
					<span className="self-center text-sm">{seconds}″</span>
					{readTranscript && (
						<span className="mx-1 self-center whitespace-nowrap text-[10px] text-neutral-500">
							{t("wechatPage.messageActions.transcriptAudio")}
						</span>
					)}
				</div>
			</CommonBlock>
			{playing && url && (
				<CommonBlock
					hideAvatar
					senderId={senderId}
					upperText={undefined}
					blockClassName="!mt-0"
					innerBlockClassName="!p-0"
				>
					<input
						className="phone-media-progress w-32"
						type="range"
						aria-label={t("wechatPage.my.favoritePage.player.seek")}
						value={progress}
						max={seconds || 1}
						step={0.1}
						onChange={(e) => {
							if (audio.current) {
								audio.current.currentTime = Number(e.target.value);
								seek(audio.current.currentTime);
							}
						}}
					/>
				</CommonBlock>
			)}
			{(showStt||unplayable||silent||missing) && !!stt && (
				<CommonBlock
					hideAvatar
					upperText={undefined}
					senderId={senderId}
					innerBlockClassName="bg-white"
					blockClassName="!mt-1"
				>
					{stt}
				</CommonBlock>
			)}
		</>
	);
};

export default memo(Voice);
