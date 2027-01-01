import i18n from "@/i18n";
export const chatFileLimit = 20 * 1024 * 1024;
export const dictationTextLimit = 2000;

export function chatFileKind(file?: Pick<File, "name" | "type">) {
	if (!file) return;
	for (const kind of ["image", "audio", "video"] as const)
		if (file.type.startsWith(`${kind}/`)) return kind;
	if (/\.(?:png|jpe?g|gif|webp|avif|heic|bmp)$/i.test(file.name)) return "image";
	if (/\.(?:mp4|m4v|webm|mov)$/i.test(file.name)) return "video";
	if (/\.(?:mp3|wav|ogg|m4a|aac|flac|opus)$/i.test(file.name)) return "audio";
	return "file";
}

export const recordingName = /^voice-\d+(?:-(\d+))?\./;

export function attachmentPreview(attachment?: { name?: string; mime?: string; type?: string }) {
	if (!attachment?.name) return;
	const { name } = attachment;
	const kind = chatFileKind({ name, type: attachment.mime || attachment.type || "" });
	if (!kind || kind === "file") return name;
	if (kind === "audio" && recordingName.test(name)) return i18n.t("speech.inboxPreview");
	return `[${i18n.t(`messageFacts.${kind}`)}]`;
}
