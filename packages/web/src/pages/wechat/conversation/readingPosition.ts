import { useLayoutEffect, useRef, useState, type RefObject } from "react";

export function useReadingPosition(listRef:RefObject<HTMLDivElement>, ids:string[], disabled:boolean){
 const anchor=useRef<{id:string;top:number}>();
 const prior=useRef<string>();
 const [count,setCount]=useState(0);
 const latest=ids.at(-1);
 useLayoutEffect(()=>{
  const list=listRef.current;
  if(!list||disabled){anchor.current=undefined;prior.current=undefined;return;}
  const offset=(row:Element)=>row.getBoundingClientRect().top-list.getBoundingClientRect().top;
  const remember=()=>{
   if(Math.abs(list.scrollTop)<10){anchor.current=undefined;setCount(0);return;}
   const top=list.getBoundingClientRect().top;
   const row=Array.from(list.querySelectorAll<HTMLElement>('[data-conversation-id]')).find(r=>r.getBoundingClientRect().bottom>top);
   if(row?.dataset.conversationId)anchor.current={id:row.dataset.conversationId,top:offset(row)};
  };
  const restore=()=>{
   const pos=anchor.current;
   if(!pos)return;
   const row=list.querySelector(`[data-conversation-id="${CSS.escape(pos.id)}"]`);
   if(row)list.scrollTop+=offset(row)-pos.top;
  };
  if(anchor.current && prior.current && latest && latest!==prior.current){
   const last=ids.indexOf(prior.current);
   if(last>=0)setCount(c=>c+ids.length-1-last);
  }
  if(latest)prior.current=latest;
  restore();
  list.addEventListener('scroll',remember,{passive:true});
  const observer=new ResizeObserver(restore);
  observer.observe(list);
  const rows=list.querySelector('[data-chat-messages]');
  if(rows)observer.observe(rows);
  return ()=>{list.removeEventListener('scroll',remember);observer.disconnect()};
 },[listRef,disabled,latest,ids.length]);
 return {count,returnToLatest:()=>{anchor.current=undefined;setCount(0);if(listRef.current)listRef.current.scrollTop=0;}};
}
