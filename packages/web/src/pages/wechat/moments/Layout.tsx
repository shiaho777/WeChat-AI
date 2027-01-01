import CameraOutlinedSVG from "@/assets/camera-outlined.svg?react";
import sunset from "@/assets/demo/sunset.webp";
import { h } from "@/components/HashAssets";
import { canBeDetected } from "@/components/NodeDetected";
import { useMemoScrollPos } from "@/components/useMemoScrollPos";
import useMode from "@/components/useMode";
import { saveImageToDB } from "@/db";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import { MYSELF_ID } from "@/faker/wechat/user";
import { updateContact } from "@/services/contacts";
import { hasMomentDraft } from "@/services/momentDraft";
import { EBottomNavBars } from "@/stateV2/bottomNavbars";
import { useToggleNavbarActivated } from "@/wechatComponents/BottomNavbar";
import { PageBack } from "@/wechatComponents/Page";
import { showToast } from "@/wechatComponents/Toast";
import { useRef } from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Outlet, useMatch } from "react-router-dom";
import { twJoin } from "tailwind-merge";
import CoverOperations from "./CoverOperations";
import MomentComposer, { useMomentComposer } from "./MomentComposer";
import TopAvatar from "./TopAvatar";
import { usePartMetaData, useProfile } from "./hook";

const MomentsLayout = () => {
	const { t } = useTranslation();
	const isTimeline = !!useMatch("/wechat/moments");
	const { id, momentsBackgroundInfo } = useProfile();
	const { scrollRef } = useMemoScrollPos(
		isTimeline ? "wechatMomentsLayout" : `wechatMomentsLayout:${id}`,
	);
	const [scrolled, setScrolled] = useState(false);
	const [expanded, setExpanded] = useState(false);
	const { composing, launch, close } = useMomentComposer();
	const hasDraft = useLiveQueryResult(hasMomentDraft)?.value;
	const { isPreview } = useMode();
	const holding = useRef<number>();
	const [uploading, upload] = useState(false);
	const changeCover = async (file: File) => {
		upload(true);
		try {
			if (!file.type.startsWith("image/") || file.size > 10 * 1024 * 1024) throw new Error();
			const src = URL.createObjectURL(file);
			try {
				const image = new Image();
				image.src = src;
				await image.decode();
			} finally {
				URL.revokeObjectURL(src);
			}
		} catch {
			upload(false);
			showToast({ type: "error", content: t("socialUI.coverFail") });
			return;
		}
		try {
			if (!(await updateContact(id, { momentsBackgroundInfo: await saveImageToDB(file) })))
				throw new Error();
		} catch {
			showToast({ type: "error", content: t("base.storageWriteError") });
		} finally {
			upload(false);
		}
	};

	const metaDataPart = usePartMetaData();
	const isOwnCover = id === MYSELF_ID;
	const showExpanded = expanded && !isOwnCover;
	useToggleNavbarActivated(EBottomNavBars.DISCOVER);

	const afterPublish = () => {
		close();
		scrollRef.current?.scrollTo({ top: 0 });
	};

	return (
		<div className="relative flex min-h-0 flex-1 flex-col bg-white">
			<header
				data-scrolled={scrolled}
				className={twJoin(
					"wx-moment-header absolute inset-x-0 top-0 z-10 grid h-11 grid-cols-[44px_1fr_44px] items-center",
					scrolled
						? "bg-wechatSurface text-[#191919]"
						: "bg-gradient-to-b from-black/40 to-transparent text-white",
				)}
			>
				<div>
					<PageBack to={isTimeline ? "/wechat/discover/home" : "/wechat/moments"} protectEdit />
				</div>
				<h1 className="min-w-0 truncate text-center font-medium text-[17px]">
					<button
						type="button"
						tabIndex={scrolled ? 0 : -1}
						onClick={() =>
							scrollRef.current?.scrollTo({
								top: 0,
								behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
									? "instant"
									: "smooth",
							})
						}
					>
						{t("wechatPage.moments.title")}
					</button>
				</h1>
				<div className="flex justify-end">
					{isOwnCover && (
						<button
							type="button"
							className="grid size-11 place-items-center"
							aria-label={t("wechatPage.moments.compose")}
							data-draft={hasDraft}
							title={hasDraft ? t("socialUI.draftHint") : undefined}
							onContextMenu={(event) => event.preventDefault()}
							onPointerDown={(event) => {
								if (event.isPrimary && event.button === 0) holding.current = event.timeStamp;
							}}
							onPointerCancel={() => {
								holding.current = undefined;
							}}
							onClick={(event) => {
								const plain =
									!!event.detail &&
									holding.current !== undefined &&
									event.timeStamp - holding.current >= 460;
								holding.current = undefined;
								void launch(plain);
							}}
						>
							<CameraOutlinedSVG fill="currentColor" className="h-5 w-5" />
						</button>
					)}
				</div>
			</header>
			<div
				ref={scrollRef}
				className={twJoin("min-h-0 flex-1", showExpanded ? "overflow-hidden" : "overflow-auto")}
				onScroll={({ currentTarget }) =>
					setScrolled(
						currentTarget.scrollTop >=
							Math.max(0, (currentTarget.firstElementChild?.clientHeight ?? 0) - 52),
					)
				}
				data-wheel-id="wechatMomentsLayout"
			>
				<canBeDetected.div
					className={twJoin(
						"wx-cover relative overflow-hidden bg-[#545868]",
						showExpanded ? "h-5/6" : "aspect-[3/2] w-full",
					)}
					metaData={{ treeItemDisplayName: "朋友圈背景图", ...metaDataPart }}
				>
					<h.img
						key={momentsBackgroundInfo}
						src={momentsBackgroundInfo || sunset}
						className="h-full w-full object-cover object-center"
						alt=""
						onError={(event) => {
							const image = event.currentTarget;
							if (image.getAttribute("src") !== sunset) image.setAttribute("src", sunset);
							else image.style.visibility = "hidden";
						}}
					/>
					{isOwnCover && isPreview && (
						<label className="wx-cover-input">
							<input
								type="file"
								disabled={uploading}
								aria-label={t("socialUI.cover")}
								accept="image/*"
								onChange={(e) => {
									const file = e.target.files?.[0];
									e.target.value = "";
									if (file) void changeCover(file);
								}}
							/>
						</label>
					)}
					{!isOwnCover && (
						<button
							type="button"
							className="absolute inset-0"
							aria-label={t("wechatPage.moments.cover")}
							aria-expanded={showExpanded}
							onClick={() => setExpanded(!showExpanded)}
						/>
					)}
				</canBeDetected.div>
				<div className="relative flex flex-col">
					{showExpanded ? <CoverOperations /> : <TopAvatar />}
					<Outlet context={() => launch()} />
				</div>
			</div>
			{composing && <MomentComposer {...composing} onClose={close} onPublished={afterPublish} />}
		</div>
	);
};

export default MomentsLayout;
