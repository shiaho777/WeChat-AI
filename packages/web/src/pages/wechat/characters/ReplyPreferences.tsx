import type { IRoleplaySettings } from "@/stateV2/profile";
import { useTranslation } from "react-i18next";

export default function ReplyPreferences<T extends IRoleplaySettings>({
	value,
	onChange,
}: { value: T; onChange: (value: T) => void }) {
	const { t } = useTranslation();
	const mode = value.replyMode ?? "instant";
	return (
		<fieldset className="space-y-2">
			<legend>{t("start.rhythm")}</legend>
			<div className="flex gap-1 rounded-lg bg-wechatSurface p-1">
				{(["instant", "pause", "manual"] as const).map((key) => (
					<button
						type="button"
						key={key}
						aria-pressed={mode === key}
						className="min-h-10 flex-1 rounded-md px-1 text-sm aria-pressed:bg-white aria-pressed:font-medium aria-pressed:text-wechatBrand aria-pressed:shadow-sm"
						onClick={() => onChange({ ...value, replyMode: key })}
					>
						{t(`start.${key}`)}
					</button>
				))}
			</div>
			{mode === "pause" && (
				<label className="flex items-center gap-2 text-sm">
					<input
						className="min-w-0 flex-1 accent-wechatBrand"
						aria-label={t("start.delay")}
						type="range"
						min="1"
						max="12"
						step="1"
						value={value.replyDelay ?? 3}
						onChange={(e) => onChange({ ...value, replyDelay: Number(e.target.value) })}
					/>
					<span>{t("start.seconds", { n: value.replyDelay ?? 3 })}</span>
				</label>
			)}
			<p className="text-neutral-500 text-xs leading-relaxed">{t(`start.${mode}Help`)}</p>
		</fieldset>
	);
}
