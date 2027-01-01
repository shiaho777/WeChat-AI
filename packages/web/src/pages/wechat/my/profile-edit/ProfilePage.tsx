import { AppLink as Link } from "@/router/navigation";
import { flatDividerClass, flatIconClass, flatRowClass } from "@/wechatComponents/Page/GroupedList";
import { RightOutlined } from "@ant-design/icons";
import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import type { LinkProps } from "react-router-dom";
import { twJoin } from "tailwind-merge";
import SettingsHeader from "../settings/SettingsHeader";

export const profilePath = "/wechat/my/profile-edit";

export const profileFieldClass = "block space-y-1 text-sm";
export { flatRowClass, flatDividerClass, flatIconClass } from "@/wechatComponents/Page/GroupedList";

export function ProfileRow({
	to,
	onClick,
	label,
	value,
	wrapValue,
	description,
	truncateDescription,
	disabled,
	icon,
	state,
}: (
	| { to: string; state?: LinkProps["state"]; onClick?: never; disabled?: never }
	| { to?: never; state?: never; onClick: () => void; disabled?: boolean }
) & {
	label: string;
	value?: ReactNode;
	wrapValue?: boolean;
	description?: string;
	truncateDescription?: boolean;
	icon?: ReactNode;
	flat?: boolean;
}) {
	const className = twJoin(
		flatRowClass,
		flatDividerClass,
		"text-left active:bg-wechatPressed disabled:opacity-50",
		icon ? "after:left-[52px]" : "after:left-4",
	);
	const content = (
		<>
			{icon && (
				<span aria-hidden="true" className={flatIconClass}>
					{icon}
				</span>
			)}
			<span className="min-w-0 flex-1 break-words">
				{label}
				{description && (
					<span
						className={twJoin(
							"mt-1 block text-black/50 text-sm",
							truncateDescription && "truncate",
						)}
						title={truncateDescription ? description : undefined}
					>
						{description}
					</span>
				)}
			</span>
			{value && (
				<span
					className={twJoin(
						"max-w-[55%] text-right text-[15px] text-black/55",
						wrapValue ? "min-w-0 break-words" : "truncate",
					)}
				>
					{value}
				</span>
			)}
			<span
				className="grid size-4 shrink-0 place-items-center text-black/35 text-xs"
				aria-hidden="true"
			>
				<RightOutlined />
			</span>
		</>
	);
	return to === undefined ? (
		<button type="button" onClick={onClick} disabled={disabled} className={className}>
			{content}
		</button>
	) : (
		<Link to={to} state={state} className={className}>
			{content}
		</Link>
	);
}

export default function ProfilePage({
	title,
	back = profilePath,
	save,
	disabled,
	action,
	saveLabel,
	bottomSave,
	white,
	flat,
	children,
}: {
	title: string;
	back?: string;
	save?: () => void;
	disabled?: boolean;
	action?: ReactNode;
	saveLabel?: string;
	bottomSave?: boolean;
	white?: boolean;
	flat?: boolean;
	children: ReactNode;
}) {
	const { t } = useTranslation();
	const formId = useId();
	const bodyClass = twJoin(
		"min-h-0 flex-1 overflow-y-auto",
		!flat && "py-2",
		white ? "bg-white" : "bg-wechatSurface",
	);
	const saveButton = save && (
		<button
			type="submit"
			form={formId}
			disabled={disabled}
			className={`rounded-lg bg-wechatBrand px-4 font-medium text-sm text-white disabled:bg-black/5 disabled:text-black/35 ${bottomSave ? "mx-auto block min-h-11 w-full max-w-64" : "mr-3 min-h-8 justify-self-end"}`}
		>
			{saveLabel ?? t("base.save")}
		</button>
	);
	return (
		<>
			<SettingsHeader
				white={white}
				title={title}
				back={back}
				right={action ?? (!bottomSave ? saveButton : undefined)}
			/>
			{save ? (
				<form
					id={formId}
					className={bodyClass}
					onSubmit={(event) => {
						event.preventDefault();
						if (!disabled) save();
					}}
				>
					{children}
					{bottomSave && <div className="px-4 pt-6 pb-4">{saveButton}</div>}
				</form>
			) : (
				<div className={bodyClass}>{children}</div>
			)}
		</>
	);
}
