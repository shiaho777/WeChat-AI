import "@/wechatComponents/Chat/cards.css";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import { useAppNavigate, useReturnToPrevious } from "@/router/navigation";
import { conversationPath, friendPath, groupChatPath } from "@/router/paths";
import { sendChatContact } from "@/services/chatCards";
import { sendGroupCard } from "@/services/groupCards";
import { activeAccount } from "@/stateV2/identity";
import { getModeValueSnapshot } from "@/stateV2/mode";
import { reachableAtom } from "@/stateV2/profile";
import { ContactCardBody } from "@/wechatComponents/Chat/ChatCardBody";
import { PageHeader } from "@/wechatComponents/Page";
import SearchField from "@/wechatComponents/Page/SearchField";
import GroupAvatar from "@/wechatComponents/User/GroupAvatar";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { CloseOutlined } from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { nanoid } from "nanoid";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { readGroupRoom, readGroupRooms } from "../group/groupState";
import { queueRoleplayReply } from "./roleplay";

export default function ShareContact({
	id,
	from,
}: { id: string; from: "profile" | "group" | "direct" }) {
	const { t } = useTranslation();
	const navigate = useAppNavigate();
	const previous = useReturnToPrevious();
	const profiles = useAtomValue(reachableAtom);
	const [query, setQuery] = useState("");
	const [choice, choose] = useState("");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState(false);
	const [requestId] = useState(() => nanoid());
	const pickingTarget = from === "profile";
	const back = pickingTarget
		? friendPath(id)
		: from === "group"
			? groupChatPath(id)
			: conversationPath(id);
	const rooms =
		useLiveQueryResult(
			useCallback(async () => {
				if (pickingTarget) return readGroupRooms();
				if (from === "group") {
					const room = await readGroupRoom(id);
					return room ? [room] : [];
				}
				return [];
			}, [from, id, pickingTarget]),
		)?.value ?? [];
	const people = profiles.map((p) => ({
		id: p.id,
		key: `user:${p.id}`,
		label: p.remark || p.nickname,
		alias: p.nickname,
		memberIds: undefined,
	}));
	const groups = rooms.map((r) => ({
		id: r.id,
		key: `group:${r.id}`,
		label: r.name,
		alias: r.name,
		memberIds: r.memberIds,
	}));
	const choices = pickingTarget
		? [...groups, ...people.filter((p) => p.id !== activeAccount && p.id !== id)]
		: people;
	const search = query.trim().toLocaleLowerCase();
	const filtered = choices.filter((p) =>
		[p.label, p.alias].some((name) => name.toLocaleLowerCase().includes(search)),
	);
	const selected = choices.find((p) => p.key === choice);
	const contact = profiles.find((p) => p.id === (pickingTarget ? id : selected?.id));
	const target = pickingTarget
		? selected
		: (from === "group" ? groups : people).find((p) => p.id === id);
	const send = async () => {
		if (!target || !contact || pending) return;
		setPending(true);
		try {
			const saved = target.memberIds
				? await sendGroupCard(
						target.id,
						requestId,
						{ kind: "personalCard", contactId: contact.id },
						"",
					)
				: await sendChatContact(target.id, contact.id, requestId);
			if (!saved) {
				setError(true);
				return;
			}
			if (!target.memberIds && getModeValueSnapshot() === "preview")
				void queueRoleplayReply(target.id);
			if (pickingTarget)
				navigate(target.memberIds ? groupChatPath(target.id) : conversationPath(target.id), {
					replace: true,
				});
			else if (previous.canPop) previous.back();
			else navigate(back, { replace: true });
		} catch {
			setError(true);
		} finally {
			setPending(false);
		}
	};
	const title = t(pickingTarget ? "chatTools.target" : "cardUI.pick");
	return (
		<>
			<PageHeader
				title={title}
				back={back}
				white
				right={
					<button
						type="button"
						disabled={pending || !target || !contact}
						className="wx-share-send"
						onClick={send}
					>
						{t(pending ? "cardUI.pending" : "wechatPage.messageActions.send")}
					</button>
				}
			/>
			<div className="bg-white px-4 py-2">
				<SearchField
					value={query}
					onChange={setQuery}
					label={t(pickingTarget ? "cardUI.findChat" : "cardUI.search")}
				/>
			</div>
			{target && (
				<p className="truncate bg-white px-5 pb-2 text-black/50 text-sm">
					{t("wechatPage.messageActions.sendTo", { name: target.label })}
				</p>
			)}
			<div className="wx-people" role="radiogroup" aria-label={title}>
				{filtered.map((p) => (
					<label key={p.key}>
						{p.memberIds ? (
							<GroupAvatar memberIds={p.memberIds} />
						) : (
							<UserAvatar id={p.id} className="size-10 rounded-lg" />
						)}
						<span className="min-w-0 flex-1 truncate">
							{p.label}
							{p.alias !== p.label && (
								<small className="block truncate text-black/50">{p.alias}</small>
							)}
						</span>
						<input
							type="radio"
							name="contact"
							disabled={pending}
							checked={choice === p.key}
							onChange={() => {
								choose(p.key);
								setError(false);
							}}
						/>
					</label>
				))}
				{!filtered.length && <p className="p-8 text-center text-black/50">{t("cardUI.empty")}</p>}
			</div>
			{contact && (
				<div key={contact.id} className="wx-share-preview">
					<div className="min-w-0 flex-1 rounded-xl bg-white p-3 pb-2">
						<ContactCardBody nickname={contact.nickname} avatarInfo={contact.avatarInfo || ""} />
					</div>
					{!pickingTarget && (
						<button
							type="button"
							aria-label={t("cardUI.clear")}
							disabled={pending}
							onClick={() => choose("")}
						>
							<CloseOutlined />
						</button>
					)}
				</div>
			)}
			{error && (
				<p role="alert" className="p-3 text-red-700">
					{t("wechatPage.messageActions.writeError")}
				</p>
			)}
		</>
	);
}
