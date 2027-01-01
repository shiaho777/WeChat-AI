import atomWithStorage from "@/stateV2/atomWithStorage";
import { accountKey } from "@/stateV2/identity";
import { mainStore } from "@/stateV2/store";
import { worldNow } from "@/stateV2/world";
import { atomFamily } from "jotai/utils";
import { nanoid } from "nanoid";

export type Plan = {
 id: string; version: number; kind: 'appointment'|'weekly'|'exception';
 title: string; place: string; date: string; start: string; end: string; zone: string;
 remind: boolean;
};
export const themes = {
 plain: ['默认','#f0f1f2','#95ec69'],
 lake: ['浅海','#e6f1f4','#a9e5f2'],
 paper:['纸笺','#f6f0e6','#f9d69a'],
 dusk:['夜色','#22272b','#9ad3b2'],
} as const;
export type Preferences = {story:boolean;theme:keyof typeof themes;silent:boolean;simulate:boolean;zone:string;plans:Plan[]};
export const defaults: Preferences = {story:false,theme:'plain',silent:false,simulate:true,zone:'',plans:[]};
export const companionAtom = atomFamily((id:string)=>atomWithStorage<Preferences>(accountKey(`companion-${id}`),defaults));
export const companion = (id:string)=>mainStore.get(companionAtom(id));
export const localZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;
const clocks = new Map<string,Intl.DateTimeFormat>();
export function civil(at:number,zone:string){
 const key=zone||localZone();
 let format=clocks.get(key);
 if(!format){
  format=new Intl.DateTimeFormat('sv-SE',{timeZone:key,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  clocks.set(key,format);
 }
 const values=Object.fromEntries(format.formatToParts(at).map(p=>[p.type,p.value]));
 return {date:`${values.year}-${values.month}-${values.day}`,time:`${values.hour}:${values.minute}`};
}
const day=(date:string)=>new Date(`${date}T00:00:00Z`).getUTCDay();
function occurs(p:Plan,date:string){
 return p.kind==='weekly'?date>=p.date&&day(date)===day(p.date):date===p.date;
}
export function currentPlan(plans:Plan[],at=worldNow()){
 const active=plans.filter(p=>{const {date,time}=civil(at,p.zone); return occurs(p,date)&&time>=p.start&&time<p.end;});
 return active.find(p=>p.kind!=='weekly')??active[0];
}
export function savePlan(plans:Plan[],value:Plan){
 const clean={...value,title:value.title.trim(),place:value.place.trim(),zone:value.zone||localZone()};
 if(!clean.title||!clean.date||!clean.start||!clean.end||clean.end<=clean.start||!Number.isFinite(day(clean.date)))throw Error('请填写事项和同一天内有效的起止时间。');
 const previous=plans.find(p=>p.id===clean.id);
 if(clean.id&&previous?.version!==clean.version)throw Error('安排已变动，请重新打开。');
 const rest=plans.filter(p=>p.id!==clean.id);
 for(const other of rest){
  if(other.zone!==clean.zone)throw Error('请沿用已有安排的时区，或先清空旧安排。');
  if(other.start>=clean.end||clean.start>=other.end)continue;
  if(!occurs(other,clean.date)&&!occurs(clean,other.date))continue;
  if((other.kind==='weekly')===(clean.kind==='weekly'))throw Error(`时间与「${other.title}」冲突，请先改期或取消。`);
 }
 return [...rest,{...clean,id:clean.id||nanoid(),version:clean.version+1}].sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start));
}
export function scheduleContext(id:string,now:number){
 const {plans,simulate,zone}=companion(id);
 const plan=currentPlan(plans,now);
 const slot=civil(now,zone);
 const next=plans.find(p=>p.kind==='appointment'&&p.date>=slot.date&&(p.date!==slot.date||p.start>slot.time));
 const text=[simulate&&plan&&`此时的安排：${plan.title} ${plan.place}`,next&&`已约定：${next.date} ${next.start} ${next.zone} ${next.title} ${next.place}`].filter(Boolean);
 return text.length?`${text.join('；')}。日程不是已经发生的经历，不假定对方到场。`:'';
}
export function appointmentText(text:string) {
 const value=text.trim();
 if(!value||/取消|改天|下次|不去|不行|也许|可能|再说|算了|有空再/.test(value))return '';
 return /(?:周[一二三四五六日天]|星期|明天|后天|\d+[月号日点:]|今晚)/.test(value)&&/(?:一起|约|见面|等你|到时|赴约|碰头)/.test(value)?value.slice(0,60):'';
}
export function blocksAutomaticContact(id:string,at=worldNow()){
 const prefs=companion(id);
 if(prefs.simulate&&currentPlan(prefs.plans,at))return true;
 return document.querySelector('[data-chat-timeline]')?.getAttribute('data-peer')===id && !!document.querySelector('#conversation-input:focus, #conversation-input [contenteditable]:focus');
}
