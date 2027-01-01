import { isVideoSource, useMediaSource } from "@/services/media";
import type { IConversationTypeImage } from "@/stateV2/conversation";
import type { IStateProfile } from "@/stateV2/profile";
import ChatImage from "@/wechatComponents/Chat/ChatImage";
import PhoneMedia from "@/wechatComponents/PhoneMedia";
import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import { twJoin } from "tailwind-merge";
import CommonBlock from "./CommonBlock";

type Props = {
	imageInfo: IConversationTypeImage["imageInfo"];
	upperText: IConversationTypeImage["upperText"];
	senderId: IStateProfile["id"];
	role: IConversationTypeImage["role"];
	isVideo?: boolean;
};

const Image = ({ imageInfo, upperText, senderId, role, isVideo }: Props) => {
	const [imageShape, setimageShape] = useState<"wide" | "long" | null>(null);

	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.messageActions" });
	const { url, file, missing } = useMediaSource(imageInfo);
	const video = isVideo && isVideoSource(imageInfo, file);

	return (
		<CommonBlock
			upperText={upperText}
			senderId={senderId}
			innerBlockClassName={twJoin("p-0 flex", role === "mine" ? "justify-end" : "justify-start")}
		>
			{video && url ? (
				<PhoneMedia theater source={url} video />
			) : !url ? (
				<span className="block min-h-24 min-w-24" role="status">{missing ? t("imageMissing") : null}</span>
			) : (
				<div
					className={twJoin(
						imageShape === "wide" && "max-w-[80%]",
						imageShape === "long" && "max-w-[40%]",
						isVideo && "relative",
					)}
				>
					<ChatImage
						key={url}
						src={url}
						alt={t(isVideo ? "videoCover" : "viewImage")}
						className="rounded object-contain object-center"
						onLoad={({ currentTarget }) =>
							setimageShape(
								currentTarget.naturalWidth >= currentTarget.naturalHeight ? "wide" : "long",
							)
						}
					/>
					{isVideo && <p className="mt-1 text-neutral-500 text-xs">{t("videoCover")}</p>}
				</div>
			)}
		</CommonBlock>
	);
};

export default memo(Image);
