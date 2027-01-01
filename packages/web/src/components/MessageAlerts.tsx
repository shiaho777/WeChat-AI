import { localSettings, notificationsQuiet } from "@/pages/wechat/characters/automationPreferences";
import { useAppNavigate } from "@/router/navigation";
import { conversationPath } from "@/router/paths";
import { type Incoming, backgroundReply, bannerAtom, openNotice } from "@/services/notifications";
import { clearReadNotices } from "@/services/pushPrefs";
import { dialogueListAtom } from "@/stateV2/dialogueList";
import { getModeValueSnapshot } from "@/stateV2/mode";
import { getProfileValueSnapshot } from "@/stateV2/profile";
import { visibleUnreadCountAtom } from "@/stateV2/unreadCount";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { useAtomValue } from "jotai";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";

export default function MessageAlerts() {
	const { t } = useTranslation(undefined, { keyPrefix: "notifications" });
	const enabled = useAtomValue(bannerAtom);
	const chats = useAtomValue(dialogueListAtom);
	const unread = useAtomValue(visibleUnreadCountAtom);
	const navigate = useAppNavigate();
	const route = useLocation();
	const [banner, setBanner] = useState<Incoming>();
	const [notice, setNotice] = useState("");
	const [status, setStatus] = useState("");
	const lastMuted = useRef("");
	useEffect(() => {
		const muted = JSON.stringify(chats.filter((c) => c.isMuted).map((c) => c.friendId));
		if (lastMuted.current && lastMuted.current !== muted)
			window.dispatchEvent(new Event("life-change"));
		lastMuted.current = muted;
		void clearReadNotices(
			new Set(chats.filter((c) => !c.unreadMarkNumber || c.isMuted).map((c) => c.friendId)),
		).catch(() => {});
	}, [chats]);
	useEffect(() => {
		if (
			"setAppBadge" in navigator &&
			"Notification" in window &&
			Notification.permission === "granted"
		) {
			void (unread ? navigator.setAppBadge(unread) : navigator.clearAppBadge()).catch(() => {});
		}
	}, [unread]);
	useEffect(() => {
		const incoming = (event: Event) => {
			const data = (event as CustomEvent<Incoming>).detail;
			const prefs = localSettings();
			if (
				getModeValueSnapshot() !== "preview" ||
				prefs.paused ||
				notificationsQuiet(Date.now(), prefs.quiet)
			)
				return;
			if (document.hidden) void backgroundReply(data).catch(() => {});
			else if (enabled) setBanner(data);
		};
		const receive = (event: MessageEvent) => {
			if (event.data?.type !== "small-iphone-notice" || event.origin !== location.origin) return;
			event.ports[0]?.postMessage(true);
			setNotice(event.data.ref);
		};
		window.addEventListener("character-message", incoming);
		navigator.serviceWorker?.addEventListener("message", receive);
		return () => {
			window.removeEventListener("character-message", incoming);
			navigator.serviceWorker?.removeEventListener("message", receive);
		};
	}, [enabled]);
	useEffect(() => {
		if (!route.hash.startsWith("#notice=")) return;
		const ref = route.hash.slice(8);
		navigate(route.pathname + route.search, { replace: true });
		if (/^[\w-]{12,64}\.(test|[\w-]{12,64})$/.test(ref)) setNotice(ref);
	}, [route, navigate]);
	useEffect(() => {
		if (!notice) return;
		const job = new AbortController();
		setBanner(undefined);
		setStatus("receiving");
		openNotice(notice, job.signal)
			.then((path) => {
				if (job.signal.aborted) return;
				setStatus("");
				setNotice("");
				const editor = document.activeElement;
				if (editor instanceof HTMLElement && editor.isContentEditable) editor.blur();
				navigate(path, { state: { replyFromNotice: true } });
			})
			.catch((e) => {
				if (job.signal.aborted) return;
				setStatus(e.message === "offline" ? "offline" : "unavailable");
				setNotice("");
			});
		return () => job.abort();
	}, [notice, navigate]);
	useEffect(() => {
		if ((!banner && !status) || status === "receiving") return;
		const timer = window.setTimeout(() => {
			setBanner(undefined);
			setStatus("");
		}, 5200);
		return () => window.clearTimeout(timer);
	}, [banner, status]);
	const actor = banner && getProfileValueSnapshot(banner.actor);
	const chat = banner && chats.find((c) => c.friendId === banner.actor);
	const show =
		enabled &&
		banner &&
		actor &&
		!chat?.isMuted &&
		!!chat?.unreadMarkNumber &&
		route.pathname !== conversationPath(banner.actor);
	if (!status && !show) return null;
	return (
		<div
			role="status"
			className="absolute inset-x-3 top-[max(12px,env(safe-area-inset-top))] z-[1100] flex min-h-16 items-center gap-2 rounded-2xl border border-black/5 bg-white px-3 py-2 shadow-lg"
		>
			{status ? (
				<span className="flex-1 text-sm">{t(status)}</span>
			) : (
				show && (
					<button
						className="flex min-w-0 flex-1 items-center gap-3 text-left"
						type="button"
						onClick={() => {
							setBanner(undefined);
							navigate(conversationPath(banner.actor), { state: { replyFromNotice: true } });
						}}
					>
						<UserAvatar id={banner.actor} className="size-10 shrink-0 rounded-lg" />
						<span className="min-w-0 flex-1">
							<span className="block truncate font-medium">{actor.remark || actor.nickname}</span>
							<span className="block truncate text-neutral-600 text-sm">{banner.body}</span>
						</span>
					</button>
				)
			)}
			<button
				type="button"
				className="size-9 text-neutral-500 text-xl"
				aria-label={t("dismiss")}
				onClick={() => {
					setBanner(undefined);
					setNotice("");
					setStatus("");
				}}
			>
				×
			</button>
		</div>
	);
}
