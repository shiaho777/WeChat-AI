import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink } from "@/router/navigation";
import { awayLimit, awayLimits } from "@/services/away";
import {
	defaultAddress,
	pairDevice,
	readDevice,
	removeDevice,
	setHostedOption,
} from "@/services/hostedLife";
import { worldSpeed } from "@/stateV2/world";
import { useAtom } from "jotai";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { agentAutomationSettingsAtom } from "../../characters/automationPreferences";
import { settingsEditorClass } from "./SettingsList";
import { button, panel } from "./continuityFields";

export default function OfflineLife() {
	const { t } = useTranslation(undefined, { keyPrefix: "offlineLife" });
	const { t: notify } = useTranslation(undefined, { keyPrefix: "notifications" });
	const [settings, set] = useAtom(agentAutomationSettingsAtom);
	const device = useLiveQueryResult(readDevice)?.value;
	const [url, address] = useState(defaultAddress);
	const [code, update] = useState("");
	const [busy, wait] = useState(false);
	const [error, fail] = useState("");
	const limit = awayLimit(settings.awayLimit);
	useEffect(() => {
		if (location.hash === "#offline-life")
			document.getElementById("offline-life")?.scrollIntoView();
	}, []);
	const run = async (
		moments?: boolean,
		option: "continuous" | "publicMoments" | "hostedSocial" | "hostedMoney" = "publicMoments",
	) => {
		wait(true);
		fail("");
		try {
			if (moments !== undefined) await setHostedOption(option, moments);
			else if (device) await removeDevice();
			else await pairDevice(url, code);
			update("");
		} catch (e) {
			fail(
				device
					? "retry"
					: e instanceof Error && e.message === "403"
						? "denied"
						: e instanceof Error && e.message === "address"
							? "invalid"
							: "failed",
			);
		} finally {
			wait(false);
		}
	};
	return (
		<section className={panel} id="offline-life">
			<div className="flex items-center justify-between">
				<h2 className="font-medium text-base">{t("title")}</h2>
				<AppLink className="text-[#576b95]" to="/wechat/my/settings/worlds">
					{t("log")} ›
				</AppLink>
			</div>
			{device && (
				<div className="space-y-2 rounded-xl bg-black/[0.03] p-3">
					<label className="flex min-h-9 items-center justify-between gap-3 font-medium text-sm">
						{t("continuous")}
						<input
							type="checkbox"
							role="switch"
							aria-checked={!!device.continuous}
							checked={!!device.continuous}
							disabled={busy}
							onChange={async (e) => {
								if (e.target.checked && !limit) set((s) => ({ ...s, awayLimit: 3 }));
								await run(e.target.checked, "continuous");
							}}
							className="size-5 accent-[#07c160]"
						/>
					</label>
					<p className="text-[13px] text-neutral-600 leading-5">{t("continuousHint")}</p>
					{error && (
						<p role="alert" className="text-red-700">
							{t(error)}
						</p>
					)}
					{device.continuous && (
						<p
							role="status"
							className={device.error ? "text-red-700 text-xs" : "text-green-700 text-xs"}
						>
							{device.error
								? t("retry")
								: !limit || settings.paused || worldSpeed() !== 1
									? t("paused")
									: device.from
										? t("live", { value: new Set(device.slots?.map((s) => s.actor)).size })
										: t("waiting")}
						</p>
					)}
				</div>
			)}
			{!device?.continuous && (
				<>
					<p className="text-[13px] text-neutral-600 leading-5">{t("hint")}</p>
					<div
						role="group"
						aria-label={t("maximum")}
						className="grid grid-cols-4 gap-1 rounded-lg bg-black/5 p-1"
					>
						{awayLimits.map((n) => (
							<button
								key={n}
								type="button"
								className="min-h-9 rounded-md text-neutral-600 aria-pressed:bg-white aria-pressed:text-green-700 aria-pressed:shadow-sm"
								aria-pressed={limit === n}
								onClick={() => set((s) => ({ ...s, awayLimit: n }))}
							>
								{n ? t("times", { value: n }) : t("off")}
							</button>
						))}
					</div>
				</>
			)}
			<AppLink
				to="/wechat/my/settings/notifications"
				className="flex min-h-10 items-center justify-between text-sm text-wechatLink-1"
			>
				<span>{notify("title")}</span>
				<span>{device?.push && !device.push.expired ? notify("on") : notify("configure")} ›</span>
			</AppLink>
			<details
				className="border-black/5 border-t"
				open={location.hash === "#offline-life" || undefined}
			>
				<summary className="cursor-pointer pt-3 text-[#50668a]">
					{device ? t("hosted") : t("connect")}
				</summary>
				<div className="mt-3 space-y-3">
					<p className="text-[13px] text-neutral-600 leading-5">{t("consent")}</p>
					{device ? (
						<>
							<p className="break-all text-neutral-600 text-xs">{device.address}</p>
							<label className="flex items-center justify-between gap-3 text-sm">
								{t("publicMoments")}
								<input
									type="checkbox"
									role="switch"
									aria-checked={!!device.publicMoments}
									className="size-5 accent-[#07c160]"
									disabled={busy}
									checked={!!device.publicMoments}
									onChange={(e) => run(e.target.checked)}
								/>
							</label>
							<p className="text-[13px] text-neutral-600 leading-5">{t("momentsHint")}</p>
							{(["hostedSocial", "hostedMoney"] as const).map((key) => (
								<div key={key} className="border-black/5 border-t pt-2">
									<label className="flex items-center justify-between gap-3 text-sm">
										{t(key)}
										<input
											type="checkbox"
											role="switch"
											aria-checked={!!device[key]}
											className="size-5 accent-[#07c160]"
											disabled={busy}
											checked={!!device[key]}
											onChange={(e) => run(e.target.checked, key)}
										/>
									</label>
									<p className="mt-2 text-[13px] text-neutral-600 leading-5">{t(`${key}Hint`)}</p>
								</div>
							))}
							{!device.continuous && (
								<p role="status" className="text-[13px]">
									{device.error
										? t("retry")
										: !limit || settings.paused || worldSpeed() !== 1
											? t("paused")
											: device.from
												? t("planned", {
														value: device.slots?.length ?? 0,
														at: new Date(device.from).toLocaleTimeString(),
													})
												: t("waiting")}
								</p>
							)}
						</>
					) : (
						<>
							<input
								type="url"
								aria-label={t("address")}
								placeholder={t("address")}
								value={url}
								autoComplete="off"
								className={settingsEditorClass}
								onChange={(e) => address(e.target.value)}
							/>
							<input
								type="password"
								aria-label={t("code")}
								autoComplete="off"
								value={code}
								placeholder={t("code")}
								onChange={(e) => update(e.target.value)}
								className={settingsEditorClass}
							/>
						</>
					)}
					{!device && error && (
						<p role="alert" className="text-red-700">
							{t(error)}
						</p>
					)}
					<button
						type="button"
						disabled={busy || (!device && (!code || !url || !limit || settings.paused))}
						className={device ? "min-h-10 text-red-700" : button}
						onClick={() => run()}
					>
						{busy ? t("waiting") : device ? t("remove") : t("allow")}
					</button>
				</div>
			</details>
		</section>
	);
}
