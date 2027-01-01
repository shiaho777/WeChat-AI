import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink as Link } from "@/router/navigation";
import { Switch } from "antd";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import ProfilePage from "../my/profile-edit/ProfilePage";
import { canManageRoom } from "./groupState";
import {
	type GroupMemory,
	type GroupRoom,
	groupMessagePath,
	groupPath,
	readGroupFollowUp,
	readGroupMemories,
	readGroupRoom,
	readGroupRooms,
	setGroupFollowUpsEnabled,
} from "./groupState";
import useGroupToday from "./useGroupToday";

type AgendaItem = { memory: GroupMemory; room: GroupRoom };
function AgendaSection({
	title,
	entries,
	today,
	showRoom,
}: { title: string; entries: AgendaItem[]; today: string; showRoom: boolean }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.group" });
	if (!entries.length) return null;
	return (
		<section className="space-y-2">
			<h2 className="px-4 font-medium text-neutral-700 text-sm">{title}</h2>
			<ul className="divide-y divide-black/5 bg-white">
				{entries.map(({ memory, room }) => {
					const source = memory.sourceSeqs.at(-1);
					const followUp = readGroupFollowUp(room, memory.id, memory.scheduledFor);
					const overdue =
						memory.status === "active" && memory.scheduledFor && memory.scheduledFor < today;
					return (
						<li key={`${room.id}:${memory.id}`} className="space-y-1.5 px-4 py-3">
							<div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-neutral-600 text-xs">
								{showRoom && (
									<Link
										className="text-wechatLink-1"
										to={`${groupPath}/${encodeURIComponent(room.id)}/agenda`}
									>
										{room.name}
									</Link>
								)}
								{memory.scheduledFor && (
									<time dateTime={memory.scheduledFor}>{memory.scheduledFor}</time>
								)}
								<span>{overdue ? t("agenda.overdue") : t(memory.status)}</span>
							</div>
							<h3 className="break-words font-medium">{memory.topic}</h3>
							<p className="whitespace-pre-wrap break-words text-neutral-700 text-sm">
								{memory.detail}
							</p>
							<div className="flex flex-wrap gap-x-4 text-sm text-wechatLink-1">
								{source && (
									<Link
										className="inline-flex min-h-9 items-center"
										to={groupMessagePath(room.id, source)}
									>
										{t("source")}
									</Link>
								)}
								{followUp?.seq && (
									<Link
										className="inline-flex min-h-9 items-center"
										to={groupMessagePath(room.id, followUp.seq)}
									>
										{t("agenda.viewFollowUp")}
									</Link>
								)}
							</div>
						</li>
					);
				})}
			</ul>
		</section>
	);
}

export default function GroupAgenda() {
	const { id = "" } = useParams();
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "wechatPage.group" });
	const calendar = !id;
	const query = useCallback(async () => {
		const rooms = id
			? [await readGroupRoom(id)].filter((room): room is GroupRoom => !!room)
			: await readGroupRooms();
		const all = await Promise.all(
			rooms.map(async (room) =>
				(await readGroupMemories(room.id)).map((memory) => ({ memory, room })),
			),
		);
		return { rooms, entries: all.flat() };
	}, [id]);
	const result = useLiveQueryResult(query);
	const [date, setDate] = useState("");
	const [saveError, setSaveError] = useState(false);
	const room = id ? result?.value?.rooms[0] : undefined;
	const today = useGroupToday();
	const entries = (result?.value?.entries ?? []).filter(
		({ memory }) => !date || memory.scheduledFor === date,
	);
	const scheduled = (entry: AgendaItem) => entry.memory.scheduledFor ?? "";
	const upcoming = entries
		.filter((item) => item.memory.status === "active" && scheduled(item) >= today)
		.sort((a, b) => scheduled(a).localeCompare(scheduled(b)));
	const pending = entries.filter((item) => !scheduled(item) && item.memory.status === "active");
	const history = entries
		.filter((item) => !upcoming.includes(item) && !pending.includes(item))
		.sort(
			(a, b) => scheduled(b).localeCompare(scheduled(a)) || b.memory.updatedAt - a.memory.updatedAt,
		);
	return (
		<ProfilePage
			title={t(calendar ? "agenda.calendar" : "agenda.title")}
			back={calendar ? "/wechat/my" : room ? `${groupPath}/${id}` : groupPath}
			flat
		>
			{result?.failed && (
				<p role="alert" className="px-4 py-5 text-red-700 text-sm">
					{t("loadError")}
				</p>
			)}
			{!calendar && result && !result.failed && !room && (
				<p className="px-4 py-5 text-neutral-600 text-sm">{t("notFound")}</p>
			)}
			{(calendar || room) && (
				<div className="space-y-4 py-3">
					{calendar && (
						<div className="flex min-h-14 items-center gap-3 bg-white px-4">
							<label htmlFor="agenda-day" className="flex-1">
								{t("agenda.day")}
							</label>
							<input
								id="agenda-day"
								type="date"
								value={date}
								onChange={(event) => setDate(event.target.value)}
							/>
							{date && (
								<button type="button" className="text-wechatLink-1" onClick={() => setDate("")}>
									{t("agenda.allDays")}
								</button>
							)}
						</div>
					)}
					{room && (
						<div className="space-y-1 bg-white px-4 py-2">
							<div className="flex min-h-10 items-center justify-between gap-3">
								<span>{t("agenda.followUps")}</span>
								<Switch
									aria-label={t("agenda.followUps")}
									disabled={!canManageRoom(room)}
									checked={room.followUpsEnabled !== false}
									onChange={(followUpsEnabled) => {
										setSaveError(false);
										void setGroupFollowUpsEnabled(room.id, followUpsEnabled).catch(() =>
											setSaveError(true),
										);
									}}
								/>
							</div>
							<p className="pb-1 text-neutral-600 text-xs">
								{room.enabled && room.circle
									? i18n.t("circles.agenda")
									: t(room.enabled ? "agenda.followUpsHelp" : "agenda.followUpsPaused")}
							</p>
							{saveError && (
								<p role="alert" className="text-red-700 text-sm">
									{t("saveError")}
								</p>
							)}
						</div>
					)}
					{room?.enabled && room.index.through < room.head && (
						<p className="px-4 text-neutral-600 text-xs">
							{t(room.index.failures ? "indexRetry" : "indexPending")}
						</p>
					)}
					{result?.value && !entries.length && (
						<p className="px-4 py-5 text-center text-neutral-600 text-sm">{t("agenda.empty")}</p>
					)}
					<AgendaSection
						title={t("agenda.upcoming")}
						entries={upcoming}
						today={today}
						showRoom={calendar}
					/>
					<AgendaSection
						title={t("agenda.undated")}
						entries={pending}
						today={today}
						showRoom={calendar}
					/>
					<AgendaSection
						title={t("agenda.history")}
						entries={history}
						today={today}
						showRoom={calendar}
					/>
				</div>
			)}
		</ProfilePage>
	);
}
