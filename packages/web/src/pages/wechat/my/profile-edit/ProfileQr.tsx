import { AppLink as Link } from "@/router/navigation";
import type { IStateProfile } from "@/stateV2/profile";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { EllipsisOutlined, GiftOutlined, InboxOutlined, UserAddOutlined } from "@ant-design/icons";
import { Dropdown } from "antd";
import copy from "copy-to-clipboard";
import { saveAs } from "file-saver";
import { useAtom } from "jotai";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate } from "react-router-dom";
import ContactQrCode, { qrColors, qrStyleAtom } from "./ContactQrCode";
import ProfilePage, { profilePath } from "./ProfilePage";
import ProfileQrScanner from "./ProfileQrScanner";
import { regionName } from "./ProfileRegion";
import { scanPath, shareLink } from "./profileShare";

import { ReceiveCodePanel } from "./ReceiveCodePanel";

const qrPath = `${profilePath}/qr`;
const summaryClass = "min-h-16 cursor-pointer gap-3 px-4 py-4 active:bg-wechatPressed";
const actionClass =
	"inline-flex min-h-11 items-center justify-center px-3 text-center text-sm text-wechatLink-3 active:bg-wechatPressed";
const receiveSections = [
	{
		label: "receiveFiles",
		icon: InboxOutlined,
		color: "text-[#458ac5]",
		kind: "files",
	},
	{
		label: "receiveDemoGifts",
		icon: GiftOutlined,
		color: "text-[#d4666b]",
		kind: "gifts",
	},
] as const;

export async function saveQrImage(
	source: HTMLCanvasElement | null | undefined,
	filename = "profile-qr.png",
) {
	if (!source?.width || !source.height) return false;
	const canvas = document.createElement("canvas");
	const padding = Math.ceil((source.width * 4) / 21);
	canvas.width = source.width + padding * 2;
	canvas.height = source.height + padding * 2;
	const context = canvas.getContext("2d");
	if (!context) return false;
	context.fillStyle = "#fff";
	context.fillRect(0, 0, canvas.width, canvas.height);
	context.drawImage(source, padding, padding);
	const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
	if (!blob) return false;
	saveAs(blob, filename);
	return true;
}

export default function ProfileQr({ profile, view }: { profile: IStateProfile; view?: string }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.my.profile" });
	const { t: common } = useTranslation();
	const container = useRef<HTMLDivElement>(null);
	const [theme, setTheme] = useAtom(qrStyleAtom);
	const [status, setStatus] = useState<"idCopied" | "copyFailed" | "qrSaveFailed">();
	const [opened, setOpened] = useState<Partial<Record<"files" | "gifts", boolean>>>({});
	if (view === "scan") return <ProfileQrScanner />;
	if (view === "files" || view === "gifts")
		return (
			<ProfilePage
				flat
				title={t(view === "files" ? "receiveFiles" : "receiveDemoGifts")}
				back={qrPath}
			>
				<ReceiveCodePanel key={view} kind={view} />
			</ProfilePage>
		);
	if (view) return <Navigate to={qrPath} replace />;
	const area = profile.areaCountry ? regionName(profile.areaCountry) : profile.area;
	const handle = profile.wechat?.trim() ?? "";
	const name = profile.nickname.trim() || handle;
	const code = handle && shareLink({ kind: "contact", name, handle, area });

	const download = async () => {
		setStatus(undefined);
		try {
			if (!(await saveQrImage(container.current?.querySelector("canvas"))))
				setStatus("qrSaveFailed");
		} catch {
			setStatus("qrSaveFailed");
		}
	};
	return (
		<ProfilePage title={t("qr")} flat>
			<div className="min-h-full space-y-2 bg-wechatSurface px-2 py-2">
				<details open className="relative overflow-hidden rounded-lg bg-white">
					<summary className={summaryClass}>
						<UserAddOutlined className="text-[#deaf42] text-[23px]" aria-hidden="true" />
						<span className="min-w-0 flex-1 pr-12 text-[17px]">{t("addMe")}</span>
					</summary>
					{handle && (
						<Dropdown
							trigger={["click"]}
							menu={{
								items: [{ key: "copy", label: t("copyId") }],
								onClick: () => setStatus(copy(handle) ? "idCopied" : "copyFailed"),
							}}
						>
							<button
								type="button"
								className="absolute top-2 right-10 grid size-11 place-items-center text-neutral-500 text-xl"
								aria-label={common("wechatPage.friend.more")}
							>
								<EllipsisOutlined />
							</button>
						</Dropdown>
					)}
					<div>
						<div className="mx-auto flex w-[72%] items-center gap-3 pt-7 pb-[clamp(2rem,6dvh,3.75rem)]">
							<UserAvatar id={profile.id} />
							<div className="min-w-0">
								<p className="truncate font-medium text-[17px]">{name}</p>
								{area && (
									<p className="truncate text-[#888] text-sm" title={area}>
										{area}
									</p>
								)}
							</div>
						</div>
						{code ? (
							<figure className="flex flex-col items-center px-4 pb-5">
								<div
									ref={container}
									role="img"
									aria-label={t("qr")}
									className="w-[60%] max-w-64 bg-white"
								>
									<ContactQrCode value={code} />
								</div>
								<figcaption className="mt-[clamp(2rem,6dvh,3.75rem)] px-2 text-center text-[#888] text-sm">
									{t("qrContactHelp")}
								</figcaption>
							</figure>
						) : (
							<div className="px-4 pb-5 text-center text-neutral-600 text-sm">
								<p>{t("qrNeedsId")}</p>
								<Link
									to={`${profilePath}/wechat/edit`}
									className="inline-flex min-h-10 items-center px-2 text-wechatLink-1"
								>
									{t("editId")}
								</Link>
							</div>
						)}

						{status && (
							<p role="status" className="px-4 pb-3 text-center text-neutral-600 text-sm">
								{t(status)}
							</p>
						)}
						<div className="wx-qr-actions flex flex-wrap items-center justify-center pt-[clamp(.75rem,3dvh,2rem)] pb-4">
							<Link to={scanPath} className={actionClass}>
								{t("scanQr")}
							</Link>
							{code && (
								<>
									<button
										type="button"
										className={actionClass}
										onClick={() => {
											setStatus(undefined);
											setTheme(((qrColors[theme] ? theme : 0) + 1) % qrColors.length);
										}}
									>
										{t("changeQrStyle")}
									</button>
									<button type="button" className={actionClass} onClick={() => void download()}>
										{t("downloadQr")}
									</button>
								</>
							)}
						</div>
					</div>
				</details>

				<section className="space-y-2">
					{receiveSections.map(({ label, icon: Icon, color, kind }) => (
						<details
							key={label}
							onToggle={(event) => {
								const open = event.currentTarget.open;
								setOpened((previous) => ({ ...previous, [kind]: open }));
							}}
							className="overflow-hidden rounded-lg bg-white"
						>
							<summary className={summaryClass}>
								<Icon className={`shrink-0 text-xl ${color}`} aria-hidden="true" />
								<span className="min-w-0 flex-1 text-[17px]">{t(label)}</span>
							</summary>
							{opened[kind] && <ReceiveCodePanel kind={kind} />}
						</details>
					))}
				</section>
			</div>
		</ProfilePage>
	);
}
