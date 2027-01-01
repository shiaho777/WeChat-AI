import { AppLink } from "@/router/navigation";
import { friendPath } from "@/router/paths";
import { allProfilesAtom } from "@/stateV2/profile";
import { profileAtom } from "@/stateV2/profile";
import { canTalk } from "@/stateV2/profile/access";
import { useAtomValue } from "jotai";
import { useEffect,useState } from "react";
import { companionAtom,currentPlan } from "@/services/companion";
import { worldNow } from "@/stateV2/world";
import { useTranslation } from "react-i18next";
import { Navigate, useParams, useSearchParams } from "react-router-dom";
import { notebookConversationId, notebookHistoryPath } from "../index/chatPreferences";
import ConversationFooter from "./ConversationFooter";
import ConversationHeader from "./ConversationHeader";
import ConversationList from "./ConversationList";
import NotebookMessages from "./ConversationList/NotebookMessages";
import RoleplayReplyStatus from "./RoleplayReplyStatus";
import { ConversationAPIProvider } from "./context";

function ConversationNotice({id}:{id:string}){
 const {story,plans}=useAtomValue(companionAtom(id));
 const [at,update]=useState(worldNow);
 useEffect(()=>{
  if(!plans.length)return;
  const sync=()=>update(worldNow());sync();const timer=window.setInterval(sync,10000);
  window.addEventListener('world-change',sync);
  return ()=>{window.clearInterval(timer);window.removeEventListener('world-change',sync)};
 },[plans]);
 const plan=currentPlan(plans,at);
 if(!story&&!plan?.remind)return null;
 return <p role="status" className="shrink-0 px-4 py-2 bg-white text-neutral-600 text-sm break-words">{[story&&'见面叙述',plan?.remind&&`${plan.start} ${plan.title} ${plan.place}`].filter(Boolean).join(' · ')}</p>;
}
const Conversation = ({ notebook = false }: { notebook?: boolean }) => {
	const { id } = useParams();
	const conversationId = notebook ? notebookConversationId : id;
	const profile = useAtomValue(profileAtom(id ?? ""));
	const profiles = useAtomValue(allProfilesAtom);
	const [params] = useSearchParams();
	const { t } = useTranslation();
	if (!conversationId || (!notebook && !profile)) return <Navigate to="/wechat" replace />;
	if (notebook && !params.has("message") && (params.has("q") || params.has("tab"))) {
		const history = new URLSearchParams();
		const tab = params.get("tab");
		const q = params.get("q");
		if (tab === "memory" || tab === "runs") history.set("category", tab);
		if (q) history.set("q", q);
		return (
			<Navigate
				replace
				to={history.size ? `${notebookHistoryPath}?${history}` : notebookHistoryPath}
			/>
		);
	}
	const title = notebook
		? t("wechatPage.inbox.notebook")
		: profile?.remark || profile?.nickname || "";
	return (
		<ConversationAPIProvider key={conversationId} conversationId={conversationId}>
			<ConversationHeader id={conversationId} title={title} notebook={notebook} />
			{!notebook&&<ConversationNotice id={conversationId}/>}{notebook ? <NotebookMessages /> : <ConversationList />}
			{!notebook && <RoleplayReplyStatus id={conversationId} />}
			{notebook || canTalk(profiles, conversationId) ? (
				<ConversationFooter />
			) : (
				<AppLink
					className="bg-white p-4 text-center text-wechatLink-3"
					to={friendPath(conversationId)}
				>
					{t("links.unavailable")}
				</AppLink>
			)}
		</ConversationAPIProvider>
	);
};

export default Conversation;
