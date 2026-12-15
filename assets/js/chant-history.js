// Portable, local copy of the authenticated conversation. Restoring it never schedules a send.
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;else root.ChantHistory=api;
})(globalThis,()=>{
 const key='rp_hub_chant_history_v1';
 const empty=()=>({v:1,messages:[],originals:[]});
 const fields=(v,allowed)=>v&&typeof v==='object'&&Object.keys(v).every(k=>allowed.includes(k));
 const time=v=>v===null||Number.isSafeInteger(v);
 function validate(record){
  if(record?.removed!==undefined&&(!Array.isArray(record.removed)||record.removed.some(id=>
    typeof id!=='string'||!/^[a-f0-9-]{36}(?::[a-f0-9-]{36})?(?::[au])?:(?:\d+|gift|sticker)$/i.test(id))))throw Error('微信删除标记不完整');
  if(!fields(record,['v','messages','originals','removed'])||record.v!==1||!Array.isArray(record.messages)||!Array.isArray(record.originals))throw Error('微信聊天记录不完整');
  const sources=new Map(),ids=new Set();
  for(const row of record.originals){
   if(!fields(row,['eventId','author','at','text'])||typeof row.eventId!=='string'||!row.eventId||sources.has(row.eventId)||
      !['character','user'].includes(row.author)||typeof row.text!=='string'||!time(row.at))throw Error('微信原文或来源不完整');
   sources.set(row.eventId,row.author);
  }
  for(const m of record.messages){
   if(!fields(m,['id','eventId','letter','conversationId','sourceSeq','at','sortAt','author','kind','payload'])||
     m.conversationId!=='qi'||typeof m.id!=='string'||!m.id.startsWith(m.eventId+':')||ids.has(m.id)||
     sources.get(m.eventId)!==m.author||!time(m.at)||!Number.isSafeInteger(m.sortAt)||
     !['text','gift','image','sticker','place','voice'].includes(m.kind)||
     !fields(m.payload,['text','note','cents','id','label','rid','claimed'])||typeof m.payload.text!=='string'||
     (m.kind==='gift'&&(!Number.isSafeInteger(m.payload.cents)||typeof m.payload.note!=='string'))||
     (['image','sticker'].includes(m.kind)&& !/^[0-9a-f]{64}$/.test(m.payload.id)))throw Error('微信气泡或素材关联不完整');
   ids.add(m.id);
  }
  return record;
 }
 function merge(previous,incoming){
  validate(previous);validate(incoming);
  function union(a,b,id){
   const byId=new Map(a.map(r=>[r[id],r]));
   for(const r of b){
    const old=byId.get(r[id]);
    // A stale backup or an earlier network response must not re-open a claimed envelope.
    byId.set(r[id],old?.kind==='gift'&&old.payload.claimed&&r.kind==='gift'?{...r,payload:{...r.payload,claimed:true}}:r);
   }
   return [...byId.values()];
  }
  const messages=union(previous.messages,incoming.messages,'id'),originals=union(previous.originals,incoming.originals,'eventId');
  const removed=new Set([...(previous.removed||[]),...(incoming.removed||[])]);
  if(!removed.size)return validate({v:1,messages,originals});
  const kept=messages.filter(m=>!removed.has(m.id));
  const affected=new Set([...removed].map(id=>id.slice(0,id.lastIndexOf(':'))));
  const visible=new Map();
  for(const m of kept){
   if(!affected.has(m.eventId))continue;
   if(!visible.has(m.eventId))visible.set(m.eventId,[]);
   visible.get(m.eventId).push(m);
  }
  const clean=originals.flatMap(row=>{
   if(!affected.has(row.eventId))return [row];
   const parts=visible.get(row.eventId);
   if(!parts?.length)return [];
   // Never trust the original full assistant response in a pre-deletion archive.
   if(row.author==='user')return [row];
   const text=parts.filter(m=>m.kind==='text'||m.letter===m.eventId).sort((a,b)=>Number(a.id.split(':').pop())-Number(b.id.split(':').pop()))
     .map(m=>(m.kind==='voice'?'【模拟语音转文字】':'')+m.payload.text).join('\n');
   return [{...row,text}];
  });
  return validate({v:1,messages:kept,originals:clean,removed:[...removed]});
 }
 const fence='chant:removed:v1';
 function known(){return JSON.parse(localStorage.getItem(fence)||'[]')}
 function turns(ids){
  // Only a native direct exchange can own an indexed leaf. A letter and its
  // historical reply IDs are separate namespaces even when UUIDs coincide.
  return new Set(ids.filter(id=>/^[a-f0-9-]{36}:[ua]:/i.test(id)).map(id=>id.slice(0,36)));
 }
 function prune(rows,ids=known()){
  if(!Array.isArray(rows)||!ids.length)return rows;
  const removed=turns(ids.filter(id=>!id.endsWith(':a:gift')&&!id.endsWith(':a:sticker')));
  function visit(m){
   if(m.chantSource?.channel==='chant-native'&&removed.has(m.chantSource.id))return [];
   if(!Array.isArray(m.sourceMemories))return [m];
   const children=m.sourceMemories.flatMap(visit);
   if(children.length===m.sourceMemories.length&&children.every((x,i)=>x===m.sourceMemories[i]))return [m];
   return m.enabled===false?children.map(x=>({...x,enabled:false})):children;
  }
  const next=rows.flatMap(visit);
  return next.length===rows.length&&next.every((x,i)=>x===rows[i])?rows:next;
 }
 function retired(previous,current){
  const cuts=new Set(current.removed);
  const keep=new Set(current.messages.map(m=>m.payload.id).filter(Boolean));
  return [...new Set(previous.messages.filter(m=>cuts.has(m.id)&&m.payload.id&&!keep.has(m.payload.id)).map(m=>m.payload.id))];
 }
 function clearCaches(ids){
  for(const name of ['inbox','latest','thread:qi'])localStorage.removeItem('chant:a:'+name);
  const pending=JSON.parse(localStorage.getItem('chant:a:pending:qi')||'null');
  if(pending&&turns(ids).has(pending.id)){
   const draft='chant:draft:qi'+(pending.kind&&pending.kind!=='text'?':'+pending.kind:'');
   if(localStorage.getItem(draft)?.trim()===pending.text)localStorage.removeItem(draft);
   localStorage.removeItem('chant:a:pending:qi');
  }
 }
 async function use(incoming,clean=false){
  return navigator.locks.request('rp-hub-local-data-v1',{mode:'shared'},async()=>{
   if(localStorage.getItem('rp_hub_full_backup_pending_v1'))throw Error('正在恢复备份，请稍后再试。');
   const db=await new Promise((ok,no)=>{const r=indexedDB.open('RPHubDB',1);r.onupgradeneeded=()=>r.result.createObjectStore('store');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
   try{return await new Promise((ok,no)=>{
    const tx=db.transaction('store',incoming?'readwrite':'readonly'),s=tx.objectStore('store'),r=s.get(key);
    let next,err;
    r.onsuccess=()=>{try{
      const old=r.result||empty();next=incoming?merge(old,incoming):validate(old);
      if(incoming&&(next.messages.length||next.originals.length||next.removed?.length))s.put(next,key);
      if(clean&&next.removed?.length){
       const orphan=retired(old,next);
       const mediaKey='chant:media-cleanup:v1';
       if(orphan.length)localStorage.setItem(mediaKey,JSON.stringify([...new Set([...JSON.parse(localStorage.getItem(mediaKey)||'[]'),...orphan])]));
       const prefix='rp_hub_classic_memories_';
       const cursor=s.openCursor(IDBKeyRange.bound(prefix,prefix+'\uffff'));
       cursor.onsuccess=()=>{
        const item=cursor.result;if(!item)return;
        const rows=item.value,updated=prune(rows,next.removed);
        if(updated!==rows)item.update(updated);
        item.continue();
       };
      }
    }catch(e){err=e;tx.abort()}};
    tx.oncomplete=()=>ok(next);tx.onabort=()=>no(err||tx.error||Error('这段微信没有存到本机，请检查剩余空间。'));
   })}finally{db.close()}
  });
 }
 async function cleanupMedia(record){
  const queue='chant:media-cleanup:v1',ids=JSON.parse(localStorage.getItem(queue)||'[]');
  if(!ids.length)return;
  const keep=new Set(record.messages.map(m=>m.payload.id));
  const db=await new Promise((ok,no)=>{
   const r=indexedDB.open('chant-media',1);
   r.onupgradeneeded=()=>r.result.createObjectStore('assets',{keyPath:'id'});
   r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
  });
  try{
   await new Promise((ok,no)=>{
    const tx=db.transaction('assets','readwrite'),s=tx.objectStore('assets');
    for(const id of ids){
     if(keep.has(id))continue;
     const r=s.get(id);
     r.onsuccess=()=>{
      const a=r.result;
      if(!a)return;
      if(a.favorite||a.linked||a.holds?.length)s.put({...a,used:false});
      else s.delete(id);
     };
    }
    tx.oncomplete=ok;tx.onabort=()=>no(tx.error);
   });
   localStorage.removeItem(queue);
  }finally{db.close()}
 }
 let prunedHere;
 async function reconcile(removed){
  if(!Array.isArray(removed))throw Error('暂时无法核对删除记录，请稍后再试。');
  return navigator.locks.request('chant-removals-v1',async()=>{
   const prior=known(),ids=[...new Set([...prior,...removed])];
   if(ids.length===prior.length&&!localStorage.getItem('chant:prune-pending:v1')&&!localStorage.getItem('chant:media-cleanup:v1')&&prunedHere===JSON.stringify(ids))return;

   if(!ids.length)return;
   const marks=validate({...empty(),removed:ids});
   clearCaches(ids);
   localStorage.setItem('chant:prune-pending:v1','1');
   localStorage.setItem(fence,JSON.stringify(ids));
   dispatchEvent(new Event('chant-prune'));
   const record=await use(marks,true);
   await navigator.locks.request('rp-hub-local-data-v1',{mode:'shared'},async()=>{
    if(localStorage.getItem('rp_hub_full_backup_pending_v1'))throw Error('正在恢复备份，请稍后再试。');
    await cleanupMedia(record);
   });
   localStorage.removeItem('chant:prune-pending:v1');prunedHere=JSON.stringify(ids);
   return record;
  });
 }
 return {key,empty,validate,merge,use,known,prune,retired,reconcile,fence};
});
