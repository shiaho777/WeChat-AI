import { ENV_API_BASE_URL } from "@/consts";
import { allProfilesAtom, myProfileAtom } from "@/stateV2/profile";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { AvatarImage } from "@/wechatComponents/User/UserAvatar";
import { ApiOutlined, LoadingOutlined, RightOutlined, UserAddOutlined } from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { Suspense, lazy, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { type Starter, starterAvatar, starterName, starters } from "../characters/starters";

const AddCharacter = lazy(() => import("../characters/AddCharacter"));
const MyIdentity = lazy(() => import("../characters/MyIdentity"));
const ConnectModel = lazy(() => import("../my/settings/ConnectModel"));

export default function FirstChat() {
	const { t } = useTranslation();
	const profiles = useAtomValue(allProfilesAtom);
	const me = useAtomValue(myProfileAtom);
	const model = resolveRoleplayModel(useAtomValue(apiSettingsAtom));
	const [panel, open] = useState<"identity" | "model" | "friend">();
	const [initial, select] = useState<Starter>();
	const close = () => {
		open(undefined);
		select(undefined);
	};
	if (!me || (profiles.length > 1 && !panel)) return null;
	return (
		<>
			<section className="wx-welcome">
				<h2 className="font-semibold text-[23px] tracking-tight">{t("start.title")}</h2>
				<p className="mt-2 text-neutral-500 text-sm leading-6">{t("start.subtitle")}</p>
				<div className="wx-cast">
					{starters.map((item) => (
						<button
							type="button"
							key={item.key}
							aria-label={`${t("start.add")} · ${starterName(t, item)}`}
							onClick={() => {
								select(item);
								open("friend");
							}}
						>
							<img alt="" src={starterAvatar(item)} />
							<span>{starterName(t, item)}</span>
						</button>
					))}
				</div>
				<button
					type="button"
					className="flex w-full items-center gap-4 py-3 text-left"
					onClick={() => open("identity")}
				>
					<AvatarImage
						src={me.avatarInfo}
						name={me.nickname}
						size="middle"
						className="rounded-lg bg-[#def5ed] text-[#137359] text-xl"
					/>
					<span className="min-w-0 flex-1">
						<span className="block truncate font-medium text-base">
							{me.nickname === "我" ? t("start.me") : me.nickname}
						</span>
						<span className="mt-0.5 block truncate text-neutral-500 text-sm">
							{me.introduction || t("start.nameHint")}
						</span>
					</span>
					<RightOutlined className="text-neutral-400 text-sm" />
				</button>
				<button
					type="button"
					className="flex w-full items-center gap-4 border-black/5 border-t py-3 text-left"
					onClick={() => open("model")}
				>
					<ApiOutlined className="grid size-12 shrink-0 place-items-center rounded-lg bg-[#eef2fa] text-[23px] text-wechatLink-1" />
					<span className="min-w-0 flex-1">
						<span className="block truncate font-medium text-base">{t("start.connect")}</span>
						<span className="mt-0.5 block truncate text-neutral-500 text-sm">
							{model?.name ?? (ENV_API_BASE_URL ? t("start.server") : t("start.modelHint"))}
						</span>
					</span>
					<RightOutlined className="text-neutral-400 text-sm" />
				</button>
				<button
					type="button"
					className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-wechatBrand px-3 font-medium text-white active:opacity-80"
					onClick={() => open("friend")}
				>
					<UserAddOutlined aria-hidden="true" />
					{t("start.add")}
				</button>
			</section>
			{panel &&
				createPortal(
					<Suspense
						fallback={
							<div role="status" className="grid min-h-12 place-items-center text-wechatBrand">
								<LoadingOutlined aria-hidden="true" />
							</div>
						}
					>
						{panel === "identity" && <MyIdentity close={close} />}
						{panel === "model" && <ConnectModel close={close} />}
						{panel === "friend" && <AddCharacter initial={initial} onClose={close} />}
					</Suspense>,
					document.getElementById("screen")!,
				)}
		</>
	);
}
