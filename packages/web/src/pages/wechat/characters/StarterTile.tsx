import { useTranslation } from "react-i18next";
import { type Starter, starterAvatar, starterName } from "./starters";

export default function StarterTile({
	item,
	selected,
	added,
	onChoose,
}: { item: Starter; selected?: boolean; added?: boolean; onChoose: () => void }) {
	const { t } = useTranslation();
	return (
		<button
			type="button"
			aria-pressed={selected}
			onClick={onChoose}
			className="flex min-w-0 flex-col items-center rounded-lg py-1 text-center active:bg-wechatPressed aria-pressed:bg-[#ebf8f1] aria-pressed:text-[#12814e]"
		>
			<img src={starterAvatar(item)} className="mb-1 size-11 rounded-lg" alt="" />
			<span className="font-medium text-sm">{starterName(t, item)}</span>
			<span className="mt-0.5 line-clamp-2 text-[11px] text-neutral-500">
				{added ? t("daily.existing") : t(`start.${item.key}.work`)}
			</span>
		</button>
	);
}
