import { MYSELF_ID } from "@/faker/wechat/user";
import { twMerge } from "tailwind-merge";
import UserAvatar from "./UserAvatar";

export default function GroupAvatar({
	memberIds,
	className,
}: { memberIds: string[]; className?: string }) {
	const members = [...new Set([MYSELF_ID, ...memberIds])].sort().slice(0, 9);
	return (
		<span
			aria-hidden="true"
			className={twMerge("wx-group-avatar size-10", className)}
			data-columns={members.length > 4 ? 3 : 2}
		>
			{members.map((id) => (
				<UserAvatar
					key={id}
					id={id}
					className="aspect-square size-auto min-w-0 rounded-[1px] text-[8px]"
				/>
			))}
		</span>
	);
}
