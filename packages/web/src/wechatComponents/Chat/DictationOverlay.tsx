import type { InboxTranslationKey } from "@/i18n";
import { ArrowUpOutlined, CloseOutlined, EditOutlined } from "@ant-design/icons";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { twJoin } from "tailwind-merge";
import type { DictationAction, DictationPreview } from "./useDictation";

const releaseLabels = {
	send: "dictationReleaseSend",
	cancel: "dictationReleaseCancel",
	edit: "dictationReleaseEdit",
} satisfies Record<DictationAction, InboxTranslationKey>;

const sideActions = [
	{ action: "cancel", Icon: CloseOutlined },
	{ action: "edit", Icon: EditOutlined },
] as const;

export default function DictationOverlay({
	preview,
	action,
	onFinish,
}: {
	preview: DictationPreview;
	action: DictationAction;
	onFinish: (action: DictationAction) => void;
}) {
	const { t: translate } = useTranslation(undefined, { keyPrefix: "wechatPage.inbox" });
	const t: (key: InboxTranslationKey) => string = translate;
	const { t: base } = useTranslation();
	const transcript = useRef<HTMLParagraphElement>(null);
	const [clipped, setClipped] = useState(false);
	const finishing = preview.phase === "dictationFinishing";
	const status =
		finishing || (!preview.text && action === "send") ? preview.phase : releaseLabels[action];

	useLayoutEffect(() => {
		const text = transcript.current;
		if (!text) return;
		text.scrollTop = text.scrollHeight;
		setClipped(text.scrollHeight > text.clientHeight);
	}, [preview.text]);

	const screen = document.getElementById("screen");
	if (!screen) return null;
	return createPortal(
		<section
			aria-label={t("dictationVoice")}
			className="absolute inset-0 z-30 select-none overflow-hidden bg-[#0b0d0c]/[.88] text-white"
		>
			<div className="-translate-y-1/2 absolute inset-x-0 top-[47%] flex justify-center [@media(max-height:430px)]:top-[36%]">
				<div className="relative flex min-w-[8.5rem] max-w-[78%] justify-center rounded-[1.65rem] bg-[#a8d9b5] px-5 py-4 text-[#122f1e] shadow-[0_12px_30px_#0003]">
					{preview.text ? (
						<p
							ref={transcript}
							className={twJoin(
								"max-h-[min(30dvh,15rem)] overflow-y-auto whitespace-pre-wrap text-center font-semibold text-2xl leading-snug [overflow-wrap:anywhere] [scrollbar-width:none]",
								clipped && "[mask-image:linear-gradient(transparent,#000_0.7rem)]",
							)}
						>
							{preview.text}
						</p>
					) : (
						<span aria-hidden="true" className="flex h-8 items-center gap-1.5">
							<span className="h-2 w-1 rounded-full bg-current" />
							<span className="h-4 w-1 rounded-full bg-current motion-safe:animate-pulse" />
							<span className="h-6 w-1 rounded-full bg-current motion-safe:animate-pulse" />
							<span className="h-4 w-1 rounded-full bg-current motion-safe:animate-pulse" />
							<span className="h-2 w-1 rounded-full bg-current" />
						</span>
					)}
					<p
						role="status"
						className="-translate-x-1/2 absolute top-[calc(100%+0.875rem)] left-1/2 w-max max-w-[85vw] text-center font-medium text-[#d2d6d3] text-sm"
					>
						{t(status)}
					</p>
				</div>
			</div>

			<div className="absolute inset-x-0 bottom-0">
				<div className="mx-auto mb-2 grid max-w-lg grid-cols-2 gap-3 px-3">
					{sideActions.map(({ action: entry, Icon }) => (
						<button
							key={entry}
							type="button"
							data-dictation-action={entry}
							disabled={finishing && entry === "edit"}
							className={twJoin(
								"flex h-[clamp(3rem,8dvh,4.125rem)] items-center justify-center gap-2 rounded-[1.35rem] border font-medium text-base disabled:opacity-50",
								action !== entry && "border-white/10 bg-[#282c2a] text-[#e1e5e2]",
								action === entry &&
									entry === "cancel" &&
									"border-[#c79494] bg-[#654143] text-white",
								action === entry && entry === "edit" && "border-[#9ac6a9] bg-[#405c49] text-white",
							)}
							onClick={() => onFinish(entry)}
						>
							<Icon aria-hidden="true" />
							{entry === "cancel" ? base("wechatPage.character.cancel") : t("dictationEdit")}
						</button>
					))}
				</div>
				<button
					type="button"
					aria-label={t("sendMessage")}
					data-dictation-action="send"
					disabled={finishing}
					className={twJoin(
						"focus-visible:!outline-offset-[-.4rem] relative flex h-[clamp(3.5rem,11dvh,6rem)] w-full items-center justify-center overflow-hidden pt-2 pb-[env(safe-area-inset-bottom)] text-[#f1f4f2] before:pointer-events-none before:absolute before:inset-0 before:rounded-t-[50%_38%] before:border-white/15 before:border-t disabled:opacity-50",
						action === "send" ? "before:bg-[#555d58]" : "before:bg-[#373d39]",
					)}
					onClick={() => onFinish("send")}
				>
					<span className="relative grid size-9 place-items-center rounded-full border border-white/30 text-lg">
						<ArrowUpOutlined aria-hidden="true" />
					</span>
				</button>
			</div>
		</section>,
		screen,
	);
}
