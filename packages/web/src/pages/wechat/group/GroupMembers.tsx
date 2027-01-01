import { AppLink as Link, useAppNavigate } from "@/router/navigation";
import { friendPath, groupPath } from "@/router/paths";
import { inviteUrl, issueInvite } from "@/services/groupInvite";
import { activeAccount } from "@/stateV2/identity";
import { allProfilesAtom } from "@/stateV2/profile";
import { canTalk } from "@/stateV2/profile/access";
import { worldNow } from "@/stateV2/world";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { Modal, QRCode } from "antd";
import copy from "copy-to-clipboard";
import { useAtomValue } from "jotai";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { canRunAgent } from "../characters/agentWorkspace";
import { ProfileRow } from "../my/profile-edit/ProfilePage";
import { SettingsGroup } from "../my/settings/SettingsList";
import { groupProfileName } from "./groupContext";
import { type GroupChange, backgrounds, changeGroup, ownerOf } from "./groupManagement";
import { type GroupRoom, canManageRoom, maxGroupMembers } from "./groupState";

export default function GroupMembers({
	room,
	children,
	nameRow,
}: { room: GroupRoom; children: ReactNode; nameRow: ReactNode }) {
	const { t, i18n } = useTranslation(undefined, { keyPrefix: "chatTools" });
	const profiles = useAtomValue(allProfilesAtom);
	const navigate = useAppNavigate();
	const [hint, feedback] = useState("");
	const invite = room.invitation && room.invitation.until > worldNow() && !room.circle;
	const [draft, setDraft] = useState<GroupChange>();
	const [managing, manage] = useState(false);
	const [person, setPerson] = useState<string>();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const owner = ownerOf(room);
	const creator = owner === activeAccount;
	const manager = canManageRoom(room);
	const ids = [activeAccount, ...room.memberIds];
	const available = profiles.filter((p) => !ids.includes(p.id) && canTalk(profiles, p.id));
	const name = (id: string) => {
		const profile = profiles.find((p) => p.id === id);
		return (
			room.aliases?.[id] ||
			(profile ? groupProfileName(profile) : i18n.t("wechatPage.group.missingRole"))
		);
	};
	const open = (change: GroupChange) => {
		setError("");
		setPerson(undefined);
		setDraft(change);
	};
	const submit = async () => {
		if (!draft || busy) return;
		setBusy(true);
		try {
			const result = await changeGroup(room.id, draft);
			if (result !== "ok") {
				setError(t(result));
				return;
			}
			if (draft.kind === "leave" || draft.kind === "dissolve")
				navigate(groupPath, { replace: true });
			setDraft(undefined);
		} catch {
			setError(t("failed"));
		} finally {
			setBusy(false);
		}
	};
	const admin = !!person && room.admins?.includes(person);
	const button = (change: GroupChange, danger = false) => (
		<button
			type="button"
			className={`min-h-11 w-full rounded-md bg-white px-3 text-center ${danger ? "text-red-600" : "text-[#326e46]"}`}
			onClick={() => open(change)}
		>
			{t(change.kind)}
		</button>
	);
	return (
		<>
			<SettingsGroup>
				<div className="wx-member-grid" aria-label={i18n.t("wechatPage.group.members")}>
					{ids.map((id) => {
						const profile = profiles.find((p) => p.id === id);
						const canEdit =
							manager &&
							id !== activeAccount &&
							(creator || (id !== owner && !room.admins?.includes(id)));
						const role =
							id === owner ? t("owner") : room.admins?.includes(id) ? t("admin") : undefined;
						const content = (
							<>
								<UserAvatar id={id} size="middle" />
								<span>{name(id)}</span>
							</>
						);
						return (
							<div key={id} className="wx-member">
								{managing && canEdit ? (
									<button
										type="button"
										aria-label={`${t("manage")} ${name(id)}`}
										onClick={() => setPerson(id)}
									>
										{content}
										<b className="wx-member-edit">···</b>
									</button>
								) : id === activeAccount ? (
									<button
										type="button"
										onClick={() => open({ kind: "alias", value: room.aliases?.[id] ?? "" })}
									>
										{content}
									</button>
								) : (
									<Link to={friendPath(id)}>{content}</Link>
								)}
								{role && <span className="wx-member-role">{role}</span>}
								{id !== activeAccount && !canRunAgent(profile) && (
									<small>{i18n.t("wechatPage.group.disabledRole")}</small>
								)}
							</div>
						);
					})}
					{!managing &&
						manager &&
						available.length > 0 &&
						room.memberIds.length < maxGroupMembers && (
							<button
								type="button"
								onClick={() => open({ kind: "invite", member: available[0].id })}
							>
								<span className="wx-member-plus" aria-hidden="true">
									＋
								</span>
								<span>{t("invite")}</span>
							</button>
						)}
				</div>
				{manager &&
					room.memberIds.some((id) => creator || (id !== owner && !room.admins?.includes(id))) && (
						<button
							className="wx-manage-members"
							type="button"
							aria-pressed={managing}
							onClick={() => manage(!managing)}
						>
							{managing ? t("confirm") : i18n.t("socialUI.manage")}
						</button>
					)}
			</SettingsGroup>
			<SettingsGroup>
				{nameRow}
				<ProfileRow
					flat
					label={t("announcement")}
					value={room.announcement || "—"}
					wrapValue
					disabled={!manager}
					onClick={() => open({ kind: "announcement", value: room.announcement ?? "" })}
				/>
				<ProfileRow
					flat
					label={t("alias")}
					value={name(activeAccount)}
					onClick={() => open({ kind: "alias", value: room.aliases?.[activeAccount] ?? "" })}
				/>
				<ProfileRow
					flat
					label={t("background")}
					onClick={() =>
						open({ kind: "background", value: room.backgrounds?.[activeAccount] ?? "" })
					}
				/>

				<details className="bg-white px-4 py-3">
					<summary className="wx-group-qr cursor-pointer">{t("qr")}</summary>
					<div className="mt-3 flex flex-col items-center gap-2">
						{(invite || !manager || room.circle) && (
							<QRCode
								value={
									invite
										? inviteUrl(room)
										: new URL(`/wechat/groups/${room.id}`, location.origin).href
								}
							/>
						)}
						<p className="text-neutral-500 text-xs">
							{manager && !room.circle ? i18n.t("links.inviteHint") : t("qrHint")}
						</p>
						{invite && (
							<>
								<p className="text-xs">{new Date(room.invitation!.until).toLocaleString()}</p>
								<button
									type="button"
									className="min-h-10 text-wechatLink-3"
									onClick={() =>
										feedback(copy(inviteUrl(room)) ? i18n.t("market.copied") : t("failed"))
									}
								>
									{i18n.t("links.copy")}
								</button>
							</>
						)}
						{manager && !room.circle && (
							<button
								type="button"
								className="min-h-10 rounded-md bg-wechatBrand px-4 text-white"
								onClick={async () =>
									feedback(
										(await issueInvite(room.id, !!invite).catch(() => false)) ? "" : t("failed"),
									)
								}
							>
								{i18n.t(invite ? "links.revoke" : "links.issue")}
							</button>
						)}
						{hint && <p role="status">{hint}</p>}
					</div>
				</details>
			</SettingsGroup>
			{children}

			<SettingsGroup>
				{creator ? button({ kind: "dissolve" }, true) : button({ kind: "leave" }, true)}
			</SettingsGroup>
			<Modal
				open={!!person}
				title={person && name(person)}
				centered
				width={360}
				footer={null}
				onCancel={() => setPerson(undefined)}
			>
				{person && (
					<div className="divide-y">
						{button({
							kind: "behavior",
							member: person,
							minutes: room.behaviors?.[person]?.minutes ?? 0,
							relationship: room.behaviors?.[person]?.relationship ?? "",
						})}
						{creator && button({ kind: admin ? "revoke" : "grant", member: person })}
						{creator && button({ kind: "transfer", member: person })}
						{button({ kind: "remove", member: person }, true)}
					</div>
				)}
			</Modal>
			<Modal
				open={!!draft}
				title={draft && t(draft.kind)}
				centered
				width={360}
				onCancel={() => {
					if (!busy) setDraft(undefined);
				}}
				onOk={() => void submit()}
				confirmLoading={busy}
				okText={t("confirm")}
				cancelText={t("cancel")}
			>
				{draft && (
					<div className="space-y-3">
						{draft.kind === "invite" ? (
							<select
								className="min-h-11 w-full rounded border bg-white px-2"
								aria-label={t("invite")}
								value={draft.member}
								onChange={(e) => setDraft({ ...draft, member: e.target.value })}
							>
								{available.map((p) => (
									<option key={p.id} value={p.id}>
										{groupProfileName(p)}
									</option>
								))}
							</select>
						) : (
							"member" in draft && <p>{name(draft.member)}</p>
						)}
						{["invite", "leave", "dissolve", "remove", "transfer"].includes(draft.kind) && (
							<p>{t(`${draft.kind}Hint`)}</p>
						)}
						{(draft.kind === "alias" || draft.kind === "announcement") && (
							<textarea
								className="w-full rounded border p-2"
								aria-label={t(draft.kind)}
								rows={draft.kind === "alias" ? 1 : 5}
								maxLength={draft.kind === "alias" ? 36 : 500}
								value={draft.value}
								onChange={(e) => setDraft({ ...draft, value: e.target.value })}
							/>
						)}
						{draft.kind === "background" && (
							<div className="flex gap-3">
								{backgrounds.map((color, index) => (
									<button
										key={color}
										className="size-10 rounded-full border aria-pressed:ring-2 aria-pressed:ring-wechatBrand"
										type="button"
										aria-label={`${t("background")} ${index + 1}`}
										style={{ backgroundColor: color || "#ededed" }}
										aria-pressed={draft.value === color}
										onClick={() => setDraft({ ...draft, value: color })}
									/>
								))}
							</div>
						)}
						{draft.kind === "behavior" && (
							<>
								<select
									className="min-h-11 w-full rounded border bg-white"
									aria-label={t("behavior")}
									value={draft.minutes < 0 ? -1 : 0}
									onChange={(e) => setDraft({ ...draft, minutes: Number(e.target.value) })}
								>
									{[0, -1].map((value) => (
										<option key={value} value={value}>
											{value === 0 ? t("normal") : t("mentionOnly")}
										</option>
									))}
								</select>
								<label className="block">
									{t("relationships")}
									<textarea
										className="mt-2 w-full rounded border p-2"
										maxLength={300}
										rows={3}
										value={draft.relationship}
										onChange={(e) => setDraft({ ...draft, relationship: e.target.value })}
									/>
								</label>
							</>
						)}
						{error && (
							<p role="alert" className="text-red-700">
								{error}
							</p>
						)}
					</div>
				)}
			</Modal>
		</>
	);
}
