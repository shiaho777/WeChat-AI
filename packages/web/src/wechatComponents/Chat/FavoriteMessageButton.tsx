import { saveFavorite } from "@/services/favorites";
import { type FavoriteItem, libraryAtoms } from "@/stateV2/myLibrary";
import { worldNow } from "@/stateV2/world";
import { StarFilled, StarOutlined } from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";

export default function FavoriteMessageButton({ item }: { item: FavoriteItem }) {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.my.favoritePage" });
	const saved = useAtomValue(libraryAtoms.favorites).some(({ id }) => item.id === id);
	const [failed, setFailed] = useState(false);
	return (
		<>
			<button
				type="button"
				aria-label={t(saved ? "saved" : "saveChat")}
				disabled={saved}
				onClick={() =>
					void saveFavorite({ ...item, savedAt: worldNow() }).then(
						(ok) => setFailed(!ok),
						() => setFailed(true),
					)
				}
				className="grid size-9 shrink-0 place-items-center rounded-md text-wechatBrand active:bg-wechatPressed"
			>
				{saved ? <StarFilled aria-hidden="true" /> : <StarOutlined aria-hidden="true" />}
			</button>
			{failed && (
				<span role="alert" className="text-red-700 text-xs">
					{t("saveFailed")}
				</span>
			)}
		</>
	);
}
