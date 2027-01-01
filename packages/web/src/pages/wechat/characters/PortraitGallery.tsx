import { type Portrait, portraitAvatar, portraitFromAvatar, portraits } from "@/services/portraits";
import { CheckOutlined } from "@ant-design/icons";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

export function PortraitGallery({
	selected,
	busy,
	choose,
	children,
}: {
	selected?: string;
	busy: boolean;
	choose: (id: Portrait) => void;
	children?: ReactNode;
}) {
	const { t } = useTranslation(undefined, { keyPrefix: "world" });
	return (
		<div className="grid grid-cols-4 gap-2">
			{portraits.map((id) => (
				<button
					key={id}
					type="button"
					aria-pressed={selected === id}
					disabled={busy}
					onClick={() => choose(id)}
					className="relative aspect-[4/5] min-w-0 overflow-hidden rounded-lg bg-neutral-100 aria-pressed:ring-2 aria-pressed:ring-wechatBrand aria-pressed:ring-offset-1"
				>
					<img
						src={portraitAvatar(id)}
						alt=""
						className="absolute inset-0 size-full object-cover"
					/>
					<span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/80 to-transparent px-1 pt-4 pb-1 text-center font-medium text-[12px] text-white">
						{t(`look_${id}`)}
					</span>
					{selected === id && (
						<span
							aria-hidden="true"
							className="absolute top-1 right-1 grid size-4 place-items-center rounded-full bg-wechatBrand text-[10px] text-white"
						>
							<CheckOutlined />
						</span>
					)}
				</button>
			))}
			{children}
		</div>
	);
}

export function AnimeAvatars({
	value,
	busy,
	change,
}: { value?: string; busy: boolean; change: (value: string, id: Portrait) => void }) {
	const { t } = useTranslation(undefined, { keyPrefix: "world" });
	const [open, setOpen] = useState(false);
	const panel = useRef<HTMLDetailsElement>(null);
	useLayoutEffect(() => {
		if (open) panel.current?.scrollIntoView({ block: "nearest" });
	}, [open]);
	return (
		<details ref={panel} className="w-full text-sm" onToggle={(e) => setOpen(e.currentTarget.open)}>
			<summary className="min-h-9 cursor-pointer py-2 text-wechatLink-1">
				{t("animeAvatars")}
			</summary>
			{open && (
				<div className="pt-1 pb-2">
					<PortraitGallery
						busy={busy}
						selected={portraitFromAvatar(value)}
						choose={(id) => change(portraitAvatar(id), id)}
					/>
				</div>
			)}
		</details>
	);
}
