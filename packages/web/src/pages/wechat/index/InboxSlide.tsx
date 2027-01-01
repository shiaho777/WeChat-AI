import {
	type IDialogueItem,
	hasUnreadMessage,
	markDialogueRead,
	markDialogueUnread,
} from "@/stateV2/dialogueList";
import { CheckOutlined, MailOutlined, PushpinFilled, PushpinOutlined } from "@ant-design/icons";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

type Props = {
	children: ReactNode;
	enabled: boolean;
	direct?: IDialogueItem;
	pinned: boolean;
	togglePin: () => void;
	unread?: string;
};

export default function InboxSlide({
	children,
	enabled,
	direct,
	pinned,
	togglePin,
	unread,
}: Props) {
	const { t } = useTranslation();
	const [opened, setOpened] = useState(false);
	const [offset, setOffset] = useState<number>();
	const root = useRef<HTMLDivElement>(null);
	const start = useRef<{ x: number; y: number; id: number }>();
	const swiped = useRef(false);
	const width = direct ? 152 : 76;
	const open = opened && enabled;
	const isUnread = direct && hasUnreadMessage(direct);
	useEffect(() => {
		if (!enabled) {
			setOpened(false);
			setOffset(undefined);
			start.current = undefined;
			return;
		}
		if (!open) return;
		const close = () => setOpened(false);
		const outside = (e: Event) => {
			if (!root.current?.contains(e.target as Node)) close();
		};
		const onEscape = (e: KeyboardEvent) => {
			if (e.key === "Escape") close();
		};
		const scroller = root.current?.closest(".wx-tab-content");
		document.addEventListener("pointerdown", outside, true);
		document.addEventListener("focusin", outside);
		document.addEventListener("keydown", onEscape);
		scroller?.addEventListener("scroll", close);
		return () => {
			document.removeEventListener("pointerdown", outside, true);
			document.removeEventListener("focusin", outside);
			document.removeEventListener("keydown", onEscape);
			scroller?.removeEventListener("scroll", close);
		};
	}, [enabled, open]);

	const bg = pinned ? "bg-[#ededed]" : "bg-white";
	if (!enabled) return <div className={`relative ${bg}`}>{children}</div>;
	return (
		<div
			ref={root}
			className={`wx-inbox-item ${bg}`}
			data-wx-unread={unread}
			onContextMenu={(event) => {
				event.preventDefault();
				setOpened(true);
			}}
			onPointerDown={(event) => {
				if ((event.target as HTMLElement).closest(".wx-inbox-options")) return;
				if (!event.isPrimary || event.button !== 0) return;
				swiped.current = false;
				start.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
			}}
			onDragStart={(event) => event.preventDefault()}
			onPointerMove={(event) => {
				const from = start.current;
				if (!from || from.id !== event.pointerId) return;
				const dx = event.clientX - from.x;
				const dy = event.clientY - from.y;
				if (!swiped.current) {
					if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
					if (Math.abs(dx) <= Math.abs(dy) || (!open && dx > 0)) {
						start.current = undefined;
						return;
					}
					event.currentTarget.setPointerCapture(event.pointerId);
					swiped.current = true;
				}
				setOffset(Math.max(-width, Math.min(0, dx - (open ? width : 0))));
			}}
			onPointerUp={(event) => {
				const from = start.current;
				if (!from || from.id !== event.pointerId) return;
				if (swiped.current) setOpened(event.clientX - from.x < (open ? 30 : -30));
				start.current = undefined;
				setOffset(undefined);
			}}
			onPointerCancel={() => {
				start.current = undefined;
				setOffset(undefined);
			}}
			onKeyDown={(event) => {
				if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
					event.preventDefault();
					setOpened(event.key === "ArrowLeft");
				}
			}}
		>
			<div
				className="wx-inbox-front"
				style={{
					marginRight: -(offset ?? (open ? -width : 0)),
					transition: offset === undefined ? undefined : "none",
				}}
				onClickCapture={(event) => {
					if (swiped.current && event.detail) {
						event.preventDefault();
						event.stopPropagation();
						swiped.current = false;
						return;
					}
					if (open) {
						event.preventDefault();
						event.stopPropagation();
						setOpened(false);
					}
				}}
			>
				{children}
			</div>
			{(open || offset !== undefined) && (
				<div className="wx-inbox-options" aria-hidden={!open}>
					{direct && (
						<button
							type="button"
							tabIndex={open ? 0 : -1}
							onClick={() => {
								setOpened(false);
								if (isUnread) markDialogueRead(direct.friendId);
								else markDialogueUnread(direct.friendId);
							}}
						>
							{isUnread ? (
								<CheckOutlined aria-hidden="true" />
							) : (
								<MailOutlined aria-hidden="true" />
							)}
							{t(isUnread ? "wechatPage.inbox.markRead" : "wechatPage.inbox.markUnread")}
						</button>
					)}
					<button
						type="button"
						tabIndex={open ? 0 : -1}
						onClick={() => {
							setOpened(false);
							togglePin();
						}}
					>
						{pinned ? <PushpinFilled aria-hidden="true" /> : <PushpinOutlined aria-hidden="true" />}
						{t(pinned ? "chatTools.unpin" : "chatTools.pin")}
					</button>
				</div>
			)}
		</div>
	);
}
