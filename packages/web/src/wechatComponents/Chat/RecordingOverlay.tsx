import { AudioOutlined, CloseOutlined } from "@ant-design/icons";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
export default function RecordingOverlay({
	stream,
	cancel,
	review,
	seconds,
}: { stream?: MediaStream; cancel: boolean; review: boolean; seconds: number }) {
	const { t } = useTranslation();
	const bars = useRef<HTMLDivElement>(null);
	const screen = document.getElementById("screen");
	useEffect(() => {
		if (
			!stream ||
			!bars.current ||
			!window.AudioContext ||
			matchMedia("(prefers-reduced-motion: reduce)").matches
		)
			return;
		let audio: AudioContext | undefined;
		let timer: number | undefined;
		try {
			audio = new AudioContext();
			const meter = audio.createAnalyser();
			meter.fftSize = 512;
			const bytes = new Uint8Array(meter.fftSize);
			audio.createMediaStreamSource(stream).connect(meter);
			const nodes = Array.from(bars.current.children) as HTMLElement[];
			const history = nodes.map(() => 0);
			timer = window.setInterval(() => {
				meter.getByteTimeDomainData(bytes);
				const rms = Math.sqrt(bytes.reduce((sum, n) => sum + (n - 128) ** 2, 0) / bytes.length);
				history.shift();
				history.push(Math.min(1, rms / 26));
				nodes.forEach((node, i) => {
					node.style.height = `${4 + history[i] * 35}px`;
				});
			}, 65);
		} catch {}
		return () => {
			clearInterval(timer);
			void audio?.close().catch(() => {});
		};
	}, [stream]);
	if (!screen) return null;
	return createPortal(
		<div className="wx-record-mask" data-cancel={cancel}>
			<div className="wx-record-live">
				{cancel ? <CloseOutlined /> : <AudioOutlined />}
				<div ref={bars} className="wx-meter">
					{Array.from({ length: 25 }, (_, i) => (
						<i key={i} />
					))}
				</div>
				<time>
					{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
				</time>
			</div>
			<p role="status">
				{cancel
					? t("chatTools.releaseCancel")
					: !stream
						? t("chatUI.permission")
						: seconds >= 50
							? t("chatUI.remaining", { count: 60 - seconds })
							: t(review ? "chatUI.listen" : "chatUI.release")}
			</p>
		</div>,
		screen,
	);
}
