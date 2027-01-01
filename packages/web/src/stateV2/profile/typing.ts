export interface ICharacterWorldEntry {
	id: string;
	content: string;
	keys: string[];
	constant?: boolean;
	caseSensitive?: boolean;
	secondaryKeys?: string[];
}

export interface IRoleplaySettings {
	starterId?: import("@/services/portraits").Portrait;
	excludedPeers?: string[];
	scenePeers?: Record<string, { label: string; view: string; since: number; chat: boolean }>;
	sceneIdentity?: {
		world?: string;
		setting?: string;
		discoverSince?: number;
		owner: string;
		mode: "self" | "canon";
		track?: number;
		since?: number;
	};
	shareWithPeers?: boolean;
	shareSince?: number;
	voice?: import("../../../../shared/characterVoice").CharacterVoice;
	voiceCustom?: string;
	replyMode?: "instant" | "pause" | "manual";
	replyDelay?: number;
	greeting?: string;
	greetings?: string[];
	voiceOriginals?: string[];
	autoStatus?: boolean;
	relationships?: Record<string, string>;
	activeHours?: { start: string; end: string };
	stickersEnabled?: boolean;
	enabled: boolean;
	persona: string;
	background?: string;
	scenario?: string;
	examples?: string;
	worldBook?: ICharacterWorldEntry[];
}

export interface IProfileAddress {
	id: string;
	recipient: string;
	phone: string;
	region: string;
	detail: string;
	location?: { latitude: number; longitude: number };
}

export type ProfileRingtoneId = "classic" | "gentle" | "bright" | "silent";

export interface IStateProfile {
	spendingLimit?: number;
	links?: Record<string, import("./access").Boundary>;
	marketSource?: {
		pack: string;
		slot: number;
		owner: string;
		memberId?: string;
		imported?: Record<string, string>;
	};
	id: string;
	/** 昵称 */
	nickname: string;
	/** 备注 */
	remark?: string;
	avatarInfo: string;
	/** 朋友圈背景图 */
	momentsBackgroundInfo?: string;
	/** 是否点赞了该好友的背景图 */
	momentsBackgroundLike: boolean;
	/** 朋友圈权限 */
	momentsPrivacy: "all" | "lastSixMonths" | "lastOneMonth" | "lastThreeDays";
	/** 拍一拍文案 */
	tickleText?: string;
	/** 微信号 */
	wechat: string;
	/** 是否是星标好友 */
	isStarred?: boolean;
	gender?: "male" | "female";
	/** 是否隐藏性别 */
	hideGender?: boolean;
	phone?: string[];
	/** 标签 */
	tags?: string[];
	/** 描述 */
	description?: string;
	area?: string;
	areaCountry?: string;
	mobileNumber?: string;
	/** 朋友圈签名 */
	signature?: string;
	introduction?: string;
	status?: string;
	ringtone?: ProfileRingtoneId;
	ringtoneHistory?: ProfileRingtoneId[];
	contactRingtones?: Record<string, ProfileRingtoneId>;
	addresses?: IProfileAddress[];
	defaultAddressId?: string;
	/** 朋友权限 */
	privacy: "all" | "chatsOnly" | "hideMyPosts" | "hideFriendPosts";
	/** 朋友圈缩略图，展示在个人信息界面 */
	thumbnailInfo: string[];
	hideThumbnail?: boolean;
	createdByFaker?: boolean;
	roleplay?: IRoleplaySettings;
}

export interface TStateFriendsTotalCountDisplayConfig {
	calcuateType: "auto" | "static";
	count?: number;
}

export type TNeedGroupDataItem = {
	id: IStateProfile["id"];
	name: string;
	isStarred?: boolean;
	description?: string;
	avatarInfo: string;
};

export type TStateAllProfiles = IStateProfile[];
