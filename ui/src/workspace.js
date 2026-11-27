import {useEffect,useRef,useState} from 'react';
import {api} from './shared.jsx';

const storageKey='tm-workspace-v3';

export async function restoreWorkspace(){
  let local=null;
  try{local=JSON.parse(localStorage.getItem(storageKey));}catch{}
  let remote=null;
  try{remote=await api('workspace');}catch{}
  const draft=[local,remote].filter(x=>x?.version===3).sort((a,b)=>b.savedAt-a.savedAt)[0]||null;
  return {draft,browserOnly:remote?.browserOnly===true};
}

export function useWorkspace(config,inputs,scenarios,browserOnly){
  const pending=useRef(null),sequence=useRef(0);
  const [state,setState]=useState('');
  async function save(){
    const current=pending.current;
    if(!current)return false;
    if(browserOnly){
      setState(current.browserSaved?'Saved in this browser':'Browser storage unavailable');
      return current.browserSaved;
    }
    try{
      const result=await api('workspace',current);
      if(pending.current===current)setState(result.accepted?'Saved locally':'Newer workspace already saved');
      return result.accepted;
    }catch{
      if(pending.current===current)setState(current.browserSaved?'Saved in this browser':'Save failed');
      return false;
    }
  }
  useEffect(()=>{
    if(!config)return;
    sequence.current=Math.max(Date.now(),sequence.current+1);
    const draft={version:3,savedAt:sequence.current,config,inputs,scenarios};
    let browserSaved=false;
    try{localStorage.setItem(storageKey,JSON.stringify(draft));browserSaved=true;}catch{}
    pending.current={...draft,browserSaved};
    setState('Saving…');
    const timer=setTimeout(save,200);
    return ()=>clearTimeout(timer);
  },[config,inputs,scenarios,browserOnly]);
  useEffect(()=>{
    if(browserOnly)return;
    const flush=()=>{
      if(!pending.current)return;
      const data=new Blob([JSON.stringify(pending.current)],{type:'application/json'});
      if(data.size<60_000)navigator.sendBeacon?.('/api/workspace',data);
    };
    window.addEventListener('pagehide',flush);
    return ()=>window.removeEventListener('pagehide',flush);
  },[browserOnly]);
  return {state,save};
}

