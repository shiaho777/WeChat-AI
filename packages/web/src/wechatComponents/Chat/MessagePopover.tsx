import {
	BookOutlined,
	BranchesOutlined,
	CheckSquareOutlined,
	ClockCircleOutlined,
	CommentOutlined,
	CopyOutlined,
	DeleteOutlined,
	PushpinFilled,
	PushpinOutlined,
	ReloadOutlined,
	RollbackOutlined,
	ShareAltOutlined,
	StarOutlined,
	TranslationOutlined,
} from "@ant-design/icons";
import { type ReactNode, useLayoutEffect, useRef } from "react";

export const messageIcons = {
	copy: CopyOutlined,
	favorite: StarOutlined,
	forward: ShareAltOutlined,
	delete: DeleteOutlined,
	quote: CommentOutlined,
	multiple: CheckSquareOutlined,
	pin: PushpinOutlined,
	unpin: PushpinFilled,
	branch: BranchesOutlined,
	memory: BookOutlined,
	schedule: ClockCircleOutlined,
	translate: TranslationOutlined,
	regenerate: ReloadOutlined,
	recall: RollbackOutlined,
};

type Props = {
	anchor: HTMLElement;
	title: string;
	busy: boolean;
	error: string;
	dismiss: () => void;
	children: ReactNode;
};

export default function MessagePopover({ anchor, title, busy, error, dismiss, children }: Props) {
	const ref = useRef<HTMLDialogElement>(null);
	const outside = useRef(false);
	const close = useRef(dismiss);
	close.current = dismiss;
	useLayoutEffect(() => {
		const dialog = ref.current!;
		const screen = anchor.closest<HTMLElement>("#screen") ?? document.documentElement;
		const bubble = anchor.querySelector<HTMLElement>(".wx-message-bubble") ?? anchor;
		const viewport = window.visualViewport;
		const place = () => {
			const rect = screen.getBoundingClientRect();
			const target = bubble.getBoundingClientRect();
			const top = Math.max(rect.top, viewport?.offsetTop ?? 0) + 9;
			const bottom =
				Math.min(
					rect.bottom,
					(viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight),
				) - 9;
			const left = rect.left + 10;
			const width = Math.min(358, rect.width - 20);
			const center = target.left + target.width / 2;
			const x = Math.min(Math.max(center - width / 2, left), rect.right - 10 - width);
			const before = target.top - top - 11;
			const after = bottom - target.bottom - 11;
			dialog.style.width = `${width}px`;
			const height = dialog.querySelector<HTMLElement>(".wx-command-scroll")!.scrollHeight;
			const above = before >= height || before >= after;
			const room = Math.max(before, after);
			const limit = Math.min(bottom - top, Math.max(112, room));
			const y = above ? target.top - 11 - Math.min(height, limit) : target.bottom + 11;
			dialog.style.maxHeight = `${limit}px`;
			dialog.style.top = `${Math.max(top, Math.min(y, bottom - Math.min(height, limit)))}px`;
			dialog.style.left = `${x}px`;
			dialog.style.setProperty("--anchor", `${Math.max(24, Math.min(width - 24, center - x))}px`);
			dialog.dataset.side = above ? "above" : "below";
		};
		dialog.showModal();
		bubble.classList.add("wx-selected-message");
		place();
		const observer = new ResizeObserver(place);
		observer.observe(screen);
		observer.observe(dialog);
		const timeline = anchor.closest("[data-chat-timeline]");
		const scrolled = () => close.current();
		timeline?.addEventListener("scroll", scrolled);
		viewport?.addEventListener("resize", place);
		viewport?.addEventListener("scroll", place);
		return () => {
			observer.disconnect();
			timeline?.removeEventListener("scroll", scrolled);
			viewport?.removeEventListener("resize", place);
			viewport?.removeEventListener("scroll", place);
			bubble.classList.remove("wx-selected-message");
			dialog.close();
		};
	}, [anchor]);
	return (
		<dialog
			ref={ref}
			aria-label={title}
			className="wx-message-menu"
			onCancel={(e) => {
				e.preventDefault();
				if (!busy) dismiss();
			}}
			onPointerDown={(e) => {
				outside.current = e.target === e.currentTarget;
			}}
			onClick={(e) => {
				if (!busy && outside.current && e.target === e.currentTarget) dismiss();
			}}
			onContextMenu={(e) => e.preventDefault()}
		>
			<h2 className="sr-only">{title}</h2>
			<div className="wx-command-scroll">
				<div className="wx-command-grid">{children}</div>
				{error && (
					<p role="alert" className="px-3 pb-2 text-center text-red-200 text-sm">
						{error}
					</p>
				)}
			</div>
		</dialog>
	);
}
