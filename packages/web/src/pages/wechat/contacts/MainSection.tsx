import { canBeDetected } from "@/components/NodeDetected";
import { useMemoScrollPos } from "@/components/useMemoScrollPos";
import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink } from "@/router/navigation";
import { readRequests } from "@/services/friendInbox";
import { matchesContact, normalizeSearch } from "@/services/search";
import { EMetaDataType } from "@/stateV2/detectedNode";
import { allProfilesAnchorDataAtom, friendsAtom, starS } from "@/stateV2/profile";
import SearchField from "@/wechatComponents/Page/SearchField";
import { useAtomValue } from "jotai";
import { memo, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import ContactsList from "./ContactsList";
import RightAnchor from "./RightAnchor";
import Total from "./Total";
import groupIcon from "./assets/group-chat.png";
import newFriendIcon from "./assets/new.png";
import chatsIcon from "./assets/only-chat.png";
import tagIcon from "./assets/tag.png";
import { getStuckInfo } from "./utils";

const DATA_WHEEL_ID = "contactsLayout";

const MainSection = () => {
	const { scrollRef } = useMemoScrollPos(DATA_WHEEL_ID);
	const anchorData = useAtomValue(allProfilesAnchorDataAtom);
	const count = useLiveQueryResult(readRequests)?.value?.filter(
		(r) => r.status === "incoming",
	).length;
	const profiles = useAtomValue(friendsAtom);
	const { t } = useTranslation();
	const search = useRef<HTMLInputElement>(null);
	const [query, setQuery] = useState("");
	const keyword = normalizeSearch(query);
	const filtered = useMemo(() => {
		if (!keyword) return anchorData;
		const matches = new Set(
			profiles
				.filter((profile) => matchesContact(profile, keyword, { tags: true }))
				.map((profile) => profile.id),
		);
		return new Map(
			[...anchorData].map(([key, entries]) => [
				key,
				key === starS ? [] : entries.filter(({ id }) => matches.has(id)),
			]),
		);
	}, [anchorData, keyword, profiles]);
	const [stuckInfo, setStuckInfo] = useState<Map<string, boolean>>(() => getStuckInfo(anchorData));

	return (
		<>
			<canBeDetected.div
				className="wx-tab-content flex min-h-0 flex-1 flex-col overflow-y-auto bg-white"
				id="contacts-container"
				innerRef={scrollRef}
				data-wheel-id={DATA_WHEEL_ID}
				metaData={{
					type: EMetaDataType.ContactsContainer,
					treeItemDisplayName: (data) => `通讯录（${data.length - 1}位好友）`,
				}}
			>
				<div className="wx-contacts-search flex shrink-0 px-4 pt-1 pb-2">
					<SearchField
						inputRef={search}
						label={t("wechatPage.character.search")}
						value={query}
						onChange={setQuery}
						white
					/>
				</div>
				{!keyword && (
					<div className="shrink-0">
						{[
							["/wechat/new-friends", "wechatPage.contacts.new", newFriendIcon],
							["/wechat/contacts/chats-only", "wechatPage.contacts.chatsOnly", chatsIcon],
							["/wechat/contacts/tags", "wechatPage.contacts.tags", tagIcon],
							["/wechat/groups", "wechatPage.contacts.group", groupIcon],
						].map(([path, label, icon]) => (
							<AppLink
								key={path}
								to={path}
								className="flex items-center gap-3 pl-4 active:bg-wechatPressed"
							>
								<img src={icon} alt="" className="size-10 rounded-[10px]" />
								<span className="flex min-h-14 flex-1 items-center border-black/[.07] border-b text-[17px]">
									{t(label)}
									{path === "/wechat/new-friends" && !!count && (
										<span className="mr-4 ml-auto min-w-5 rounded-full bg-[#fa5151] px-1 text-center text-sm text-white">
											{count}
										</span>
									)}
								</span>
							</AppLink>
						))}
					</div>
				)}
				<ContactsList anchorData={filtered} stuckInfo={stuckInfo} setStuckInfo={setStuckInfo} />
				{!keyword && <Total />}
				{keyword && ![...filtered.values()].some((items) => items.length) && (
					<p role="status" className="py-6 text-center text-gray-500 text-sm">
						{t("wechatPage.character.noMatches")}
					</p>
				)}
			</canBeDetected.div>

			{!keyword && (
				<RightAnchor
					data={anchorData}
					onSearch={() => {
						scrollRef.current?.scrollTo({ top: 0 });
						search.current?.focus();
					}}
					stuckInfo={stuckInfo}
					handleQuickJump={(key) => {
						const el = document.getElementById(key);
						if (el) {
							el.scrollIntoView();
						}
					}}
				/>
			)}
		</>
	);
};

export default memo(MainSection);
