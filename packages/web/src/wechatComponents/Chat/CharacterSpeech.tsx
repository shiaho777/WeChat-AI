import VoiceIcon from "@/assets/voice.svg?react";
import { markVoicePlayed } from "@/services/chat";
import { type SpeechTarget, loadMessageSpeech } from "@/services/messageSpeech";
import { activeAccount, primaryAccount } from "@/stateV2/identity";
import { getModeValueSnapshot } from "@/stateV2/mode";
import { speechSettingsAtom } from "@/stateV2/speechModel";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSpeechPlayback } from "./useSpeechPlayback";

export default function CharacterSpeech({
	target,
	actor,
	text,
	seconds,
	compact = false,
	cached,
	unread,
	showText = false,
}: {
	target: SpeechTarget;
	actor: string;
	text: string;
	seconds?: number;
	compact?: boolean;
	cached?: boolean;
	unread?: boolean;
	showText?: boolean;
}) {
	const settings = useAtomValue(speechSettingsAtom);
	const { t } = useTranslation();
	const [expanded, setExpanded] = useState(showText);
	const playback = useSpeechPlayback(JSON.stringify([target, text, actor]));
	if (!text.trim() || (compact && !cached && (!settings.enabled || actor === primaryAccount)))
		return null;
	const button =
		playback.state === "loading"
			? "cancel"
			: playback.state === "playing"
				? "stop"
				: compact
					? "read"
					: "play";
	const start = () => {
		if (getModeValueSnapshot() === "edit") return;
		void playback.play(
			(context, signal) => loadMessageSpeech(target, actor, text, context, signal),
			() => {
				if (target.kind === "direct" && unread && actor !== activeAccount)
					void markVoicePlayed(target.peer, target.id).catch(() => {});
			},
		);
	};
	return (
		<div>
			<div className="wx-speech-line flex items-center gap-2" data-state={playback.state}>
				<button
					type="button"
					aria-label={t(`speech.${button}`)}
					aria-pressed={playback.state !== "idle"}
					onClick={start}
					className={
						compact
							? "mt-1 flex min-h-7 items-center gap-1 text-[#576b95] text-xs"
							: "flex min-h-7 min-w-24 items-center gap-1 text-left"
					}
				>
					<VoiceIcon aria-hidden="true" className={compact ? "size-4" : "size-6"} />
					{playback.state === "loading"
						? t("speech.generating")
						: playback.state === "playing"
							? t("speech.stop")
							: compact
								? t("speech.read")
								: seconds
									? `${seconds}″`
									: t("speech.voiceMessage")}
					{unread && (
						<span aria-label={t("speech.unread")} className="size-2 rounded-full bg-wechatRed-3" />
					)}
				</button>
				{!compact && (
					<button
						type="button"
						aria-expanded={expanded}
						onClick={() => setExpanded((value) => !value)}
						className="min-h-7 text-[#576b95] text-xs"
					>
						{t(expanded ? "speech.hideText" : "speech.showText")}
					</button>
				)}
			</div>
			{!compact && expanded && (
				<p className="mt-1 whitespace-pre-wrap break-words border-black/10 border-t pt-1">{text}</p>
			)}
			{playback.error && (
				<p role="alert" className="mt-1 max-w-64 text-[#a54438] text-xs">
					{playback.error}
				</p>
			)}
		</div>
	);
}
