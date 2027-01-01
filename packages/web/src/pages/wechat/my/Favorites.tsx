import { h } from "@/components/HashAssets";
import type { ThreadRef } from "@/db/appDatabase";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import { MYSELF_ID } from "@/faker/wechat/user";
import { AppLink as Link, useAppSearchParams } from "@/router/navigation";
import {
	favoriteFileLimit,
	favoriteSources,
	saveFavorite,
	updateFavorites,
} from "@/services/favorites";
import { forwardFavorites } from "@/services/forwardFavorites";
import { normalizeSearch, searchMatches } from "@/services/search";
import { type FavoriteItem, type FavoriteKind, libraryAtoms } from "@/stateV2/myLibrary";
import { allProfilesAtom, myProfileAtom } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import MessageAttachment from "@/wechatComponents/Chat/MessageAttachment";
import SearchField from "@/wechatComponents/Page/SearchField";
import PhoneSelect from "@/wechatComponents/PhoneSelect";
import {
	AudioOutlined,
	CheckSquareOutlined,
	DeleteOutlined,
	FileOutlined,
	MessageOutlined,
	MoreOutlined,
	PictureOutlined,
	PlusCircleOutlined,
	SendOutlined,
	TagOutlined,
} from "@ant-design/icons";
import { Input, Modal } from "antd";
import { useAtomValue } from "jotai";
import { nanoid } from "nanoid";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { readGroupRooms } from "../group/groupState";
import ProfilePage, { flatDividerClass, profileFieldClass } from "./profile-edit/ProfilePage";

const kinds = ["note", "voice", "chat", "media", "file"] as const;
const filters = ["recent", "voice", "chat", "media"] as const;
const icons = {
	note: FileOutlined,
	chat: MessageOutlined,
	voice: AudioOutlined,
	media: PictureOutlined,
	file: FileOutlined,
};
const itemKind = (item: FavoriteItem): FavoriteKind =>
	item.kind ?? (item.reference?.startsWith("/wechat/moments/") ? "media" : "note");
const tabClass =
	"min-h-10 shrink-0 border-b-2 border-transparent px-2 text-xs bg-transparent text-black/60 aria-pressed:border-wechatBrand aria-pressed:font-medium aria-pressed:text-wechatBrand";

function FavoritePreview({ item, close }: { item: FavoriteItem; close: () => void }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.my.favoritePage" });
	return (
		<div className="space-y-3">
			{item.detail && <p className="whitespace-pre-wrap break-words text-sm">{item.detail}</p>}
			{(item.attachments ?? (item.attachment ? [item.attachment] : [])).map((asset, index) => (
				<MessageAttachment key={`${asset.source}:${index}`} asset={asset} />
			))}
			{itemKind(item) === "voice" && !item.attachment && (
				<p className="text-black/55 text-sm">{t("noVoiceAudio")}</p>
			)}
			{favoriteSources(item).map((href, index, links) => (
				<Link key={href} className="block text-sm text-wechatBrand" to={href} onClick={close}>
					{t("openSource")}
					{links.length > 1 && ` ${index + 1}`}
				</Link>
			))}
		</div>
	);
}

export default function Favorites() {
	const items = useAtomValue(libraryAtoms.favorites);
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "wechatPage.my.favoritePage" });
	const self = useAtomValue(myProfileAtom);
	const contacts = useAtomValue(allProfilesAtom).filter(({ id }) => id !== MYSELF_ID);
	const [query, setQuery] = useState("");
	const [filter, setFilter] = useState("all");
	const [expanded, setExpanded] = useState(false);
	const [menu, setMenu] = useState<string>();
	const [selected, setSelected] = useState<string[]>();
	const [editing, setEditing] = useState<FavoriteItem>();
	const [file, setFile] = useState<File>();
	const [tags, setTags] = useState<{ id: string; value: string }>();
	const [params] = useAppSearchParams();
	const [preview, setPreview] = useState<FavoriteItem | undefined>(() =>
		items.find((it) => it.id === params.get("id")),
	);
	const [deleteIds, setDeleteIds] = useState<string[]>();
	const [forwardIds, setForwardIds] = useState<string[]>();
	const [target, setTarget] = useState("");
	const rooms = useLiveQueryResult(readGroupRooms);
	const request = useRef("");
	const targets = [
		{
			thread: { kind: "notebook", id: "file-transfer" },
			label: i18n.t("wechatPage.inbox.notebook"),
		},
		...(rooms?.value ?? []).map((room) => ({
			thread: { kind: "group" as const, id: room.id },
			label: room.name,
		})),
		...contacts.map((p) => ({
			thread: { kind: "direct" as const, id: p.id },
			label: p.remark || p.nickname,
		})),
	] satisfies { thread: ThreadRef; label: string }[];
	const [busy, setBusy] = useState(false);
	const [notice, setNotice] = useState("");
	const press = useRef<ReturnType<typeof setTimeout>>();
	const longPressed = useRef(false);
	const startPoint = useRef({ x: 0, y: 0 });
	const stopPress = () => clearTimeout(press.current);
	useEffect(() => () => clearTimeout(press.current), []);
	const needle = normalizeSearch(query);
	const shown = items.filter(
		(item) =>
			(filter === "all" || filter === "recent" || filter === itemKind(item)) &&
			searchMatches(
				needle,
				item.title,
				item.detail,
				item.source,
				item.attachment?.name,
				...(item.tags ?? []),
			),
	);
	if (filter === "recent")
		shown.sort((a, b) => (b.openedAt ?? b.savedAt ?? 0) - (a.openedAt ?? a.savedAt ?? 0));
	const choose = (id: string) =>
		setSelected((current) =>
			current?.includes(id) ? current.filter((value) => id !== value) : [...(current ?? []), id],
		);
	const openForward = (ids: string[]) => {
		setMenu(undefined);
		setTarget("");
		request.current = nanoid();
		setForwardIds(ids);
	};
	const openEditor = (item?: FavoriteItem) => {
		setMenu(undefined);
		setFile(undefined);
		setNotice("");
		setEditing(
			item ?? {
				id: nanoid(),
				title: "",
				detail: "",
				kind: "note",
				savedAt: worldNow(),
				source: self?.nickname,
			},
		);
	};
	const save = async () => {
		if (
			!editing ||
			busy ||
			(!editing.title.trim() && !editing.detail.trim() && !file && !editing.attachment)
		)
			return;
		setBusy(true);
		setNotice("");
		try {
			const saved = await saveFavorite(
				{
					...editing,
					title: editing.title.trim() || file?.name || editing.attachment?.name || t("kind.note"),
					detail: editing.detail,
				},
				file,
				true,
			);
			if (!saved) {
				setNotice(t("saveFailed"));
				return;
			}
			setEditing(undefined);
		} catch {
			setNotice(t("saveFailed"));
		} finally {
			setBusy(false);
		}
	};
	const update = (change: (current: FavoriteItem[]) => FavoriteItem[]) =>
		updateFavorites(change).catch(() => setNotice(t("saveFailed")));
	const forward = async () => {
		const recipient = targets.find((option) => JSON.stringify(option.thread) === target);
		if (busy || !recipient) return;
		const entries = items.filter(({ id }) => forwardIds?.includes(id)).reverse();
		if (!entries.length) return;
		setBusy(true);
		try {
			const sent = await forwardFavorites(
				recipient.thread,
				entries,
				self?.nickname ?? "",
				t("title"),
				request.current,
			);
			if (!sent) throw new Error("Could not forward favorites");
			setNotice(t("forwarded"));
			setForwardIds(undefined);
			setSelected(undefined);
		} catch {
			setNotice(t("saveFailed"));
		} finally {
			setBusy(false);
		}
	};
	return (
		<ProfilePage
			title={t("title")}
			back="/wechat/my"
			flat
			action={
				<button
					type="button"
					aria-label={t("new")}
					onClick={() => openEditor()}
					className="mr-2 grid size-11 place-items-center justify-self-end bg-transparent text-wechatBrand text-xl"
				>
					<PlusCircleOutlined aria-hidden="true" />
				</button>
			}
		>
			<div className="pb-4">
				<div className="border-wechatDivider border-b bg-white px-3 py-2">
					<SearchField label={t("search")} value={query} onChange={setQuery} />
				</div>
				<div className="mb-2 flex items-center gap-1 overflow-x-auto bg-white px-2">
					{[
						"all",
						...filters,
						...(expanded ? kinds.filter((kind) => kind === "note" || kind === "file") : []),
					].map((key) => (
						<button
							type="button"
							key={key}
							aria-pressed={filter === key}
							className={tabClass}
							onClick={() => setFilter(key)}
						>
							{t(`kind.${key}`)}
						</button>
					))}
					<button
						type="button"
						aria-expanded={expanded}
						className={tabClass}
						onClick={() => {
							setExpanded(!expanded);
							if (expanded && (filter === "file" || filter === "note")) setFilter("all");
						}}
					>
						{t("moreFilters")}
					</button>
				</div>
				{selected && (
					<div className="sticky top-0 z-10 flex min-h-12 flex-wrap items-center gap-3 border-[#ebeeee] border-b bg-white px-4 py-2 text-sm">
						<span className="mr-auto">{t("selected", { count: selected.length })}</span>
						<button
							type="button"
							className="bg-transparent text-wechatBrand disabled:opacity-40"
							disabled={!selected.length}
							onClick={() => openForward(selected)}
						>
							{t("forward")}
						</button>
						<button
							type="button"
							className="bg-transparent text-red-700 disabled:opacity-40"
							disabled={!selected.length}
							onClick={() => setDeleteIds(selected)}
						>
							{t("delete")}
						</button>
						<button
							type="button"
							className="bg-transparent text-wechatBrand"
							onClick={() => setSelected(undefined)}
						>
							{t("cancel")}
						</button>
					</div>
				)}
				{notice && !editing && (
					<p role="status" className="bg-white px-4 py-2 text-sm text-wechatBrand">
						{notice}
					</p>
				)}
				<div className="bg-white">
					{shown.map((item) => {
						const kind = itemKind(item);
						const Icon = icons[kind];
						const image = item.attachment?.mime?.startsWith("image/")
							? item.attachment.source
							: undefined;
						const stamp = item.savedAt
							? new Date(item.savedAt).toLocaleDateString(i18n.resolvedLanguage)
							: "";
						return (
							<article
								key={item.id}
								className={`relative bg-white after:left-4 ${flatDividerClass}`}
								onPointerDown={(event) => {
									if (
										event.pointerType !== "touch" ||
										selected ||
										(event.target instanceof Element && event.target.closest("[data-menu]"))
									)
										return;
									longPressed.current = false;
									startPoint.current = { x: event.clientX, y: event.clientY };
									press.current = setTimeout(() => {
										longPressed.current = true;
										setMenu(item.id);
									}, 500);
								}}
								onPointerMove={(event) => {
									if (
										Math.hypot(
											event.clientX - startPoint.current.x,
											event.clientY - startPoint.current.y,
										) > 10
									)
										stopPress();
								}}
								onPointerUp={stopPress}
								onPointerCancel={stopPress}
								onContextMenu={(event) => {
									event.preventDefault();
									stopPress();
									if (!selected) setMenu(item.id);
								}}
							>
								<div className="grid min-h-[72px] grid-cols-[minmax(0,1fr)_1rem] items-center gap-3 px-4 py-2">
									<div className="flex min-w-0 items-center gap-3">
										{selected && (
											<input
												type="checkbox"
												aria-label={item.title}
												checked={selected.includes(item.id)}
												onChange={() => choose(item.id)}
												className="shrink-0 accent-wechatBrand"
											/>
										)}
										<button
											type="button"
											className="flex min-h-12 min-w-0 flex-1 items-center justify-between gap-3 bg-transparent py-1 text-left"
											onClick={() => {
												if (longPressed.current) {
													longPressed.current = false;
													return;
												}
												if (selected) {
													choose(item.id);
													return;
												}
												setPreview(item);
												update((current) =>
													current.map((entry) =>
														entry.id === item.id ? { ...entry, openedAt: worldNow() } : entry,
													),
												);
											}}
										>
											<span className="min-w-0">
												<span className="block break-words font-medium">{item.title}</span>
												{item.detail && (
													<span className="mt-1 line-clamp-3 whitespace-pre-wrap break-words text-black/65 text-sm">
														{item.detail}
													</span>
												)}
												{item.attachment?.size !== undefined && (
													<span className="mt-1 block text-black/55 text-xs">
														{t("bytes", { count: item.attachment.size })}
													</span>
												)}
											</span>
											{image ? (
												<h.img alt="" src={image} className="size-11 shrink-0 object-cover" />
											) : (
												<span
													aria-hidden="true"
													className="grid size-11 shrink-0 place-items-center text-wechatBrand text-xl leading-none [&_svg]:block"
												>
													<Icon />
												</span>
											)}
										</button>
									</div>
									{!selected && (
										<button
											type="button"
											data-menu
											aria-label={t("actions", { name: item.title })}
											aria-expanded={menu === item.id}
											className="-mr-3 grid size-10 place-items-center justify-self-end bg-transparent text-black/55"
											onClick={() => setMenu(menu === item.id ? undefined : item.id)}
										>
											<MoreOutlined aria-hidden="true" />
										</button>
									)}
								</div>
								{(item.source || stamp || item.tags?.length) && (
									<div className="flex flex-wrap items-center gap-x-2 gap-y-1 pr-11 pb-3 pl-4 text-black/55 text-xs">
										<span className="mr-auto">{item.source}</span>
										{item.tags?.map((tag) => (
											<button
												type="button"
												key={tag}
												className="bg-transparent py-1 text-wechatBrand"
												onClick={() => {
													setQuery(tag);
													setFilter("all");
												}}
											>
												#{tag}
											</button>
										))}
										<span>{stamp}</span>
									</div>
								)}
								{menu === item.id && !selected && (
									<div className="grid grid-cols-4 border-[#ebeeee] border-t bg-[#f5f6f6] px-4 py-1 text-center text-black/70 text-xs">
										{(
											[
												[SendOutlined, "forward", () => openForward([item.id])],
												[
													TagOutlined,
													"editTags",
													() => {
														setTags({ id: item.id, value: (item.tags ?? []).join(", ") });
														setMenu(undefined);
													},
												],
												[
													DeleteOutlined,
													"delete",
													() => {
														setDeleteIds([item.id]);
														setMenu(undefined);
													},
												],
												[
													CheckSquareOutlined,
													"multi",
													() => {
														setSelected([item.id]);
														setMenu(undefined);
													},
												],
											] as const
										).map(([Icon, key, action]) => (
											<button
												type="button"
												key={key}
												className="flex min-h-11 flex-col items-center justify-center gap-1 bg-transparent active:bg-[#ebeeee]"
												onClick={action}
											>
												<Icon aria-hidden="true" />
												{t(key)}
											</button>
										))}
									</div>
								)}
							</article>
						);
					})}
				</div>
				{!shown.length && (
					<p className="py-9 text-center text-black/55 text-sm">
						{t(items.length ? "noResults" : "empty")}
					</p>
				)}
			</div>
			<Modal
				open={Boolean(editing)}
				title={t(editing && items.some(({ id }) => id === editing.id) ? "edit" : "new")}
				okText={t("save")}
				cancelText={t("cancel")}
				confirmLoading={busy}
				okButtonProps={{
					disabled:
						!editing?.title.trim() && !editing?.detail.trim() && !editing?.attachment && !file,
				}}
				onCancel={() => {
					if (!busy) setEditing(undefined);
				}}
				onOk={() => void save()}
			>
				{editing && (
					<div className="space-y-3">
						<label className={profileFieldClass}>
							{t("name")}
							<Input
								value={editing.title}
								maxLength={120}
								onChange={(event) => setEditing({ ...editing, title: event.target.value })}
							/>
						</label>
						<label className={profileFieldClass}>
							{t("detail")}
							<Input.TextArea
								rows={5}
								maxLength={12000}
								value={editing.detail}
								onChange={(event) => setEditing({ ...editing, detail: event.target.value })}
							/>
						</label>
						{!items.some(({ id }) => id === editing.id) && (
							<label className={profileFieldClass}>
								{t("attach")}
								<input
									className="block w-full text-sm"
									type="file"
									onChange={(event) => {
										const next = event.target.files?.[0];
										if (next && next.size > favoriteFileLimit) {
											event.target.value = "";
											setNotice(t("fileLimit"));
											setFile(undefined);
											return;
										}
										setNotice("");
										setFile(next);
									}}
								/>
							</label>
						)}
						{notice && (
							<p role="alert" className="text-red-700 text-sm">
								{notice}
							</p>
						)}
					</div>
				)}
			</Modal>
			<Modal
				open={Boolean(preview)}
				title={preview?.title}
				focusTriggerAfterClose={false}
				onCancel={() => setPreview(undefined)}
				footer={
					preview && (
						<button
							type="button"
							className="rounded-md bg-[#eaf4ee] px-3 py-2 text-wechatBrand"
							onClick={() => {
								if (itemKind(preview) === "note") openEditor(preview);
								else openForward([preview.id]);
								setPreview(undefined);
							}}
						>
							{t(itemKind(preview) === "note" ? "edit" : "forward")}
						</button>
					)
				}
			>
				{preview && (
					<FavoritePreview key={preview.id} item={preview} close={() => setPreview(undefined)} />
				)}
			</Modal>
			<Modal
				open={Boolean(tags)}
				title={t("editTags")}
				okText={t("save")}
				cancelText={t("cancel")}
				onCancel={() => setTags(undefined)}
				onOk={() => {
					if (!tags) return;
					const values = [
						...new Set(
							tags.value
								.split(/[,，\n]/)
								.map((value) => value.trim().slice(0, 30))
								.filter(Boolean),
						),
					].slice(0, 12);
					update((current) =>
						current.map((item) => (item.id === tags.id ? { ...item, tags: values } : item)),
					);
					setTags(undefined);
				}}
			>
				{tags && (
					<Input
						value={tags.value}
						maxLength={350}
						aria-label={t("editTags")}
						placeholder={t("tagHint")}
						onChange={(event) => setTags({ ...tags, value: event.target.value })}
					/>
				)}
			</Modal>
			<Modal
				open={Boolean(deleteIds)}
				title={t("confirmDelete")}
				okText={t("delete")}
				cancelText={t("cancel")}
				okButtonProps={{ danger: true }}
				onCancel={() => setDeleteIds(undefined)}
				onOk={() => {
					update((current) => current.filter(({ id }) => !deleteIds?.includes(id)));
					setDeleteIds(undefined);
					setSelected(undefined);
				}}
			/>
			<Modal
				open={Boolean(forwardIds)}
				title={t("forward")}
				okText={t("forward")}
				cancelText={t("cancel")}
				okButtonProps={{ disabled: !target, loading: busy }}
				onCancel={() => setForwardIds(undefined)}
				onOk={forward}
			>
				<label className={profileFieldClass}>
					{t("chooseContact")}
					<PhoneSelect
						className="w-full"
						aria-label={t("chooseContact")}
						value={target}
						showSearch
						onChange={setTarget}
						options={[
							{ value: "", label: t("chooseContact") },
							...targets.map(({ thread, label }) => ({ value: JSON.stringify(thread), label })),
						]}
					/>
				</label>
			</Modal>
		</ProfilePage>
	);
}
