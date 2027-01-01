import { executeAgentRequest } from "@/services/agentRequest";
import { decodeChatSticker } from "@/services/chatStickers";
import type { IRoleplaySettings } from "@/stateV2/profile";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import ChatSticker from "@/wechatComponents/Chat/ChatSticker";
import { resolveSticker } from "@/wechatComponents/SlateText/stickerCatalog";
import { useAtomValue } from "jotai";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { messageBubbles } from "../../../../../shared/characterVoice";
import { buildCharacterRequest } from "../conversation/roleplay";
import { settingsEditorClass } from "../my/settings/SettingsList";

export default function VoicePreview({
	id,
	name,
	settings,
	modelId,
	status,
}: {
	id: string;
	name: string;
	settings: IRoleplaySettings;
	modelId?: string;
	status?: string;
}) {
	const { t } = useTranslation();
	const api = useAtomValue(apiSettingsAtom);
	const model = api.configs.find((model) => model.id === modelId) ?? resolveRoleplayModel(api);
	const [prompt, setPrompt] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [reply, setReply] = useState<ReturnType<typeof decodeChatSticker>>();
	const active = useRef<AbortController>();
	useEffect(() => () => active.current?.abort(), []);
	const preview = async () => {
		if (active.current || !prompt.trim() || !settings.persona.trim()) return;
		const controller = new AbortController();
		active.current = controller;
		setBusy(true);
		setReply(undefined);
		setError("");
		const timer = window.setTimeout(() => controller.abort("timeout"), 45000);
		try {
			const { request, recall, topic } = await buildCharacterRequest(
				{ id, nickname: name, status },
				settings,
				[{ role: "user", content: prompt }],
				"reply",
				{ model },
			);
			const completion = await executeAgentRequest(model, request, controller.signal, {
				recall,
				topic,
			});
			controller.signal.throwIfAborted();
			const result = decodeChatSticker(completion.text, request.stickers);
			if (!messageBubbles(result.text).length && !result.sticker) throw new Error();
			setReply(result);
		} catch {
			if (!controller.signal.aborted || controller.signal.reason === "timeout")
				setError(t("wechatPage.agent.generateFailed"));
		} finally {
			window.clearTimeout(timer);
			active.current = undefined;
			setBusy(false);
		}
	};
	const sticker = reply?.sticker && resolveSticker(reply.sticker);
	return (
		<details
			className="border-black/5 border-y py-3"
			onToggle={(e) => {
				if (!e.currentTarget.open) active.current?.abort();
			}}
		>
			<summary className="cursor-pointer">{t("wechatPage.life.previewVoice")}</summary>
			<p className="py-2 text-neutral-500 text-xs">{t("wechatPage.life.previewHelp")}</p>
			<textarea
				className={settingsEditorClass}
				rows={2}
				maxLength={500}
				disabled={busy}
				value={prompt}
				onChange={(e) => setPrompt(e.target.value)}
				aria-label={t("wechatPage.life.previewPrompt")}
				placeholder={t("wechatPage.life.previewPrompt")}
			/>
			<button
				type="button"
				className="min-h-11 text-sm text-wechatLink-1 disabled:text-neutral-400"
				disabled={!busy && (!settings.persona.trim() || !prompt.trim() || !name.trim())}
				onClick={() => (busy ? active.current?.abort() : void preview())}
			>
				{t(busy ? "wechatPage.agent.cancelRun" : "wechatPage.life.previewReply")}
			</button>
			{error && (
				<p role="alert" className="text-red-700 text-sm">
					{error}
				</p>
			)}
			<div aria-live="polite" className="flex flex-col items-start gap-1.5">
				{reply &&
					messageBubbles(reply.text).map((part, index) => (
						<p
							key={index}
							className="max-w-[85%] whitespace-pre-wrap break-words rounded-md bg-neutral-100 px-3 py-2"
						>
							{part}
						</p>
					))}
				{sticker && <ChatSticker sticker={sticker} small />}
			</div>
		</details>
	);
}
