import SearchIcon from "@/assets/search-outlined.svg?react";
import type { ReactNode, Ref } from "react";
import { twJoin } from "tailwind-merge";

export default function SearchField({
	label,
	value,
	onChange,
	white,
	trailing,
	maxLength,
	inputRef,
}: {
	label: string;
	value: string;
	onChange: (value: string) => void;
	white?: boolean;
	trailing?: ReactNode;
	maxLength?: number;
	inputRef?: Ref<HTMLInputElement>;
}) {
	return (
		<div
			className={twJoin(
				"flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-md px-3 focus-within:ring-1 focus-within:ring-black/15",
				white ? "bg-white" : "bg-wechatField",
			)}
		>
			<SearchIcon aria-hidden="true" fill="#767676" className="size-4 shrink-0" />
			<input
				ref={inputRef}
				type="search"
				value={value}
				maxLength={maxLength}
				aria-label={label}
				placeholder={label}
				onChange={(event) => onChange(event.target.value)}
				className={twJoin(
					"min-h-10 min-w-0 flex-1 appearance-none bg-transparent text-base outline-none",
					trailing && "[&::-webkit-search-cancel-button]:hidden",
				)}
			/>
			{trailing}
		</div>
	);
}
