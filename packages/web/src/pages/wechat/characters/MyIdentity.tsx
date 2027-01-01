import { updateContact } from "@/services/contacts";
import { myProfileAtom } from "@/stateV2/profile";
import { Button, Drawer, Input } from "antd";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import AvatarPicker from "./AvatarPicker";
import { AnimeAvatars } from "./PortraitGallery";

export default function MyIdentity({ close }: { close: () => void }) {
	const { t } = useTranslation();
	const me = useAtomValue(myProfileAtom)!;
	const [name, setName] = useState(me.nickname === "我" ? "" : me.nickname);
	const [avatar, setAvatar] = useState(me.avatarInfo);
	const [intro, setIntro] = useState(me.introduction ?? "");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState(false);
	const save = async () => {
		if (busy || !name.trim()) return;
		setBusy(true);
		try {
			if (
				!(await updateContact(me.id, {
					nickname: name.trim(),
					avatarInfo: avatar,
					introduction: intro.trim(),
				}))
			)
				throw new Error();
			close();
		} catch {
			setBusy(false);
			setError(true);
		}
	};
	return (
		<Drawer
			placement="bottom"
			title={t("start.me")}
			aria-label={t("start.me")}
			getContainer={false}
			rootStyle={{ position: "absolute" }}
			open
			height="min(510px,94dvh)"
			onClose={close}
			footer={
				<Button type="primary" block size="large" disabled={busy || !name.trim()} onClick={save}>
					{t("base.save")}
				</Button>
			}
		>
			<div className="flex items-center gap-5">
				<AvatarPicker name={name} value={avatar} change={setAvatar} busy={setBusy} />
				<label className="min-w-0 flex-1">
					{t("start.name")}
					<Input
						className="mt-2"
						maxLength={32}
						value={name}
						onChange={(e) => setName(e.target.value)}
						placeholder={t("start.nameHint")}
					/>
				</label>
			</div>
			<AnimeAvatars value={avatar} busy={busy} change={setAvatar} />
			<label className="mt-2 block">
				{t("start.intro")}
				<Input.TextArea
					className="mt-2"
					maxLength={500}
					rows={4}
					showCount
					placeholder={t("start.introHint")}
					value={intro}
					onChange={(e) => setIntro(e.target.value)}
				/>
			</label>
			<p className="mt-6 text-neutral-500 text-sm">{t("start.scope")}</p>
			{error && <p role="alert">{t("base.storageWriteError")}</p>}
		</Drawer>
	);
}
