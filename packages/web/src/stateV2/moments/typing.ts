import type { Descendant } from "slate";
import type { IStateProfile } from "../profile";

interface IFeedContentText {
	type: "text";
	text: Descendant[];
}

interface IFeedContentTextWithImages {
	type: "textWithImages";
	text?: Descendant[];
	imagesInfo: string[];
}

interface IFeedContentVideo {
	type: "video";
	text?: Descendant[];
	videoInfo: string;
}

type IFeedContent = IFeedContentText | IFeedContentTextWithImages | IFeedContentVideo;

export type PostAudience = { type: "private" } | { type: "include" | "exclude"; ids: string[] };

export interface IFeedComment {
	id: string;
	text: Descendant[];
	replyCommentId?: string;
	activity?: boolean;
	generated?: boolean;
	sceneReply?: boolean;
	replyUserId?: IStateProfile["id"];
	fromUserId: IStateProfile["id"];
	sendTimestamp: number;
}

export interface IStateFeed {
	id: string;
	userId: IStateProfile["id"];
	sendTimestamp: number;
	content: IFeedContent;
	audience?: PostAudience;
	agentReview?: { owner: string; actor: string };
	likeTimes?: Record<string, number>;
	likeUserIds?: IStateProfile["id"][];
	comments?: IFeedComment[];
}

export type TStateFeedLst = IStateFeed[];
