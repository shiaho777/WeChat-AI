import { chatFileKind } from "@/services/chatAttachments";
import { useMediaSource } from "@/services/media";
import { CloseOutlined, FileOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import PhoneMedia from "../PhoneMedia";
import ChatImage from "./ChatImage";
export default function AttachmentDraft({ file, remove }: { file: File; remove: () => void }) {
	const { url } = useMediaSource(undefined, file);
	const { t } = useTranslation();
	const kind = chatFileKind(file);
	return (
		<div className="wx-attachment-draft">
			{kind === "image" && url ? (
				<ChatImage src={url} alt={file.name} className="size-14 rounded-xl object-cover" />
			) : kind === "video" && url ? (
				<PhoneMedia theater source={url} video name={file.name} />
			) : (
				<FileOutlined />
			)}
			<span className="min-w-0 flex-1">
				<span className="block truncate">{file.name}</span>
				<small>
					{file.size >= 1048576
						? `${(file.size / 1048576).toFixed(1)} MB`
						: `${Math.max(1, Math.ceil(file.size / 1024))} KB`}
				</small>
			</span>
			<button type="button" aria-label={t("wechatPage.inbox.removeAttachment")} onClick={remove}>
				<CloseOutlined />
			</button>
		</div>
	);
}
