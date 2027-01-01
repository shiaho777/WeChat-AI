import useMode from "@/components/useMode";
import { useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

const social = /^\/wechat\/(moments|groups|conversation|friend\/[^/]+\/share)(\/|$)/;
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const edge = 24;

export default function PageMotion() {
	const { pathname } = useLocation();
	const type = useNavigationType();
	const { isPreview } = useMode();
	const previous = useRef(pathname);
	useLayoutEffect(() => {
		const screen = document.getElementById("screen");
		const from = previous.current;
		previous.current = pathname;
		if (!screen || !isPreview || (!social.test(pathname) && !social.test(from))) return;
		const panels = () =>
			Array.from(screen.children).filter(
				(el): el is HTMLElement =>
					el instanceof HTMLElement &&
					el.offsetHeight > 0 &&
					!["fixed", "absolute"].includes(getComputedStyle(el).position) &&
					!el.matches("[role=status],style,.wx-tab-bar,[data-status-bar]"),
			);
		const animations: Animation[] = [];
		if (from !== pathname && !reduced() && typeof screen.animate === "function") {
			const forward = type === "PUSH";
			for (const node of panels()) {
				if (
					node !== screen.firstElementChild ||
					node.classList.contains("wx-page-head") ||
					node.offsetHeight > 42
				)
					animations.push(
						node.animate(
							[
								{ translate: forward ? "38px" : "-20px", opacity: 0.5 },
								{ translate: "0px", opacity: 1 },
							],
							{ duration: forward ? 240 : 195, easing: "cubic-bezier(.19,.78,.28,1)" },
						),
					);
			}
		}
		let start:
			| { x: number; y: number; width: number; dx: number; nodes: HTMLElement[]; back: HTMLElement }
			| undefined;
		const reset = (animate = true) => {
			if (start?.dx)
				for (const node of start.nodes) {
					node.style.removeProperty("translate");
					if (animate && !reduced() && node.isConnected && typeof node.animate === "function")
						node.animate([{ translate: `${start.dx}px` }, { translate: "0px" }], {
							duration: 155,
							easing: "ease-out",
						});
				}
			start = undefined;
		};
		const down = (e: TouchEvent) => {
			reset();
			if (e.touches.length !== 1 || !social.test(pathname) || !(e.target instanceof Element))
				return;
			const { clientX: x, clientY: y } = e.touches[0];
			const box = screen.getBoundingClientRect();
			if (
				x - box.left > edge ||
				e.target.closest(
					"input,button,textarea,video,[contenteditable],[role=dialog],.ant-drawer,.wx-group-face,.wx-composer",
				)
			)
				return;
			if (
				Array.from(
					document.querySelectorAll<HTMLElement>(
						"[role=dialog],[role=alertdialog],[role=menu],.ant-image-preview-wrap,.ant-drawer-open,.wx-moment-popup",
					),
				).some((el) => el.offsetHeight)
			)
				return;
			const back = screen.querySelector<HTMLElement>("[data-wx-back]");
			if (back?.offsetHeight) start = { x, y, width: box.width, dx: 0, nodes: panels(), back };
		};
		const move = (e: TouchEvent) => {
			if (!start) return;
			if (e.touches.length !== 1 || !e.cancelable) return reset();
			const dx = e.touches[0].clientX - start.x;
			const dy = Math.abs(e.touches[0].clientY - start.y);
			if (!start.dx && Math.max(dx, dy) < 8) return;
			if (dx < dy * 1.4) return reset();
			e.preventDefault();
			start.dx = Math.min(dx, start.width * 0.8);
			if (!reduced()) for (const el of start.nodes) el.style.translate = `${start.dx}px`;
		};
		const cancel = () => reset();
		const up = () => {
			if (!start) return;
			const { dx, width, back } = start;
			const complete = dx > width * 0.27 && back.isConnected;
			reset(!complete);
			if (complete) back.click();
		};
		screen.addEventListener("touchstart", down, { passive: true });
		screen.addEventListener("touchmove", move, { passive: false });
		screen.addEventListener("touchend", up);
		screen.addEventListener("touchcancel", cancel);
		return () => {
			screen.removeEventListener("touchstart", down);
			screen.removeEventListener("touchmove", move);
			screen.removeEventListener("touchend", up);
			screen.removeEventListener("touchcancel", cancel);
			reset();
			for (const motion of animations) motion.cancel();
		};
	}, [pathname, type, isPreview]);
	return null;
}
