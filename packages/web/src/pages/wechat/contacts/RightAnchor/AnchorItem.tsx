import type { ComponentProps } from "react";
import { twJoin } from "tailwind-merge";

type Props = {
	active?: boolean;
};

const AnchorItem = ({ active, children, className, ...rest }: ComponentProps<"button"> & Props) => {
	return (
		<button
			type="button"
			className="grid min-h-0 flex-1 cursor-pointer place-items-center pr-2 pl-3"
			{...rest}
		>
			<div
				className={twJoin(
					"flex h-4 w-4 items-center justify-center rounded-full",
					active && "bg-wechatBrand text-white",
					className,
				)}
			>
				{children}
			</div>
		</button>
	);
};

export default AnchorItem;
