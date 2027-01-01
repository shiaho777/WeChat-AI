import { AppLink } from "@/router/navigation";
import { localTime } from "@/services/privateFollowUp";
import type { ContactMemoryRecord } from "@/stateV2/contactMemory";
import { type Layer, layers, reviseMemory } from "@/stateV2/memoryLayers";
import { useState } from "react";
import { useTranslation } from "react-i18next";

export default function MemoryEditor({
	contact,
	record,
	records,
}: { contact: string; record: ContactMemoryRecord; records: ContactMemoryRecord[] }) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "continuity" });
	const edit = record.edits?.at(-1);
	const [open, setOpen] = useState(false);
	const [layer, setLayer] = useState<Layer>(record.layer ?? "original");
	const [correction, setCorrection] = useState(edit?.correction ?? "");
	const [importance, setImportance] = useState(edit?.importance ?? 1);
	const [expires, setExpires] = useState(edit?.expires ? localTime(edit.expires) : "");
	const [merged, setMerged] = useState(edit?.mergedInto ?? "");
	const [failed, setFailed] = useState(false);
	const save = async () => {
		const ok = await reviseMemory(
			contact,
			record.id,
			{
				layer,
				correction: correction.trim(),
				importance,
				expires: expires ? new Date(expires).getTime() : undefined,
				mergedInto: merged || undefined,
				at: Date.now(),
			},
			record.edits?.length ?? 0,
		).catch(() => false);
		setFailed(!ok);
		if (ok) setOpen(false);
	};
	return (
		<div className="mt-1 text-sm">
			<button
				type="button"
				aria-expanded={open}
				className="min-h-9 text-[#576b95]"
				onClick={() => setOpen(!open)}
			>
				{t(record.layer ?? "original")} · {t("correct")}
			</button>
			{record.superseded && (
				<span className="ml-2 text-neutral-500">
					{t(edit?.mergedInto ? "merged" : "superseded")}
				</span>
			)}
			{record.merged?.map((m) => (
				<AppLink key={m.id} to={m.href} className="block break-words py-1 text-[#576b95]">
					{t("merged")} · {m.originals[0]?.text}
				</AppLink>
			))}
			{edit?.expires && (
				<p className="text-xs">
					{t(record.expired ? "expired" : "expires")} {new Date(edit.expires).toLocaleString()}
				</p>
			)}
			{edit?.correction && <p className="break-words text-green-800">{edit.correction}</p>}
			{open && (
				<div className="space-y-2 rounded bg-wechatField p-3">
					<p className="text-neutral-600 text-xs">{t("privateRule")}</p>
					<div className="flex flex-wrap gap-2">
						<select
							className="min-h-9 rounded bg-white"
							aria-label={t("layer")}
							value={layer}
							onChange={(e) => setLayer(e.target.value as Layer)}
						>
							{layers.map((v) => (
								<option key={v} value={v}>
									{t(v)}
								</option>
							))}
						</select>
						<select
							className="min-h-9 rounded bg-white"
							aria-label={t("importance")}
							value={importance}
							onChange={(e) => setImportance(Number(e.target.value))}
						>
							{["low", "medium", "high"].map((v, i) => (
								<option key={v} value={i}>
									{t(v)}
								</option>
							))}
						</select>
					</div>
					<textarea
						maxLength={1000}
						className="w-full rounded p-2"
						value={correction}
						aria-label={t("correct")}
						placeholder={t("correctHint")}
						onChange={(e) => setCorrection(e.target.value)}
					/>
					<label className="block">
						{t("expires")}{" "}
						<input
							className="min-h-9 max-w-full"
							type="datetime-local"
							value={expires}
							onChange={(e) => setExpires(e.target.value)}
						/>
					</label>
					{record.source === "direct" && (
						<select
							className="min-h-10 w-full rounded bg-white"
							aria-label={t("merge")}
							value={merged}
							onChange={(e) => setMerged(e.target.value)}
						>
							<option value="">{t("merge")}</option>
							{records
								.filter(
									(item) =>
										item.id !== record.id &&
										item.source === "direct" &&
										!item.ignored &&
										!item.expired &&
										!item.superseded &&
										item.originals[0]?.text,
								)
								.sort((a, b) => b.at - a.at)
								.slice(0, 100)
								.map((item) => (
									<option key={item.id} value={item.id}>
										{item.originals[0].text.slice(0, 60)}
									</option>
								))}
						</select>
					)}
					{!!record.edits?.length && (
						<details>
							<summary>{t("versions")}</summary>
							{record.edits.map((v) => (
								<p key={v.at} className="break-words text-xs">
									{new Date(v.at).toLocaleString()} · {t(v.layer)} · {v.correction || t("original")}
								</p>
							))}
						</details>
					)}
					{failed && (
						<p role="alert" className="text-red-700">
							{t("invalid")}
						</p>
					)}
					<button
						className="min-h-9 rounded bg-wechatBrand px-4 text-white"
						type="button"
						onClick={() => void save()}
					>
						{i18n.t("base.save")}
					</button>
				</div>
			)}
		</div>
	);
}
