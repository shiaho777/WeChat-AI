import { directThread, messagesFor, orientDirectMessage, visibleDirect } from "@/db/messageRepository";
import { recentMemoryState } from "@/stateV2/contactMemory";
import { worldNow } from "@/stateV2/world";
import { localDay } from "./dailyRoutine";
import { directOriginal, searchableOriginal } from "./messageFacts";
import { appointmentText } from "./companion";

export type Recap = {first:string;last:string;day:string;excerpt:string;count:number};
export async function readRecaps(contact:string,before=Number.MAX_SAFE_INTEGER){
 const rows=await messagesFor(directThread(contact),0,before).reverse().limit(96).toArray();
 const visible=rows.flatMap(r=>{
  if(r.kind!=='direct')return [];
  const item=orientDirectMessage(contact,r.message);
  const original=visibleDirect(item)&&directOriginal(item);
  if(!original||!item.sendTimestamp||item.sendTimestamp>worldNow())return [];
  return [{id:item.id,at:item.sendTimestamp,mine:item.role==='mine',text:searchableOriginal(original)}];
 });
 const {values}=await recentMemoryState(contact,visible.map(m=>m.id));
 const lines=visible.flatMap((m,i)=>{
  const {hidden,edit}=values[i];
  if(hidden||edit?.mergedInto)return [];
  return [{...m,text:edit?.correction?.trim()||m.text}];
 });
 const candidate=before===Number.MAX_SAFE_INTEGER?appointmentText(lines[0]?.text??''):'';
 const closed=before===Number.MAX_SAFE_INTEGER?lines.slice(6):lines;
 const segments:Recap[]=[];
 let lastAt=0;
 for(const m of closed.reverse()){
  const day=localDay(m.at);
  const last=segments.at(-1);
  const excerpt=`${m.mine?'我':'对方'}：${m.text.slice(0,65)}`;
  if(!last||last.day!==day||m.at-lastAt>30*60*1000||last.count>=12||/^(换个话题|说起|对了|另外)/.test(m.text)){
   segments.push({first:m.id,last:m.id,day,count:1,excerpt});
  }else{
   last.count++;last.last=m.id;
   if(last.count<=2||last.excerpt.length<145&&/约定|决定|记得|下次|答应/.test(m.text))last.excerpt+=` · ${excerpt}`;
  }
  lastAt=m.at;
 }
 const cursor=rows.at(-1)?.position;
 return {segments:segments.reverse(),candidate,older:rows.length===96&&cursor!==undefined&&cursor>0?cursor-1:undefined};
}
