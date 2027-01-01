import "../media.css";
import useMode from "@/components/useMode";
import { useAppNavigate } from "@/router/navigation";
import { useMediaSource } from "@/services/media";
import {
	CloseOutlined,
	DownloadOutlined,
	LeftOutlined,
	RightOutlined,
	ZoomInOutlined,
	ZoomOutOutlined,
} from "@ant-design/icons";
import { Image } from "antd";
import type { ComponentProps } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";

export default function ChatImage({
	src,
	alt,
	className,
	onLoad,
	loading,
	gallery: provided,
}: Pick<ComponentProps<"img">, "src" | "alt" | "className" | "onLoad" | "loading"> & {
	gallery?: { sources: string[]; index: number };
}) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.messageActions" });
	const { t: translate } = useTranslation();
	const { isPreview } = useMode();
	const identity = useId();
	const location = useLocation();
	const navigate = useAppNavigate();
	const open = location.state?.chatImage === identity;
	const [thread, setThread] = useState<typeof provided>();
	const gallery = provided ?? thread;
	const button = useRef<HTMLButtonElement>(null);
	const swipeStart = useRef<{ x: number; y: number }>();
	const [index, setIndex] = useState(gallery?.index ?? 0);
	const selected = useMediaSource(
		open && gallery && index !== gallery.index ? gallery.sources[index] : undefined,
	);
	const display = gallery && gallery.index !== index ? selected.url : src;
	useEffect(() => {
		if (!open) return;
		const key = (e: KeyboardEvent) => {
			if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
			const selector = e.key === "ArrowLeft" ? ".wx-prev-photo" : ".wx-next-photo";
			document.querySelector<HTMLButtonElement>(selector)?.click();
		};
		document.addEventListener("keydown", key);
		return () => document.removeEventListener("keydown", key);
	}, [open]);
	const show = () => {
		const list = button.current?.closest("[data-chat-timeline]");
		if (!provided && list) {
			const images = Array.from(
				list.querySelectorAll<HTMLButtonElement>("button[data-photo]"),
			).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
			const pos = images.indexOf(button.current!);
			if (pos >= 0) {
				setThread({ sources: images.map((el) => el.dataset.photo!), index: pos });
				setIndex(pos);
			}
		} else setIndex(provided?.index ?? 0);
		if (!open && isPreview)
			navigate(
				{ pathname: location.pathname, search: location.search, hash: location.hash },
				{ state: { ...location.state, chatImage: identity }, preventScrollReset: true },
			);
	};
	const [failed, setFailed] = useState(false);
	if (failed)
		return (
			<span role="status" className="text-neutral-500 text-sm">
				{t("imageMissing")}
			</span>
		);
	return (
		<button
			type="button"
			ref={button}
			data-photo={src}
			aria-label={t("viewImage")}
			className="inline-flex max-w-full bg-transparent align-middle"
			onClick={(event) => {
				if (event.currentTarget.contains(event.target as Node)) show();
			}}
		>
			<Image
				src={src}
				alt={alt}
				className={className}
				onLoad={onLoad}
				onError={() => setFailed(true)}
				loading={loading}
				wrapperClassName="max-w-full"
				rootClassName="wx-photo-preview"
				preview={
					isPreview &&
					open && {
						visible: open,
						src: display || "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=",
						onVisibleChange: (visible) => {
							if (!visible && open) navigate(-1);
						},
						closeIcon: null,
						mask: false,
						imageRender: (image, { transform }) => (
							<span
								className="contents"
								onTouchMoveCapture={(event) => {
									const start = swipeStart.current;
									if (!start || event.touches.length !== 1) return;
									const img = event.currentTarget.querySelector("img");
									if (!img) return;
									const dx = event.touches[0].clientX - start.x;
									const dy = event.touches[0].clientY - start.y;
									if (
										!matchMedia("(prefers-reduced-motion: reduce)").matches &&
										dy > 10 &&
										dy > Math.abs(dx) * 1.35
									) {
										img.style.translate = `0 ${dy}px`;
										img.style.opacity = String(Math.max(0.35, 1 - dy / 400));
									}
								}}
								onTouchStartCapture={(event) => {
									const touch = event.touches[0];
									swipeStart.current =
										transform.scale === 1 && event.touches.length === 1
											? { x: touch.clientX, y: touch.clientY }
											: undefined;
								}}
								onTouchCancelCapture={(event) => {
									const img = event.currentTarget.querySelector("img");
									if (img) {
										img.style.translate = "";
										img.style.opacity = "";
									}
									swipeStart.current = undefined;
								}}
								onTouchEndCapture={(event) => {
									const img = event.currentTarget.querySelector("img");
									if (img) {
										img.style.translate = "";
										img.style.opacity = "";
									}
									const start = swipeStart.current;
									swipeStart.current = undefined;
									if (!start || event.touches.length || transform.scale !== 1) return;
									const touch = event.changedTouches[0];
									const distance = touch.clientX - start.x;
									const dy = touch.clientY - start.y;
									if (dy > 80 && dy > Math.abs(distance) * 1.35) {
										navigate(-1);
										return;
									}
									if (!gallery) return;
									if (
										Math.abs(distance) < 48 ||
										Math.abs(distance) < Math.abs(touch.clientY - start.y) * 1.5
									)
										return;
									setIndex((current) =>
										Math.max(
											0,
											Math.min(gallery.sources.length - 1, current - Math.sign(distance)),
										),
									);
								}}
							>
								{image}
							</span>
						),
						scaleStep: 0.5,
						maxScale: 5,
						toolbarRender: (_, { actions, transform }) => (
							<div
								className="wx-photo-controls flex items-center gap-2 rounded-full bg-neutral-800 px-2 text-white text-xl"
								onClick={(event) => event.stopPropagation()}
							>
								{gallery && gallery.sources.length > 1 && (
									<>
										<button
											type="button"
											className="wx-prev-photo size-11 disabled:opacity-35"
											aria-label={translate("circle.previous")}
											disabled={index === 0}
											onClick={() => {
												actions.onReset();
												setIndex(index - 1);
											}}
										>
											<LeftOutlined />
										</button>
										<span aria-live="polite" className="whitespace-nowrap text-sm">
											{index + 1} / {gallery.sources.length}
										</span>
										<button
											type="button"
											className="wx-next-photo size-11 disabled:opacity-35"
											aria-label={translate("circle.next")}
											disabled={index === gallery.sources.length - 1}
											onClick={() => {
												actions.onReset();
												setIndex(index + 1);
											}}
										>
											<RightOutlined />
										</button>
										{selected.missing && (
											<span role="status" className="text-xs">
												{t("imageMissing")}
											</span>
										)}
									</>
								)}
								<button
									type="button"
									className="size-11 rounded-full bg-transparent active:bg-white/15 disabled:opacity-35"
									aria-label={t("zoomOut")}
									disabled={transform.scale <= 1}
									onClick={actions.onZoomOut}
								>
									<ZoomOutOutlined />
								</button>
								<button
									type="button"
									className="size-11 rounded-full bg-transparent active:bg-white/15 disabled:opacity-35"
									aria-label={t("zoomIn")}
									disabled={transform.scale >= 5}
									onClick={actions.onZoomIn}
								>
									<ZoomInOutlined />
								</button>
								{display && /^(blob:|data:image\/|https?:|\/)/i.test(display) && (
									<a
										href={display}
										download
										aria-label={translate("chatUI.download")}
										className="grid size-11 place-items-center text-white"
									>
										<DownloadOutlined />
									</a>
								)}
								<button
									type="button"
									className="fixed top-[max(1rem,env(safe-area-inset-top))] right-4 grid size-11 place-items-center rounded-full bg-black/50 text-white"
									aria-label={t("closeImage")}
									onClick={actions.onClose}
								>
									<CloseOutlined />
								</button>
							</div>
						),
					}
				}
			/>
		</button>
	);
}
