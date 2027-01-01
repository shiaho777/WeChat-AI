import { saveImageToDB } from "@/db";
import type { IStateProfile } from "@/stateV2/profile";
import { AvatarImage } from "@/wechatComponents/User/UserAvatar";
import { Button } from "antd";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AnimeAvatars } from "../../characters/PortraitGallery";
import type { ProfileSave } from "./ProfileDetail";
import ProfilePage from "./ProfilePage";

type AvatarDraft = { url: string; file?: File };

export default function ProfileAvatar({
	profile,
	save,
}: {
	profile: IStateProfile;
	save: ProfileSave;
}) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.my.profile" });
	const [draft, setDraft] = useState<AvatarDraft>();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const input = useRef<HTMLInputElement>(null);
	const mounted = useRef(false);

	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);

	const draftUrl = draft?.url;
	useEffect(
		() => () => {
			if (draftUrl?.startsWith("blob:")) URL.revokeObjectURL(draftUrl);
		},
		[draftUrl],
	);

	const choose = async (file?: File) => {
		if (!file || busy) return;
		if (!file.type.startsWith("image/") || file.size > 10 * 1024 * 1024) {
			setError(t("avatarInvalid"));
			return;
		}
		setBusy(true);
		setError("");
		const url = URL.createObjectURL(file);
		try {
			const image = new Image();
			image.src = url;
			await image.decode();
			if (mounted.current) {
				setDraft({ url, file });
			} else {
				URL.revokeObjectURL(url);
			}
		} catch {
			URL.revokeObjectURL(url);
			if (mounted.current) setError(t("avatarInvalid"));
		} finally {
			if (mounted.current) setBusy(false);
		}
	};

	const submit = async () => {
		if (!draft || busy) return;
		setBusy(true);
		setError("");
		try {
			const avatarInfo = draft.file ? await saveImageToDB(draft.file) : draft.url;
			if (mounted.current) save({ avatarInfo });
		} catch {
			if (mounted.current) setError(t("avatarSaveFailed"));
		} finally {
			if (mounted.current) setBusy(false);
		}
	};

	return (
		<ProfilePage title={t("photo")} save={() => void submit()} disabled={!draft || busy}>
			<div className="space-y-4 bg-white px-4 py-6 text-center">
				<div className="flex justify-center">
					<AvatarImage
						name={profile.nickname}
						src={draft?.url ?? profile.avatarInfo}
						alt={t("photo")}
						className="h-32 w-32 rounded-xl"
					/>
				</div>
				<input
					ref={input}
					type="file"
					accept="image/*"
					hidden
					aria-label={t("choosePhoto")}
					onChange={(event) => {
						const file = event.currentTarget.files?.[0];
						event.currentTarget.value = "";
						void choose(file);
					}}
				/>
				<div className="flex flex-wrap justify-center gap-2">
					<Button type="primary" disabled={busy} onClick={() => input.current?.click()}>
						{t("choosePhoto")}
					</Button>
					<Button
						disabled={busy || !(draft?.url ?? profile.avatarInfo)}
						onClick={() => {
							setDraft({ url: "" });
							setError("");
						}}
					>
						{t("defaultPhoto")}
					</Button>
				</div>
				<AnimeAvatars
					value={draft?.url ?? profile.avatarInfo}
					busy={busy}
					change={(url) => {
						setDraft({ url });
						setError("");
					}}
				/>
				{error && (
					<p role="alert" className="text-red-700 text-sm">
						{error}
					</p>
				)}
			</div>
		</ProfilePage>
	);
}
