import useLiveQueryResult from "@/db/useLiveQueryResult";
import { MYSELF_ID } from "@/faker/wechat/user";
import { AppLink as Link } from "@/router/navigation";
import { useAppNavigate as useNavigate } from "@/router/navigation";
import { matchesContact } from "@/services/search";
import { friendsAtom, otherS, starS } from "@/stateV2/profile";
import { generateNameAnchorGroup } from "@/stateV2/profile/anchors";
import { CloseOutlined, RightOutlined } from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { canRunAgent } from "../characters/agentWorkspace";
import SettingsHeader from "../my/settings/SettingsHeader";
import GroupMembersDrawer from "./GroupMembersDrawer";
import {
	GroupPickerRow,
	MemberPickerRow,
	PickerSearch,
	normalizeGroupSearch,
	pickerActionClass,
} from "./GroupPickerRows";
import { groupProfileName } from "./groupContext";
import {
	type GroupRoom,
	createGroupRoom,
	groupPath,
	maxGroupMembers,
	readGroupRooms,
} from "./groupState";

const newGroupPath = `${groupPath}?new=1`;
const existingGroupsPath = `${newGroupPath}&choose=existing`;
const navigationRow =
	"flex min-h-14 w-full items-center justify-between gap-3 bg-white px-4 text-left text-neutral-900 hover:bg-[#f7f7f7]";

function GroupDirectory({
	choosing,
	rooms,
	failed,
}: { choosing: boolean; rooms?: GroupRoom[]; failed?: boolean }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.group" });
	return (
		<>
			<SettingsHeader
				title={t(choosing ? "chooseGroup" : "title")}
				back={choosing ? newGroupPath : "/wechat"}
				right={
					!choosing && (
						<Link to={newGroupPath} className="mr-3 justify-self-end text-neutral-700 text-sm">
							{t("new")}
						</Link>
					)
				}
			/>
			<div className="min-h-0 flex-1 overflow-y-auto bg-white">
				{failed && (
					<p role="alert" className="px-4 py-8 text-red-700 text-sm">
						{t("loadError")}
					</p>
				)}
				{rooms?.length === 0 && (
					<p className="px-4 py-8 text-center text-neutral-600 text-sm">
						{t(choosing ? "noGroupsToChoose" : "empty")}
					</p>
				)}
				<ul>
					{rooms?.map((room) => (
						<li key={room.id}>
							<Link to={`${groupPath}/${room.id}`} className="block hover:bg-black/[.025]">
								<GroupPickerRow room={room} count={new Set(room.memberIds).size + 1}>
									{choosing ? undefined : room.lastText || t("noMessages")}
								</GroupPickerRow>
							</Link>
						</li>
					))}
				</ul>
			</div>
		</>
	);
}

export default function Groups() {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "wechatPage.group" });
	const { t: app } = useTranslation();
	const profiles = useAtomValue(friendsAtom);
	const rooms = useLiveQueryResult(readGroupRooms);
	const [params] = useSearchParams();
	const creating = params.get("new") === "1";
	const choosing = creating && params.get("choose") === "existing";
	const tag = params.get("tag") || "";
	const initial = params.get("with");
	const tagged = tag ? profiles.filter((p) => p.id !== MYSELF_ID && p.tags?.includes(tag)) : [];
	const [ids, setIds] = useState<string[]>(() =>
		initial && initial !== MYSELF_ID && profiles.some((p) => p.id === initial)
			? [initial]
			: tagged.length <= maxGroupMembers
				? tagged.map((p) => p.id)
				: [],
	);
	const [query, setQuery] = useState(() => (tagged.length > maxGroupMembers ? tag : ""));
	const [fromGroup, setFromGroup] = useState(false);
	const [saving, setSaving] = useState(false);
	const saveInProgress = useRef(false);
	const [error, setError] = useState(false);
	const navigate = useNavigate();
	const scrollRef = useRef<HTMLDivElement>(null);
	const contacts = useMemo(
		() =>
			new Map(
				profiles.filter(({ id }) => id !== MYSELF_ID).map((profile) => [profile.id, profile]),
			),
		[profiles],
	);
	const keyword = normalizeGroupSearch(query);
	const sections = useMemo(() => {
		if (!creating || choosing) return [];
		const input = [...contacts.values()].filter(
			(profile) => !keyword || matchesContact(profile, keyword, { tags: true }),
		);
		const sorted = input
			.map((profile) => ({
				id: profile.id,
				name: groupProfileName(profile),
				isStarred: profile.isStarred,
				avatarInfo: profile.avatarInfo,
			}))
			.sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN-u-co-pinyin"));
		return [...generateNameAnchorGroup(sorted)].flatMap(([key, list]) => {
			const entries = key === starS ? list : list.filter((item) => !item.isStarred);
			if (entries.length === 0) return [];
			return [
				{
					key: key.toString(),
					starred: key === starS,
					label: key === otherS ? "#" : key === starS ? "☆" : String(key),
					entries,
				},
			];
		});
	}, [contacts, creating, choosing, keyword]);
	const selected = ids.filter((id) => contacts.has(id));
	const atLimit = selected.length >= maxGroupMembers;
	const changeMembers = (incoming: string[]) =>
		setIds((stored) =>
			[...new Set([...stored, ...incoming])]
				.filter((id) => contacts.has(id))
				.slice(0, maxGroupMembers),
		);
	const removeMember = (id: string) => setIds((stored) => stored.filter((value) => value !== id));
	const finish = async () => {
		if (saveInProgress.current || selected.length < 2) return;
		saveInProgress.current = true;
		setSaving(true);
		setError(false);
		try {
			const members = selected.flatMap((id) => {
				const profile = contacts.get(id);
				return profile ? [profile] : [];
			});
			const formatter = new Intl.ListFormat(i18n.resolvedLanguage, { style: "short" });
			const preview = formatter.format(members.slice(0, 3).map(groupProfileName));
			const name =
				members.length > 3
					? t("defaultGroupName", {
							names: preview,
							count: members.length,
							interpolation: { escapeValue: false },
						})
					: preview;
			const room = await createGroupRoom(tag || name, selected, members.some(canRunAgent));
			if (room) {
				setIds([]);
				setQuery("");
				navigate(`${groupPath}/${room.id}`, { replace: true });
			} else setError(true);
		} catch {
			setError(true);
		} finally {
			setSaving(false);
			saveInProgress.current = false;
		}
	};
	if (!creating || choosing)
		return <GroupDirectory choosing={choosing} rooms={rooms?.value} failed={rooms?.failed} />;

	return (
		<>
			<SettingsHeader
				title={app("wechatPage.inbox.startGroup")}
				back={tag ? `/wechat/contacts/tags?${new URLSearchParams({ tag })}` : "/wechat"}
				right={
					<button
						type="button"
						className={`${pickerActionClass} mr-4 justify-self-end`}
						disabled={saving || selected.length < 2}
						onClick={() => void finish()}
					>
						{selected.length ? t("completeCount", { count: selected.length }) : t("complete")}
					</button>
				}
			/>
			<div className="shrink-0 bg-[#ededed] px-4 py-3">
				<PickerSearch label={t("searchContacts")} value={query} onChange={setQuery} white />
			</div>
			{selected.length > 0 && (
				<ul
					aria-label={t("selectedMembers")}
					className="flex shrink-0 gap-2 overflow-x-auto border-black/5 border-b bg-white px-4 py-2"
				>
					{selected.map((id) => {
						const contact = contacts.get(id);
						if (!contact) return null;
						const name = groupProfileName(contact);
						return (
							<li key={id} className="shrink-0">
								<button
									type="button"
									aria-label={t("removeMember", { name, interpolation: { escapeValue: false } })}
									onClick={() => removeMember(id)}
									className="inline-flex min-h-8 max-w-44 items-center gap-2 rounded-md bg-[#f1f1f1] px-2.5 text-neutral-800 text-sm"
								>
									<span className="truncate">{name}</span>
									<CloseOutlined className="text-neutral-500 text-xs" aria-hidden="true" />
								</button>
							</li>
						);
					})}
				</ul>
			)}
			{atLimit && (
				<p
					role="status"
					className="border-black/5 border-b bg-white px-4 py-2 text-neutral-600 text-sm"
				>
					{t("limitReached", { count: maxGroupMembers })}
				</p>
			)}
			{error && (
				<p role="alert" className="bg-white px-4 py-2 text-red-700 text-sm">
					{t("saveError")}
				</p>
			)}
			<div className="relative flex min-h-0 flex-1 flex-col bg-white">
				<div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
					{!keyword && (
						<>
							<Link to={existingGroupsPath} className={navigationRow}>
								{t("chooseExisting")}
								<RightOutlined className="text-neutral-500 text-xs" aria-hidden="true" />
							</Link>
							<h2 className="border-black/5 border-y bg-[#ededed] px-4 py-2 font-medium text-neutral-600 text-sm">
								{t("createSection")}
							</h2>
							<button
								type="button"
								className={`${navigationRow} border-black/5 border-b`}
								onClick={() => setFromGroup(true)}
							>
								{t("chooseGroupFriends")}
								<RightOutlined className="text-neutral-500 text-xs" aria-hidden="true" />
							</button>
						</>
					)}
					{sections.length === 0 && (
						<p role="status" className="px-4 py-8 text-center text-neutral-600 text-sm">
							{t(keyword ? "noMatchingContacts" : "noContactsToChoose")}
						</p>
					)}
					{sections.map(({ key, starred, label, entries }) => (
						<section key={key} id={`group-picker-${key}`} className={!keyword ? "pr-7" : ""}>
							<h2 className="px-4 pt-3 pb-1 font-medium text-neutral-600 text-sm">
								{starred ? app("wechatPage.contacts.starred") : label}
							</h2>
							<ul>
								{entries.map(({ id }) => {
									const profile = contacts.get(id);
									if (!profile) return null;
									const checked = selected.includes(id);
									return (
										<li key={id}>
											<MemberPickerRow
												profile={profile}
												checked={checked}
												disabled={!checked && atLimit}
												onChange={(value) => (value ? changeMembers([id]) : removeMember(id))}
											/>
										</li>
									);
								})}
							</ul>
						</section>
					))}
				</div>
				{!keyword && sections.length > 0 && (
					<nav
						aria-label={t("contactIndex")}
						className="-translate-y-1/2 absolute top-1/2 right-1 flex max-h-full flex-col overflow-y-auto rounded-md border border-black/5 bg-white/95 text-center text-xs"
					>
						<button
							type="button"
							onClick={() => scrollRef.current?.scrollTo({ top: 0 })}
							className="min-h-[19px] w-5 bg-transparent text-neutral-600"
							aria-label={t("jumpTop")}
						>
							↑
						</button>
						{sections.map(({ key, label }) => (
							<button
								key={key}
								type="button"
								onClick={() =>
									document.getElementById(`group-picker-${key}`)?.scrollIntoView({ block: "start" })
								}
								className="min-h-[19px] w-5 bg-transparent text-neutral-600 hover:bg-neutral-100"
								aria-label={t("jumpSection", { section: label })}
							>
								{label}
							</button>
						))}
					</nav>
				)}
			</div>
			{fromGroup && (
				<GroupMembersDrawer
					rooms={rooms?.value}
					failed={rooms?.failed}
					contacts={contacts}
					selected={selected}
					onClose={() => setFromGroup(false)}
					onApply={(incoming) => {
						changeMembers(incoming);
						setFromGroup(false);
					}}
				/>
			)}
		</>
	);
}
