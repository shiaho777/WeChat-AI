import { type MouseEvent, type PointerEvent, useLayoutEffect, useRef } from "react";

export function useCallFloat(enabled: boolean, preview = false, swapped = false) {
	const ref = useRef<HTMLDivElement>(null);
	const drag = useRef<{ id: number; x: number; y: number; left: number; top: number }>();
	const moved = useRef(false);
	const anchor = useRef({ right: true, top: preview ? 120 : 84 });
	const positioned = useRef(false);
	const transcript = useRef<HTMLElement | null>(null);
	function place(left?: number, top?: number) {
		const el = ref.current;
		const parent = el?.parentElement;
		if (!el || !parent) return;
		const edge = 12;
		const maxX = Math.max(edge, parent.clientWidth - el.offsetWidth - edge);
		const view = window.visualViewport;
		const bounds = parent.getBoundingClientRect();
		const visibleBottom =
			!preview && view
				? Math.min(parent.clientHeight, view.offsetTop + view.height - bounds.top)
				: parent.clientHeight;
		const bottom = preview ? Math.min(parent.clientHeight * 0.32, 210) : edge;
		const minY = preview
			? Math.min(118, parent.clientHeight * 0.24)
			: Math.max(0, (view?.offsetTop ?? 0) - bounds.top) + edge;
		const list = transcript.current;
		const chatBottom = list?.parentElement?.getBoundingClientRect().bottom;
		const limit =
			chatBottom === undefined ? visibleBottom : Math.min(visibleBottom, chatBottom - bounds.top);
		const maxY = Math.max(minY, limit - el.offsetHeight - bottom);
		let preferred = anchor.current.top;
		if (!positioned.current && list?.childElementCount) {
			const after = list.getBoundingClientRect().bottom - bounds.top + edge;
			if (after <= maxY) preferred = Math.max(preferred, after);
		}
		const x = Math.min(maxX, Math.max(edge, left ?? (anchor.current.right ? maxX : edge)));
		const y = Math.min(maxY, Math.max(minY, top ?? preferred));
		if (left !== undefined) {
			positioned.current = true;
			anchor.current = { right: x >= (maxX + edge) / 2, top: y };
		}
		el.style.left = `${x}px`;
		el.style.top = `${y}px`;
	}
	useLayoutEffect(() => {
		const el = ref.current;
		const parent = el?.parentElement;
		if (!enabled || !el || !parent) return;
		place();
		const resize = () => {
			if (!drag.current) place();
		};
		const observer = new ResizeObserver(resize);
		const viewport = preview ? undefined : window.visualViewport;
		viewport?.addEventListener("resize", resize);
		viewport?.addEventListener("scroll", resize);
		const observeLayout = () => {
			observer.disconnect();
			observer.observe(parent);
			observer.observe(el);
			if (preview) return;
			const list = parent.querySelector<HTMLElement>("[data-chat-timeline] > [data-chat-messages]");
			transcript.current = list;
			if (list?.parentElement) {
				observer.observe(list);
				observer.observe(list.parentElement);
			}
		};
		observeLayout();
		const changes = preview ? undefined : new MutationObserver(observeLayout);
		changes?.observe(parent, { childList: true });
		return () => {
			changes?.disconnect();
			transcript.current = null;
			observer.disconnect();
			viewport?.removeEventListener("resize", resize);
			viewport?.removeEventListener("scroll", resize);
			drag.current = undefined;
			el.style.removeProperty("left");
			el.style.removeProperty("top");
			delete el.dataset.dragging;
		};
	}, [enabled, swapped]);
	const end = (e: PointerEvent<HTMLButtonElement>) => {
		if (drag.current?.id !== e.pointerId) return;
		drag.current = undefined;
		if (ref.current) delete ref.current.dataset.dragging;
		place();
	};
	return {
		ref,
		bind: {
			onPointerDown(e: PointerEvent<HTMLButtonElement>) {
				const el = ref.current;
				if (!el || !e.isPrimary || e.button !== 0) return;
				moved.current = false;
				drag.current = {
					id: e.pointerId,
					x: e.clientX,
					y: e.clientY,
					left: el.offsetLeft,
					top: el.offsetTop,
				};
				e.currentTarget.setPointerCapture(e.pointerId);
			},
			onPointerMove(e: PointerEvent<HTMLButtonElement>) {
				const d = drag.current;
				if (!d || d.id !== e.pointerId) return;
				const dx = e.clientX - d.x;
				const dy = e.clientY - d.y;
				if (!moved.current && Math.hypot(dx, dy) < 6) return;
				moved.current = true;
				if (ref.current) ref.current.dataset.dragging = "true";
				place(d.left + dx, d.top + dy);
			},
			onLostPointerCapture: end,
			onPointerUp: end,
			onPointerCancel: end,
			onClickCapture(e: MouseEvent) {
				if (moved.current && e.detail) {
					e.preventDefault();
					e.stopPropagation();
				}
				moved.current = false;
			},
		},
	};
}
