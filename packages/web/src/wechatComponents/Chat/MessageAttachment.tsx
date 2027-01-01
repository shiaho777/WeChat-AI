import type { AssetReference } from "@/db/appDatabase";
import { chatFileKind, recordingName } from "@/services/chatAttachments";
import { useMediaSource } from "@/services/media";
import type { FavoriteAttachment } from "@/stateV2/myLibrary";
import PhoneMedia from "@/wechatComponents/PhoneMedia";
import { FileOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";

import ChatImage from "./ChatImage";

export default function MessageAttachment({
	file,
	asset,
	reference,
	compact,
}: { file?: File; asset?: FavoriteAttachment; reference?: AssetReference; compact?: boolean }) {
	const { t } = useTranslation();
	const { url, file: stored, missing } = useMediaSource(reference?.id ?? asset?.source, file);
	const name =
		reference?.name ??
		asset?.name ??
		file?.name ??
		stored?.name ??
		t("wechatPage.my.favoritePage.kind.file");
	const type = reference?.type || stored?.type || file?.type || asset?.mime || "";
	const kind = chatFileKind({ name, type });
	const voice = kind === "audio" ? recordingName.exec(name) : null;

	if (missing)
		return (
			<p role="status" className="break-words text-neutral-600 text-sm">
				{name} · {t("wechatPage.inbox.loadError")}
			</p>
		);
	if (!url) return null;
	return (
		<div className="space-y-2">
			{kind === "image" && (
				<ChatImage
					key={url}
					src={url}
					alt={name}
					className={
						compact
							? "max-h-20 max-w-full rounded object-contain"
							: "max-h-60 max-w-full rounded-[9px] object-contain"
					}
					loading="lazy"
				/>
			)}
			{!compact && (kind === "video" || kind === "audio") && (
				<PhoneMedia
					theater
					source={url}
					name={name}
					recording={!!voice}
					recordedSeconds={voice?.[1] ? Number(voice[1]) / 1000 : undefined}
					video={kind === "video"}
				/>
			)}
			{(compact || kind === "file" || (!voice && kind === "audio")) && (
				<a
					href={url}
					download={name}
					className="inline-flex max-w-full items-center gap-2 rounded bg-black/5 px-2.5 py-2 text-[#344a5f] text-sm"
				>
					<FileOutlined aria-hidden="true" />
					<span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
				</a>
			)}
		</div>
	);
}
