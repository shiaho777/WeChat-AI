import { activeAccount } from "@/stateV2/identity";
import type { PostAudience } from "@/stateV2/moments";
import { allProfilesAtom } from "@/stateV2/profile";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { GlobalOutlined, LockOutlined, TeamOutlined } from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";

const modes = ["public", "private", "include", "exclude"] as const;

export default function AudiencePicker({
	value,
	onChange,
}: { value?: PostAudience; onChange: (value?: PostAudience) => void }) {
	const { t } = useTranslation();
	const people = useAtomValue(allProfilesAtom);
	const mode = value?.type ?? "public";
	const Icon =
		mode === "public" ? GlobalOutlined : mode === "private" ? LockOutlined : TeamOutlined;
	const selected =
		value && value.type !== "private"
			? people.filter((p) => value.ids.includes(p.id)).map((p) => p.remark || p.nickname)
			: [];
	return (
		<details className="border-black/5 border-y bg-white">
			<summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-3 active:bg-neutral-100">
				<Icon aria-hidden="true" />
				<span className="shrink-0">{t("circle.audience")}</span>
				<span className="ml-auto min-w-0 truncate text-neutral-500 text-sm">
					{t(`circle.${mode}`)}
					{selected.length ? ` · ${selected.join("、")}` : ""}
				</span>
			</summary>
			<div className="border-black/5 border-t">
				{modes.map((item) => (
					<button
						type="button"
						aria-pressed={mode === item}
						key={item}
						onClick={() => {
							if (item !== mode)
								onChange(
									item === "public"
										? undefined
										: item === "private"
											? { type: item }
											: { type: item, ids: [] },
								);
						}}
						className="flex min-h-11 w-full items-center justify-between px-4 text-left active:bg-neutral-100"
					>
						{t(`circle.${item}`)}
						{mode === item && <span className="text-wechatBrand">✓</span>}
					</button>
				))}
				{value && value.type !== "private" && (
					<div className="max-h-48 overflow-auto border-black/5 border-t">
						{people
							.filter((p) => p.id !== activeAccount)
							.map((person) => (
								<label
									key={person.id}
									className="flex min-h-11 items-center gap-3 px-4 active:bg-neutral-100"
								>
									<input
										type="checkbox"
										checked={value.ids.includes(person.id)}
										onChange={(e) =>
											onChange({
												type: value.type,
												ids: e.target.checked
													? [...value.ids, person.id]
													: value.ids.filter((id) => id !== person.id),
											})
										}
									/>
									<UserAvatar id={person.id} className="size-8 rounded-md" />
									<span className="truncate">{person.remark || person.nickname}</span>
								</label>
							))}
					</div>
				)}
			</div>
		</details>
	);
}
