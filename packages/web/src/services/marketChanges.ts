import { updateProfiles, type IStateProfile } from "@/stateV2/profile";
import { nanoid } from "nanoid";
import { existing, storeAvatar, type MarketPack } from "./market";
import { saveWorld, type WorldChanges } from "./worldBonds";

const fields = {
	persona: "人设", background: "经历", examples: "说话示例", voice: "语气", voiceCustom: "表达习惯",
	voiceOriginals: "原句", activeHours: "活跃时段", worldBook: "世界书", avatar: "头像",
};
const fieldKeys = Object.keys(fields) as (keyof typeof fields)[];
const encode = (v: unknown) => JSON.stringify(v ?? null);
const bondKey = (pack:MarketPack, i:number) => `tie:${pack.memberIds?.[i] ?? i}`;
function relation(pack:MarketPack, i:number, j:number){
	const r=pack.bonds.find(b=>(b.a===i&&b.b===j)||(b.a===j&&b.b===i));
	return r && {label:r.label,view:r.a===i?r.view:r.other,other:r.a===i?r.other:r.view};
}
export function importedFields(pack: MarketPack, slot:number, avatar:string) {
	const snapshot:Record<string,string>={avatarSource:encode(pack.members[slot].avatar)};
	for(const key of fieldKeys) snapshot[key]=encode(key==='avatar'?avatar:pack.members[slot][key]);
	pack.members.forEach((_,j)=>{if(j!==slot)snapshot[bondKey(pack,j)]=encode(relation(pack,slot,j));});
	return snapshot;
}
export type Change = {key:string;label:string;local:string;incoming:string;conflict:boolean;peer?:number};
export function differences(people:IStateProfile[],id:string,pack:MarketPack,i:number){
	const profile=existing(people,id,i,pack);
	const role=profile?.roleplay;
	const snapshot=profile?.marketSource?.imported;
	const rows:Change[]=[];
	if(!role || !profile?.marketSource)return rows;
	function add(key:string,label:string,local:unknown,incoming:unknown,peer?:number){
		const old=snapshot?.[key];
		if(encode(local)===encode(incoming)||old===encode(incoming))return;
		rows.push({key,label,local:encode(local),incoming:encode(incoming),conflict:old!==encode(local),peer});
	}
	for(const key of fieldKeys){
		const local=key==='avatar'?profile.avatarInfo:key==='worldBook'?role.worldBook?.map(({id,...e})=>e):role[key];
		const incoming=pack.members[i][key];
		if(key==='avatar'&&snapshot?.avatarSource===encode(incoming))continue;
		add(key,fields[key],local,key==='avatar'?incoming??"":incoming);
	}
	pack.members.forEach((m,j)=>{
		if(i===j)return;
		const peer=existing(people,id,j,pack);
		if(!peer)return;
		const left=role.scenePeers?.[peer.id];
		const right=peer.roleplay?.scenePeers?.[profile.id];
		const key=bondKey(pack,j);
		const next=relation(pack,i,j);
		if(!next&&(!snapshot?.[key]||snapshot[key]==="null"))return;
		add(key,`与${m.name}的关系`,left && right && {label:left.label,view:left.view,other:right.view},next,j);
	});
	return rows;
}
export async function applyChanges(id:string,pack:MarketPack,i:number,chosen:Change[]){
	const avatar=chosen.some(c=>c.key==='avatar')?await storeAvatar(pack.members[i].avatar):undefined;
	await updateProfiles(async people=>{
		const current=existing(people,id,i,pack);
		if(!current?.marketSource||!current.roleplay)throw Error("missing");
		const changes=differences(people,id,pack,i);
		const updated={...current,roleplay:{...current.roleplay}};
		const imported={...current.marketSource.imported};
		const edits:WorldChanges={};
		for(const change of chosen){
			const {key,peer,incoming}=change;
			if(!changes.some(c=>encode(c)===encode(change)))throw Error("changed");
			imported[key]=incoming;
			if(peer!==undefined){
				const target=existing(people,id,peer,pack)!;
				const next=relation(pack,i,peer);
				edits[target.id]=next?{...next,chat:!!current.roleplay.scenePeers?.[target.id]?.chat}:null;
			}else if(key==='avatar'){
				updated.avatarInfo=avatar!;
				imported.avatar=encode(avatar);
				imported.avatarSource=encode(pack.members[i].avatar);
			}else if(key==='worldBook'){
				updated.roleplay.worldBook=pack.members[i].worldBook?.map(entry=>({...entry,id:nanoid(8)}));
			}else Object.assign(updated.roleplay,{[key]:JSON.parse(incoming)??undefined});
		}
		updated.marketSource={...current.marketSource,imported,memberId:pack.memberIds?.[i]??current.marketSource.memberId};
		const profiles=people.map(p=>p.id===updated.id?updated:p);
		return {profiles:await saveWorld(profiles,current.id,edits,current.roleplay),result:true};
	});
	window.dispatchEvent(new Event('life-change'));
}
