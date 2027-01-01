import { canBeDetected } from "@/components/NodeDetected";
import useMode from "@/components/useMode";
import { AppLink } from "@/router/navigation";
import { EMetaDataType, allNodesTreeAtom } from "@/stateV2/detectedNode";
import { feedListAtom } from "@/stateV2/moments";
import { momentActivityAtom, unreadMomentCountAtom } from "@/stateV2/moments/activity";
import UserAvatar from "@/wechatComponents/User/UserAvatar";
import { RightOutlined } from "@ant-design/icons";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useOutletContext } from "react-router-dom";
import { ReactSortable } from "react-sortablejs";
import Feed from "./Feed";

const MomentsIndex = () => {
	const [feedList, setFeedList] = useAtom(feedListAtom);
	const unread = useAtomValue(unreadMomentCountAtom);
	const latest = useAtomValue(momentActivityAtom).find((item) => item.unread);
	const launch = useOutletContext<() => void>();
	const { t } = useTranslation();
	const { isEdit } = useMode();
	const rebuildTree = useSetAtom(allNodesTreeAtom);

	const mappedSortableListData = useMemo(() => {
		return feedList.map((v) => ({ id: v.id }));
	}, [feedList]);

	const feedClassNames = useMemo(() => {
		return {
			avatar: "size-[42px] rounded-[8px]",
			likeAndComments: "wx-reactions rounded-[7px] bg-[#f7f7f7]",
			container: isEdit ? "cursor-grab" : "",
		};
	}, [isEdit]);

	return (
		<canBeDetected.div
			className="wx-home-feed mt-9 flex flex-col"
			metaData={{
				type: EMetaDataType.AllFeeds,
				treeItemDisplayName: "所有朋友圈",
				label: "新增朋友圈",
			}}
		>
			{!isEdit && (
				<AppLink
					to="/wechat/moments/activity"
					className="wx-moment-activity"
					data-unread={!!unread}
				>
					{latest && <UserAvatar id={latest.actor} className="size-6" />}
					{t("circle.activity")}
					{unread > 0 && (
						<span className="rounded-full bg-red-500 px-1.5 text-white text-xs">{unread}</span>
					)}
					<RightOutlined aria-hidden="true" />
				</AppLink>
			)}
			{!isEdit && !feedList.length && (
				<div className="wx-first-moment">
					<p>{t("socialUI.empty")}</p>
					<button type="button" onClick={launch}>
						{t("socialUI.first")}
					</button>
				</div>
			)}
			<ReactSortable
				disabled={!isEdit}
				list={mappedSortableListData}
				animation={400}
				setList={(v, sortable) => {
					if (isEdit && sortable) {
						const needUpdate = v.some((_, i) => v[i].id !== feedList[i].id);
						if (needUpdate) {
							setFeedList(v.map((i) => feedList.find((d) => d.id === i.id)!));
						}
					}
				}}
				onSort={() => {
					rebuildTree();
				}}
			>
				{feedList.map((feed) => (
					<Feed key={feed.id} id={feed.id} userId={feed.userId} classNames={feedClassNames} />
				))}
			</ReactSortable>
		</canBeDetected.div>
	);
};

export default MomentsIndex;
