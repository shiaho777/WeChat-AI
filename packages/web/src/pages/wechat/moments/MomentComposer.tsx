import { randomFeedId } from "@/faker/wechat/moments";
import { MYSELF_ID } from "@/faker/wechat/user";
import { chatFileKind } from "@/services/chatAttachments";
import { useMediaSource } from "@/services/media";
import {
	type Draft,
	deleteMomentDraft,
	loadMomentDraft,
	saveMomentDraft,
} from "@/services/momentDraft";
import {
	momentMediaError,
	momentPhotoLimit,
	publishMoment,
	validAudience,
} from "@/services/moments";
import type { IStateFeed, PostAudience } from "@/stateV2/moments";
import { worldNow } from "@/stateV2/world";
import PhoneMedia from "@/wechatComponents/PhoneMedia";
import { showToast } from "@/wechatComponents/Toast";
import { CloseOutlined, LeftOutlined, PlusOutlined, RightOutlined } from "@ant-design/icons";
import { Alert, Drawer } from "antd";
import { nanoid } from "nanoid";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ReactSortable } from "react-sortablejs";
import type { Descendant } from "slate";
import AudiencePicker from "./AudiencePicker";

function Preview({ file, video }: { file: File; video: boolean }) {
	const { url } = useMediaSource(undefined, file);
	if (!url) return null;
	return video ? (
		<PhoneMedia source={url} video />
	) : (
		<img src={url} alt={file.name} draggable={false} className="size-full object-cover" />
	);
}
export function useMomentComposer() {
	const { t } = useTranslation();
	const [composing, setComposing] = useState<{ draft: Draft; plain: boolean }>();
	const loading = useRef(false);
	const launch = async (plain = false) => {
		if (loading.current || composing) return;
		loading.current = true;
		try {
			setComposing({ plain, draft: await loadMomentDraft() });
		} catch {
			showToast({ type: "error", content: t("socialUI.draftError") });
		} finally {
			loading.current = false;
		}
	};
	return { composing, launch, close: () => setComposing(undefined) };
}

type Props = {
	draft: Draft;
	plain: boolean;
	onClose: () => void;
	onPublished: () => void;
};

const MomentComposer = ({ onClose, onPublished, draft, plain }: Props) => {
	const { t } = useTranslation();
	const formId = useId();
	const [ending, end] = useState<"cancel" | "publish">();
	const [text, setText] = useState(draft.text);
	const [media, setMedia] = useState(() => draft.files.map((file) => ({ file, id: nanoid() })));
	const [audience, setAudience] = useState<PostAudience | undefined>(draft.audience);
	const [postId] = useState(randomFeedId);
	const [confirming, confirm] = useState(false);
	const [textOnly, only] = useState(plain && !draft.files.length);
	const input = useRef<HTMLTextAreaElement>(null);
	const sending = useRef(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState("");
	useEffect(() => {
		if (plain) input.current?.focus();
	}, [plain]);
	const move = (from: number, to: number) => {
		if (to < 0 || to >= media.length || saving) return;
		const next = [...media];
		next.splice(to, 0, ...next.splice(from, 1));
		setMedia(next);
	};
	const close = () => {
		if (ending || sending.current) return;
		if (confirming) return confirm(false);
		if (text.trim() || media.length || draft.version || audience) confirm(true);
		else end("cancel");
	};
	const finish = async (keep: boolean) => {
		if (ending || sending.current) return;
		sending.current = true;
		setSaving(true);
		try {
			const ok = keep
				? await saveMomentDraft({
						version: draft.version,
						text,
						files: media.map((item) => item.file),
						audience,
					})
				: !draft.version || (await deleteMomentDraft(draft.version));
			if (!ok) throw new Error();
			end("cancel");
		} catch {
			confirm(false);
			setError(t("base.storageWriteError"));
		} finally {
			sending.current = false;
			setSaving(false);
		}
	};
	const hasVideo = chatFileKind(media[0]?.file) === "video";
	const canPublish = (!!text.trim() || media.length > 0) && validAudience(audience);
	const publish = async () => {
		if (ending || confirming || sending.current || !canPublish) return;
		sending.current = true;
		setSaving(true);
		setError("");
		try {
			const paragraphs: Descendant[] = text.split("\n").map((line) => ({
				type: "paragraph",
				children: [{ text: line }],
			}));
			const post: IStateFeed = {
				id: postId,
				userId: MYSELF_ID,
				sendTimestamp: worldNow(),
				audience,
				content: { type: "text", text: paragraphs },
			};
			if (
				!(await publishMoment(
					post,
					undefined,
					media.map((photo) => photo.file),
					undefined,
					draft.version,
				))
			)
				throw new Error();
			end("publish");
		} catch {
			setError(t("wechatPage.moments.publishError"));
		} finally {
			sending.current = false;
			setSaving(false);
		}
	};

	return (
		<Drawer
			rootClassName="wx-publisher"
			open={!ending}
			afterOpenChange={(visible) => {
				if (!visible && ending) (ending === "publish" ? onPublished : onClose)();
			}}
			aria-label={t("wechatPage.moments.compose")}
			title={
				<div className="grid h-12 grid-cols-[60px_1fr_60px] items-center gap-2">
					<button
						type="button"
						disabled={saving}
						className="min-h-11 text-left font-normal text-base"
						onClick={close}
					>
						{t("wechatPage.moments.cancelDraft")}
					</button>
					<span>{t("wechatPage.moments.compose")}</span>
					<button
						type="submit"
						form={formId}
						aria-busy={saving}
						disabled={!!ending || confirming || !canPublish || saving}
						className="h-8 rounded bg-wechatBrand px-2 text-sm text-white disabled:bg-neutral-100 disabled:text-neutral-400"
					>
						{t("wechatPage.moments.publish")}
					</button>
				</div>
			}
			placement="bottom"
			height="100%"
			getContainer={false}
			rootStyle={{ position: "absolute" }}
			styles={{
				header: { paddingInline: 16 },
				body: { padding: "16px 20px" },
				wrapper: { borderRadius: 0 },
			}}
			closable={false}
			maskClosable={!saving}
			keyboard={!saving}
			onClose={close}
		>
			<form
				id={formId}
				ref={(node) => {
					if (node) node.inert = confirming;
				}}
				className="flex flex-col gap-3"
				onSubmit={(event) => {
					event.preventDefault();
					void publish();
				}}
			>
				<textarea
					ref={input}
					className="w-full resize-none border-0 border-transparent border-b bg-white px-0 pt-2 text-base leading-relaxed focus-visible:border-neutral-300 focus-visible:outline-none"
					aria-label={t("wechatPage.moments.postText")}
					placeholder={t("wechatPage.moments.postText")}
					value={text}
					onChange={(event) => setText(event.target.value)}
					rows={4}
					disabled={saving}
				/>
				{textOnly ? (
					<button className="wx-add-photo" type="button" onClick={() => only(false)}>
						<PlusOutlined aria-hidden="true" />
						{t("socialUI.photos")}
					</button>
				) : (
					<>
						<ReactSortable
							className={hasVideo ? "wx-video-post" : "wx-media-grid"}
							list={media}
							setList={(items) => {
								if (!sending.current) setMedia(items);
							}}
							disabled={hasVideo || saving || media.length < 2}
							animation={matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 160}
							forceFallback
							delay={210}
							delayOnTouchOnly
							touchStartThreshold={6}
							draggable=".wx-photo-tile"
							filter="button,input,label"
							preventOnFilter={false}
						>
							{media.map(({ file, id }, index) => (
								<div key={id} className={hasVideo ? "relative" : "wx-photo-tile"}>
									<Preview file={file} video={hasVideo} />
									<button
										type="button"
										disabled={saving}
										aria-label={`${t("wechatPage.moments.removeImage")} ${file.name}`}
										className="wx-remove-media"
										onClick={() => {
											setMedia((current) => current.filter((item) => item.id !== id));
											setError("");
										}}
									>
										<CloseOutlined />
									</button>
									{!hasVideo && media.length > 1 && (
										<div className="wx-reorder">
											<button
												type="button"
												disabled={saving || index === 0}
												aria-label={`${t("socialUI.earlier")} ${index + 1}`}
												onClick={() => move(index, index - 1)}
											>
												<LeftOutlined />
											</button>
											<button
												type="button"
												disabled={saving || index === media.length - 1}
												aria-label={`${t("socialUI.later")} ${index + 1}`}
												onClick={() => move(index, index + 1)}
											>
												<RightOutlined />
											</button>
										</div>
									)}
								</div>
							))}
							{!hasVideo && media.length < momentPhotoLimit ? (
								<label className="wx-pick-media">
									<PlusOutlined aria-hidden="true" />
									<input
										type="file"
										accept="image/*,video/*"
										multiple
										aria-label={t("circle.chooseMedia")}
										className="absolute inset-0 size-full cursor-pointer opacity-0"
										disabled={saving}
										onChange={(event) => {
											const files = Array.from(event.target.files ?? []);
											event.currentTarget.value = "";
											if (!files.length) return;
											const error = momentMediaError([...media.map((item) => item.file), ...files]);
											if (error) return setError(t(`circle.${error}`));
											setError("");
											const additions = files.map((file) => ({ file, id: nanoid() }));
											setMedia((current) => [...current, ...additions]);
										}}
									/>
								</label>
							) : (
								[]
							)}
						</ReactSortable>
						{!hasVideo && media.length > 0 && (
							<div className="flex justify-between text-neutral-500 text-xs">
								<span>{media.length > 1 ? t("socialUI.sort") : ""}</span>
								{media.length} / {momentPhotoLimit}
							</div>
						)}
					</>
				)}
				<fieldset disabled={saving}>
					<AudiencePicker value={audience} onChange={setAudience} />
				</fieldset>
				{error && <Alert type="error" message={error} />}
			</form>
			{confirming && (
				<div className="wx-keep-mask">
					<div
						aria-modal="true"
						className="wx-keep-sheet"
						role="alertdialog"
						aria-label={t("socialUI.ask")}
					>
						<p>{t("socialUI.ask")}</p>
						<button
							type="button"
							disabled={saving || (!text.trim() && !media.length)}
							onClick={() => void finish(true)}
						>
							{t("socialUI.draft")}
						</button>
						<button
							type="button"
							className="text-red-500"
							disabled={saving}
							onClick={() => void finish(false)}
						>
							{t("socialUI.discard")}
						</button>
						<button type="button" disabled={saving} onClick={() => confirm(false)}>
							{t("socialUI.back")}
						</button>
					</div>
				</div>
			)}
		</Drawer>
	);
};

export default MomentComposer;
