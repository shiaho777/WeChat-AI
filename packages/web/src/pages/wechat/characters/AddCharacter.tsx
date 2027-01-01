import useModeNavigate from "@/components/useModeNavigate";
import { ENV_API_BASE_URL } from "@/consts";
import { saveImageToDB } from "@/db";
import { conversationPath } from "@/router/paths";
import { acceptsContact } from "@/services/contactWatch";
import { saveContact } from "@/services/contacts";
import { companions, joinTimeline, sharedWorld, starterWork } from "@/services/sceneWorld";
import { type WorldChanges, validWorld } from "@/services/worldBonds";
import { dialogueListAtom, recordDialogueMessage } from "@/stateV2/dialogueList";
import { activeAccount } from "@/stateV2/identity";
import { allProfilesAtom } from "@/stateV2/profile";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { worldNow } from "@/stateV2/world";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { Alert, Button, Drawer, Input } from "antd";
import { useAtomValue } from "jotai";
import { nanoid } from "nanoid";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import WorldFields from "../characters/WorldFields";
import ConnectModel from "../my/settings/ConnectModel";
import AvatarPicker from "./AvatarPicker";
import CharacterFields from "./CharacterFields";
import MyIdentity from "./MyIdentity";
import { AnimeAvatars } from "./PortraitGallery";
import StarterTile from "./StarterTile";
import { type CharacterCard, characterLimits, isWorldBookComplete } from "./card";
import { readCard } from "./readCard";
import {
	type SceneMode,
	type Starter,
	makeStarter,
	sceneLabel,
	starterAvatar,
	starters,
} from "./starters";

const AddCharacter = ({
	onClose,
	initial,
	seed,
	seedAvatar,
	startAs,
}: {
	onClose: () => void;
	initial?: Starter;
	seed?: CharacterCard & { area?: string };
	seedAvatar?: string;
	startAs?: SceneMode;
}) => {
	const { t } = useTranslation();
	const [world, setWorld] = useState<WorldChanges>({});
	const navigate = useModeNavigate();
	const nameId = useId();
	const fileInput = useRef<HTMLInputElement>(null);
	const [avatar, setAvatar] = useState(initial ? starterAvatar(initial) : seedAvatar ?? "");
	const [busy, setBusy] = useState(false);
	const [connecting, setConnecting] = useState(false);
	const model = resolveRoleplayModel(useAtomValue(apiSettingsAtom));
	const [chosen, choose] = useState<string>(initial?.key ?? (seed?.persona ? "import" : "custom"));
	const profiles = useAtomValue(allProfilesAtom);
	const dialogues = useAtomValue(dialogueListAtom);
	const [separate, setSeparate] = useState(startAs !== undefined);
	const [editingSelf, setEditingSelf] = useState(false);
	const me = profiles.find((p) => p.id === activeAccount);
	const customName = useRef(!!seed?.name);
	const drafts = useRef(
		new Map<string, { card: CharacterCard; avatar: string; world: WorldChanges }>(),
	);
	const blank: CharacterCard = {
		name: "",
		persona: "",
		enabled: true,
		replyMode: "pause",
	};
	const [card, setCard] = useState<CharacterCard>(() =>
		initial
			? makeStarter(t, initial, activeAccount, startAs)
			: seed
				? { ...seed, enabled: true, replyMode: "pause" }
				: blank,
	);
	const [id] = useState(() => nanoid());
	const friends = profiles.filter(
		(p) => p.id !== id && p.id !== activeAccount && p.roleplay?.starterId,
	);
	const byPeer = new Map(dialogues.map((d) => [d.friendId, d]));
	const existing = friends
		.filter((p) => p.roleplay?.starterId === chosen)
		.sort(
			(a, b) =>
				(byPeer.get(b.id)?.lastMessageTimestamp ?? 0) -
				(byPeer.get(a.id)?.lastMessageTimestamp ?? 0),
		);
	const mode = card.sceneIdentity?.mode;
	const timeline = sharedWorld(card) && joinTimeline(card, friends, worldNow());
	const members = timeline ? companions(timeline, friends) : [];
	const selectIdentity = (next: SceneMode) => {
		const starter = starters.find((s) => s.key === card.starterId);
		if (!starter || next === mode || !mode) return;
		setCard({ ...card, sceneIdentity: { owner: activeAccount, mode: next } });
	};
	const resume = !separate && existing.length > 0;
	const switchTo = (key: string, imported?: CharacterCard, portrait = "") => {
		if (busy || importing || (key === chosen && !imported)) return;
		drafts.current.set(chosen, { card, avatar, world });
		const draft = drafts.current.get(key);
		setWorld((!imported && draft?.world) || {});
		const starter = starters.find((s) => s.key === key);
		if (imported) {
			setCard({ ...imported, enabled: true, replyMode: "pause" });
			setAvatar(portrait);
		} else if (draft) {
			setAvatar(draft.avatar);
			setCard(draft.card);
		} else if (starter) {
			setAvatar(starterAvatar(starter));
			setCard(makeStarter(t, starter));
		} else if (key === "custom") {
			setCard(blank);
			setAvatar("");
		} else return;
		setSeparate(false);
		choose(key);
		setImportError("");
	};
	const [importError, setImportError] = useState("");
	const [importing, setImporting] = useState(false);
	const saving = useRef(false);
	const canCreate =
		!busy &&
		!importing &&
		card.name.trim() &&
		card.persona.trim() &&
		isWorldBookComplete(card.worldBook) &&
		validWorld(card, world);

	const selectCard = async (file: File) => {
		setImporting(true);
		setImportError("");
		try {
			const imported = await readCard(file);
			if (imported)
				switchTo(
					"import",
					imported.card,
					imported.avatar ? await saveImageToDB(imported.avatar) : "",
				);
			else setImportError(t("wechatPage.character.invalidFile"));
		} catch {
			setImportError(t("wechatPage.character.invalidFile"));
		} finally {
			setImporting(false);
		}
	};

	const create = async () => {
		if (saving.current || !canCreate) return;
		const {
			name: rawName,
			wechat,
			tags,
			area,
			...roleplay
		} = card as CharacterCard & { area?: string };
		const name = rawName.trim();
		const persona = roleplay.persona.trim();

		saving.current = true;
		setBusy(true);

		try {
			const contact = await saveContact(
				{
					id,
					nickname: name,
					startChat: true,
					avatarInfo: avatar,
					wechat,
					area,
					tags,
					roleplay: { ...roleplay, persona },
				},
				true,
				world,
			);
			if (!contact) return;
			recordDialogueMessage(id, "", worldNow());
			window.dispatchEvent(new Event("friend-added"));
			onClose();
			navigate(conversationPath(id));
		} catch {
			setImportError(t("base.storageWriteError"));
		} finally {
			saving.current = false;
			setBusy(false);
		}
	};

	return (
		<>
			<Drawer
				title={t("wechatPage.character.add")}
				extra={
					<Button
						type="text"
						disabled={busy}
						loading={importing}
						onClick={() => fileInput.current?.click()}
					>
						{t("wechatPage.character.import")}
					</Button>
				}
				aria-label={t("wechatPage.character.add")}
				placement="bottom"
				height="min(810px, 94dvh)"
				styles={{ body: { padding: "10px 18px" }, footer: { padding: "12px 18px" } }}
				open
				getContainer={false}
				rootStyle={{ position: "absolute" }}
				onClose={onClose}
				footer={
					resume ? (
						<div className="space-y-2">
							<p className="text-neutral-500 text-sm">{t("daily.separateHint")}</p>
							<Button block size="large" onClick={() => setSeparate(true)}>
								{t("daily.startOver")}
							</Button>
						</div>
					) : (
						<div className="space-y-2">
							{existing.length > 0 && (
								<button
									type="button"
									className="block py-1 text-sm text-wechatLink-1"
									disabled={busy}
									onClick={() => setSeparate(false)}
								>
									{t("daily.otherChats")}
								</button>
							)}
							{!card.name.trim() || !card.persona.trim() ? (
								<p className="text-neutral-500 text-sm">{t("start.required")}</p>
							) : (
								card.enabled && (
									<button
										type="button"
										className="block w-full truncate text-left text-sm text-wechatLink-1"
										onClick={() => setConnecting(true)}
									>
										{model
											? t("start.using", { name: model.name })
											: ENV_API_BASE_URL
												? t("start.server")
												: t("start.missing")}
									</button>
								)
							)}
							{acceptsContact(card) && (
								<p className="text-neutral-500 text-xs">{t("start.newContact")}</p>
							)}
							<Button block size="large" type="primary" disabled={!canCreate} onClick={create}>
								{t("wechatPage.character.startChat")}
							</Button>
						</div>
					)
				}
			>
				<div className="space-y-3">
					<input
						ref={fileInput}
						type="file"
						accept=".json,.png,application/json,image/png"
						className="hidden"
						onChange={(event) => {
							const file = event.target.files?.[0];
							event.target.value = "";
							if (file) void selectCard(file);
						}}
					/>
					{(chosen === "import" || drafts.current.has("import")) && (
						<button
							type="button"
							aria-pressed={chosen === "import"}
							className="text-sm aria-pressed:text-wechatBrand"
							onClick={() => switchTo("import")}
						>
							{t("start.imported")}
						</button>
					)}
					<fieldset
						aria-label={t("start.cast")}
						className="grid min-w-0 grid-cols-4 gap-1 border-black/5 border-b pb-2"
					>
						{starters.map((item) => (
							<StarterTile
								key={item.key}
								item={item}
								selected={chosen === item.key}
								added={friends.some((p) => p.roleplay?.starterId === item.key)}
								onChoose={() => switchTo(item.key)}
							/>
						))}
						<button
							type="button"
							aria-pressed={chosen === "custom"}
							onClick={() => switchTo("custom")}
							className="flex min-w-0 flex-col items-center rounded-lg py-2 text-sm aria-pressed:bg-[#ebf8f1] aria-pressed:text-[#12814e]"
						>
							<span
								className="mb-1 grid size-11 place-items-center rounded-lg border border-black/20 border-dashed text-2xl"
								aria-hidden="true"
							>
								＋
							</span>
							{t("start.original")}
						</button>
					</fieldset>
					{importError && <Alert type="error" message={importError} />}
					{resume ? (
						<section>
							<h3 className="mb-1 font-medium text-neutral-500 text-sm">{t("daily.resume")}</h3>
							{existing.map((person) => {
								const chat = byPeer.get(person.id);
								const label = sceneLabel(person.roleplay, true);
								return (
									<button
										key={person.id}
										type="button"
										className="flex min-h-16 w-full items-center gap-3 border-black/5 border-b py-2 text-left active:bg-wechatPressed"
										onClick={() => {
											onClose();
											navigate(conversationPath(person.id));
										}}
									>
										<UserAvatar id={person.id} className="shrink-0" />
										<span className="min-w-0 flex-1">
											<span className="block truncate font-medium">
												{person.remark || person.nickname}
												{(label || existing.length > 1) && (
													<span className="ml-1 text-neutral-500 text-xs">
														{label || person.wechat}
													</span>
												)}
											</span>
											<span className="block truncate text-neutral-500 text-sm">
												{chat?.lastMessage || person.wechat}
											</span>
										</span>
										<span className="shrink-0 text-sm text-wechatLink-1">{t("daily.open")}</span>
									</button>
								);
							})}
						</section>
					) : (
						<>
							{card.starterId && (
								<div className="space-y-2">
									<div className="space-y-1">
										<p className="font-medium text-sm text-wechatLink-1">
											{t(starterWork(card.starterId))}
										</p>
										<fieldset
											aria-label={t("start.identity.label")}
											className="grid min-w-0 grid-cols-2 gap-1 rounded-lg bg-[#f3f4f5] p-1"
										>
											{(["self", "canon"] as const).map((value) => (
												<button
													key={value}
													type="button"
													aria-pressed={value === mode}
													disabled={busy || importing}
													onClick={() => selectIdentity(value)}
													className="min-h-9 rounded-md px-1 py-1 font-medium text-[15px] text-neutral-600 leading-5 aria-pressed:bg-white aria-pressed:text-[#087c4c] aria-pressed:shadow-sm"
												>
													{value === "self"
														? t("start.identity.self")
														: t("start.identity.play", {
																name: t(`start.${card.starterId}.partner`),
															})}
												</button>
											))}
										</fieldset>
										{timeline && (
											<p className="text-[#137359] text-sm leading-5">
												{members.length
													? t("start.world.linked", {
															names: members.map((p) => p.nickname).join(" · "),
														})
													: t("start.world.first")}
												{(timeline.sceneIdentity?.track ?? 1) > 1 &&
													` · ${t("start.world.branch", { n: timeline.sceneIdentity?.track })}`}
											</p>
										)}
										{mode === "self" && me && (
											<button
												type="button"
												className="flex w-full items-center gap-2 py-1 text-sm"
												disabled={busy}
												onClick={() => setEditingSelf(true)}
											>
												<span className="truncate text-neutral-600">
													{me.nickname === "我"
														? t("start.nameHint")
														: `${t("start.me")} · ${me.nickname}`}
												</span>
												<span className="ml-auto shrink-0 text-wechatLink-1">
													{t("start.identity.edit")}
												</span>
											</button>
										)}
									</div>
								</div>
							)}
							<div className="flex items-center gap-4">
								<AvatarPicker
									key={chosen}
									name={card.name}
									value={avatar}
									change={setAvatar}
									busy={setBusy}
								/>
								<div className="min-w-0 flex-1 space-y-1">
									<label htmlFor={nameId}>{t("wechatPage.character.name")}</label>
									<Input
										id={nameId}
										value={card.name}
										maxLength={characterLimits.name}
										onChange={(event) => {
											if (chosen === "custom") customName.current = !!event.target.value.trim();
											setCard({ ...card, name: event.target.value });
										}}
									/>
								</div>
							</div>
							{!card.starterId && (
								<AnimeAvatars
									key={`portraits-${chosen}`}
									value={avatar}
									busy={busy || importing}
									change={(src, id) => {
										setAvatar(src);
										if (chosen === "custom" && !customName.current) {
											setCard({ ...card, name: t(`world.look_${id}`) });
										}
									}}
								/>
							)}
							<WorldFields
								id={id}
								name={card.name}
								role={card}
								changes={world}
								edit={setWorld}
								choose={(sceneIdentity) => setCard({ ...card, sceneIdentity })}
							/>
							<CharacterFields
								key={`${chosen}:${mode}`}
								creating
								id={id}
								name={card.name}
								value={card}
								onChange={setCard}
							/>
						</>
					)}
				</div>
			</Drawer>
			{editingSelf && <MyIdentity close={() => setEditingSelf(false)} />}
			{connecting && <ConnectModel close={() => setConnecting(false)} />}
		</>
	);
};

export default AddCharacter;
