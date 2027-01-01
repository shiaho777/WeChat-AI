import { type IStateProfile, allProfilesAtom } from "@/stateV2/profile";
import { CheckOutlined, IdcardOutlined, SmileOutlined } from "@ant-design/icons";
import { Button } from "antd";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AppLink as Link } from "@/router/navigation";
import type { ProfileSave } from "./ProfileDetail";
import ProfilePage, { profilePath } from "./ProfilePage";

type Field = "name" | "tickle" | "wechat" | "signature" | "phone";
type Gender = IStateProfile["gender"];

const fields = {
	name: { key: "nickname", label: "name", title: "rename", limit: 40 },
	tickle: { key: "tickleText", label: "tickle", title: "editTickle", limit: 20 },
	wechat: { key: "wechat", label: "wid", title: "editId", limit: 20 },
	signature: { key: "signature", label: "signature", title: "signature", limit: 30 },
	phone: { key: "mobileNumber", label: "phone", title: "editPhone", limit: 24 },
} as const;
const tickleEmoji = ["🙂", "👋", "✨", "🐾", "💚", "🌙", "🤍", "🙌"];

export const validPhone = (value: string) =>
	/^\+?[\d\s().-]+$/.test(value) && value.replace(/\D/g, "").length >= 5;

export default function ProfileTextEditor({
	field,
	profile,
	save,
}: {
	field: Field;
	profile: IStateProfile;
	save: ProfileSave;
}) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.my.profile" });
	const profiles = useAtomValue(allProfilesAtom);
	const config = fields[field];
	const initial = profile[config.key] ?? "";
	const [value, setValue] = useState(initial);
	const [error, setError] = useState("");
	const [emojis, setEmojis] = useState(false);
	const limit = Math.max(config.limit, Array.from(initial).length);
	const change = (text: string) => {
		setValue(Array.from(text).slice(0, limit).join(""));
		setError("");
	};
	const next = value.trim();
	const submitting = () => {
		if (field === "wechat") {
			if (!/^[A-Za-z][A-Za-z0-9_-]{5,19}$/.test(next)) return setError(t("idFormat"));
			if (
				profiles.some(
					(other) =>
						other.id !== profile.id && other.wechat?.trim().toLowerCase() === next.toLowerCase(),
				)
			)
				return setError(t("idTaken"));
		}
		if (field === "phone" && next && !validPhone(next)) return setError(t("addressPhoneInvalid"));
		if (field === "name" && !next) return setError(t("nameRequired"));
		save({ [config.key]: next });
	};
	const hint =
		field === "wechat"
			? t("idFormat")
			: field === "tickle"
				? t("tickleHelp")
				: field === "phone"
					? t("phoneHelp")
					: "";
	return (
		<ProfilePage
			title={t(config.title)}
			save={submitting}
			disabled={next === initial}
			white={field === "tickle"}
			bottomSave={field === "tickle"}
			saveLabel={field === "tickle" ? t("done") : undefined}
		>
			<div className="mx-3 space-y-3 rounded-xl border border-black/5 bg-white p-4">
				<label className="flex min-h-12 items-center gap-2 border-black/10 border-b focus-within:border-wechatBrand">
					<span className="sr-only">{t(config.label)}</span>
					{field === "tickle" && <span className="shrink-0 text-sm">{t("ticklePrefix")}</span>}
					{field === "signature" ? (
						<textarea
							aria-label={t(config.label)}
							aria-invalid={!!error}
							rows={2}
							value={value}
							className="min-w-0 flex-1 resize-none bg-transparent py-2 outline-none"
							onChange={(event) => change(event.target.value)}
						/>
					) : (
						<input
							aria-label={t(config.label)}
							aria-invalid={!!error}
							value={value}
							type={field === "phone" ? "tel" : "text"}
							autoCapitalize={field === "wechat" ? "none" : undefined}
							spellCheck={field === "wechat" ? false : undefined}
							className="min-w-0 flex-1 bg-transparent py-2 outline-none"
							onChange={(event) => change(event.target.value)}
						/>
					)}
					{(field === "signature" || field === "tickle") && (
						<span className="shrink-0 text-black/45 text-xs tabular-nums">
							{limit - Array.from(value).length}
						</span>
					)}
				</label>
				{hint && !error && <p className="text-black/55 text-sm">{hint}</p>}
				{error && (
					<p role="alert" className="text-red-700 text-sm">
						{error}
					</p>
				)}
				{field === "tickle" && (
					<div>
						<Button
							type="text"
							aria-pressed={emojis}
							aria-label={t("insertEmoji")}
							icon={<SmileOutlined />}
							onClick={() => setEmojis(!emojis)}
						/>
						{emojis && (
							<div className="mt-2 flex flex-wrap gap-2">
								{tickleEmoji.map((emoji) => (
									<button
										key={emoji}
										type="button"
										className="size-9 rounded-lg bg-[#edf4f0]"
										onClick={() => change(value + emoji)}
									>
										{emoji}
									</button>
								))}
							</div>
						)}
					</div>
				)}
			</div>
		</ProfilePage>
	);
}

export function ProfileGender({ profile, save }: { profile: IStateProfile; save: ProfileSave }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.my.profile" });
	const [gender, setGender] = useState<Gender>(profile.hideGender ? undefined : profile.gender);
	const options: Gender[] = ["male", "female", undefined];
	return (
		<ProfilePage
			title={t("editGender")}
			save={() => save({ gender: gender ?? profile.gender, hideGender: !gender })}
			saveLabel={t("done")}
			flat
		>
			<div className="min-h-full bg-wechatBG-3 px-3 py-2">
				<fieldset className="divide-y divide-black/5 overflow-hidden rounded-xl border border-black/5 bg-white">
					<legend className="sr-only">{t("gender")}</legend>
					{options.map((option) => (
						<label
							key={option ?? ""}
							className="flex min-h-[54px] cursor-pointer items-center justify-between gap-3 px-4 [-webkit-tap-highlight-color:transparent] focus-within:bg-[#f4f4f4] active:bg-[#e5e5e5]"
						>
							<span>{t(option ?? "genderHidden")}</span>
							<input
								type="radio"
								name="profile-gender"
								className="sr-only"
								checked={gender === option}
								onChange={() => setGender(option)}
							/>
							{gender === option && (
								<CheckOutlined className="text-wechatBrand" aria-hidden="true" />
							)}
						</label>
					))}
				</fieldset>
			</div>
		</ProfilePage>
	);
}

export function ProfileAccount({
	field,
	profile,
}: { field: "phone" | "wechat"; profile: IStateProfile }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.my.profile" });
	const config = fields[field];
	const value = profile[config.key];
	return (
		<ProfilePage title={t(config.label)} white>
			<section className="mx-auto flex max-w-sm flex-col items-center gap-4 px-5 py-9 text-center">
				<span className="grid size-16 place-items-center rounded-2xl bg-[#eaf4ef] text-2xl text-wechatBrand">
					<IdcardOutlined />
				</span>
				<p className="break-all font-semibold text-xl">{value || t("noPhone")}</p>
				<p className="text-black/55 text-sm">
					{t(field === "wechat" ? "idOverview" : "phoneHelp")}
				</p>
				<Link
					to={`${profilePath}/${field}/edit`}
					className="mt-3 rounded-lg bg-wechatBrand px-6 py-2.5 font-medium text-sm text-white"
				>
					{t(config.title)}
				</Link>
			</section>
		</ProfilePage>
	);
}
