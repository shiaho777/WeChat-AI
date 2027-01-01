import SearchOutlinedSVG from "@/assets/search-outlined.svg?react";
import { otherS, searchS, starS } from "@/stateV2/profile";
import type { generateNameAnchorGroup } from "@/stateV2/profile/anchors";
import { memo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { findLastStuckKey } from "../utils";
import AnchorItem from "./AnchorItem";

type Props = {
	data: ReturnType<typeof generateNameAnchorGroup>;
	stuckInfo: Map<string, boolean>;
	onSearch: () => void;
	handleQuickJump: (key: string) => void;
};

const RightAnchor = ({ data, stuckInfo, handleQuickJump, onSearch }: Props) => {
	const { t } = useTranslation();
	const lastTrueKey = findLastStuckKey(stuckInfo);

	const [letter, show] = useState<string>();
	const drag = useRef<{ id: number; y: number; key?: string }>();
	const moved = useRef(false);
	const entries = Array.from(data)
		.filter(([key, list]) => key !== searchS && list.length > 0)
		.map(([key]) => ({
			key: key.toString(),
			label: key === starS ? "☆" : key === otherS ? "#" : key.toString(),
		}));
	const release = () => {
		drag.current = undefined;
		show(undefined);
	};
	return (
		<>
			{letter && (
				<output className="-translate-x-1/2 -translate-y-1/2 pointer-events-none absolute top-1/2 left-1/2 z-30 grid size-20 place-items-center rounded-3xl bg-black/65 font-medium text-4xl text-white backdrop-blur-lg">
					{letter}
				</output>
			)}
			<div
				className="wx-contact-index -translate-y-1/2 absolute top-1/2 right-0 z-10 flex touch-none select-none flex-col items-center text-xs"
				onPointerDown={(e) => {
					if (!e.isPrimary || e.button !== 0) return;
					moved.current = false;
					drag.current = { id: e.pointerId, y: e.clientY };
				}}
				onPointerMove={(e) => {
					const state = drag.current;
					if (!state || e.pointerId !== state.id || !entries.length) return;
					if (!moved.current) {
						if (Math.abs(e.clientY - state.y) < 4) return;
						moved.current = true;
						e.currentTarget.setPointerCapture(e.pointerId);
					}
					const rect = e.currentTarget.getBoundingClientRect();
					const i = Math.floor(((e.clientY - rect.top) / rect.height) * (entries.length + 1)) - 1;
					const entry = entries[Math.min(entries.length - 1, Math.max(i, 0))];
					if (state.key === entry.key) return;
					state.key = entry.key;
					show(entry.label);
					handleQuickJump(entry.key);
				}}
				onPointerCancel={release}
				onPointerUp={release}
				onClickCapture={(e) => {
					if (moved.current && e.detail) {
						e.preventDefault();
						e.stopPropagation();
					}
				}}
			>
				<AnchorItem aria-label={t("wechatPage.main.search")} onClick={onSearch}>
					<SearchOutlinedSVG width={14} fill="black" />
				</AnchorItem>
				{entries.map(({ key, label }) => (
					<AnchorItem
						key={key}
						active={letter ? letter === label : lastTrueKey === key}
						onClick={() => handleQuickJump(key)}
					>
						{label}
					</AnchorItem>
				))}
			</div>
		</>
	);
};

export default memo(RightAnchor);
