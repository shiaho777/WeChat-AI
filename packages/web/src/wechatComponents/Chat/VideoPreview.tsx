import { CloseOutlined, DownloadOutlined } from "@ant-design/icons";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

export default function VideoPreview({
	name,
	source,
	close,
	children,
}: { name?: string; source: string; close: () => void; children: ReactNode }) {
	const ref = useRef<HTMLDialogElement>(null);
	const start = useRef<{ x: number; y: number }>();
	const { t } = useTranslation();
	useLayoutEffect(() => {
		const el = ref.current!;
		el.showModal();
		const video = el.querySelector("video");
		if (video) void video.play().catch(() => {});
		return () => {
			video?.pause();
			el.close();
		};
	}, []);
	const reset = () => {
		start.current = undefined;
		ref.current?.style.removeProperty("--dy");
	};
	return createPortal(
		<dialog
			ref={ref}
			aria-label={t("chatUI.video")}
			className="wx-video-preview"
			onCancel={(e) => {
				e.preventDefault();
				close();
			}}
			onClick={(e) => {
				e.stopPropagation();
				if (e.target === e.currentTarget) close();
			}}
			onKeyDown={(e) => e.stopPropagation()}
			onPointerDown={(e) => {
				e.stopPropagation();
				if (!e.isPrimary || (e.target as Element).closest("input,a,button")) return;
				start.current = { x: e.clientX, y: e.clientY };
				(e.target as Element).setPointerCapture(e.pointerId);
			}}
			onPointerMove={(e) => {
				const p = start.current;
				if (!p) return;
				const dx = e.clientX - p.x;
				const dy = e.clientY - p.y;
				if (Math.abs(dx) > Math.max(12, Math.abs(dy))) return reset();
				if (dy <= 6) e.currentTarget.style.removeProperty("--dy");
				else if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
					e.currentTarget.style.setProperty("--dy", `${dy}px`);
			}}
			onPointerCancel={reset}
			onPointerUp={(e) => {
				const p = start.current;
				reset();
				if (p && e.clientY - p.y > 80) close();
			}}
		>
			<div className="wx-stage-head">
				<button type="button" onClick={close} aria-label={t("chatUI.close")}>
					<CloseOutlined />
				</button>
				<a href={source} download={name || "video"} aria-label={t("chatUI.download")}>
					<DownloadOutlined />
				</a>
			</div>
			{children}
		</dialog>,
		document.body,
	);
}
