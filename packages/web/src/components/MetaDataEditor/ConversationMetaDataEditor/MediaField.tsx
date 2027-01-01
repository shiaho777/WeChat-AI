import { appDB } from "@/db/appDatabase";
import { assetReference, storeAttachment } from "@/db/messageRepository";
import { chatFileKind, chatFileLimit } from "@/services/chatAttachments";
import { useMediaSource } from "@/services/media";
import { useState } from "react";
import { useTranslation } from "react-i18next";

export default function MediaField({
	kind,
	value,
	onChange,
}: { kind: "audio" | "video"; value?: string; onChange?: (value: string) => void }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.messageActions" });
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState(false);
	const { file } = useMediaSource(value);
	const choose = async (upload: File) => {
		setError(false);
		if (chatFileKind(upload) !== kind || upload.size > chatFileLimit) {
			setError(true);
			return;
		}
		setBusy(true);
		try {
			const ref = await assetReference(upload);
			await appDB.transaction("rw", appDB.assets, () => storeAttachment(ref, upload));
			onChange?.(ref.id);
		} catch {
			setError(true);
		} finally {
			setBusy(false);
		}
	};
	return (
		<div>
			<label className="inline-flex min-h-9 cursor-pointer items-center rounded-md bg-neutral-100 px-3">
				{t(kind === "video" ? "chooseVideo" : "chooseAudio")}
				<input
					type="file"
					className="sr-only"
					disabled={busy}
					accept={`${kind}/*`}
					onChange={(event) => {
						const upload = event.target.files?.[0];
						event.target.value = "";
						if (upload) void choose(upload);
					}}
				/>
			</label>
			{value && <span className="ml-2 break-all text-sm">{file?.name || t("attached")}</span>}
			{error && <p role="alert">{t("uploadError")}</p>}
		</div>
	);
}
