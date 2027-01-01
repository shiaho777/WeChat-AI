import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
export default function BottomPopup({
	panel,
	children,
	close,
}: { panel?: "emoji" | "attachment"; children: ReactNode; close: () => void }) {
	const { t } = useTranslation();
	const [large, expand] = useState(false);
	const [delta, drag] = useState(0);
	const start = useRef<{ id: number; y: number }>();

	const moved = useRef(false);
	const reset = () => {
		start.current = undefined;
		drag(0);
	};
	useEffect(() => {
		reset();
		if (!panel) expand(false);
	}, [panel]);
	const finish = (dy: number) => {
		reset();
		if (dy > 60 && (!large || dy > 135)) close();
		else if (Math.abs(dy) > 25) expand(dy < 0);
	};
	return (
		<div
			aria-hidden={!panel}
			className="wx-dock"
			data-panel={panel}
			data-large={large}
			data-dragging={!!delta}
			style={{ "--offset": `${delta}px` } as React.CSSProperties}
		>
			<div className="wx-dock-body">
				<button
					type="button"
					className="wx-grabber"
					tabIndex={panel ? 0 : -1}
					aria-label={t(large ? "chatUI.collapse" : "chatUI.expand")}
					aria-expanded={large}
					onPointerDown={(e) => {
						if (!e.isPrimary || e.button !== 0) return;
						moved.current = false;
						e.currentTarget.setPointerCapture(e.pointerId);
						start.current = { id: e.pointerId, y: e.clientY };
					}}
					onPointerMove={(e) => {
						const p = start.current;
						if (!p || p.id !== e.pointerId) return;
						const dy = e.clientY - p.y;
						if (Math.abs(dy) > 5) moved.current = true;
						drag(-dy);
					}}
					onPointerUp={(e) => {
						if (start.current?.id === e.pointerId) finish(e.clientY - start.current.y);
					}}
					onPointerCancel={reset}
					onLostPointerCapture={reset}
					onClick={(e) => {
						if (e.detail && moved.current) return;
						if (large) close();
						else expand(true);
					}}
				>
					<span />
				</button>
				{children}
			</div>
		</div>
	);
}
