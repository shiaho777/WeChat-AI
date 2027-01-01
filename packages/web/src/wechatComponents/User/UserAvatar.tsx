import type { h } from "@/components/HashAssets";
import { useMediaSource } from "@/services/media";
import { portraitAvatar, portraitFromAvatar } from "@/services/portraits";
import { type IStateProfile, profileAtom } from "@/stateV2/profile";
import { useAtomValue } from "jotai";
import { type ComponentProps, memo, useState } from "react";
import { twMerge } from "tailwind-merge";

type AvatarImageProps = Omit<ComponentProps<typeof h.img>, "size"> & {
	name?: string;
	size?: "default" | "small" | "large" | "middle";
};

type UserAvatarProps = AvatarImageProps & {
	id: IStateProfile["id"];
	toProfile?: boolean;
};

const SIZE_MAP = {
	small: "h-9 w-9 rounded",
	default: "h-10 w-10 rounded",
	middle: "h-12 w-12 rounded",
	large: "h-16 w-16 rounded-md",
};

export const AvatarImage = ({
	name = "",
	size = "default",
	className,
	alt = "",
	onError,
	src: source,
	...rest
}: AvatarImageProps) => {
	const preset = portraitFromAvatar(source);
	const { url } = useMediaSource(preset ? portraitAvatar(preset) : source);
	const [unavailable, setUnavailable] = useState<string>();
	const dimensions = twMerge(SIZE_MAP[size], className);

	if (!url || url === unavailable) {
		return (
			<span
				className={twMerge(
					"grid flex-none place-items-center bg-[#e8e8e8] font-medium text-[#626262]",
					dimensions,
				)}
				role={alt ? "img" : undefined}
				aria-label={alt || undefined}
				aria-hidden={!alt || undefined}
				{...rest}
			>
				{Array.from(name.trim())[0] ?? "·"}
			</span>
		);
	}

	return (
		<img
			src={url}
			alt={alt}
			className={twMerge("object-cover object-center", dimensions)}
			onError={(event) => {
				setUnavailable(url);
				onError?.(event);
			}}
			{...rest}
		/>
	);
};

const UserAvatar = ({ id, src, ...props }: UserAvatarProps) => {
	const profile = useAtomValue(profileAtom(id));
	return (
		<AvatarImage
			{...props}
			name={profile?.remark || profile?.nickname}
			src={src ?? profile?.avatarInfo}
		/>
	);
};

export default memo(UserAvatar);
