import { sharedWorld } from "@/services/sceneWorld";
import { activeAccount } from "@/stateV2/identity";
import type { ICharacterWorldEntry, IRoleplaySettings } from "@/stateV2/profile";
import PhoneSelect from "@/wechatComponents/PhoneSelect";
import { Checkbox, Input, Select, Switch } from "antd";
import { nanoid } from "nanoid";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { type CharacterVoice, characterVoices } from "../../../../../shared/characterVoice";
import ReplyPreferences from "./ReplyPreferences";
import VoicePreview from "./VoicePreview";
import { characterLimits, isWorldBookComplete } from "./card";

type WorldBookProps = {
	entries: ICharacterWorldEntry[];
	onChange: (value: ICharacterWorldEntry[]) => void;
};

const WorldBook = ({ entries, onChange }: WorldBookProps) => {
	const { t } = useTranslation();
	const prefix = useId();
	const update = (index: number, entry: ICharacterWorldEntry) =>
		onChange(entries.map((old, current) => (current === index ? entry : old)));

	return (
		<details className="rounded border border-black/10 px-3 py-2">
			<summary className="cursor-pointer font-medium">
				{t("wechatPage.character.worldBook", { count: entries.length })}
			</summary>
			<p className="my-2 text-gray-600 text-xs">{t("wechatPage.character.worldBookHelp")}</p>
			<div className="space-y-3">
				{entries.map((entry, index) => {
					const id = `${prefix}-${index}`;
					return (
						<section key={entry.id} className="space-y-2 border-black/10 border-t pt-2">
							<div className="flex items-center justify-between gap-2">
								<Checkbox
									checked={!!entry.constant}
									onChange={(event) => update(index, { ...entry, constant: event.target.checked })}
								>
									{t("wechatPage.character.alwaysInclude")}
								</Checkbox>
								<button
									type="button"
									className="rounded bg-transparent p-1 text-red-700"
									aria-label={t("wechatPage.character.removeEntry", { number: index + 1 })}
									onClick={() => onChange(entries.filter((_, current) => current !== index))}
								>
									{t("base.delete")}
								</button>
							</div>
							{!entry.constant && (
								<>
									<label className="block" htmlFor={`${id}-keys`}>
										{t("wechatPage.character.keywords")}
									</label>
									<Select
										id={`${id}-keys`}
										className="w-full"
										mode="tags"
										open={false}
										value={entry.keys}
										tokenSeparators={[",", "，", "、"]}
										onChange={(keys) => update(index, { ...entry, keys: keys.slice(0, 32) })}
										placeholder={t("wechatPage.character.keywordsHint")}
									/>
									{!!entry.secondaryKeys?.length && (
										<>
											<label className="block" htmlFor={`${id}-secondary`}>
												{t("wechatPage.character.secondaryKeywords")}
											</label>
											<Select
												id={`${id}-secondary`}
												className="w-full"
												mode="tags"
												open={false}
												value={entry.secondaryKeys}
												tokenSeparators={[",", "，", "、"]}
												onChange={(keys) =>
													update(index, {
														...entry,
														secondaryKeys: keys.length ? keys.slice(0, 32) : undefined,
													})
												}
												placeholder={t("wechatPage.character.keywordsHint")}
											/>
										</>
									)}
								</>
							)}
							<label className="block" htmlFor={`${id}-content`}>
								{t("wechatPage.character.entryContent")}
							</label>
							<Input.TextArea
								id={`${id}-content`}
								rows={2}
								maxLength={characterLimits.entry}
								value={entry.content}
								onChange={(event) => update(index, { ...entry, content: event.target.value })}
							/>
						</section>
					);
				})}
				<button
					type="button"
					className="rounded bg-transparent py-1 text-wechatBrand disabled:text-gray-500"
					disabled={entries.length >= characterLimits.entries}
					onClick={() => onChange([...entries, { id: nanoid(8), content: "", keys: [] }])}
				>
					{t("wechatPage.character.addWorldEntry")}
				</button>
			</div>
			{!isWorldBookComplete(entries) && (
				<p role="status" className="mt-2 text-red-700 text-xs">
					{t("wechatPage.character.incompleteEntry")}
				</p>
			)}
		</details>
	);
};

const CharacterFields = <T extends IRoleplaySettings>({
	value,
	id,
	name,
	modelId,
	creating = false,
	status,
	onChange,
}: {
	value: T;
	id: string;
	name: string;
	modelId?: string;
	creating?: boolean;
	status?: string;
	onChange: (value: T) => void;
}) => {
	const prefix = useId();
	const { t } = useTranslation();

	const voiceFields = (
		<>
			{" "}
			<div className="space-y-1">
				<label htmlFor={`${prefix}-voice`}>{t("wechatPage.life.voice")}</label>
				<PhoneSelect<CharacterVoice>
					id={`${prefix}-voice`}
					className="w-full"
					value={value.voice ?? "natural"}
					options={Object.keys(characterVoices).map((id) => ({
						value: id as CharacterVoice,
						label: t(`wechatPage.life.voices.${id}`),
					}))}
					onChange={(voice) => onChange({ ...value, voice })}
				/>
				<p className="py-1 text-neutral-500 text-sm">
					{(value.starterId && value.voiceOriginals?.[0]) ||
						t(`wechatPage.life.samples.${value.voice ?? "natural"}`)}
				</p>
				<label htmlFor={`${prefix}-custom`}>{t("wechatPage.life.custom")}</label>
				<Input.TextArea
					id={`${prefix}-custom`}
					rows={2}
					maxLength={800}
					value={value.voiceCustom ?? ""}
					placeholder={t("wechatPage.life.customHint")}
					onChange={(event) => onChange({ ...value, voiceCustom: event.target.value })}
				/>
			</div>
			{!!value.voiceOriginals?.length && (
				<div className="space-y-1">
					<p className="text-neutral-500 text-sm">{t("wechatPage.life.phrases")}</p>
					{value.voiceOriginals.map((line) => (
						<div
							key={line}
							className="flex items-start justify-between gap-3 border-black/5 border-b py-2"
						>
							<span className="whitespace-pre-wrap text-sm">{line}</span>
							<button
								className="shrink-0 text-sm text-wechatLink-1"
								type="button"
								onClick={() =>
									onChange({
										...value,
										voiceOriginals: value.voiceOriginals?.filter((text) => text !== line),
									})
								}
							>
								{t("wechatPage.life.remove")}
							</button>
						</div>
					))}
				</div>
			)}
		</>
	);
	return (
		<div className="space-y-3">
			<div className="space-y-1">
				<label htmlFor={`${prefix}-persona`}>{t("wechatPage.conversation.personaLabel")}</label>
				<Input.TextArea
					id={`${prefix}-persona`}
					value={value.persona}
					maxLength={characterLimits.persona}
					rows={3}
					autoSize={value.starterId && { minRows: 3, maxRows: 7 }}
					onChange={(event) => onChange({ ...value, persona: event.target.value })}
					placeholder={t("wechatPage.conversation.personaPlaceholder")}
				/>
			</div>
			<div className="space-y-1">
				<label htmlFor={`${prefix}-background`}>{t("wechatPage.character.background")}</label>
				<Input.TextArea
					id={`${prefix}-background`}
					rows={3}
					maxLength={characterLimits.background}
					value={value.background ?? ""}
					placeholder={t("wechatPage.character.backgroundHint")}
					onChange={(event) => onChange({ ...value, background: event.target.value })}
				/>
			</div>
			{sharedWorld(value) && value.sceneIdentity?.owner === activeAccount && (
				<div className="border-black/5 border-y py-2">
					<div className="flex min-h-10 items-center justify-between">
						<label htmlFor={`${prefix}-share`}>{t("start.world.share")}</label>
						<Switch
							id={`${prefix}-share`}
							checked={value.shareWithPeers !== false}
							onChange={(shareWithPeers) => onChange({ ...value, shareWithPeers })}
						/>
					</div>
					<p className="text-neutral-500 text-xs leading-5">{t("start.world.hint")}</p>
				</div>
			)}

			<div className="space-y-2">
				<div className="flex items-center gap-2">
					<Switch
						id={`${prefix}-enabled`}
						checked={value.enabled}
						onChange={(enabled) => onChange({ ...value, enabled })}
					/>
					<label htmlFor={`${prefix}-enabled`}>{t("wechatPage.conversation.autoReply")}</label>
				</div>
				<p className="text-gray-600 text-xs">{t("wechatPage.conversation.roleplayDescription")}</p>
				{value.enabled && <ReplyPreferences value={value} onChange={onChange} />}
			</div>
			{creating ? (
				<details className="space-y-2">
					<summary className="cursor-pointer py-2">{t("wechatPage.life.voice")}</summary>
					{voiceFields}
				</details>
			) : (
				voiceFields
			)}
			<VoicePreview id={id} name={name} settings={value} modelId={modelId} status={status} />
			<details className="rounded border border-black/10 px-3 py-2">
				<summary>{t(creating ? "wechatPage.life.hours" : "wechatPage.life.rhythm")}</summary>
				{!creating && (
					<label className="mt-3 block">
						{t("wechatPage.life.relationship")}
						<Input.TextArea
							rows={2}
							maxLength={400}
							value={value.relationships?.[activeAccount] ?? ""}
							onChange={(event) =>
								onChange({
									...value,
									relationships: { ...value.relationships, [activeAccount]: event.target.value },
								})
							}
						/>
					</label>
				)}
				<div className="flex min-h-12 items-center justify-between gap-2">
					<label htmlFor={`${prefix}-hours`}>{t("wechatPage.life.hours")}</label>
					<Switch
						id={`${prefix}-hours`}
						checked={!!value.activeHours}
						onChange={(enabled) =>
							onChange({
								...value,
								activeHours: enabled ? { start: "09:00", end: "22:00" } : undefined,
							})
						}
					/>
				</div>
				<p className="mb-2 text-neutral-500 text-sm">
					{t(value.activeHours ? "wechatPage.life.hoursHint" : "wechatPage.life.flexibleHours")}
				</p>
				{value.activeHours && (
					<div className="flex gap-3">
						{(["start", "end"] as const).map((key) => (
							<label key={key} className="flex-1 text-neutral-600 text-sm">
								{t(
									key === "end" && value.activeHours!.start > value.activeHours!.end
										? "wechatPage.agent.quietTomorrow"
										: `wechatPage.life.${key}`,
								)}
								<input
									type="time"
									className="block w-full rounded bg-wechatField p-2 text-black"
									value={value.activeHours![key]}
									onChange={(event) =>
										event.target.value &&
										onChange({
											...value,
											activeHours: { ...value.activeHours!, [key]: event.target.value },
										})
									}
								/>
							</label>
						))}
					</div>
				)}
			</details>
			<details className="space-y-2 rounded border border-black/10 px-3 py-2">
				<summary className="cursor-pointer font-medium">
					{t("wechatPage.character.context")}
				</summary>

				<label className="block" htmlFor={`${prefix}-examples`}>
					{t("wechatPage.character.examples")}
				</label>
				<Input.TextArea
					id={`${prefix}-examples`}
					value={value.examples ?? ""}
					maxLength={characterLimits.examples}
					rows={2}
					onChange={(event) => onChange({ ...value, examples: event.target.value })}
				/>
			</details>
			<WorldBook
				entries={value.worldBook ?? []}
				onChange={(worldBook) => onChange({ ...value, worldBook })}
			/>
			<div className="space-y-2">
				<div className="flex min-h-12 items-center justify-between gap-2 border-black/5 border-t">
					<label htmlFor={`${prefix}-status`}>{t("wechatPage.life.autoStatus")}</label>
					<Switch
						id={`${prefix}-status`}
						checked={value.autoStatus !== false}
						onChange={(autoStatus) => onChange({ ...value, autoStatus })}
					/>
				</div>
				<div className="flex items-center justify-between gap-3 border-black/5 border-t pt-3">
					<label htmlFor={`${prefix}-stickers`}>{t("wechatPage.conversation.agentStickers")}</label>
					<Switch
						id={`${prefix}-stickers`}
						checked={value.stickersEnabled !== false}
						onChange={(stickersEnabled) => onChange({ ...value, stickersEnabled })}
					/>
				</div>
			</div>
		</div>
	);
};

export default CharacterFields;
