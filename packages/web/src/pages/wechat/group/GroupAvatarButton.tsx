import { AppLink } from "@/router/navigation";
import { friendPath } from "@/router/paths";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
export default function GroupAvatarButton({
	id,
	name,
	mention,
}: { id: string; name: string; mention?: () => void }) {
	const { t } = useTranslation();
	const press = useRef<{ x: number; y: number; timer: number }>();
	const held = useRef(false);
	const stop = () => {
		window.clearTimeout(press.current?.timer);
		press.current = undefined;
	};
	useEffect(() => stop, []);
	return (
		<AppLink
			to={friendPath(id)}
			aria-label={t("daily.card", { name })}
			className="wx-group-face"
			title={mention ? t("socialUI.mention", { name }) : name}
			onPointerDown={(e) => {
				e.stopPropagation();
				stop();
				held.current = false;
				if (!mention || !e.isPrimary || e.button !== 0) return;
				press.current = {
					x: e.clientX,
					y: e.clientY,
					timer: window.setTimeout(() => {
						held.current = true;
						mention();
					}, 460),
				};
			}}
			onPointerMove={(e) => {
				const start = press.current;
				if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 9) stop();
			}}
			onPointerLeave={stop}
			onPointerCancel={stop}
			onPointerUp={stop}
			onContextMenu={(e) => {
				e.stopPropagation();
				e.preventDefault();
				stop();
				if (!held.current) mention?.();
				held.current = true;
			}}
			onClick={(e) => {
				if (held.current && e.detail) e.preventDefault();
			}}
		>
			<UserAvatar id={id} className="size-10 rounded-[10px]" />
		</AppLink>
	);
}
