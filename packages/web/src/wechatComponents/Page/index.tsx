import "./detail.css";
import BackIcon from "@/assets/back-filled.svg?react";
import useModeNavigate from "@/components/useModeNavigate";
import { useReturnToPrevious } from "@/router/navigation";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { twJoin } from "tailwind-merge";

export function PageBack({
	to,
	history = true,
	protectEdit,
}: { to: string; history?: boolean; protectEdit?: boolean }) {
	const { t } = useTranslation();
	const navigation = useReturnToPrevious();
	const guardedNavigate = useModeNavigate();
	const props = {
		"data-wx-back": "",
		className: "grid size-11 flex-none place-items-center bg-transparent text-inherit",
		"aria-label": t("wechatPage.conversation.back"),
	};
	const icon = <BackIcon fill="currentColor" className="size-5" aria-hidden="true" />;
	if (protectEdit)
		return (
			<button
				type="button"
				{...props}
				onClick={() => {
					if (history && navigation.canPop) guardedNavigate(-1);
					else guardedNavigate(to, { replace: history });
				}}
			>
				{icon}
			</button>
		);
	return history && navigation.canPop ? (
		<button type="button" {...props} onClick={navigation.back}>
			{icon}
		</button>
	) : (
		<Link to={to} replace={history} {...props}>
			{icon}
		</Link>
	);
}

export function PageHeader({
	title,
	titleAction,
	back,
	right,
	leftExtra,
	minimal = false,
	white = false,
	history = true,
	protectEdit,
}: {
	title: string;
	titleAction?: ReactNode;
	back: string;
	right?: ReactNode;
	leftExtra?: ReactNode;
	minimal?: boolean;
	white?: boolean;
	history?: boolean;
	protectEdit?: boolean;
}) {
	const left = useRef<HTMLDivElement>(null);
	const actions = useRef<HTMLDivElement>(null);
	const [sideWidth, setSideWidth] = useState(44);
	useLayoutEffect(() => {
		const leading = left.current;
		const trailing = actions.current;
		if (!leading || !trailing) return;
		const measure = () =>
			setSideWidth(Math.ceil(Math.max(44, leading.offsetWidth, trailing.offsetWidth)));
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(leading);
		observer.observe(trailing);
		return () => observer.disconnect();
	}, []);

	return (
		<header
			className={twJoin(
				"wx-page-head relative flex min-h-11 shrink-0 items-center justify-between",
				minimal || white ? "bg-white" : "bg-wechatSurface",
			)}
		>
			<div ref={left} className="flex max-w-[45%] items-center">
				<PageBack to={back} history={history} protectEdit={protectEdit} />
				{leftExtra}
			</div>
			<h1
				className="pointer-events-none absolute truncate text-center font-medium text-[17px]"
				style={{ insetInline: `min(${sideWidth}px, 45%)` }}
				title={title}
			>
				{minimal ? <span className="sr-only">{title}</span> : titleAction ?? title}
			</h1>
			<div ref={actions} className="flex max-w-[45%] items-center justify-end">
				{right}
			</div>
		</header>
	);
}
