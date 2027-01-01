import { type MarketPack } from "@/services/market";
import { applyChanges, differences } from "@/services/marketChanges";
import { allProfilesAtom } from "@/stateV2/profile";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { AvatarImage } from "@/wechatComponents/User/UserAvatar";

export default function Update({id,pack,slot}:{id:string;pack:MarketPack;slot:number}){
 const profiles=useAtomValue(allProfilesAtom);
 const changes=differences(profiles,id,pack,slot);
 const [chosen,set]=useState<string[]>([]);
 const [status,show]=useState("");
 const [busy,lock]=useState(false);
 if(!changes.length)return status?<p role="status" className="mk-note">{status}</p>:null;
 return <details className="mk-block mk-info">
 <summary>检查设定更新 · {changes.length} 项</summary>
 <p>仅勾选要采用的新版内容。未选项、昵称、聊天和记忆会保留。</p>
 {changes.map(c=><label key={c.key} className="block border-t py-3 break-words">
 <input type="checkbox" disabled={busy} checked={chosen.includes(JSON.stringify(c))} onChange={e=>set(e.target.checked?[...chosen,JSON.stringify(c)]:chosen.filter(key=>key!==JSON.stringify(c)))} /> {c.label} {c.conflict&&<small>本地有改动或缺少旧快照</small>}
 {([c.local,c.incoming]).map((text,i)=>{const value=JSON.parse(text);return <div key={i} className="my-1 text-sm">{i?"新版":"当前"}：{!value?"未设置":c.key==="avatar"?<AvatarImage src={value} />:typeof value==="string"?value:text}</div>})}
 </label>)}
 <div className="mk-foot"><button type="button" disabled={busy} onClick={()=>{set([]);show("");}}>取消选择</button>
 <button className="green" type="button" disabled={busy||!changes.some(c=>chosen.includes(JSON.stringify(c)))} onClick={async()=>{
 lock(true);try{await applyChanges(id,pack,slot,changes.filter(c=>chosen.includes(JSON.stringify(c))));set([]);show("已更新所选设定");}catch{show("资料已变化或素材不可用，请重新核对。");}finally{lock(false);}
 }}>确认采用</button></div>{status&&<p role="status">{status}</p>}</details>;
}
