import { decodeSpeech, synthesizeSpeech } from "@/services/speechSynthesis";
import {
	speechDefaults,
	speechSettingsAtom,
	speechConfigError,
	type SpeechEngine,
	type SpeechProvider,
} from "@/stateV2/speechModel";
import { allProfilesAtom } from "@/stateV2/profile";
import { primaryAccount } from "@/stateV2/identity";
import PhoneSelect from "@/wechatComponents/PhoneSelect";
import { useSpeechPlayback } from "@/wechatComponents/Chat/useSpeechPlayback";
import { Input, Switch } from "antd";
import { useAtom, useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { SettingsGroup, SettingsList, SettingsRow, settingsFieldWidth } from "./SettingsList";

const voiceOptions = {
	minimax: ["female-shaonv", "male-qn-qingse", "male-qn-jingying", "female-yujie"],
	openai: ["coral", "alloy", "ash", "nova", "onyx", "sage", "shimmer"],
};

const models = {
	minimax: ["speech-2.8-hd", "speech-2.8-turbo"],
	openai: ["gpt-4o-mini-tts", "tts-1", "tts-1-hd"],
};

export default function SpeechSettingsPage() {
	const { t } = useTranslation();
	const [params] = useSearchParams();
	const [stored, save] = useAtom(speechSettingsAtom);
	const people = useAtomValue(allProfilesAtom).filter((person) => person.id !== primaryAccount);
	const [draft, setDraft] = useState(stored);
	const [actor, setActor] = useState(
		people.find((p) => p.id === params.get("character"))?.id ?? "",
	);
	const [sample, setSample] = useState(t("speech.sample"));
	const [saved, setSaved] = useState(false);
	const { provider } = draft;
	const engine = draft.engines[provider];
	const playback = useSpeechPlayback(
		JSON.stringify([
			provider,
			engine.model,
			engine.voice,
			engine.speed,
			engine.baseUrl,
			engine.voices[actor],
			actor,
			sample,
		]),
	);
	const issue = speechConfigError(draft);
	const update = (patch: Partial<typeof draft>) => {
		setSaved(false);
		setDraft((current) => ({ ...current, ...patch }));
	};
	const edit = (patch: Partial<SpeechEngine>) =>
		update({ engines: { ...draft.engines, [provider]: { ...engine, ...patch } } });
	const field = (key: string, control: React.ReactNode) => (
		<SettingsRow
			label={t("speech." + key)}
			controlClassName={settingsFieldWidth}
			control={control}
		/>
	);
	function voiceInput(override: boolean) {
		const key = override ? "actorVoice" : "voice";
		const value = override ? engine.voices[actor] ?? "" : engine.voice;
		return (
			<div className="w-full">
				<Input
					list={"speech-" + key}
					aria-label={t("speech." + key)}
					value={value}
					maxLength={200}
					placeholder={override ? engine.voice : undefined}
					onChange={(e) =>
						edit(
							override
								? { voices: { ...engine.voices, [actor]: e.target.value } }
								: { voice: e.target.value },
						)
					}
				/>
				<datalist id={"speech-" + key}>
					{voiceOptions[provider].map((id) => (
						<option key={id} value={id} />
					))}
				</datalist>
			</div>
		);
	}
	const fromCharacter = people.find((person) => person.id === params.get("character"));
	return (
		<SettingsList
			title={t("speech.title")}
			back={
				fromCharacter
					? "/wechat/friend/" + encodeURIComponent(fromCharacter.id)
					: "/wechat/my/settings/model"
			}
			action={
				<button
					type="button"
					className="mr-4 min-h-11 justify-self-end font-medium text-wechatBrand disabled:text-neutral-400"
					disabled={draft.enabled && !!issue}
					onClick={() => {
						save(draft);
						setSaved(true);
					}}
				>
					{t(saved ? "speech.savedShort" : "speech.save")}
				</button>
			}
		>
			<SettingsGroup footer={t("speech.help")}>
				{field(
					"enable",
					<Switch
						aria-label={t("speech.enable")}
						checked={draft.enabled}
						onChange={(enabled) => update({ enabled })}
					/>,
				)}
				{field(
					"voiceReplies",
					<Switch
						aria-label={t("speech.voiceReplies")}
						checked={draft.voiceReplies}
						disabled={!draft.enabled}
						onChange={(voiceReplies) => update({ voiceReplies })}
					/>,
				)}
			</SettingsGroup>
			<SettingsGroup
				title={t("speech.service")}
				footer={issue && draft.enabled ? t("speech." + issue) : undefined}
			>
				{field(
					"provider",
					<PhoneSelect<SpeechProvider>
						className="w-full"
						aria-label={t("speech.provider")}
						value={provider}
						onChange={(provider) => update({ provider })}
						options={[
							{ value: "minimax", label: "MiniMax" },
							{ value: "openai", label: t("speech.compatible") },
						]}
					/>,
				)}
				{field(
					"address",
					<Input
						aria-label={t("speech.address")}
						type="url"
						placeholder={speechDefaults.engines[provider].baseUrl}
						value={engine.baseUrl}
						onChange={(e) => {
							const baseUrl = e.target.value;
							const origin = (value: string) => {
								try {
									return new URL(value).origin;
								} catch {
									return "";
								}
							};
							edit(
								origin(baseUrl) === origin(engine.baseUrl) ? { baseUrl } : { baseUrl, apiKey: "" },
							);
						}}
					/>,
				)}
				{field(
					"key",
					<Input.Password
						aria-label={t("speech.key")}
						autoComplete="off"
						value={engine.apiKey}
						onChange={(e) => edit({ apiKey: e.target.value })}
					/>,
				)}
				{field(
					"model",
					<div className="w-full">
						<Input
							list="speech-model"
							aria-label={t("speech.model")}
							maxLength={180}
							value={engine.model}
							onChange={(e) => edit({ model: e.target.value })}
						/>
						<datalist id="speech-model">
							{models[provider].map((name) => (
								<option key={name} value={name} />
							))}
						</datalist>
					</div>,
				)}
				{field("voice", voiceInput(false))}
				{field(
					"speed",
					<PhoneSelect<number>
						className="w-full"
						aria-label={t("speech.speed")}
						value={engine.speed}
						onChange={(speed) => edit({ speed })}
						options={[0.5, 0.75, 1, 1.25, 1.5, 2].map((value) => ({ value, label: value + "×" }))}
					/>,
				)}
			</SettingsGroup>
			<SettingsGroup title={t("speech.roles")}>
				{field(
					"actor",
					<PhoneSelect<string>
						className="w-full"
						aria-label={t("speech.actor")}
						value={actor}
						onChange={setActor}
						showSearch
						options={[
							{ value: "", label: t("speech.default") },
							...people.map((p) => ({ value: p.id, label: p.remark || p.nickname })),
						]}
					/>,
				)}
				{actor &&
					field(
						"mode",
						<PhoneSelect<string>
							className="w-full"
							aria-label={t("speech.mode")}
							value={draft.modes[actor] ?? ""}
							onChange={(value) => {
								const modes = { ...draft.modes };
								if (value === "voice" || value === "text") modes[actor] = value;
								else delete modes[actor];
								update({ modes });
							}}
							options={[
								{ value: "", label: t("speech.inherit") },
								{ value: "voice", label: t("speech.voiceMessage") },
								{ value: "text", label: t("speech.text") },
							]}
						/>,
					)}
				{actor && field("actorVoice", voiceInput(true))}
			</SettingsGroup>
			<SettingsGroup title={t("speech.audition")} footer={t("speech.previewHelp")}>
				<div className="px-4 pt-3">
					<Input.TextArea
						aria-label={t("speech.sampleText")}
						value={sample}
						maxLength={220}
						rows={2}
						onChange={(e) => setSample(e.target.value)}
					/>
				</div>
				<button
					type="button"
					className="w-full py-3 font-medium text-[#576b95] disabled:text-neutral-400"
					disabled={!!issue || !sample.trim()}
					onClick={() =>
						void playback.play(async (context, signal) =>
							decodeSpeech(context, await synthesizeSpeech(draft, actor, sample, signal)),
						)
					}
				>
					{t(
						"speech." +
							(playback.state === "idle"
								? "audition"
								: playback.state === "loading"
									? "cancel"
									: "stop"),
					)}
				</button>
			</SettingsGroup>
			{playback.error && (
				<p role="alert" className="px-4 text-sm text-red-700">
					{playback.error}
				</p>
			)}
			{saved && (
				<p role="status" className="px-4 pb-4 text-sm">
					{t("speech.saved")}
				</p>
			)}
		</SettingsList>
	);
}
