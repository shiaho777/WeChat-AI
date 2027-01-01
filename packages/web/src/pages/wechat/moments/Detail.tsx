import useModeNavigate from "@/components/useModeNavigate";
import { saveMomentFavorite, updateFavorites } from "@/services/favorites";
import { changeMomentAudience, validAudience } from "@/services/moments";
import { activeAccount } from "@/stateV2/identity";
import { type IFeedComment, type IStateFeed, type PostAudience, feedAtom } from "@/stateV2/moments";
import { libraryAtoms } from "@/stateV2/myLibrary";
import { PageHeader } from "@/wechatComponents/Page";
import { getSlateText } from "@/wechatComponents/SlateText/utils";
import { showToast } from "@/wechatComponents/Toast";
import { BookOutlined, StarFilled, StarOutlined } from "@ant-design/icons";
import { useAtomValue } from "jotai";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useParams, useSearchParams } from "react-router-dom";
import AudiencePicker from "./AudiencePicker";
import CommentComposer from "./CommentComposer";
import Feed from "./Feed";
import { focusComment } from "./commentFocus";

const feedClassNames = {
	container: "wx-moment border-none bg-white flex-1 min-h-0 overflow-auto",
	avatar: "size-12 rounded-xl",
	likeAndComments: "wx-reactions",
};

function AudienceEditor({ feed }: { feed: IStateFeed }) {
	const { t } = useTranslation();
	const [rule, setRule] = useState<PostAudience | undefined>(feed.audience);
	const changed = JSON.stringify(rule) !== JSON.stringify(feed.audience);
	return (
		<div className="wx-audience max-h-[40%] shrink-0 overflow-auto">
			<AudiencePicker value={rule} onChange={setRule} />
			{changed && (
				<button
					type="button"
					disabled={!validAudience(rule)}
					className="min-h-11 w-full text-wechatLink-1 disabled:text-neutral-400"
					onClick={async () => {
						try {
							if (!(await changeMomentAudience(feed.id, rule))) throw new Error();
						} catch {
							showToast({ type: "error", content: t("base.storageWriteError") });
						}
					}}
				>
					{t("circle.saveAudience")}
				</button>
			)}
		</div>
	);
}

const MomentDetail = () => {
	const { id: feedId } = useParams();
	const feed = useAtomValue(feedAtom(feedId ?? ""));
	const favorites = useAtomValue(libraryAtoms.favorites);
	const { t } = useTranslation();
	const navigate = useModeNavigate();
	const [parent, setParent] = useState<IFeedComment>();
	const [saving, setSaving] = useState(false);
	const [params] = useSearchParams();
	const comment = params.get("comment");
	useEffect(() => {
		if (comment && feed) focusComment(comment);
	}, [comment, feed?.id]);

	if (!feed) return <Navigate replace to="/wechat/moments" />;
	const text = getSlateText(feed.content.text ?? []);
	const favoriteId = `moment:${feed.id}`;
	const favorite = favorites.some((item) => item.id === favoriteId);

	const toggleFavorite = async () => {
		if (saving) return;
		setSaving(true);
		try {
			if (favorite) {
				await updateFavorites((items) => items.filter(({ id }) => id !== favoriteId));
			} else if (!(await saveMomentFavorite(feed.id, t("wechatPage.my.moments")))) {
				throw new Error();
			}
			showToast({ type: "success", content: t(favorite ? "detailUI.removed" : "detailUI.saved") });
		} catch {
			showToast({ type: "error", content: t("base.storageWriteError") });
		} finally {
			setSaving(false);
		}
	};

	return (
		<>
			<PageHeader
				title={t("wechatPage.moments.details")}
				back="/wechat/moments"
				protectEdit
				right={
					<div className="wx-glass flex rounded-full">
						{text.trim() && (
							<button
								type="button"
								aria-label={t("wechatPage.agent.rememberMoment")}
								title={t("wechatPage.agent.rememberMoment")}
								className="grid size-10 place-items-center text-lg"
								onClick={() =>
									navigate("/wechat/my/settings/agents/memories", {
										state: { sourceFeedId: feed.id },
									})
								}
							>
								<BookOutlined />
							</button>
						)}
						<button
							type="button"
							aria-pressed={favorite}
							aria-label={t(
								favorite
									? "wechatPage.my.profile.unsaveMoment"
									: "wechatPage.my.profile.saveMoment",
							)}
							disabled={saving}
							className="grid size-10 place-items-center text-lg"
							onClick={() => void toggleFavorite()}
						>
							{favorite ? <StarFilled className="text-amber-500" /> : <StarOutlined />}
						</button>
					</div>
				}
			/>
			<Feed
				id={feedId ?? ""}
				userId={feed.userId}
				classNames={feedClassNames}
				fromDetail
				onCompose={(comment) => {
					setParent(comment);
					document.getElementById(`moment-draft-${feed.id}`)?.focus();
				}}
			/>
			{feed.userId === activeAccount && (
				<AudienceEditor key={feed.id + JSON.stringify(feed.audience)} feed={feed} />
			)}
			<CommentComposer
				onSent={(id) => requestAnimationFrame(() => focusComment(id))}
				key={feed.id}
				id={feed.id}
				parent={parent}
				onClose={parent ? () => setParent(undefined) : undefined}
			/>
		</>
	);
};

export default MomentDetail;
