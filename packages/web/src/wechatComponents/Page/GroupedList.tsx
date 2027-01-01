import type { ReactNode } from "react";
import { twJoin } from "tailwind-merge";

export const flatRowClass = "relative flex min-h-14 w-full items-center gap-3 bg-white px-4 py-2";
export const flatDividerClass =
	"after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:h-px after:origin-bottom after:scale-y-50 after:bg-black/20 last:after:hidden";
export const flatIconClass =
	"grid size-6 shrink-0 place-items-center text-xl leading-none [&_svg]:block";

export const settingsNoteClass = "space-y-1 px-4 py-2 text-neutral-600 text-xs leading-relaxed";

export function SettingsGroup({
	title,
	footer,
	children,
}: { title?: ReactNode; footer?: ReactNode; children: ReactNode }) {
	return (
		<section>
			{title && <h2 className="px-4 pt-1 pb-2 text-neutral-600 text-sm">{title}</h2>}
			<div className="bg-white">{children}</div>
			{footer && <div className={settingsNoteClass}>{footer}</div>}
		</section>
	);
}

export function SettingsRow({
	label,
	description,
	control,
	controlClassName,
	icon,
	htmlFor,
	divider = true,
}: {
	label: ReactNode;
	description?: ReactNode;
	control?: ReactNode;
	controlClassName?: string;
	icon?: ReactNode;
	htmlFor?: string;
	divider?: boolean;
}) {
	const text = (
		<>
			{label}
			{description && <span className="mt-1 block text-neutral-500 text-[13px] leading-snug">{description}</span>}
		</>
	);
	const textClass = "min-w-0 flex-1 break-words leading-snug";
	return (
		<div
			className={twJoin(
				flatRowClass,
				divider && flatDividerClass,
				divider && (icon ? "after:left-[60px]" : "after:left-4"),
			)}
		>
			{icon && <span className="grid size-8 shrink-0 place-items-center">{icon}</span>}
			{htmlFor ? (
				<label className={textClass} htmlFor={htmlFor}>
					{text}
				</label>
			) : (
				<div className={textClass}>{text}</div>
			)}
			{control && (
				<div
					className={twJoin(
						"flex min-w-0 max-w-[60%] shrink-0 items-center justify-end gap-2",
						controlClassName,
					)}
				>
					{control}
				</div>
			)}
		</div>
	);
}
