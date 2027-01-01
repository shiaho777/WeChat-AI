import { AppLink, useAppNavigate, useAppSearchParams } from "@/router/navigation";
import { contactsPath, friendPath, groupPath } from "@/router/paths";
import { saveContactCollection, updateContact } from "@/services/contacts";
import { matchesContact, normalizeSearch } from "@/services/search";
import { activeAccount } from "@/stateV2/identity";
import { type IStateProfile, PRIVACY_TEXT_MAP, friendsAtom, profileAtom } from "@/stateV2/profile";
import SearchField from "@/wechatComponents/Page/SearchField";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { Popconfirm } from "antd";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useParams } from "react-router-dom";
import { MemberPickerRow } from "../group/GroupPickerRows";
import ProfilePage, { ProfileRow } from "../my/profile-edit/ProfilePage";

const action = "min-h-11 px-3 text-sm text-wechatLink-3 active:bg-wechatPressed";
const tagsPath = `${contactsPath}/tags`;
const privacyPath = `${contactsPath}/chats-only`;

export function FriendPrivacy() {
	const { id = "" } = useParams();
	const profile = useAtomValue(profileAtom(id));
	const { t } = useTranslation();
	const [pendingPrivacy, setPendingPrivacy] = useState<IStateProfile["privacy"]>();
	const busy = pendingPrivacy !== undefined;
	const [error, setError] = useState(false);
	if (!profile || profile.id === activeAccount) return <Navigate to={contactsPath} replace />;
	const change = async (privacy: IStateProfile["privacy"]) => {
		setPendingPrivacy(privacy);
		try {
			setError(!(await updateContact(id, { privacy })));
		} catch {
			setError(true);
		} finally {
			setPendingPrivacy(undefined);
		}
	};
	return (
		<ProfilePage title={t("wechatPage.friend.privacy")} back={friendPath(id)} flat>
			<div className="mt-2 bg-white" role="radiogroup" aria-label={t("wechatPage.friend.privacy")}>
				{(Object.keys(PRIVACY_TEXT_MAP) as IStateProfile["privacy"][]).map((value) => {
					const label = PRIVACY_TEXT_MAP[value];
					return (
						<label
							key={value}
							className="flex min-h-14 items-center justify-between gap-3 border-wechatDivider border-b px-4 active:bg-wechatPressed"
						>
							{typeof label === "string" ? t(label) : label(profile.gender ?? "male", t)}
							<input
								type="radio"
								className="size-5 accent-wechatBrand"
								checked={(pendingPrivacy ?? profile.privacy ?? "all") === value}
								disabled={busy}
								onChange={() => void change(value)}
							/>
						</label>
					);
				})}
			</div>
			{error && (
				<p role="alert" className="p-4">
					{t("base.storageWriteError")}
				</p>
			)}
		</ProfilePage>
	);
}

export default function ContactCollections({ privacy = false }: { privacy?: boolean }) {
	const [params] = useAppSearchParams();
	const profiles = useAtomValue(friendsAtom).filter((p) => p.id !== activeAccount);
	const root = privacy ? privacyPath : tagsPath;
	const tag = params.get("tag") ?? "";
	const edit = params.has("edit");
	const list = profiles.filter((p) =>
		privacy ? p.privacy === "chatsOnly" : p.tags?.includes(tag),
	);
	const { t } = useTranslation();
	const label = (key: string) => t(`wechatPage.collections.${key}`);
	const title = t(privacy ? "wechatPage.contacts.chatsOnly" : "wechatPage.contacts.tags");
	const search = tag ? `?${new URLSearchParams({ tag })}` : "";
	if (edit)
		return (
			<MemberEditor
				key={root + tag}
				profiles={profiles}
				initial={list.map((p) => p.id)}
				tag={tag}
				privacy={privacy}
				back={root + search}
			/>
		);
	const tags = [...new Set(profiles.flatMap((p) => p.tags ?? []))].sort((a, b) =>
		a.localeCompare(b),
	);
	return (
		<ProfilePage
			title={tag || title}
			back={tag ? root : contactsPath}
			flat
			action={
				<AppLink className={action} to={root + (search ? `${search}&edit=1` : "?edit=1")}>
					{label(tag || privacy ? "manage" : "newTag")}
				</AppLink>
			}
		>
			<div className="mt-2 bg-white">
				{privacy || tag
					? list.map((p) => (
							<ProfileRow
								key={p.id}
								to={friendPath(p.id)}
								icon={<UserAvatar id={p.id} size="small" />}
								label={p.remark || p.nickname}
							/>
						))
					: tags.map((name) => (
							<ProfileRow
								key={name}
								to={`${root}?${new URLSearchParams({ tag: name })}`}
								label={name}
								value={String(profiles.filter((p) => p.tags?.includes(name)).length)}
							/>
						))}
			</div>
			{tag && list.length > 0 && (
				<div className="mt-2 bg-white">
					<ProfileRow
						flat
						to={`${groupPath}?${new URLSearchParams({ new: "1", tag })}`}
						label={t("wechatPage.inbox.startGroup")}
					/>
				</div>
			)}
			{!(privacy || tag ? list : tags).length && (
				<p className="px-4 py-8 text-center text-neutral-500 text-sm">
					{label(privacy ? "emptyPrivacy" : "emptyTags")}
				</p>
			)}
		</ProfilePage>
	);
}

function MemberEditor({
	profiles,
	initial,
	tag,
	privacy,
	back,
}: { profiles: IStateProfile[]; initial: string[]; tag: string; privacy: boolean; back: string }) {
	const { t } = useTranslation();
	const label = (key: string) => t(`wechatPage.collections.${key}`);
	const navigate = useAppNavigate();
	const [before] = useState(initial);
	const [ids, setIds] = useState(initial);
	const [name, setName] = useState(tag);
	const [query, setQuery] = useState("");
	const [error, setError] = useState(false);
	const [busy, setBusy] = useState(false);
	const save = async (remove = false) => {
		setBusy(true);
		setError(false);
		try {
			const target = remove ? "" : name.trim();
			const ok = await saveContactCollection(
				privacy ? { kind: "privacy" } : { kind: "tag", previous: tag, name: target },
				before,
				remove ? [] : ids,
			);
			if (!ok) {
				setError(true);
				return;
			}
			const destination = privacy
				? privacyPath
				: tagsPath + (target ? `?${new URLSearchParams({ tag: target })}` : "");
			navigate(destination, { replace: true });
		} catch {
			setError(true);
		} finally {
			setBusy(false);
		}
	};
	const visible = profiles.filter((p) =>
		matchesContact(p, normalizeSearch(query), { tags: true, phone: true }),
	);
	return (
		<ProfilePage
			title={label(privacy ? "manage" : tag ? "editTag" : "newTag")}
			back={back}
			flat
			save={() => void save()}
			disabled={busy || (!privacy && (!ids.length || !name.trim()))}
		>
			{!privacy && (
				<label className="mt-2 flex min-h-14 items-center gap-3 bg-white px-4">
					{label("tagName")}
					<input
						maxLength={32}
						value={name}
						onChange={(e) => setName(e.target.value)}
						className="min-w-0 flex-1 bg-transparent text-right"
					/>
				</label>
			)}
			<div className="p-3">
				<SearchField
					white
					label={t("wechatPage.character.search")}
					value={query}
					onChange={setQuery}
				/>
			</div>
			<div className="bg-white">
				{visible.map((profile) => (
					<MemberPickerRow
						key={profile.id}
						profile={profile}
						checked={ids.includes(profile.id)}
						disabled={busy}
						onChange={(checked) =>
							setIds((previous) =>
								checked
									? [...new Set([...previous, profile.id])]
									: previous.filter((id) => id !== profile.id),
							)
						}
					/>
				))}
			</div>
			{!visible.length && (
				<p className="p-4 text-center text-sm">{t("wechatPage.character.noMatches")}</p>
			)}
			{error && (
				<p role="alert" className="px-4 py-3 text-red-700">
					{label("saveError")}
				</p>
			)}
			{tag && (
				<Popconfirm
					title={label("confirmDelete")}
					onConfirm={() => save(true)}
					okText={t("base.delete")}
					cancelText={t("wechatPage.character.cancel")}
				>
					<button
						type="button"
						disabled={busy}
						className="mt-3 min-h-12 w-full bg-white text-red-700"
					>
						{label("deleteTag")}
					</button>
				</Popconfirm>
			)}
		</ProfilePage>
	);
}
