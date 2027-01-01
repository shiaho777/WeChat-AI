import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink } from "@/router/navigation";
import { friendPath, groupChatPath } from "@/router/paths";
import { knows, setBoundary, sharePath } from "@/services/friendLinks";
import { appeal } from "@/services/introduction";
import { activeAccount } from "@/stateV2/identity";
import { type IStateProfile, allProfilesAtom } from "@/stateV2/profile";
import { type Boundary, boundary, canTalk } from "@/stateV2/profile/access";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { Modal } from "antd";
import { useAtomValue } from "jotai";
import { useEffect, useRef } from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { readGroupRooms } from "../group/groupState";
import { ProfileRow } from "../my/profile-edit/ProfilePage";
import Spending from "../wallet/Spending";

export default function FriendLinks({ profile: p }: { profile: IStateProfile }) {
	const people = useAtomValue(allProfilesAtom);
	const { t } = useTranslation();
	const state = boundary(people, p.id)?.state ?? "connected";
	const open = canTalk(people, p.id);
	const mutual = people.filter(
		(v) =>
			v.id !== p.id &&
			v.id !== activeAccount &&
			canTalk(people, v.id) &&
			canTalk(people, v.id, p.id) &&
			knows(p, v),
	);
	const rooms =
		useLiveQueryResult(readGroupRooms)?.value?.filter((r) => r.memberIds.includes(p.id)) ?? [];
	const share = sharePath(p);
	const [words, type] = useState("");
	const [declined, mark] = useState(false);
	const ref = useRef<AbortController>();
	useEffect(() => () => ref.current?.abort(), []);
	const [next, confirm] = useState<Boundary["state"]>();
	const [busy, lock] = useState(false);
	const [error, warn] = useState(false);
	return (
		<section className="mt-2 bg-white">
			{open && share && <ProfileRow flat label={t("links.share")} to={share} />}
			{!!(mutual.length || rooms.length) && (
				<details className="border-black/5 border-t px-4">
					<summary className="cursor-pointer py-4 text-[15px]">
						{t("links.mutual", { people: mutual.length, rooms: rooms.length })}
					</summary>
					{mutual.map((v) => (
						<AppLink key={v.id} className="flex min-h-14 items-center gap-3" to={friendPath(v.id)}>
							<UserAvatar id={v.id} size="small" />
							{v.remark || v.nickname}
						</AppLink>
					))}
					{rooms.map((r) => (
						<ProfileRow key={r.id} flat to={groupChatPath(r.id)} label={r.name} />
					))}
				</details>
			)}
			{!open && (
				<p className="bg-neutral-100 px-4 py-3 text-neutral-500 text-sm">
					{t(state === "connected" ? "links.limited" : `links.${state}`)}
				</p>
			)}
			{state === "connected" && !open && (
				<form
					className="p-4"
					onSubmit={async (e) => {
						e.preventDefault();
						if (busy || !words.trim()) return;
						const ctl = new AbortController();
						ref.current = ctl;
						lock(true);
						warn(false);
						try {
							mark(!(await appeal(p.id, words, ctl.signal)));
						} catch {
							warn(true);
						} finally {
							lock(false);
						}
					}}
				>
					<textarea
						className="w-full rounded-lg bg-neutral-100 p-3"
						maxLength={160}
						value={words}
						placeholder={t("social.verify")}
						onChange={(e) => type(e.target.value)}
					/>
					<button
						className="min-h-11 text-wechatLink-3"
						disabled={busy || !words.trim()}
						type="submit"
					>
						{t("links.appeal")}
					</button>
					{declined && <p>{t("social.declined")}</p>}
					{error && <p>{t("social.requestError")}</p>}
				</form>
			)}
			{state === "connected" ? (
				<details className="border-black/5 border-t px-4">
					<summary className="cursor-pointer py-4 text-[15px]">{t("links.manage")}</summary>
					{open && <Spending key={p.id} profile={p} />}
					{(["blocked", "removed"] as const).map((k) => (
						<button
							key={k}
							type="button"
							className="block min-h-12 w-full border-black/5 border-t text-left text-red-600"
							onClick={() => confirm(k)}
						>
							{t(`links.to_${k}`)}
						</button>
					))}
				</details>
			) : (
				<button
					type="button"
					className="min-h-12 w-full text-wechatLink-3"
					onClick={() => confirm("connected")}
				>
					{t(state === "removed" ? "links.restore" : "links.unblock")}
				</button>
			)}
			<Modal
				open={!!next}
				centered
				title={t(`links.to_${next ?? "connected"}`)}
				confirmLoading={busy}
				okButtonProps={{ danger: next !== "connected" }}
				okText={t("chatTools.confirm")}
				cancelText={t("wechatPage.character.cancel")}
				onCancel={() => {
					confirm(undefined);
					warn(false);
				}}
				onOk={async () => {
					if (!next || busy) return;
					lock(true);
					try {
						if (await setBoundary(p.id, next)) {
							confirm(undefined);
							warn(false);
						} else warn(true);
					} catch {
						warn(true);
					} finally {
						lock(false);
					}
				}}
			>
				{t(next === "connected" ? "links.reconnectHint" : "links.disconnectHint")}
				{error && (
					<p role="alert" className="text-red-600">
						{t("base.storageWriteError")}
					</p>
				)}
			</Modal>
		</section>
	);
}
