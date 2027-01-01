import useLiveQueryResult from "@/db/useLiveQueryResult";
import { type Rate, readLedger, setRate } from "@/services/agentUsage";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { settingsEditorClass as field } from "./SettingsList";
import { type Person, button, panel } from "./continuityFields";

export default function Usage({ people }: { people: Person[] }) {
	const { t } = useTranslation(undefined, { keyPrefix: "continuity" });
	const ledger = useLiveQueryResult(readLedger);
	const [actor, setActor] = useState("");
	const [model, setModel] = useState("");
	const [today, setToday] = useState(false);
	if (!ledger) return null;
	if (!ledger.value)
		return (
			<p className={panel} role="alert">
				{t("invalid")}
			</p>
		);
	const { entries, recent, rates } = ledger.value;
	const day = new Date().toLocaleDateString("sv-SE");
	const models = [...new Set(entries.map((e) => e.model))];
	const visible = (r: { actor: string; model: string }) =>
		(!actor || r.actor === actor) && (!model || r.model === model);
	const rows = entries.filter((e) => visible(e) && (!today || day === e.day));
	const name = (id: string) => people.find((p) => p.id === id)?.name ?? t("other");
	const totals = rows.reduce(
		(a, e) => {
			const rate = rates[e.model];
			a.calls += e.calls;
			a.failures += e.failures;
			a.input += e.input;
			a.output += e.output;
			a.missing += e.missing;
			if (rate) a.cost += (e.input * rate.input + e.output * rate.output) / 1000000;
			else a.unpriced += e.calls;
			return a;
		},
		{ calls: 0, failures: 0, input: 0, output: 0, missing: 0, cost: 0, unpriced: 0 },
	);
	return (
		<>
			<section className={panel}>
				<select
					className={field}
					aria-label={t("actor")}
					value={actor}
					onChange={(e) => setActor(e.target.value)}
				>
					<option value="">{t("allActors")}</option>
					{[...new Set(entries.map((e) => e.actor))].filter(Boolean).map((id) => (
						<option key={id} value={id}>
							{name(id)}
						</option>
					))}
				</select>
				<select
					className={field}
					aria-label={t("model")}
					value={model}
					onChange={(e) => setModel(e.target.value)}
				>
					<option value="">{t("allModels")}</option>
					{models.map((m) => (
						<option key={m}>{m}</option>
					))}
				</select>
				<label className="flex gap-2">
					<input type="checkbox" checked={today} onChange={(e) => setToday(e.target.checked)} />
					{t("today")}
				</label>
				<p>
					{t("calls")} {totals.calls} · {t("failed")} {totals.failures}
				</p>
				<p>
					{t("input")} {totals.input} · {t("output")} {totals.output} Token
				</p>
				<h2 className="font-medium text-lg">
					{t("estimated")}{" "}
					{totals.calls === totals.unpriced ||
					(totals.missing === totals.calls && !totals.input && !totals.output)
						? "—"
						: `¥${totals.cost.toFixed(6)}`}
				</h2>
				<p>
					{t("missing")} {totals.missing} · {t("unpriced")} {totals.unpriced}
				</p>
				<p className="text-neutral-600 text-xs">{t("estimateHint")}</p>
			</section>
			{models
				.filter((m) => !model || m === model)
				.map((m) => (
					<Pricing key={m} model={m} rate={rates[m]} />
				))}
			<section className={panel}>
				<h2>{t("recent")}</h2>
				{recent
					.filter(
						(r) => visible(r) && (!today || new Date(r.at).toLocaleDateString("sv-SE") === day),
					)
					.map((r) => (
						<article
							key={r.at + r.actor + r.task + r.model}
							className="space-y-1 break-words border-black/5 border-t pt-2"
						>
							<p>
								{name(r.actor)} · {t(r.task, { defaultValue: r.task })} · {t(r.result)}{" "}
								{r.reason && t(r.reason)}
							</p>
							<p className="text-neutral-600 text-xs">
								{r.model} · {t("input")} {r.input ?? "—"} / {t("output")} {r.output ?? "—"} ·{" "}
								{r.elapsed} ms · {new Date(r.at).toLocaleString()}
							</p>
						</article>
					))}
			</section>
		</>
	);
}
function Pricing({ model, rate }: { model: string; rate?: Rate }) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "continuity" });
	const [result, setResult] = useState("");
	return (
		<form
			className={panel}
			onSubmit={async (e) => {
				e.preventDefault();
				const data = new FormData(e.currentTarget);
				try {
					await setRate(model, {
						input: Number(data.get("input")),
						output: Number(data.get("output")),
					});
					setResult("saved");
				} catch {
					setResult("invalid");
				}
			}}
		>
			<p className="break-words font-medium">{model}</p>
			<p>{t("prices")}</p>
			<div className="flex gap-2">
				{(["input", "output"] as const).map((k) => (
					<label className="min-w-0" key={k}>
						{t(k)}
						<input
							className={field}
							type="number"
							step="any"
							min="0"
							required
							name={k}
							defaultValue={rate?.[k]}
							onChange={() => setResult("")}
						/>
					</label>
				))}
			</div>
			<button type="submit" className={button}>
				{i18n.t("base.save")}
			</button>{" "}
			{result && <span role="status">{t(result)}</span>}
		</form>
	);
}
