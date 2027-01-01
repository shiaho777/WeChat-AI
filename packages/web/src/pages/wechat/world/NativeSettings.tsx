import { AppLink } from "@/router/navigation";
import { enableNative, nativeEnabled, nativeInfo } from "@/services/nativeCalls";
import { native, nativePlatform } from "@/services/nativeVoice";
import { Switch } from "antd";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

export default function NativeSettings() {
	const { t } = useTranslation(undefined, { keyPrefix: "nativeCalls" });
	const [, update] = useState(0);
	useEffect(() => {
		const refresh = () => update((i) => i + 1);
		window.addEventListener("native-state", refresh);
		return () => window.removeEventListener("native-state", refresh);
	}, []);
	if (!nativePlatform) return null;
	const { status, detail } = nativeInfo();
	const on = nativeEnabled();
	return (
		<section className="bg-white p-4 text-base text-black">
			<div className="flex items-center justify-between">
				{t("title")}
				<Switch
					aria-label={t("title")}
					checked={on}
					onChange={(v) => {
						enableNative(v);
						update((i) => i + 1);
					}}
				/>
			</div>
			<p className="mt-2 text-black/55 text-xs">{t(nativePlatform)}</p>
			{on && (
				<div className="mt-2 flex flex-col items-start gap-2 text-[#576b95] text-sm">
					{!status.enabled && (
						<button type="button" onClick={() => native("permissions")}>
							{t("allow")}
						</button>
					)}
					{status.exact === false && (
						<button type="button" onClick={() => native("exact")}>
							{t("exact")}
						</button>
					)}
					{status.full === false && (
						<button type="button" onClick={() => native("full")}>
							{t("full")}
						</button>
					)}
					{detail === "pair" && (
						<AppLink to="/wechat/my/settings/agents#offline-life">{t("pair")}</AppLink>
					)}
					{detail === "token" && <span>{t("token")}</span>}
					{detail === "error" && (
						<button type="button" onClick={() => enableNative(true)}>
							{t("error")}
						</button>
					)}
				</div>
			)}
		</section>
	);
}
