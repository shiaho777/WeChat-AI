import useLiveQueryResult from "@/db/useLiveQueryResult";
import { conversationMessagePath } from "@/router/paths";
import { favoriteKind, saveFavorite } from "@/services/favorites";
import {
	EConversationType,
	type TConversationItem,
	readDirectWindow,
} from "@/stateV2/conversation";
import type { FavoriteItem } from "@/stateV2/myLibrary";
import { myProfileAtom, profileAtom } from "@/stateV2/profile";
import { worldNow } from "@/stateV2/world";
import { StarOutlined } from "@ant-design/icons";
import { Modal } from "antd";
import { useAtomValue } from "jotai";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";

import { conversationHistoryContent } from "./conversationHistoryItems";

export default function ConversationFavorites({ id }: { id: string }) {
	const { t: base } = useTranslation();
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.my.favoritePage" });
	const owner = useAtomValue(myProfileAtom);
	const contact = useAtomValue(profileAtom(id));
	const [selected, setSelected] = useState<string[]>();
	const [limit, setLimit] = useState(40);
	const open = selected !== undefined;
	const query = useCallback(() => readDirectWindow(id, open ? limit : 1), [id, open, limit]);
	const result = useLiveQueryResult(query)?.value;
	const messages = result?.items ?? [];
	const [saved, setSaved] = useState(false);
	const [failed, setFailed] = useState(false);
	const displayName = contact?.remark || contact?.nickname || id;
	const describe = (item: TConversationItem) =>
		conversationHistoryContent(item).text || t(`messages.${item.type}`);
	const sender = (item: TConversationItem) =>
		item.role === "mine" ? owner?.nickname ?? t("self") : displayName;
	const save = async () => {
		const chosen = messages.filter((item) => selected?.includes(item.id));
		const first = chosen[0];
		if (!first) return;
		const timestamp = worldNow();
		const group = chosen.length > 1;
		const assets = chosen.flatMap((item) => conversationHistoryContent(item).asset ?? []);
		const asset = assets[0];
		const kind = group
			? "chat"
			: first.type === EConversationType.voice
				? "voice"
				: favoriteKind(asset);
		const entry: FavoriteItem = {
			id: `chat:${id}:${chosen.map((item) => item.id).join(",")}`,
			kind,
			title:
				group || kind === "chat"
					? t("chatWith", { name: displayName })
					: asset?.name
						? asset.name
						: t(`messages.${first.type}`),
			detail: group
				? chosen.map((item) => `${sender(item)} · ${describe(item)}`).join("\n")
				: describe(first),
			savedAt: timestamp,
			source: group ? displayName : sender(first),
			reference: conversationMessagePath(id, first.id),
			references: chosen.map((item) => conversationMessagePath(id, item.id)),
			attachment: asset,
			attachments: assets,
		};
		try {
			await saveFavorite(entry);
			setSaved(true);
			setSelected(undefined);
		} catch {
			setFailed(true);
		}
	};
	return (
		<>
			<button
				type="button"
				aria-label={t("saveChat")}
				title={t(saved ? "saved" : "saveChat")}
				disabled={!messages.length}
				className="grid h-10 w-8 shrink-0 place-items-center rounded-md text-wechatBrand disabled:opacity-35"
				onClick={() => {
					setSaved(false);
					setFailed(false);
					setLimit(40);
					setSelected([]);
				}}
			>
				<StarOutlined aria-hidden="true" />
			</button>
			{saved && (
				<span role="status" className="sr-only">
					{t("saved")}
				</span>
			)}
			<Modal
				open={Boolean(selected)}
				title={t("saveChat")}
				okText={t("save")}
				cancelText={t("cancel")}
				okButtonProps={{ disabled: !selected?.length }}
				onOk={save}
				onCancel={() => setSelected(undefined)}
			>
				{failed && (
					<p role="alert" className="text-red-700 text-sm">
						{t("saveFailed")}
					</p>
				)}
				<div className="max-h-[48dvh] divide-y divide-[#e3ebe6] overflow-y-auto">
					{messages.map((item) => (
						<label className="flex min-h-11 items-center gap-2 py-2 text-sm" key={item.id}>
							<input
								className="shrink-0 accent-wechatBrand"
								type="checkbox"
								checked={selected?.includes(item.id) ?? false}
								onChange={(event) =>
									setSelected((current) =>
										event.target.checked
											? [...(current ?? []), item.id]
											: current?.filter((key) => key !== item.id),
									)
								}
							/>
							<span className="min-w-0 flex-1 break-words">
								<strong>{sender(item)}</strong> · {describe(item)}
							</span>
						</label>
					))}
					{result?.more && (
						<button
							type="button"
							className="min-h-10 text-sm text-wechatBrand"
							onClick={() => setLimit((value) => value + 40)}
						>
							{base("wechatPage.inbox.earlierMessages")}
						</button>
					)}
				</div>
			</Modal>
		</>
	);
}
