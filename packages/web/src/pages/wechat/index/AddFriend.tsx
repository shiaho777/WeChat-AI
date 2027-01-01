import SearchOutlinedSVG from "@/assets/search-outlined.svg?react";
import { MYSELF_ID } from "@/faker/wechat/user";
import { AppLink as Link, useAppNavigate } from "@/router/navigation";
import { matchesPortrait } from "@/services/portraits";
import { starterWork } from "@/services/sceneWorld";
import { normalizeSearch, searchMatches } from "@/services/search";
import { allProfilesAtom, myProfileAtom } from "@/stateV2/profile";
import { boundary, restricted } from "@/stateV2/profile/access";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import {
	ContactsOutlined,
	EllipsisOutlined,
	ScanOutlined,
	TeamOutlined,
	UserAddOutlined,
} from "@ant-design/icons";
import { Dropdown } from "antd";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import AddCharacter from "../characters/AddCharacter";
import StarterTile from "../characters/StarterTile";
import { type Starter, starterName, starters } from "../characters/starters";
import ContactQrCode from "../my/profile-edit/ContactQrCode";
import ProfilePage, { ProfileRow, profilePath } from "../my/profile-edit/ProfilePage";
import { scanPath, shareLink } from "../my/profile-edit/profileShare";
import MarketResults from "./MarketResults";
import { findContactMatches } from "./contactSearch";

export default function AddFriend() {
	const { t } = useTranslation(undefined, { keyPrefix: "wechatPage.tools" });
	const { t: common } = useTranslation();
	const profiles = useAtomValue(allProfilesAtom);
	const self = useAtomValue(myProfileAtom);
	const [query, setQuery] = useState("");
	const [creating, setCreating] = useState<boolean | Starter>(false);
	const navigate = useAppNavigate();
	const term = normalizeSearch(query);
	const searching = !!term;
	const candidates = starters.filter(
		(item) =>
			!term ||
			matchesPortrait(item.key, term) ||
			searchMatches(term, starterName(common, item), common(starterWork(item.key))),
	);
	const friends = profiles.filter((p) => p.id !== MYSELF_ID);
	const matches = findContactMatches(friends, term);
	if (searching) {
		for (const friend of friends) {
			if (
				!matches.includes(friend) &&
				candidates.some((item) => item.key === friend.roleplay?.starterId)
			)
				matches.push(friend);
		}
	}
	const suggested = candidates.filter(
		(item) => !friends.some((p) => p.roleplay?.starterId === item.key),
	);
	return (
		<>
			<ProfilePage
				title={common("wechatPage.inbox.addFriend")}
				back="/wechat"
				flat
				white
				action={
					<Dropdown
						trigger={["click"]}
						menu={{
							items: [
								{ key: "card", label: t("myCard") },
								{ key: "create", label: t("createCharacter") },
							],
							onClick: ({ key }) =>
								key === "card" ? navigate(`${profilePath}/qr`) : setCreating(true),
						}}
					>
						<button
							type="button"
							aria-label={common("wechatPage.friend.more")}
							className="mr-2 grid size-11 place-items-center text-xl"
						>
							<EllipsisOutlined aria-hidden="true" />
						</button>
					</Dropdown>
				}
			>
				<div className="px-4 pt-3 pb-2">
					<label className="group relative flex items-center gap-2 rounded-md bg-neutral-100 px-3 focus-within:ring-1 focus-within:ring-black/15">
						{!query && (
							<span
								aria-hidden="true"
								className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-neutral-500 group-focus-within:hidden"
							>
								<SearchOutlinedSVG fill="currentColor" className="size-4" />
								{t("accountSearch")}
							</span>
						)}
						<input
							type="search"
							value={query}
							onChange={(event) => setQuery(event.target.value)}
							maxLength={120}
							className="min-h-10 min-w-0 flex-1 bg-transparent outline-none placeholder:text-transparent focus:placeholder:text-neutral-500"
							aria-label={t("accountSearch")}
							placeholder={t("accountSearch")}
						/>
					</label>
				</div>
				{searching ? (
					<>
						{matches.length > 0 && (
							<ul className="px-2">
								{matches.map((profile) => (
									<li key={profile.id}>
										<Link
											to={`/wechat/friend/${encodeURIComponent(profile.id)}`}
											className="flex min-h-16 items-center gap-3 border-black/5 border-b px-3 text-neutral-900 hover:bg-neutral-50"
										>
											<UserAvatar id={profile.id} />
											<span className="min-w-0 flex-1">
												<span className="block truncate">{profile.remark || profile.nickname}</span>
												<span className="block truncate text-neutral-500 text-sm">
													{restricted(profiles, profile.id)
														? common(`links.${boundary(profiles, profile.id)?.state}`)
														: profile.wechat}
												</span>
											</span>
										</Link>
									</li>
								))}
							</ul>
						)}
						<MarketResults query={query} hideEmpty={matches.length > 0} />
					</>
				) : (
					<>
						<div className="px-1">
							<ProfileRow
								flat
								to="/wechat/discover/market"
								label={common("wechatPage.discover.market")}
								description={common("social.marketHint")}
								icon={<TeamOutlined className="text-[#397fcb]" />}
							/>
							<ProfileRow
								flat
								to="/wechat/new-friends"
								label={common("wechatPage.contacts.new")}
								description={common("social.inboxHint")}
								icon={<UserAddOutlined className="text-[#ed992f]" />}
							/>
							<ProfileRow
								flat
								to={scanPath}
								state={{ fromAddFriend: true }}
								label={common("wechatPage.inbox.scan")}
								description={common("social.scanHint")}
								icon={<ScanOutlined className="text-[#476985]" />}
							/>
							<ProfileRow
								flat
								to="/wechat/contacts"
								label={t("addressBook")}
								description={t("addressBookDescription")}
								icon={<ContactsOutlined className="text-[#476985]" />}
							/>
							<ProfileRow
								flat
								onClick={() => setCreating(true)}
								label={t("createCharacter")}
								description={t("createCharacterDescription")}
								icon={<UserAddOutlined className="text-[#4b765b]" />}
							/>
						</div>
						{suggested.length > 0 && !creating && (
							<section className="mx-4 border-black/5 border-b py-3">
								<h2 className="mb-2 text-neutral-500 text-sm">{common("daily.builtIn")}</h2>
								<div className="grid grid-cols-4 gap-1">
									{suggested.map((item) => (
										<StarterTile key={item.key} item={item} onChoose={() => setCreating(item)} />
									))}
								</div>
							</section>
						)}
						{self?.wechat?.trim() && (
							<section className="flex flex-col items-center px-4 py-8 text-center">
								<Link
									to={`${profilePath}/qr`}
									aria-label={t("myCard")}
									className="w-44 max-w-full bg-white p-2"
								>
									<ContactQrCode
										value={shareLink({
											kind: "contact",
											name: self.nickname,
											handle: self.wechat,
											area: self.area,
										})}
									/>
								</Link>
								<p className="mt-3 max-w-full break-words text-neutral-600 text-sm">
									{t("myAccount", { handle: self.wechat, interpolation: { escapeValue: false } })}
								</p>
							</section>
						)}
					</>
				)}
			</ProfilePage>
			{creating && (
				<AddCharacter
					initial={typeof creating === "object" ? creating : undefined}
					onClose={() => setCreating(false)}
				/>
			)}
		</>
	);
}
