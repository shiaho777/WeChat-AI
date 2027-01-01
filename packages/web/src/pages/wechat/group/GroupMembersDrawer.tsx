import type { IStateProfile } from "@/stateV2/profile";
import { DownOutlined, LeftOutlined } from "@ant-design/icons";
import { Drawer } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
	GroupPickerRow,
	MemberPickerRow,
	PickerCheckbox,
	PickerSearch,
	normalizeGroupSearch,
	pickerActionClass,
} from "./GroupPickerRows";
import { type GroupRoom, maxGroupMembers } from "./groupState";

export default function GroupMembersDrawer({
	rooms,
	contacts,
	selected,
	failed,
	onApply,
	onClose,
}: {
	rooms?: GroupRoom[];
	contacts: ReadonlyMap<string, IStateProfile>;
	selected: string[];
	failed?: boolean;
	onApply: (ids: string[]) => void;
	onClose: () => void;
}) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.group" });
	const [query, setQuery] = useState("");
	const [sourceId, setSourceId] = useState<string>();
	const [draft, setDraft] = useState<string[]>([]);
	const source = rooms?.find(({ id }) => id === sourceId);
	const members = (source?.memberIds ?? []).flatMap((id) => {
		const profile = contacts.get(id);
		return profile ? [profile] : [];
	});
	const remaining = Math.max(0, maxGroupMembers - selected.length);
	const available = members.map(({ id }) => id).filter((id) => !selected.includes(id));
	const pending = draft.filter((id) => available.includes(id)).slice(0, remaining);
	const max = Math.min(available.length, remaining);
	const full = max > 0 && pending.length === max;
	const bulkLabel =
		remaining < available.length && remaining > 0
			? t("fillRemaining", { count: remaining })
			: t("selectAll");
	const back = () => {
		if (sourceId !== undefined) {
			setSourceId(undefined);
			setDraft([]);
		} else onClose();
	};
	const groups = rooms?.filter((room) =>
		normalizeGroupSearch(room.name).includes(normalizeGroupSearch(query)),
	);

	return (
		<Drawer
			open
			placement="bottom"
			getContainer={false}
			rootStyle={{ position: "absolute" }}
			height="min(75%, 670px)"
			title={
				source
					? `${source.name} · ${t("pickerCount", { count: members.length })}`
					: t("chooseGroup")
			}
			closeIcon={source ? <LeftOutlined /> : <DownOutlined />}
			onClose={back}
			styles={{ content: { borderRadius: "14px 14px 0 0" }, body: { padding: 0 } }}
			footer={
				source && (
					<div className="flex min-h-10 items-center justify-between gap-3">
						<label className="flex min-w-0 items-center gap-3 text-sm">
							<PickerCheckbox
								label={bulkLabel}
								checked={full}
								disabled={!max}
								onChange={(checked) => setDraft(checked ? available.slice(0, remaining) : [])}
							/>
							<span>{bulkLabel}</span>
						</label>
						<button
							type="button"
							className={pickerActionClass}
							disabled={!pending.length}
							onClick={() => onApply(pending)}
						>
							{pending.length ? t("selectCount", { count: pending.length }) : t("select")}
						</button>
					</div>
				)
			}
		>
			{source ? (
				<>
					{!members.length && (
						<p className="px-4 py-8 text-center text-neutral-500 text-sm">{t("noGroupFriends")}</p>
					)}
					{!remaining && (
						<p role="status" className="px-4 py-2 text-neutral-600 text-sm">
							{t("limitReached", { count: maxGroupMembers })}
						</p>
					)}
					<ul>
						{members.map((profile) => {
							const already = selected.includes(profile.id);
							const checked = pending.includes(profile.id);
							return (
								<li key={profile.id}>
									<MemberPickerRow
										profile={profile}
										checked={already || checked}
										disabled={already || (!checked && full) || !remaining}
										onChange={(value) =>
											setDraft(
												value
													? [...pending, profile.id]
													: pending.filter((id) => id !== profile.id),
											)
										}
									/>
								</li>
							);
						})}
					</ul>
				</>
			) : (
				<>
					<div className="sticky top-0 z-10 bg-white px-4 py-3">
						<PickerSearch label={t("searchGroups")} value={query} onChange={setQuery} />
					</div>
					{failed && (
						<p role="alert" className="px-4 py-6 text-red-700 text-sm">
							{t("loadError")}
						</p>
					)}
					{groups?.length === 0 && (
						<p className="px-4 py-8 text-center text-neutral-500 text-sm">
							{t(query.trim() ? "noMatchingGroups" : "noGroupsToChoose")}
						</p>
					)}
					<ul>
						{groups?.map((room) => (
							<li key={room.id}>
								<button
									type="button"
									className="block w-full bg-transparent hover:bg-black/[.025]"
									onClick={() => {
										setDraft([]);
										setSourceId(room.id);
									}}
								>
									<GroupPickerRow
										room={room}
										count={room.memberIds.filter((id) => contacts.has(id)).length}
										arrow
									/>
								</button>
							</li>
						))}
					</ul>
				</>
			)}
		</Drawer>
	);
}
