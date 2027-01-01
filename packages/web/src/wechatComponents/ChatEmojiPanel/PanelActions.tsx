import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import BackspaceSVG from "@/assets/backspace.svg?react";

type Props = {
	canSend: boolean;
	canDelete: boolean;
	onDelete: () => void;
	onSend: () => void;
};

const PanelActions = ({ canSend, canDelete, onDelete, onSend }: Props) => {
	const { t } = useTranslation();
	const timer = useRef<number>();
	const repeat = useRef(false);
	const remove = useRef(onDelete);
	remove.current = onDelete;
	const stop = () => window.clearTimeout(timer.current);
	useEffect(() => {
		if (!canDelete) stop();
		return stop;
	}, [canDelete]);
	return (
		<div className="wx-emoji-actions">
			<button
				type="button"
				className="inline-flex h-10 items-center rounded-md bg-white px-4 text-black disabled:text-black/30"
				aria-label={t("wechatPage.conversation.deleteCharacter")}
				disabled={!canDelete}
				onMouseDown={(event) => event.preventDefault()}
				onPointerDown={(event) => {
					if (event.button !== 0 || !event.isPrimary) return;
					stop();
					repeat.current = false;
					event.currentTarget.setPointerCapture(event.pointerId);
					const tick = () => {
						repeat.current = true;
						remove.current();
						timer.current = window.setTimeout(tick, 100);
					};
					timer.current = window.setTimeout(tick, 400);
				}}
				onPointerUp={stop}
				onPointerCancel={stop}
				onLostPointerCapture={stop}
				onContextMenu={(event) => event.preventDefault()}
				onClick={(event) => {
					if (!repeat.current || !event.detail) onDelete();
				}}
			>
				<BackspaceSVG fill="currentcolor" aria-hidden="true" />
			</button>
			<button
				type="button"
				className="inline-flex h-10 items-center rounded-md bg-wechatBrand px-4 text-white disabled:bg-white disabled:text-black/30"
				disabled={!canSend}
				onMouseDown={(event) => event.preventDefault()}
				onClick={onSend}
			>
				{t("wechatPage.conversation.send")}
			</button>
		</div>
	);
};

export default PanelActions;
