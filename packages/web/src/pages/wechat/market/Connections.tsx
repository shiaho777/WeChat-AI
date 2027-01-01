import { ENV_API_BASE_URL } from "@/consts";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink } from "@/router/navigation";
import { offerFriend, readRequests } from "@/services/friendInbox";
import { type MarketPack, friendDecision, marketPath } from "@/services/market";
import { apiSettingsAtom, resolveRoleplayModel } from "@/stateV2/roleplayModel";
import { QrcodeOutlined, UserAddOutlined } from "@ant-design/icons";
import { Drawer } from "antd";
import { useAtomValue } from "jotai";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import ContactQrCode from "../my/profile-edit/ContactQrCode";
import { saveQrImage } from "../my/profile-edit/ProfileQr";

export default function Connections({
	id,
	slot,
	pack,
	added,
}: { id: string; slot: number; pack: MarketPack; added: boolean }) {
	const { t } = useTranslation();
	const [view, open] = useState<"qr" | "request">();
	const [draft, write] = useState("");
	const [busy, lock] = useState(false);
	const [error, warn] = useState("");
	const ref = useRef<HTMLDivElement>(null);
	const ctl = useRef<AbortController>();
	useEffect(() => () => ctl.current?.abort(), []);
	const entry = useLiveQueryResult(readRequests)?.value?.find(
		(r) => r.pack === id && r.slot === slot,
	);
	const name = pack.members[slot].name;
	const model = resolveRoleplayModel(useAtomValue(apiSettingsAtom)) || ENV_API_BASE_URL;
	const url = new URL(marketPath, location.origin);
	url.search = new URLSearchParams({ id, slot: String(slot) }).toString();
	const submit = async () => {
		if (
			!model ||
			entry?.status === "sent" ||
			entry?.status === "incoming" ||
			!draft.trim() ||
			ctl.current
		)
			return;
		const controller = new AbortController();
		ctl.current = controller;
		lock(true);
		warn("");
		try {
			const request = await offerFriend(id, pack, slot, draft, "sent");
			if (request && !controller.signal.aborted)
				await friendDecision(id, pack, slot, controller.signal, { request });
			if (!controller.signal.aborted) {
				open(undefined);
				write("");
			}
		} catch {
			if (!controller.signal.aborted) warn(t("social.requestError"));
		} finally {
			ctl.current = undefined;
			lock(false);
		}
	};
	const button =
		"flex min-h-12 flex-1 items-center justify-center gap-2 text-[15px] text-wechatLink-3 active:bg-wechatPressed";
	return (
		<div className="mb-3 flex rounded-xl bg-white">
			<button
				type="button"
				className={button}
				onClick={() => {
					open("qr");
					warn("");
				}}
			>
				<QrcodeOutlined />
				{t("social.qr")}
			</button>
			{!added &&
				(entry && (entry.status === "sent" || entry.status === "incoming") ? (
					<AppLink to="/wechat/new-friends" className={button}>
						{t(`social.${entry.status}`)} ›
					</AppLink>
				) : (
					<button
						type="button"
						onClick={() => {
							open("request");
							warn("");
						}}
						className={button}
					>
						<UserAddOutlined />
						{entry ? `${t(`social.${entry.status}`)} · ${t("social.retry")}` : t("social.apply")}
					</button>
				))}
			<Drawer
				placement="bottom"
				getContainer={false}
				rootStyle={{ position: "absolute" }}
				height="auto"
				open={!!view}
				onClose={() => {
					ctl.current?.abort();
					open(undefined);
				}}
				title={`${name} · ${t(view === "qr" ? "social.qr" : "social.apply")}`}
			>
				{view === "qr" ? (
					<div className="text-center">
						<div className="mx-auto w-56" ref={ref}>
							<ContactQrCode value={url.href} />
						</div>
						<p className="mt-2 text-neutral-500 text-sm">
							{pack.title} · {pack.author}
						</p>
						<p className="my-3 text-sm">{t("social.qrHint")}</p>
						<button
							type="button"
							className="rounded-lg bg-wechatBrand px-6 py-3 text-white"
							onClick={async () => {
								if (
									!(await saveQrImage(
										ref.current?.querySelector("canvas"),
										`${id}-${slot}.png`,
									).catch(() => false))
								)
									warn(t("wechatPage.my.profile.qrSaveFailed"));
							}}
						>
							{t("social.saveQr")}
						</button>
					</div>
				) : (
					view === "request" && (
						<form
							onSubmit={(e) => {
								e.preventDefault();
								submit();
							}}
						>
							<p className="mb-3 text-neutral-500 text-sm">{t("social.verifyHint")}</p>
							{entry && !busy && (
								<AppLink to="/wechat/new-friends" className="mb-2 block text-sm text-wechatLink-3">
									{t(`social.${entry.status}`)} ›
								</AppLink>
							)}
							<textarea
								rows={3}
								disabled={busy}
								className="w-full rounded-lg bg-neutral-100 p-3 text-[16px]"
								value={draft}
								onChange={(e) => write(e.target.value)}
								maxLength={160}
								placeholder={t("social.verify")}
							/>
							<div className="mt-3 flex items-center justify-between">
								<span className="text-neutral-400 text-xs">{draft.length}/160</span>
								{!model ? (
									<AppLink className="py-3 text-wechatLink-3" to="/wechat/my/settings/model">
										{t("market.model")} ›
									</AppLink>
								) : (entry?.status === "sent" || entry?.status === "incoming") && !busy ? null : (
									<button
										type="submit"
										disabled={busy || !draft.trim() || !model}
										className="rounded-md bg-wechatBrand px-5 py-2 text-white disabled:opacity-40"
									>
										{t(busy ? "social.working" : "social.sendRequest")}
									</button>
								)}
							</div>
						</form>
					)
				)}
				{error && (
					<p className="py-2 text-red-600 text-sm" role="alert">
						{error}
					</p>
				)}
			</Drawer>
		</div>
	);
}
