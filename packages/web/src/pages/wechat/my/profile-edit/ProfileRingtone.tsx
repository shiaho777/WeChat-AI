import { generateNameAnchorGroup } from "@/stateV2/profile/anchors";
import { MYSELF_ID } from "@/faker/wechat/user";
import { AppLink as Link, useAppNavigate as useNavigate } from "@/router/navigation";
import { updateContact } from "@/services/contacts";
import {
	type IStateProfile,
	type ProfileRingtoneId,
	allProfilesAtom,
	
	otherS,
	starS,
} from "@/stateV2/profile";
import { showToast } from "@/wechatComponents/Toast";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import {
	CustomerServiceOutlined,
	HistoryOutlined,
	PauseCircleOutlined,
	PlayCircleOutlined,
} from "@ant-design/icons";
import { Button, Input } from "antd";
import { useAtomValue } from "jotai";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useSearchParams } from "react-router-dom";
import ProfilePage, { ProfileRow, profilePath } from "./ProfilePage";

const tunes: Record<ProfileRingtoneId, number[]> = {
	classic: [660, 880, 660, 880, 0, 660, 880],
	gentle: [392, 494, 587, 494, 0, 392, 494],
	bright: [587, 740, 988, 0, 740, 988, 1175],
	silent: [],
};
const tones = Object.keys(tunes) as ProfileRingtoneId[];

export const profileRingtone = (value?: ProfileRingtoneId): ProfileRingtoneId =>
	value && tones.includes(value) ? value : "classic";

function playTone(tone: ProfileRingtoneId, onDone: (failed: boolean) => void) {
	const context = new AudioContext();
	const notes = tunes[tone];
	const beat = 0.24;
	const start = context.currentTime + 0.04;
	for (const [index, frequency] of notes.entries()) {
		if (!frequency) continue;
		const oscillator = context.createOscillator();
		const volume = context.createGain();
		const time = start + index * beat;
		oscillator.frequency.value = frequency;
		oscillator.type = "sine";
		volume.gain.setValueAtTime(0, time);
		volume.gain.linearRampToValueAtTime(0.16, time + 0.02);
		volume.gain.exponentialRampToValueAtTime(0.001, time + 0.21);
		oscillator.connect(volume).connect(context.destination);
		oscillator.start(time);
		oscillator.stop(time + 0.22);
	}
	let active = true;
	const stop = () => {
		if (!active) return;
		active = false;
		window.clearTimeout(timer);
		void context.close().catch(() => {});
	};
	const timer = window.setTimeout(
		() => {
			stop();
			onDone(false);
		},
		120 + notes.length * beat * 1000,
	);
	void context.resume().catch(() => {
		if (!active) return;
		stop();
		onDone(true);
	});
	return stop;
}

const ringtonePath = `${profilePath}/ringtone`;

export default function ProfileRingtone({
	profile,
	view,
}: { profile: IStateProfile; view?: string }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.my.profile" });
	const { t: common } = useTranslation();
	const profiles = useAtomValue(allProfilesAtom);
	const navigate = useNavigate();
	const [params] = useSearchParams();
	const contactId = params.get("contact");
	const contacts = profiles.filter((person) => person.id !== MYSELF_ID);
	const contact = contacts.find((person) => person.id === contactId);
	const [query, setQuery] = useState("");
	const [playing, setPlaying] = useState<ProfileRingtoneId>();
	const [failed, setFailed] = useState(false);
	const stop = useRef<() => void>();
	const current = profileRingtone(profile.ringtone);
	const history = Array.from(new Set(profile.ringtoneHistory ?? [])).filter((tone) =>
		tones.includes(tone),
	);

	useEffect(() => {
		setQuery("");
		setPlaying(undefined);
		setFailed(false);
		return () => {
			stop.current?.();
			stop.current = undefined;
		};
	}, [view]);

	const preview = (tone: ProfileRingtoneId) => {
		stop.current?.();
		stop.current = undefined;
		setPlaying(undefined);
		setFailed(false);
		if (playing === tone || tone === "silent") return;
		try {
			stop.current = playTone(tone, (error) => {
				stop.current = undefined;
				setPlaying(undefined);
				setFailed(error);
			});
			setPlaying(tone);
		} catch {
			setFailed(true);
		}
	};
	const setTone = async (tone?: ProfileRingtoneId) => {
		try {
			const next = tone ?? "classic";
			const saved = await updateContact(profile.id, (old) => {
				if (contact) {
					const assignments = { ...old.contactRingtones };
					if (tone) assignments[contact.id] = tone;
					else delete assignments[contact.id];
					return { contactRingtones: assignments };
				}
				return {
					ringtone: next,
					ringtoneHistory: [
						next,
						...(old.ringtoneHistory ?? []).filter((item) => item !== next),
					].slice(0, 20),
				};
			});
			if (!saved) throw new Error("Ringtone update rejected");
			if (contact) navigate(`${ringtonePath}/contacts`, { replace: true });
			else if (view) navigate(ringtonePath, { replace: true });
		} catch {
			showToast({ type: "error", content: common("base.storageWriteError") });
		}
	};
	const playButton = (tone: ProfileRingtoneId) => (
		<Button
			type="text"
			disabled={tone === "silent"}
			aria-pressed={playing === tone}
			aria-label={t(playing === tone ? "stopTone" : "previewTone")}
			icon={playing === tone ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
			onClick={() => preview(tone)}
		/>
	);
	const error = failed && (
		<p role="alert" className="mx-3 text-red-700 text-sm">
			{t("toneFailed")}
		</p>
	);

	if (contactId && (!contact || view !== "library"))
		return <Navigate to={`${ringtonePath}/contacts`} replace />;
	if (view === "contacts") {
		const search = query.trim().toLowerCase();
		const groups = [
			...generateNameAnchorGroup(
				contacts
					.filter(
						(person) =>
							!search ||
							[person.nickname, person.remark, person.wechat].some((value) =>
								value?.toLowerCase().includes(search),
							),
					)
					.map((person) => ({
						id: person.id,
						name: person.remark || person.nickname || person.id,
						isStarred: person.isStarred,
						avatarInfo: person.avatarInfo,
					})),
			),
		].filter(([, items]) => items.length);
		return (
			<ProfilePage title={t("chooseContact")} back={ringtonePath}>
				<div className="mx-3 space-y-3">
					<Input
						type="search"
						aria-label={t("searchContacts")}
						placeholder={t("searchContacts")}
						value={query}
						allowClear
						onChange={(event) => setQuery(event.target.value)}
					/>
					{groups.length ? (
						<nav
							className="flex flex-wrap gap-2 text-wechatBrand text-sm"
							aria-label={t("contactIndex")}
						>
							{groups.map(([key], index) => (
								<a key={index} href={`#tone-contacts-${index}`}>
									{key === starS ? "☆" : key === otherS ? "#" : String(key)}
								</a>
							))}
						</nav>
					) : (
						<p className="text-black/55 text-sm">{t("noContacts")}</p>
					)}
					{groups.map(([key, entries], index) => (
						<section key={index} id={`tone-contacts-${index}`}>
							<h2 className="mb-1 px-1 text-black/50 text-xs">
								{key === starS
									? common("wechatPage.contacts.starred")
									: key === otherS
										? "#"
										: String(key)}
							</h2>
							<div className="divide-y divide-black/5 overflow-hidden rounded-xl">
								{entries.map(({ id, name }) => (
									<ProfileRow
										key={id}
										to={`${ringtonePath}/library?contact=${encodeURIComponent(id)}`}
										label={name}
										icon={<UserAvatar id={id} size="small" className="h-8 w-8" />}
										value={
											profile.contactRingtones?.[id]
												? t(`tones.${profile.contactRingtones[id]}`)
												: undefined
										}
									/>
								))}
							</div>
						</section>
					))}
				</div>
			</ProfilePage>
		);
	}
	if (view === "library" || view === "history") {
		const shown = (view === "history" ? history : tones).filter((id) =>
			t(`tones.${id}`).toLowerCase().includes(query.trim().toLowerCase()),
		);
		return (
			<ProfilePage
				title={t(view === "history" ? "toneHistory" : "chooseTone")}
				back={ringtonePath + (contact ? "/contacts" : "")}
			>
				<div className="mx-3 space-y-3">
					{contact && (
						<p className="text-black/60 text-sm">
							{t("toneFor", { name: contact.remark || contact.nickname })}
						</p>
					)}
					<Input
						allowClear
						type="search"
						aria-label={t("searchTones")}
						placeholder={t("searchTones")}
						value={query}
						onChange={(event) => setQuery(event.target.value)}
					/>
					{shown.map((tone) => (
						<article
							key={tone}
							className="flex items-center gap-3 rounded-xl border border-black/5 bg-white px-3 py-4"
						>
							<span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[#f2f2f2] text-wechatBrand">
								<CustomerServiceOutlined />
							</span>
							<span className="min-w-0 flex-1 break-words font-medium">{t(`tones.${tone}`)}</span>
							{playButton(tone)}
							<Button type="primary" onClick={() => setTone(tone)}>
								{t("useTone")}
							</Button>
						</article>
					))}
					{!shown.length && (
						<p className="text-black/55 text-sm">
							{t(view === "history" && !query ? "noToneHistory" : "noTones")}
						</p>
					)}
					{contact && <Button onClick={() => setTone()}>{t("useDefaultTone")}</Button>}
					{error}
				</div>
			</ProfilePage>
		);
	}
	if (view) return <Navigate to={ringtonePath} replace />;
	return (
		<ProfilePage
			title={t("icr")}
			action={
				<Link
					to={`${ringtonePath}/history`}
					title={t("toneHistory")}
					aria-label={t("toneHistory")}
					className="grid size-10 place-items-center justify-self-end text-wechatBrand"
				>
					<HistoryOutlined />
				</Link>
			}
		>
			<div className="mx-3 space-y-3">
				<section className="space-y-4 rounded-xl border border-black/5 bg-white p-5 text-center">
					<div className="mx-auto flex max-w-60 items-center justify-center gap-3 rounded-xl bg-[#f2f2f2] p-4 text-wechatBrand">
						<CustomerServiceOutlined className="text-2xl" />
						<div className="min-w-0 text-left">
							<h2 className="font-semibold">{t(`tones.${current}`)}</h2>
							<p className="mt-1 text-black/50 text-xs">{t("activeTone")}</p>
						</div>
						{playButton(current)}
					</div>
					<div className="flex flex-wrap justify-center gap-2">
						<Link
							className="rounded-lg bg-wechatBrand px-4 py-2 text-sm text-white"
							to={`${ringtonePath}/library`}
						>
							{t("changeTone")}
						</Link>
						<Button
							onClick={() => {
								stop.current?.();
								setPlaying(undefined);
								setTone();
							}}
							disabled={current === "classic"}
						>
							{t("restoreTone")}
						</Button>
					</div>
				</section>
				<div className="overflow-hidden rounded-xl border border-black/5">
					<ProfileRow to={`${ringtonePath}/contacts`} label={t("friendTone")} />
				</div>
				{error}
			</div>
		</ProfilePage>
	);
}
