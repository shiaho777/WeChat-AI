import { AppLink } from "@/router/navigation";
import { conversationMessagePath } from "@/router/paths";
import {
	type FollowUpChange,
	type PrivateFollowUp,
	type Repeat,
	changeFollowUp,
	dueAt,
	finishPlan,
	localTime,
	repetitions,
} from "@/services/privateFollowUp";
import { worldNow } from "@/stateV2/world";
import { nanoid } from "nanoid";
import { useState } from "react";
import { useTranslation } from "react-i18next";

export function PlanFields({
	date,
	repeat,
	onDate,
	onRepeat,
}: {
	date: string;
	repeat: Repeat;
	onDate: (value: string) => void;
	onRepeat: (value: Repeat) => void;
}) {
	const { t } = useTranslation(undefined, { keyPrefix: "continuity" });
	return (
		<div className="my-2 flex flex-wrap gap-2">
			<input
				className="min-h-10 min-w-0 rounded bg-wechatField px-2"
				type="datetime-local"
				aria-label={t("time")}
				value={date}
				onChange={(e) => onDate(e.target.value)}
			/>
			<select
				className="min-h-10 rounded bg-wechatField px-2"
				aria-label={t("repeat")}
				value={repeat}
				onChange={(e) => onRepeat(e.target.value as Repeat)}
			>
				{repetitions.map((v) => (
					<option key={v} value={v}>
						{t(v)}
					</option>
				))}
			</select>
		</div>
	);
}

export function PlanControls({ plan }: { plan: PrivateFollowUp }) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "continuity" });
	const [editing, setEditing] = useState(false);
	const [date, setDate] = useState(localTime(plan.at));
	const [repeat, setRepeat] = useState(plan.repeat ?? "once");
	const [error, setError] = useState(false);
	const save = async (change: FollowUpChange) => {
		const ok = await changeFollowUp(plan.characterId, change).catch(() => false);
		setError(!ok);
		if (ok) setEditing(false);
	};
	const modify = (at: number, cycle: Repeat) => {
		if (!Number.isFinite(at) || at <= worldNow()) {
			setError(true);
			return;
		}
		void save({
			expected: plan.id,
			revision: plan.revision ?? 0,
			next: {
				...plan,
				id: nanoid(),
				at,
				day: undefined,
				repeat: cycle,
				series: plan.series ?? plan.id,
				notBefore: undefined,
				revision: 0,
			},
		});
	};
	return (
		<div className="space-y-1 border-black/5 border-t bg-white px-4 py-3 text-sm">
			<p className="text-neutral-600 text-xs">
				{new Date(plan.at).toLocaleString()} · {t(plan.repeat ?? "once")} ·{" "}
				{t(plan.state ?? (plan.at < worldNow() ? "overdue" : "pending"))}
			</p>
			<AppLink
				className="block break-words py-1 text-[#576b95]"
				to={conversationMessagePath(plan.characterId, plan.sourceId)}
			>
				{plan.quote}
			</AppLink>
			{!plan.state && (
				<>
					{plan.notBefore && plan.notBefore > worldNow() && (
						<p>
							{t("retry")} {new Date(dueAt(plan)).toLocaleString()}
						</p>
					)}
					{editing && (
						<PlanFields date={date} repeat={repeat} onDate={setDate} onRepeat={setRepeat} />
					)}
					<div className="flex flex-wrap gap-x-4 text-[#576b95]">
						<button
							type="button"
							className="min-h-9"
							onClick={() =>
								editing ? modify(new Date(date).getTime(), repeat) : setEditing(true)
							}
						>
							{editing ? i18n.t("base.save") : t("move")}
						</button>
						<button
							type="button"
							onClick={() => modify(Math.max(worldNow(), plan.at) + 3600000, plan.repeat ?? "once")}
						>
							{t("snooze")}
						</button>
						<button type="button" onClick={() => void save(finishPlan(plan, "completed"))}>
							{t("finish")}
						</button>
						<button type="button" onClick={() => void save(finishPlan(plan, "cancelled"))}>
							{i18n.t("wechatPage.agent.cancelFollowUp")}
						</button>
					</div>
				</>
			)}
			{error && (
				<p role="alert" className="text-red-700">
					{t("invalid")}
				</p>
			)}
		</div>
	);
}
