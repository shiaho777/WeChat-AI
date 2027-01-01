import { saveImageToDB } from "@/db";
import { AvatarImage } from "@/wechatComponents/User/UserAvatar";
import { CameraFilled } from "@ant-design/icons";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

export default function AvatarPicker({
	name,
	value,
	change,
	busy,
}: {
	name: string;
	value: string;
	change: (value: string) => void;
	busy: (value: boolean) => void;
}) {
	const input = useRef<HTMLInputElement>(null);
	const { t } = useTranslation();
	const [failed, setFailed] = useState(false);
	const selecting = useRef(false);
	const choose = async (file: File) => {
		if (selecting.current) return;
		selecting.current = true;
		busy(true);
		setFailed(false);
		try {
			if (!file.type.startsWith("image/") || file.size > 10 * 1024 * 1024) throw new Error();
			const url = URL.createObjectURL(file);
			try {
				const image = new Image();
				image.src = url;
				await image.decode();
			} finally {
				URL.revokeObjectURL(url);
			}
			change(await saveImageToDB(file));
		} catch {
			setFailed(true);
		} finally {
			selecting.current = false;
			busy(false);
		}
	};
	return (
		<div className="shrink-0">
			<input
				hidden
				type="file"
				accept="image/*"
				ref={input}
				onChange={(e) => {
					const file = e.target.files?.[0];
					e.target.value = "";
					if (file) void choose(file);
				}}
			/>
			<button
				type="button"
				className="relative block"
				aria-label={t("start.avatar")}
				onClick={() => input.current?.click()}
			>
				<AvatarImage size="large" src={value} name={name || "＋"} className="rounded-xl text-2xl" />
				<CameraFilled className="-bottom-1 -right-1 absolute rounded-full border-2 border-white bg-wechatBrand p-1 text-white text-xs" />
			</button>
			{failed && (
				<p role="alert" className="mt-1 max-w-24 text-red-600 text-xs">
					{t("wechatPage.my.profile.avatarInvalid")}
				</p>
			)}
		</div>
	);
}
