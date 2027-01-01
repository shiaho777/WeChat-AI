import {
	type VideoLook,
	callPortrait,
	clipEnabled,
	saveCallPortrait,
	saveVideoClip,
	setVideoLook,
} from "@/services/virtualCalls";
import { profileAtom } from "@/stateV2/profile";
import { AvatarImage } from "@/wechatComponents/User/UserAvatar";
import { PlusOutlined } from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { PortraitGallery } from "../characters/PortraitGallery";
import CharacterStage from "./CharacterStage";

export default function VideoLookEditor({ peer, look }: { peer: string; look?: VideoLook }) {
	const { t } = useTranslation(undefined, { keyPrefix: "world" });
	const [open, setOpen] = useState(false);
	const [preview, talk] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, fail] = useState("");
	const panel = useRef<HTMLDetailsElement>(null);
	useLayoutEffect(() => {
		if (open) panel.current?.scrollIntoView({ block: "start" });
	}, [open]);
	const upload = useRef<HTMLInputElement>(null);
	const profile = useAtomValue(profileAtom(peer));
	const { id, avatar } = callPortrait(profile, look);
	const playing = clipEnabled(look);
	const change = async (p: Promise<boolean>, message = "failed") => {
		setBusy(true);
		talk(false);
		fail((await p.catch(() => false)) ? "" : message);
		setBusy(false);
	};
	const select = (style?: VideoLook["style"]) =>
		void change(setVideoLook(peer, { style, portraitOnly: true }));
	const caption = playing ? t("clip") : id ? t(`look_${id}`) : t("followAvatar");
	return (
		<details
			ref={panel}
			className="border-black/5 border-t pt-2"
			onToggle={(e) => setOpen(e.currentTarget.open)}
		>
			<summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-1 text-[#576b95]">
				<span>{t("appearance")}</span>
				{!open && (
					<span className="ml-auto flex min-w-0 items-center gap-2 text-neutral-500 text-xs">
						<AvatarImage src={avatar} name={profile?.nickname} className="size-7 rounded-md" />
						<span className="truncate">{caption}</span>
					</span>
				)}
			</summary>
			{open && (
				<div className="space-y-3">
					<div className="flex items-center gap-4">
						<div className="relative aspect-[9/16] w-[36%] max-w-[134px] shrink-0 overflow-hidden rounded-xl bg-neutral-100 shadow-sm">
							<CharacterStage peer={peer} look={look} speaking={preview} />
							{playing && look?.talking && (
								<button
									type="button"
									className="absolute inset-x-2 bottom-2 min-h-9 rounded-full bg-black/55 text-white text-xs"
									aria-pressed={preview}
									onClick={() => talk(!preview)}
								>
									{t(preview ? "showIdle" : "showTalking")}
								</button>
							)}
						</div>
						<div className="min-w-0 space-y-2">
							<p className="font-medium text-lg">{caption}</p>
							<p className="text-[13px] text-neutral-500 leading-relaxed">{t("portraitHint")}</p>
							<button
								type="button"
								className="min-h-9 rounded-md bg-neutral-100 px-3 font-medium text-[#576b95] text-[13px] disabled:text-neutral-400"
								disabled={busy || (!look?.style && !playing)}
								onClick={() => select()}
							>
								{t("followAvatar")}
							</button>
						</div>
					</div>
					<PortraitGallery selected={playing ? undefined : id} busy={busy} choose={select}>
						<button
							type="button"
							aria-pressed={id === "custom" && !playing}
							disabled={busy}
							onClick={() => (look?.imageInfo ? select("custom") : upload.current?.click())}
							className="relative flex aspect-[4/5] min-w-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-lg bg-neutral-100 text-neutral-500 text-xs aria-pressed:ring-2 aria-pressed:ring-wechatBrand aria-pressed:ring-offset-1"
						>
							{look?.imageInfo ? (
								<>
									<AvatarImage
										src={look.imageInfo}
										className="absolute inset-0 size-full rounded-none"
									/>
									<span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent pt-4 pb-1 text-white">
										{t("look_custom")}
									</span>
								</>
							) : (
								<>
									<PlusOutlined aria-hidden="true" className="text-xl" />
									{t("addPortrait")}
								</>
							)}
						</button>
					</PortraitGallery>
					<input
						hidden
						ref={upload}
						type="file"
						accept="image/jpeg,image/png,image/webp,image/avif"
						aria-label={t("addPortrait")}
						onChange={(e) => {
							const file = e.currentTarget.files?.[0];
							e.currentTarget.value = "";
							if (file) void change(saveCallPortrait(peer, file), "badPortrait");
						}}
					/>
					<div className="flex flex-wrap justify-between gap-2 text-[#576b95] text-[13px] empty:hidden">
						{look?.imageInfo && (
							<>
								<button
									type="button"
									className="min-h-9"
									disabled={busy}
									onClick={() => upload.current?.click()}
								>
									{t("changePortrait")}
								</button>
								<button
									type="button"
									className="min-h-9 text-red-700"
									disabled={busy}
									onClick={() =>
										void change(
											setVideoLook(peer, {
												imageInfo: undefined,
												style: look.style === "custom" ? undefined : look.style,
											}),
										)
									}
								>
									{t("removePortrait")}
								</button>
							</>
						)}
						{look?.videoInfo && !playing && (
							<button
								type="button"
								className="min-h-9"
								disabled={busy}
								onClick={() => void change(setVideoLook(peer, { portraitOnly: false }))}
							>
								{t("useClip")}
							</button>
						)}
					</div>
					<p className="text-neutral-600 text-xs">{t("clipHint")}</p>
					{[false, true].map(
						(speaking) =>
							(!speaking || look?.videoInfo) && (
								<div className="flex items-center justify-between gap-2" key={+speaking}>
									<label className="cursor-pointer py-2 text-[#576b95] text-sm">
										{t(speaking ? "talkingClip" : "idleClip")}
										<input
											className="sr-only"
											type="file"
											accept="video/mp4,video/webm,video/quicktime"
											disabled={busy}
											onChange={(e) => {
												const file = e.currentTarget.files?.[0];
												e.currentTarget.value = "";
												if (file) void change(saveVideoClip(peer, file, speaking), "badClip");
											}}
										/>
									</label>
									{(speaking ? look?.talking : look?.videoInfo) && (
										<button
											type="button"
											disabled={busy}
											className="py-2 text-red-700 text-sm"
											onClick={() =>
												void change(
													setVideoLook(
														peer,
														speaking
															? { talking: undefined }
															: { videoInfo: undefined, talking: undefined },
													),
												)
											}
										>
											{t("removeClip")}
										</button>
									)}
								</div>
							),
					)}
					{error && (
						<p role="alert" className="text-red-700 text-sm">
							{t(error)}
						</p>
					)}
				</div>
			)}
		</details>
	);
}
