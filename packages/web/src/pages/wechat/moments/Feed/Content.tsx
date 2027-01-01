import CommentOutlinedSVG from "@/assets/comment-outlined.svg?react";
import LikeFilledSVG from "@/assets/like-filled.svg?react";
import LikeOutlinedSVG from "@/assets/like-outlined.svg?react";
import More2OutlinedSVG from "@/assets/more-2-outlined.svg?react";
import useModeNavigate from "@/components/useModeNavigate";
import { MYSELF_ID } from "@/faker/wechat/user";
import { conversationPath } from "@/router/paths";
import { isVideoSource, useMediaSource } from "@/services/media";
import { setMomentLike } from "@/services/moments";
import { getModeValueSnapshot } from "@/stateV2/mode";
import { type IStateFeed, feedAtom } from "@/stateV2/moments";
import { worldNow } from "@/stateV2/world";
import ChatImage from "@/wechatComponents/Chat/ChatImage";
import PhoneMedia from "@/wechatComponents/PhoneMedia";
import SlateText from "@/wechatComponents/SlateText";
import { SLATE_EMPTY_VALUE } from "@/wechatComponents/SlateText/utils";
import { showToast } from "@/wechatComponents/Toast";
import { LockOutlined, MessageOutlined } from "@ant-design/icons";
import {
	FloatingPortal,
	autoUpdate,
	offset,
	shift,
	useClick,
	useDismiss,
	useFloating,
	useInteractions,
	useTransitionStyles,
} from "@floating-ui/react";
import dayjs from "dayjs";
import { useAtomValue } from "jotai";
import { isEqual } from "lodash-es";
import { memo, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { twJoin } from "tailwind-merge";
function MomentMedia({
	sources,
	index,
	video,
}: { sources: string[]; index: number; video?: boolean }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.messageActions" });
	const source = sources[index];
	const { url, file, missing } = useMediaSource(source);
	if (!url) return <span role="status">{missing && t("imageMissing")}</span>;
	if (video && isVideoSource(source, file)) return <PhoneMedia source={url} video />;
	return (
		<ChatImage
			key={url}
			src={url}
			alt={t(video ? "videoCover" : "viewImage")}
			className="aspect-square w-full object-cover"
			gallery={{ sources, index }}
		/>
	);
}

type Props = {
	id: IStateFeed["id"];
	fromDetail?: boolean;
	onComment: () => void;
};

function MomentText({ children }: { children: React.ReactNode }) {
	const ref = useRef<HTMLDivElement>(null);
	const [expanded, toggle] = useState(false);
	const [long, more] = useState(false);
	const { t } = useTranslation();
	useLayoutEffect(() => {
		const node = ref.current;
		if (!node || expanded) return;
		const check = () => more(node.scrollHeight > node.clientHeight + 1);
		const observer = new ResizeObserver(check);
		observer.observe(node);
		check();
		return () => observer.disconnect();
	}, [expanded, children]);
	return (
		<div className="mt-1">
			<div ref={ref} className={expanded ? "" : "wx-clamp"}>
				{children}
			</div>
			{long && (
				<button
					className="pt-1 text-wechatLink-1"
					type="button"
					aria-expanded={expanded}
					onClick={() => toggle(!expanded)}
				>
					{t(expanded ? "socialUI.fold" : "socialUI.expand")}
				</button>
			)}
		</div>
	);
}
const FeedContent = ({ id, fromDetail, onComment }: Props) => {
	const feed = useAtomValue(feedAtom(id));
	const [exactTime, showTime] = useState(false);
	const [operationsVisible, setOperationsVisible] = useState(false);
	const navigate = useModeNavigate();
	const { refs, floatingStyles, context } = useFloating({
		open: operationsVisible,
		onOpenChange: (v) => {
			getModeValueSnapshot() === "preview" && setOperationsVisible(v);
		},
		placement: "left",
		strategy: "fixed",
		whileElementsMounted: autoUpdate,
		middleware: [offset(6), shift({ padding: 6, crossAxis: true })],
	});
	const click = useClick(context);
	const dismiss = useDismiss(context, { ancestorScroll: true });
	const { isMounted, styles: animationStyles } = useTransitionStyles(context, {
		initial: {
			transform: "scaleX(0)",
		},
	});
	const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss]);
	const { t, i18n } = useTranslation();

	if (!feed) return null;

	const { content, sendTimestamp, likeUserIds } = feed;

	const isLiked = likeUserIds?.includes(MYSELF_ID);
	const isEN = i18n.language === "en-US";

	const renderFeedPureText = () => {
		const { type } = content;
		switch (type) {
			case "text":
			case "textWithImages":
			case "video":
				if (content.text && !isEqual(content.text, SLATE_EMPTY_VALUE)) {
					return fromDetail ? (
						<div className="mt-1">
							<SlateText content={content.text} />
						</div>
					) : (
						<MomentText>
							<SlateText content={content.text} />
						</MomentText>
					);
				}
				return null;
			default:
				return null;
		}
	};

	const renderFeedImages = () => {
		const sources =
			content.type === "textWithImages"
				? content.imagesInfo
				: content.type === "video"
					? [content.videoInfo]
					: [];
		if (!sources.length) return null;
		return (
			<div
				className={twJoin(
					"mt-2 grid gap-1",
					sources.length === 1
						? "max-w-[65%] grid-cols-1"
						: sources.length === 4
							? "max-w-[75%] grid-cols-2"
							: "grid-cols-3",
				)}
			>
				{sources.map((source, index) => (
					<MomentMedia
						key={source + index}
						sources={sources}
						index={index}
						video={content.type === "video"}
					/>
				))}
			</div>
		);
	};

	const handleLikeByMyself = () => {
		setOperationsVisible(false);
		void setMomentLike(id, MYSELF_ID, !isLiked)
			.then((done) => {
				if (!done) throw new Error();
			})
			.catch(() => showToast({ type: "error", content: t("base.storageWriteError") }));
	};

	const handleClickComment = () => {
		setOperationsVisible(false);
		onComment();
	};

	return (
		<>
			{renderFeedPureText()}
			{renderFeedImages()}
			<div className="mt-2 flex items-center justify-between">
				<div className="flex flex-wrap items-center gap-x-2">
					{fromDetail ? (
						<button
							className="text-[13px] text-neutral-500"
							type="button"
							aria-pressed={exactTime}
							onClick={() => showTime(!exactTime)}
						>
							{exactTime
								? dayjs(sendTimestamp).format("YYYY-MM-DD HH:mm")
								: dayjs(sendTimestamp).from(dayjs(worldNow()))}
						</button>
					) : (
						<button
							type="button"
							className="bg-transparent py-1 text-gray-600 text-sm"
							aria-label={t("wechatPage.moments.details")}
							onClick={() => navigate(`/wechat/moments/${id}`)}
						>
							{dayjs(sendTimestamp).from(dayjs(worldNow()))}
						</button>
					)}
					{feed.userId !== MYSELF_ID &&
						feed.audience?.type === "include" &&
						feed.audience.ids.length === 1 &&
						feed.audience.ids[0] === MYSELF_ID && (
							<span className="inline-flex items-center gap-1 text-neutral-500 text-xs">
								<LockOutlined aria-hidden="true" />
								{t("wechatPage.moments.justUs")}
							</span>
						)}
				</div>
				<button
					type="button"
					ref={refs.setReference}
					{...getReferenceProps()}
					aria-label={t("wechatPage.moments.actions")}
					aria-expanded={operationsVisible}
					className="wx-moment-more flex h-9 w-11 items-center justify-center rounded-lg bg-wechatBG-3"
				>
					<More2OutlinedSVG fill="#465677" className="h-4 w-6" />
				</button>
				{isMounted && (
					<FloatingPortal root={document.getElementById("screen")}>
						<div
							ref={refs.setFloating}
							style={floatingStyles}
							{...getFloatingProps()}
							className="wx-moment-popup flex select-none text-white"
						>
							<div
								className="flex min-h-9 origin-right rounded bg-wechatBG-2"
								style={animationStyles}
							>
								<button
									type="button"
									className={twJoin(
										"relative flex cursor-pointer items-center justify-center rounded rounded-r-none py-1 text-xs after:absolute after:right-0 after:h-3 after:w-[1px] after:bg-black hover:bg-wechatBG-1",
										isEN && "w-20",
										!isEN && "w-18",
									)}
									onClick={handleLikeByMyself}
								>
									{isLiked ? (
										<>
											<LikeFilledSVG fill="#E14949" className="mr-[2px] h-5 w-5" />
											{t("wechatPage.moments.cancel")}
										</>
									) : (
										<>
											<LikeOutlinedSVG fill="white" className="mr-[2px] h-5 w-5" />
											{t("wechatPage.moments.like")}
										</>
									)}
								</button>
								<button
									type="button"
									className={twJoin(
										"flex cursor-pointer items-center justify-center rounded rounded-l-none py-1 text-xs hover:bg-wechatBG-1",
										isEN && "w-20",
										!isEN && "w-18",
									)}
									onClick={handleClickComment}
								>
									<CommentOutlinedSVG fill="white" className="mr-[2px] h-5 w-5" />
									{t("wechatPage.moments.comment")}
								</button>
								{feed.userId !== MYSELF_ID && (
									<button
										type="button"
										className="flex w-[72px] items-center justify-center gap-1 border-white/20 border-l text-xs"
										onClick={() => {
											setOperationsVisible(false);
											navigate(
												`${conversationPath(feed.userId)}?${new URLSearchParams({ moment: id })}`,
											);
										}}
									>
										<MessageOutlined aria-hidden="true" />
										{t("circleStory.ask")}
									</button>
								)}
							</div>
						</div>
					</FloatingPortal>
				)}
			</div>
		</>
	);
};

export default memo(FeedContent);
