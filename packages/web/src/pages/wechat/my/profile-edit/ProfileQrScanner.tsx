import { saveImageToDB } from "@/db";
import { useAppNavigate } from "@/router/navigation";
import { AppLink as Link } from "@/router/navigation";
import { chatFileLimit } from "@/services/chatAttachments";
import { findContactByHandle } from "@/services/contacts";
import { marketPath, openPack } from "@/services/market";
import { photoForModel } from "@/services/photo";
import { analyzePhoto } from "@/services/photoContext";
import { allProfilesAtom, myProfileAtom } from "@/stateV2/profile";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import {
	CameraOutlined,
	CloseOutlined,
	EllipsisOutlined,
	PictureOutlined,
	QrcodeOutlined,
	SwapOutlined,
} from "@ant-design/icons";
import copy from "copy-to-clipboard";
import { useAtomValue } from "jotai";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import AddCharacter from "../../characters/AddCharacter";
import { type CharacterCard, parseCharacterCard } from "../../characters/card";
import { readCard } from "../../characters/readCard";
import { addFriendPath, notebookPath } from "../../index/chatPreferences";
import { saveNotebookItem } from "../../index/notebookStore";
import { profilePath } from "./ProfilePage";
import { ScanResult, appTarget } from "./ScanResult";
import { parseShareCode, scanPath } from "./profileShare";
import { captureScanPhoto, readQr, readQrPhoto } from "./scanImage";

const buttonLayout =
	"inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm disabled:opacity-50";
const toolClass = `${buttonLayout} bg-white/10 text-white hover:bg-white/20`;

import { ReceiveCodeForm } from "./ReceiveCodePanel";

function webAddress(value: string) {
	try {
		const parsed = new URL(value);
		if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.href;
	} catch {}
}

export default function ProfileQrScanner() {
	const { t: rootT } = useTranslation();
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.my.profile" });
	const { t: tool } = useTranslation(undefined, { keyPrefix: "wechatPage.tools" });
	const { hash, state } = useLocation();
	const profiles = useAtomValue(allProfilesAtom);
	const self = useAtomValue(myProfileAtom);
	const settings = useAtomValue(apiSettingsAtom);
	const navigate = useAppNavigate();
	const [seed, edit] = useState<{ card: CharacterCard & { area?: string }; avatar?: string }>();
	const [imported, loadCard] = useState<Awaited<ReturnType<typeof readCard>>>();
	const [result, setResult] = useState("");
	const [pasted, setPasted] = useState("");
	const [camera, setCamera] = useState(false);
	const [ready, setReady] = useState(false);
	const [facing, setFacing] = useState<"environment" | "user">("environment");
	const [photo, setPhoto] = useState<File>();
	const [preview, setPreview] = useState("");
	const [note, setNote] = useState("");
	const [saved, setSaved] = useState(false);
	const [more, setMore] = useState(false);
	const [busy, setBusy] = useState(false);
	const [saving, setSaving] = useState(false);
	const [feedback, setFeedback] = useState("");
	const [error, setError] = useState("");
	const [describing, setDescribing] = useState(false);
	const [description, setDescription] = useState("");
	const video = useRef<HTMLVideoElement>(null);
	const photoInput = useRef<HTMLInputElement>(null);
	const pending = useRef(0);
	const previous = useRef("");
	const analysis = useRef<AbortController>();
	const supportsImages = ({ capabilities }: (typeof settings.configs)[number]) =>
		!capabilities?.inputModalities?.length || capabilities.inputModalities.includes("image");
	const defaultModel = resolveRoleplayModel(settings);
	const model =
		defaultModel && supportsImages(defaultModel)
			? defaultModel
			: settings.configs.find(supportsImages);
	const qrPath = `${profilePath}/qr`;
	const back = state?.fromDiscover
		? "/wechat/discover/home"
		: state?.fromAddFriend
			? addFriendPath
			: state?.fromInbox
				? "/wechat"
				: qrPath;
	const accept = useCallback((raw: string) => {
		const text = raw.trim().slice(0, 8192);
		if (!text) return;
		loadCard(undefined);
		setResult(text);
		setError("");
		setFeedback("");
		setCamera(false);
		setMore(false);
	}, []);
	useEffect(() => {
		if (hash) accept(scanPath + hash);
		else if (typeof state?.invite === "string") accept(state.invite);
	}, [hash, accept, state?.invite]);
	useEffect(() => {
		const stopInBackground = () => {
			if (document.hidden) setCamera(false);
		};
		document.addEventListener("visibilitychange", stopInBackground);
		return () => {
			document.removeEventListener("visibilitychange", stopInBackground);
			pending.current++;
			analysis.current?.abort();
			analysis.current = undefined;
		};
	}, []);
	useEffect(() => {
		if (!photo) {
			setPreview("");
			return;
		}
		const url = URL.createObjectURL(photo);
		setPreview(url);
		return () => URL.revokeObjectURL(url);
	}, [photo]);
	useEffect(() => {
		if (!camera) return;
		let active = true;
		let stream: MediaStream | undefined;
		let timer: number | undefined;
		let reading = false;
		const fail = () => {
			if (!active) return;
			setError("cameraUnavailable");
			setCamera(false);
		};
		if (!navigator.mediaDevices?.getUserMedia) {
			fail();
			return;
		}
		void navigator.mediaDevices
			.getUserMedia({ video: { facingMode: { ideal: facing } }, audio: false })
			.then(async (feed) => {
				if (!active || !video.current) {
					feed.getTracks().forEach((track) => track.stop());
					return;
				}
				stream = feed;
				video.current.srcObject = feed;
				await video.current.play();
				if (!active) return;
				setReady(true);
				timer = window.setInterval(async () => {
					const frame = video.current;
					if (!active || !frame?.videoWidth || reading) return;
					reading = true;
					try {
						const text = await readQr(frame, frame.videoWidth, frame.videoHeight);
						if (active && text && text !== previous.current) {
							previous.current = text;
							accept(text);
						}
					} catch {
						return;
					} finally {
						reading = false;
					}
				}, 400);
			})
			.catch(fail);
		return () => {
			active = false;
			window.clearInterval(timer);
			stream?.getTracks().forEach((track) => track.stop());
			setReady(false);
		};
	}, [camera, facing, accept]);

	const resetDescription = () => {
		analysis.current?.abort();
		analysis.current = undefined;
		setDescribing(false);
		setDescription("");
	};
	const openCamera = () => {
		pending.current++;
		previous.current = "";
		resetDescription();
		setFeedback("");
		setError("");
		loadCard(undefined);
		setResult("");
		setPhoto(undefined);
		setBusy(false);
		setCamera(true);
	};
	const usePhoto = async (file?: File) => {
		if (!file) return;
		setError("");
		if (file.size > chatFileLimit) {
			setError("photoTooLarge");
			return;
		}
		const run = ++pending.current;
		resetDescription();
		setCamera(false);
		loadCard(undefined);
		const json = file.type === "application/json" || /\.json$/i.test(file.name);
		setPhoto(json ? undefined : file);
		setResult("");
		setSaved(false);
		setNote("");
		setFeedback("");
		setBusy(true);
		try {
			if (json) {
				const card = await readCard(file).catch(() => undefined);
				if (pending.current !== run) return;
				if (card) {
					loadCard(card);
					setResult(card.card.name);
				} else {
					const id = await openPack(file);
					if (pending.current === run) navigate(`${marketPath}?${new URLSearchParams({ id })}`);
				}
				return;
			}
			const text = await readQrPhoto(file);
			if (pending.current !== run) return;
			if (text) accept(text);
			else if (file.type === "image/png") {
				const card = await readCard(file).catch(() => undefined);
				if (pending.current === run && card) {
					loadCard(card);
					setResult(card.card.name);
				}
			}
		} catch {
			if (pending.current === run) {
				setPhoto(undefined);
				setError(json ? "badPack" : "photoUnreadable");
			}
		} finally {
			if (pending.current === run) setBusy(false);
		}
	};
	const takePhoto = async () => {
		if (!ready || busy) return;
		const run = ++pending.current;
		setBusy(true);
		try {
			const file = await captureScanPhoto(video.current);
			if (pending.current !== run) return;
			if (file) await usePhoto(file);
			else setError("photoUnreadable");
		} catch {
			if (pending.current === run) setError("photoUnreadable");
		} finally {
			if (pending.current === run) setBusy(false);
		}
	};
	const describePhoto = async () => {
		if (!photo || !model || analysis.current) return;
		const request = new AbortController();
		analysis.current = request;
		const timer = window.setTimeout(() => request.abort(), 45_000);
		setDescribing(true);
		setDescription("");
		setError("");
		try {
			const data = await photoForModel(photo);
			if (request.signal.aborted) throw new Error();
			const text = await analyzePhoto(model, data, tool("photoInstruction"), request.signal);
			if (analysis.current === request) setDescription(text.slice(0, 2000));
		} catch {
			if (analysis.current === request) setError("photoAnalysisFailed");
		} finally {
			window.clearTimeout(timer);
			if (analysis.current === request) {
				analysis.current = undefined;
				setDescribing(false);
			}
		}
	};
	const savePhoto = async () => {
		if (!photo || saved || saving || busy) return;
		setSaving(true);
		setError("");
		try {
			await saveNotebookItem(note, photo);
			setSaved(true);
		} catch {
			setError("photoSaveFailed");
		} finally {
			setSaving(false);
		}
	};
	const code = result && !imported ? parseShareCode(result) : undefined;
	const target = imported ? undefined : appTarget(result);
	const card = imported?.card ?? (result.startsWith("{") ? parseCharacterCard(result) : undefined);
	const pack = !card && result.startsWith("{") && result.includes('"members"');
	const review = async () => {
		const run = ++pending.current;
		setBusy(true);
		try {
			if (card) {
				const avatar = imported?.avatar ? await saveImageToDB(imported.avatar) : undefined;
				if (run === pending.current) edit({ card, avatar });
			} else {
				const id = await openPack(result);
				if (run === pending.current) navigate(`${marketPath}?${new URLSearchParams({ id })}`);
			}
		} catch {
			if (run === pending.current) setError("badPack");
		} finally {
			if (run === pending.current) setBusy(false);
		}
	};
	const contact = code?.kind === "contact" ? code : undefined;
	const existing = contact && findContactByHandle(profiles, contact.handle);
	const url = !code && result ? webAddress(result) : undefined;

	return (
		<div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#1f2022] text-white">
			<video
				ref={video}
				muted
				playsInline
				tabIndex={-1}
				className={`absolute inset-0 size-full object-cover ${ready ? "" : "invisible"}`}
			/>
			<header className="relative z-10 flex shrink-0 items-center justify-between gap-2 bg-black/25 p-3">
				<Link
					to={back}
					aria-label={tool("back")}
					className="grid size-10 place-items-center rounded-lg bg-white/10"
				>
					<CloseOutlined aria-hidden="true" />
				</Link>
				<h1 className="font-medium">{t("scanQr")}</h1>
				<div className="flex items-center gap-1">
					<Link
						to={qrPath}
						aria-label={tool("myCard")}
						className="grid size-10 place-items-center rounded-lg bg-white/10"
					>
						<QrcodeOutlined aria-hidden="true" />
					</Link>
					<button
						type="button"
						aria-label={tool("moreScan")}
						aria-expanded={more}
						onClick={() => setMore(!more)}
						className="grid size-10 place-items-center rounded-lg bg-white/10"
					>
						<EllipsisOutlined aria-hidden="true" />
					</button>
				</div>
			</header>
			{more && (
				<form
					className="relative z-10 flex items-center gap-2 bg-[#292a2d] p-3"
					onSubmit={(event) => {
						event.preventDefault();
						if (pasted.trim()) {
							pending.current++;
							resetDescription();
							setPhoto(undefined);
							setPasted("");
							setBusy(false);
							accept(pasted);
						}
					}}
				>
					<input
						aria-label={t("pasteQr")}
						placeholder={t("pasteQr")}
						maxLength={8192}
						value={pasted}
						onChange={(event) => setPasted(event.target.value)}
						className="min-h-10 min-w-0 flex-1 rounded bg-white px-3 text-neutral-900 outline-none"
					/>
					<button type="submit" className={toolClass} disabled={!pasted.trim()}>
						{t("readQr")}
					</button>
				</form>
			)}
			<div className="relative flex min-h-0 flex-1 flex-col items-center gap-3 overflow-y-auto px-4 py-5">
				{!photo && !result && (
					<div className="my-auto flex max-w-xs flex-col items-center gap-4 text-center">
						<div
							aria-hidden="true"
							className="relative grid aspect-square w-[min(62vw,260px)] place-items-center rounded-lg border border-white/35 bg-black/10"
						>
							{[
								"-top-0.5 -left-0.5 border-t-[3px] border-l-[3px] rounded-tl",
								"-top-0.5 -right-0.5 border-t-[3px] border-r-[3px] rounded-tr",
								"-bottom-0.5 -left-0.5 border-b-[3px] border-l-[3px] rounded-bl",
								"-bottom-0.5 -right-0.5 border-b-[3px] border-r-[3px] rounded-br",
							].map((c) => (
								<span key={c} className={`absolute size-6 border-[#09d674] ${c}`} />
							))}
							{!ready && <QrcodeOutlined className="text-5xl text-white/55" />}
						</div>
						<p className="rounded bg-black/25 px-2 py-1 text-sm">
							{ready ? tool("scanHint") : rootT("social.scanHint")}
						</p>
					</div>
				)}
				{preview && (
					<img
						src={preview}
						alt={tool("photoPreview")}
						className="max-h-56 max-w-full shrink-0 rounded-lg object-contain"
					/>
				)}
				{busy && (
					<p role="status" className="text-sm">
						{tool("readingPhoto")}
					</p>
				)}
				{result && (
					<section className="w-full max-w-sm space-y-2 rounded-lg bg-white p-4 text-neutral-900">
						{target ? (
							<ScanResult key={result} target={target} />
						) : card || pack ? (
							<>
								<h2 className="font-medium">{card?.name || rootT("social.pack")}</h2>
								<p className="line-clamp-4 break-words text-neutral-500 text-sm">{card?.persona}</p>
								<button
									type="button"
									disabled={busy}
									className="min-h-10 rounded-md bg-wechatBrand px-4 text-white"
									onClick={review}
								>
									{rootT("social.preview")}
								</button>
							</>
						) : contact ? (
							<>
								<h2 className="break-words font-medium">{contact.name}</h2>
								<p className="break-all text-neutral-600 text-sm">{contact.handle}</p>
								{contact.area && (
									<p className="break-words text-neutral-600 text-sm">{contact.area}</p>
								)}
								{!existing && (
									<p className="text-neutral-500 text-sm">{rootT("social.plainCard")}</p>
								)}
								{existing ? (
									<Link
										className="inline-flex min-h-9 items-center rounded bg-neutral-100 px-3 text-sm"
										to={
											existing.id === self?.id
												? profilePath
												: `/wechat/friend/${encodeURIComponent(existing.id)}`
										}
									>
										{t("openContact")}
									</Link>
								) : (
									<button
										type="button"
										className="min-h-9 rounded bg-wechatBrand px-3 text-sm text-white"
										onClick={() =>
											edit({
												card: {
													name: contact.name.slice(0, 80),
													wechat: contact.handle,
													area: contact.area,
													persona: "",
													enabled: true,
												},
											})
										}
									>
										{rootT("social.complete")}
									</button>
								)}
							</>
						) : code && code.kind !== "contact" ? (
							<ReceiveCodeForm key={code.token + code.kind} code={code} />
						) : (
							<>
								<h2 className="font-medium">{tool("scanResult")}</h2>
								<p className="max-h-28 overflow-y-auto whitespace-pre-wrap break-all text-sm">
									{result}
								</p>
								<div className="flex flex-wrap gap-2">
									<button
										type="button"
										className="min-h-9 rounded bg-neutral-100 px-3 text-sm"
										onClick={() => setFeedback(copy(result) ? "copySuccess" : "copyFailed")}
									>
										{tool("copyResult")}
									</button>
									{!url && result.length <= 120 && (
										<Link
											className="inline-flex min-h-9 items-center rounded bg-neutral-100 px-3 text-sm"
											to="/wechat/discover/search"
											state={{ searchText: result }}
										>
											{rootT("wechatPage.discover.search")}
										</Link>
									)}
									{url && (
										<a
											href={url}
											target="_blank"
											rel="noopener noreferrer"
											className="inline-flex min-h-9 items-center rounded bg-neutral-100 px-3 text-sm"
										>
											{tool("openAddress")}
										</a>
									)}
								</div>
							</>
						)}
					</section>
				)}
				{photo && (
					<div className="w-full max-w-sm space-y-2">
						{!result && !saved && !busy && (
							<section className="space-y-2 rounded-lg bg-white/10 p-3">
								{model ? (
									<>
										<p className="break-words text-sm">
											{tool("photoModel", {
												model: model.name || model.model,
												interpolation: { escapeValue: false },
											})}
										</p>
										{description ? (
											<>
												<p className="whitespace-pre-wrap break-words text-sm">{description}</p>
												<button
													type="button"
													className={toolClass}
													disabled={saving}
													onClick={() => setNote(description)}
												>
													{tool("useAsNote")}
												</button>
											</>
										) : (
											<button
												type="button"
												className={toolClass}
												disabled={describing || saving}
												onClick={() => void describePhoto()}
											>
												{tool(describing ? "analyzingPhoto" : "analyzePhoto")}
											</button>
										)}
									</>
								) : (
									<>
										<p className="text-sm">{tool("photoModelNeeded")}</p>
										<Link to="/wechat/my/settings/model" className={toolClass}>
											{tool("modelSettings")}
										</Link>
									</>
								)}
							</section>
						)}
						<textarea
							aria-label={tool("photoNote")}
							placeholder={tool("photoNote")}
							maxLength={2000}
							rows={2}
							value={note}
							disabled={saving || saved}
							onChange={(event) => setNote(event.target.value)}
							className="min-h-10 w-full rounded-md bg-white px-3 py-2 text-neutral-900"
						/>
						{saved ? (
							<Link to={notebookPath} className={toolClass}>
								{tool("openNotebook")}
							</Link>
						) : (
							<button
								type="button"
								onClick={() => void savePhoto()}
								disabled={saving || busy}
								className={toolClass}
							>
								{tool("savePhoto")}
							</button>
						)}
					</div>
				)}
			</div>
			{error && (
				<p role="alert" className="relative bg-black/40 px-4 py-2 text-center text-sm">
					{error === "storageWriteError"
						? rootT("base.storageWriteError")
						: error === "cameraUnavailable"
							? t(error)
							: error === "badPack"
								? rootT("social.badPack")
								: tool(error)}
				</p>
			)}
			{feedback && (
				<p role="status" className="relative bg-black/40 px-4 py-2 text-center text-sm">
					{feedback === "contactAdded" || feedback === "copyFailed" ? t(feedback) : tool(feedback)}
				</p>
			)}
			<footer className="relative flex shrink-0 flex-wrap items-center justify-center gap-2 bg-black/35 p-3">
				<button
					type="button"
					className={toolClass}
					disabled={busy || saving}
					onClick={() => photoInput.current?.click()}
				>
					<PictureOutlined aria-hidden="true" />
					{tool("album")} / {rootT("social.pack")}
				</button>
				<input
					ref={photoInput}
					type="file"
					aria-label={t("scanFromImage")}
					hidden
					accept="image/*,.json,application/json"
					onChange={(event) => {
						void usePhoto(event.currentTarget.files?.[0]);
						event.currentTarget.value = "";
					}}
				/>
				<button
					type="button"
					className={`${buttonLayout} bg-white text-neutral-900 hover:bg-neutral-100`}
					disabled={busy || saving || (camera && !ready)}
					onClick={() => (camera ? void takePhoto() : openCamera())}
				>
					<CameraOutlined aria-hidden="true" />
					{camera ? tool(ready ? "takePhoto" : "cameraStarting") : t("startCamera")}
				</button>
				<button
					type="button"
					className={toolClass}
					aria-label={tool("flipCamera")}
					disabled={busy || saving}
					onClick={() => {
						setFacing((value) => (value === "environment" ? "user" : "environment"));
						openCamera();
					}}
				>
					<SwapOutlined aria-hidden="true" />
				</button>
				{camera && (
					<button type="button" className={toolClass} onClick={() => setCamera(false)}>
						{t("stopCamera")}
					</button>
				)}
			</footer>
			{seed && (
				<AddCharacter seed={seed.card} seedAvatar={seed.avatar} onClose={() => edit(undefined)} />
			)}
		</div>
	);
}
