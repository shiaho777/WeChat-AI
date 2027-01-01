import useLiveQueryResult from "@/db/useLiveQueryResult";
import { AppLink } from "@/router/navigation";
import { conversationPath } from "@/router/paths";
import { civil, companionAtom, localZone, savePlan, themes, type Plan } from "@/services/companion";
import { readRecaps } from "@/services/conversationRecap";
import { worldNow } from "@/stateV2/world";
import { useAtom } from "jotai";
import { useCallback, useState } from "react";

export default function CompanionSettings({id,name}:{id:string;name:string}){
 const [prefs,save]=useAtom(companionAtom(id));
 const [theme,preview]=useState(prefs.theme);
 const [older,page]=useState<number[]>([]);
 const before=older.at(-1);
 const recaps=useLiveQueryResult(useCallback(()=>readRecaps(id,before),[id,before]));
 const [editing,edit]=useState<Plan>();
 const [warning,warn]=useState('');
 const zone=prefs.zone||localZone();
 const zones=Array.from(new Set([localZone(), 'Asia/Shanghai','Asia/Tokyo','Asia/Singapore','Europe/London','America/New_York','America/Los_Angeles','UTC']));
 const candidate=recaps?.value?.candidate;
 const start=(title='')=>{
  warn('');edit({id:'',version:0,title,place:'',date:civil(worldNow(),zone).date,start:'',end:'',kind:'appointment',zone,remind:true});
 };
 return <section className="wx-life-settings">
 <details><summary>聊天模式与外观</summary>
 <label>表达方式<select value={prefs.story?'story':'chat'} onChange={e=>save({...prefs,story:e.target.value==='story'})}><option value="chat">日常聊天</option><option value="story">见面叙述</option></select></label>
 <p>仅影响本次会话的表达，不改变你们已有的经历。</p>
 <label>语音只看文字<input type="checkbox" checked={prefs.silent} onChange={e=>save({...prefs,silent:e.target.checked})}/></label>
 <label>聊天配色<select value={theme} onChange={e=>preview(e.target.value as typeof theme)}>{Object.entries(themes).map(([key,[name]])=><option value={key} key={key}>{name}</option>)}</select></label>
 <div className="wx-life-sample" style={{background:themes[theme][1]}}><span>今天还去听唱片吗？</span><span style={{background:themes[theme][2]}}>好，晚点见。</span></div>
 <div className="wx-life-buttons"><button type="button" onClick={()=>preview(prefs.theme)}>取消预览</button><button type="button" onClick={()=>{preview('plain');save({...prefs,theme:'plain'})}}>恢复默认</button><button type="button" onClick={()=>save({...prefs,theme})}>应用配色</button></div>
 </details>
 <details><summary>作息与约定 · {prefs.plans.length}</summary>
 <p>这是{name}的模拟日程，不表示真人在线。手动聊天始终可用。</p>
 <label>模拟作息<input type="checkbox" checked={prefs.simulate} onChange={e=>save({...prefs,simulate:e.target.checked})}/></label>
 <label>角色时区<select disabled={!!prefs.plans.length||!!editing} value={prefs.zone} onChange={e=>save({...prefs,zone:e.target.value})}><option value="">设备 · {localZone()}</option>{zones.map(z=><option key={z}>{z}</option>)}</select></label>
 {prefs.plans.map(p=><div className="wx-plan" key={p.id}><strong>{p.title}</strong><p>{p.kind==='weekly'?`每周${'日一二三四五六'[new Date(`${p.date}T12:00:00Z`).getUTCDay()]}`:p.date} · {p.start}–{p.end} · {p.zone} {p.place}</p><div className="wx-life-buttons"><button type="button" onClick={()=>{edit(p);warn('')}}>改期</button><button type="button" onClick={()=>{save({...prefs,plans:prefs.plans.filter(a=>a.id!==p.id)});edit(undefined);warn('')}}>取消安排</button></div></div>)}
 {!editing?<div className="wx-life-buttons"><button type="button" onClick={()=>start()}>添加安排</button>{candidate&&<button type="button" onClick={()=>start(candidate)}>从最近对话提取约定</button>}</div>:<form onSubmit={e=>{
 e.preventDefault();try{save({...prefs,zone:editing.zone,plans:savePlan(prefs.plans,editing)});edit(undefined);warn('')}catch(error){warn((error as Error).message)}
 }}>
 <p>{name} · {editing.zone}。仅在确认后保存，单次事项优先于周计划。</p>
 <label>类型<select value={editing.kind} onChange={e=>edit({...editing,kind:e.target.value as Plan['kind']})}><option value="appointment">双方约定</option><option value="weekly">每周重复</option><option value="exception">单次例外</option></select></label>
 <label>事项<input required maxLength={60} value={editing.title} onChange={e=>edit({...editing,title:e.target.value})}/></label>
 <label>地点<input maxLength={40} value={editing.place} onChange={e=>edit({...editing,place:e.target.value})}/></label>
 <label>日期<input type="date" required value={editing.date} onChange={e=>edit({...editing,date:e.target.value})}/></label>
 <label>开始<input type="time" required value={editing.start} onChange={e=>edit({...editing,start:e.target.value})}/></label>
 <label>结束<input type="time" required value={editing.end} onChange={e=>edit({...editing,end:e.target.value})}/></label>
 <label>在聊天中显示到点提醒<input type="checkbox" checked={editing.remind} onChange={e=>edit({...editing,remind:e.target.checked})}/></label>
 {warning&&<p role="alert">{warning}</p>}<div className="wx-life-buttons"><button type="button" onClick={()=>edit(undefined)}>放弃</button><button type="submit">确认保存</button></div>
 </form>}
 </details>
 <details><summary>分段回顾</summary>
 <p>按日期、话题和间隔摘录，仅在本机生成。最近六条留在当前对话。</p>
 {recaps?.failed?<p role="alert">回顾读取失败，请重新打开。</p>:!recaps?.value?<p>整理中…</p>:!recaps.value.segments.length?<p>还没有完整片段</p>:recaps.value.segments.map(r=><article key={r.first} className="wx-plan"><strong>{r.day} · {r.count} 条</strong><p>{r.excerpt}</p><div className="wx-life-buttons">{[r.first,r.last].map((key,i)=><AppLink key={i} to={`${conversationPath(id)}?message=${encodeURIComponent(key)}`}>{i?'查看结尾':'查看开头'}</AppLink>)}</div></article>)}
 <div className="wx-life-buttons">{!!older.length&&<button type="button" onClick={()=>page(older.slice(0,-1))}>较新片段</button>}{recaps?.value?.older!==undefined&&<button type="button" onClick={()=>page([...older,recaps.value!.older!])}>更早片段</button>}</div>
 </details>
 </section>;
}
