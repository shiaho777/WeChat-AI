import { updateContact } from "@/services/contacts";
import { type IStateProfile, allProfilesAtom } from "@/stateV2/profile";
import { Drawer } from "antd";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { characterLimits } from "../characters/card";

export default function ContactNotes({
	profile,
	close,
}: { profile: IStateProfile; close: () => void }) {
	const { t } = useTranslation();
	const people = useAtomValue(allProfilesAtom);
	const [name, setName] = useState(profile.remark ?? "");
	const [description, describe] = useState(profile.description ?? "");
	const [value, setValue] = useState(profile.tags?.join(", ") ?? "");
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState(false);
	const tags = [
		...new Set(
			value
				.split(/[,，、]/)
				.map((tag) => tag.trim())
				.filter(Boolean),
		),
	];
	const suggestions = [...new Set([...tags, ...people.flatMap((person) => person.tags ?? [])])];
	const invalid =
		tags.length > 32 || tags.some((tag) => tag.length > 32 && !profile.tags?.includes(tag));
	const save = async () => {
		if (invalid || saving) return;
		setSaving(true);
		try {
			const updated = await updateContact(profile.id, {
				remark: name.trim() || undefined,
				description: description.trim() || undefined,
				tags,
			});
			if (!updated) throw new Error();
			close();
		} catch {
			setError(true);
			setSaving(false);
		}
	};
	return (
		<Drawer
			placement="bottom"
			title={t("detailUI.notes")}
			aria-label={t("detailUI.notes")}
			height="min(540px,92dvh)"
			open
			getContainer={false}
			rootStyle={{ position: "absolute" }}
			onClose={() => {
				if (!saving) close();
			}}
			closable={!saving}
			footer={
				<button
					type="submit"
					form="wx-contact-notes"
					disabled={invalid || saving}
					className="min-h-11 w-full rounded-full bg-wechatBrand text-base text-white disabled:opacity-50"
				>
					{t("base.save")}
				</button>
			}
		>
			<form
				id="wx-contact-notes"
				onSubmit={(e) => {
					e.preventDefault();
					void save();
				}}
			>
				<label>
					{t("wechatPage.character.remark")}
					<input
						type="text"
						placeholder={profile.nickname}
						value={name}
						maxLength={characterLimits.name}
						onChange={(e) => setName(e.target.value)}
					/>
				</label>
				<label>
					{t("wechatPage.friend.tags")}
					<input
						type="text"
						placeholder={t("wechatPage.character.tagsHint")}
						value={value}
						onChange={(e) => setValue(e.target.value)}
					/>
				</label>
				{invalid && (
					<p role="alert" className="text-red-600">
						{t("detailUI.tagsLimit")}
					</p>
				)}
				{suggestions.length > 0 && (
					<div className="flex max-h-28 flex-wrap gap-2 overflow-auto">
						{suggestions.map((tag) => (
							<button
								key={tag}
								type="button"
								aria-pressed={tags.includes(tag)}
								className="min-h-8 max-w-full truncate rounded-full bg-neutral-100 px-3 text-neutral-600 aria-pressed:bg-[#e2f7eb] aria-pressed:text-[#098252]"
								onClick={() =>
									setValue(
										(tags.includes(tag)
											? tags.filter((item) => item !== tag)
											: [...tags, tag]
										).join(", "),
									)
								}
							>
								{tag}
							</button>
						))}
					</div>
				)}
				<label>
					{t("wechatPage.friend.desc")}
					<textarea rows={3} value={description} onChange={(e) => describe(e.target.value)} />
				</label>
				{error && (
					<p role="alert" className="text-red-600">
						{t("base.storageWriteError")}
					</p>
				)}
			</form>
		</Drawer>
	);
}
