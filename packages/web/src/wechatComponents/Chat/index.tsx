import type { ButtonHTMLAttributes, PropsWithChildren } from "react";

export function ChatComposerSurface({ children }: PropsWithChildren) {
	return (
		<div className="wx-input-surface wx-glass flex shrink-0 flex-col gap-2 p-1.5">{children}</div>
	);
}

export function ChatSendButton({
	type = "button",
	...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
	return (
		<button
			type={type}
			className="h-10 flex-none rounded-full bg-wechatBrand px-3 font-medium text-sm text-white disabled:opacity-50"
			{...props}
		/>
	);
}

export function EarlierMessagesButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
	return (
		<button
			type="button"
			className="mx-auto mb-2 block min-h-10 text-[#435d80] text-sm disabled:opacity-50"
			{...props}
		/>
	);
}
