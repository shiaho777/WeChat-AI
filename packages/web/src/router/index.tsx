import App from "@/App";
import WechatIndex from "@/pages/wechat/index";
import type { TFunction } from "i18next";
import { lazy } from "react";
import { Navigate, type RouteObject, type UIMatch } from "react-router-dom";

const WorldCenter = lazy(() => import("@/pages/wechat/world/WorldCenter"));
const GroupCardDetail = lazy(() => import("@/pages/wechat/group/GroupCardDetail"));
const Market = lazy(() => import("@/pages/wechat/market"));
const Discover = lazy(() => import("@/pages/wechat/discover"));
const ContactCollections = lazy(() => import("@/pages/wechat/contacts/ContactCollections"));
const FriendPrivacy = lazy(() =>
	import("@/pages/wechat/contacts/ContactCollections").then((module) => ({
		default: module.FriendPrivacy,
	})),
);
const Contacts = lazy(() => import("@/pages/wechat/contacts"));
const Conversation = lazy(() => import("@/pages/wechat/conversation"));
const SendChatCard = lazy(() => import("@/pages/wechat/conversation/SendChatCard"));
const ChatCardDetail = lazy(() => import("@/pages/wechat/conversation/ChatCardDetail"));
const ConversationHistory = lazy(() => import("@/pages/wechat/conversation/ConversationHistory"));
const Stories = lazy(() => import("@/pages/wechat/friend/Stories"));
const Friend = lazy(() => import("@/pages/wechat/friend"));
const Together = lazy(() => import("@/pages/wechat/friend/Together"));
const ContactMemoryPage = lazy(() => import("@/pages/wechat/friend/ContactMemory"));
const ContactMemoryDirectory = lazy(() =>
	import("@/pages/wechat/friend/ContactMemory").then((module) => ({
		default: module.ContactMemoryDirectory,
	})),
);
const GroupAgenda = lazy(() => import("@/pages/wechat/group/GroupAgenda"));
const GroupChat = lazy(() => import("@/pages/wechat/group/GroupChat"));
const ChatInfo = lazy(() => import("@/pages/wechat/conversation/ChatInfo"));
const GroupSettings = lazy(() => import("@/pages/wechat/group/GroupSettings"));
const Groups = lazy(() => import("@/pages/wechat/group/Groups"));
const AddFriend = lazy(() => import("@/pages/wechat/index/AddFriend"));
const NewFriends = lazy(() => import("@/pages/wechat/contacts/NewFriends"));
const SearchHub = lazy(() => import("@/pages/wechat/index/SearchHub"));
const MomentsIndex = lazy(() => import("@/pages/wechat/moments"));
const MomentActivity = lazy(() => import("@/pages/wechat/moments/Activity"));
const MomentDetail = lazy(() => import("@/pages/wechat/moments/Detail"));
const MomentsLayout = lazy(() => import("@/pages/wechat/moments/Layout"));
const PersonalMoments = lazy(() => import("@/pages/wechat/moments/Personal"));
const My = lazy(() => import("@/pages/wechat/my"));
const MyLibrary = lazy(() => import("@/pages/wechat/my/MyLibrary"));
const ProfileEdit = lazy(() => import("@/pages/wechat/my/profile-edit"));
const ProfileDetail = lazy(() => import("@/pages/wechat/my/profile-edit/ProfileDetail"));
const Journal = lazy(() => import("@/pages/wechat/my/Journal"));
const Accounts = lazy(() => import("@/pages/wechat/my/settings/Accounts"));
const Settings = lazy(() => import("@/pages/wechat/my/settings"));
const NotificationSettings = lazy(() => import("@/pages/wechat/my/settings/NotificationSettings"));
const AgentContinuity = lazy(() => import("@/pages/wechat/my/settings/AgentContinuity"));
const AgentAutomationSettings = lazy(
	() => import("@/pages/wechat/my/settings/AgentAutomationSettings"),
);
const AgentMemories = lazy(() => import("@/pages/wechat/my/settings/AgentMemories"));
const AgentWorkspace = lazy(() => import("@/pages/wechat/my/settings/AgentWorkspace"));
const ModelBindings = lazy(() => import("@/pages/wechat/my/settings/ModelBindings"));
const ModelSettings = lazy(() => import("@/pages/wechat/my/settings/ModelSettings"));
const SpeechSettingsPage = lazy(() => import("@/pages/wechat/my/settings/SpeechSettings"));
const Wallet = lazy(() => import("@/pages/wechat/wallet"));

export interface ICommonRouteHandle {
	label?: string | ((params: UIMatch["params"], t: TFunction) => string);
}

export const routes: RouteObject[] = [
	{
		path: "/",
		element: <App />,
		children: [
			{
				index: true,
				element: <Navigate replace to="/wechat" />,
			},
			{
				path: "wechat",
				handle: {
					label: "app.wechat",
				},
				children: [
					{
						index: true,
						element: <WechatIndex />,
						handle: {
							label: "routerLabel.wechat.index",
						},
					},
					{
						path: "conversation/:id",
						element: <Conversation />,
						handle: {
							label: "routerLabel.wechat.cHistory",
						},
					},
					{
						path: "conversation/:id/send/:kind",
						element: <SendChatCard />,
					},
					{
						path: "conversation/:id/card/:messageId",
						element: <ChatCardDetail />,
					},
					{
						path: "conversation/:id/info",
						element: <ChatInfo />,
						handle: { label: "socialUI.info" },
					},
					{
						path: "conversation/:id/history",
						element: <ConversationHistory />,
						handle: { label: "wechatPage.inbox.chatHistory" },
					},
					{ path: "groups", element: <Groups />, handle: { label: "wechatPage.group.title" } },
					{
						path: "new-friends",
						element: <NewFriends />,
						handle: { label: "wechatPage.contacts.new" },
					},
					{
						path: "search",
						element: <SearchHub />,
						handle: { label: "wechatPage.tools.searchLabel" },
					},
					{
						path: "add-friend",
						element: <AddFriend />,
						handle: { label: "wechatPage.inbox.addFriend" },
					},
					{
						path: "file-transfer",
						element: <Conversation notebook />,
						handle: { label: "wechatPage.inbox.notebook" },
					},
					{
						path: "file-transfer/history",
						element: <ConversationHistory kind="notebook" />,
						handle: { label: "wechatPage.inbox.chatHistory" },
					},
					{
						path: "groups/:id",
						element: <GroupChat />,
						handle: { label: "wechatPage.group.title" },
					},
					{
						path: "groups/:id/send/:kind",
						element: <SendChatCard group />,
					},
					{
						path: "groups/:id/card/:seq",
						element: <GroupCardDetail />,
					},
					{
						path: "groups/:id/history",
						element: <ConversationHistory kind="group" />,
						handle: { label: "wechatPage.inbox.chatHistory" },
					},
					{
						path: "groups/:id/agenda",
						element: <GroupAgenda />,
						handle: { label: "wechatPage.group.agenda.title" },
					},
					{
						path: "groups/:id/settings",
						element: <GroupSettings />,
						handle: { label: "wechatPage.group.details" },
					},
					{
						path: "my",
						handle: {
							label: "routerLabel.wechat.my",
						},
						children: [
							{
								index: true,
								element: <My />,
							},
							{
								path: "journal",
								element: <Journal />,
							},
							{ path: "agenda", element: <GroupAgenda /> },
							{
								path: "library/:section",
								element: <MyLibrary />,
							},
							{
								path: "settings",
								element: <Settings />,
								handle: { label: "wechatPage.my.settings" },
							},
							{
								path: "settings/accounts",
								element: <Accounts />,
							},
							{
								path: "settings/model",
								element: <ModelSettings />,
								handle: { label: "wechatPage.model.title" },
							},
							{
								path: "settings/speech",
								element: <SpeechSettingsPage />,
								handle: { label: "speech.title" },
							},
							{
								path: "settings/bindings",
								element: <ModelBindings />,
								handle: { label: "wechatPage.model.bindings" },
							},
							{
								path: "settings/worlds",
								element: <WorldCenter />,
								handle: { label: "world.title" },
							},
							{
								path: "settings/notifications",
								element: <NotificationSettings />,
								handle: { label: "notifications.title" },
							},
							{
								path: "settings/agents",
								element: <AgentAutomationSettings />,
								handle: { label: "wechatPage.agent.automation" },
							},
							{
								path: "settings/agents/continuity",
								element: <AgentContinuity />,
								handle: { label: "continuity.title" },
							},
							{
								path: "settings/agents/drafts",
								element: <AgentWorkspace />,
								handle: { label: "wechatPage.agent.title" },
							},
							{
								path: "settings/contact-memory",
								element: <ContactMemoryDirectory />,
								handle: { label: "wechatPage.contactMemory.title" },
							},
							{
								path: "settings/agents/memories",
								element: <AgentMemories />,
								handle: { label: "wechatPage.agent.memories" },
							},
							{
								path: "profile-edit",
								handle: {
									label: "routerLabel.wechat.profileEdit",
								},
								children: [
									{ index: true, element: <ProfileEdit /> },
									{ path: ":section/:itemId?", element: <ProfileDetail /> },
								],
							},
						],
					},
					{ path: "service/:item?", element: <Navigate to="/wechat/wallet" replace /> },
					{ path: "wallet/:section?/:item?", element: <Wallet /> },
					{ path: "transaction/*", element: <Navigate replace to="/wechat/wallet/bills" /> },
					{
						path: "discover/search",
						element: <SearchHub discover />,
						handle: { label: "wechatPage.discover.search" },
					},
					{
						path: "discover/market",
						element: <Market />,
						handle: { label: "wechatPage.discover.market" },
					},
					{
						path: "discover/home",
						element: <Discover />,
						handle: { label: "wechatPage.discover.title" },
					},
					{
						path: "discover",
						element: <Navigate replace to="/wechat/moments" />,
					},
					{
						path: "contacts",
						handle: {
							label: "routerLabel.wechat.contacts",
						},
						children: [
							{
								index: true,
								element: <Contacts />,
							},
							{ path: "tags", element: <ContactCollections /> },
							{ path: "chats-only", element: <ContactCollections privacy /> },
						],
					},
					{
						path: "moments",
						element: <MomentsLayout />,
						handle: {
							label: "routerLabel.wechat.moments",
						},
						children: [
							{
								index: true,
								element: <MomentsIndex />,
							},
							{
								path: "user/:id",
								element: <PersonalMoments />,
								handle: {
									label: "routerLabel.wechat.personalMoments",
								},
							},
						],
					},
					{
						path: "moments/activity",
						element: <MomentActivity />,
					},
					{
						path: "moments/:id",
						element: <MomentDetail />,
						handle: {
							label: "routerLabel.wechat.momentDetail",
						},
					},
					{
						path: "friend",
						handle: {
							label: "routerLabel.wechat.user",
						},
						children: [
							{
								path: ":id/share",
								element: <SendChatCard profile />,
							},
							{
								path: ":id/privacy",
								element: <FriendPrivacy />,
							},
							{
								path: ":id/stories",
								element: <Stories />,
							},
							{
								path: ":id/together",
								element: <Together />,
								handle: { label: "together.title" },
							},
							{
								path: ":id/memory",
								element: <ContactMemoryPage />,
								handle: { label: "wechatPage.contactMemory.title" },
							},
							{
								path: ":id",
								element: <Friend />,
							},
						],
					},
				],
			},
		],
	},
];
