'use strict';
window.ShoreAssets=(()=>{
 const urls=new Map(), assets=new Map();
 let connection;
 function db(){
  if(!connection)connection=new Promise((ok,fail)=>{
   const r=indexedDB.open('chant-media',1);
   r.onupgradeneeded=()=>r.result.createObjectStore('assets',{keyPath:'id'});
   r.onsuccess=()=>ok(r.result);r.onerror=()=>{connection=null;fail(r.error)};
  });
  return connection;
 }
 function remember(a){
  if(window!==window.top&&!urls.has(a.id))urls.set(a.id,URL.createObjectURL(a.blob));
  assets.set(a.id,a);
 }
 async function load(){
  const r=(await db()).transaction('assets').objectStore('assets').getAll();
  const rows=await new Promise((ok,fail)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error)});
  const valid=new Set(rows.map(a=>a.id));
  for(const id of assets.keys())if(!valid.has(id))assets.delete(id);
  for(const [id,url] of urls)if(!valid.has(id)){URL.revokeObjectURL(url);assets.delete(id);urls.delete(id)}
  rows.forEach(remember);
 }
 function update(id,edit){
  return navigator.locks.request('rp-hub-local-data-v1',{mode:'shared'},()=>{
   if(localStorage.getItem('rp_hub_full_backup_pending_v1'))throw Error('正在恢复备份，等恢复完成后再试。');
   return updateLocked(id,edit);
  });
 }
 async function updateLocked(id,edit){
  const tx=(await db()).transaction('assets','readwrite'),s=tx.objectStore('assets'),r=s.get(id);
  let next;
  r.onsuccess=()=>{next=edit(r.result);if(next)s.put(next);else s.delete(id)};
  await new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onabort=()=>fail(Error('素材没存好，请检查本机剩余空间。'))});
  if(next)remember(next);else{assets.delete(id);if(urls.has(id))URL.revokeObjectURL(urls.get(id));urls.delete(id)}
  return next;
 }
 async function add(file,label,favorite,allowed,sourceOnly=false){
  if(!file||!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type)||file.size>8*1024*1024)throw Error('请选择 8 MB 以内的图片或 GIF。');
  const url=URL.createObjectURL(file);
  try{const img=new Image();img.src=url;await img.decode();if(!img.naturalWidth)throw Error()}catch{throw Error('这张图打不开，换一张试试。')}finally{URL.revokeObjectURL(url)}
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()));
  const id=Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
  return update(id,old=>sourceOnly&&old?.favorite?old:({...old,id,blob:old?.blob||file,label:favorite?label:(old?.label||label),favorite:!!(favorite||old?.favorite),allowed:favorite?allowed:!!old?.allowed}));
 }
 function change(id,patch){return update(id,old=>old?{...old,...patch}:null)}
 async function fromSource(src,label){
  if(!/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(src)||!label?.trim()||label.trim().length>40)throw Error('请给表情写一个简短的名字。');
  const file=await (await fetch(src)).blob();
  return add(file,label.trim(),true,false,true);
 }
 function library(){return [...assets.values()].filter(a=>a.favorite)}
 async function knownSource(src){
  if(!/^data:image\//.test(src))return;
  const file=await (await fetch(src)).blob();
  const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
  return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
 }
 function catalog(query='',priority=[]){
  const score=a=>a.label.split(/[、，,\s]+/u).filter(tag=>tag&&query.includes(tag)).length;
  return library().filter(a=>a.allowed).sort((a,b)=>Number(priority.includes(b.id))-Number(priority.includes(a.id))||score(b)-score(a)).slice(0,8).map(a=>({id:a.id,label:a.label}));
 }
 async function remove(id){await update(id,a=>a&&(a.used||a.linked||a.holds?.length)?{...a,favorite:false,allowed:false,groups:[],background:false}:null)}
 async function holdOptions(items,rid){
  await Promise.all(items.filter(i=>!assets.get(i.id)?.used).map(i=>update(i.id,a=>
    a?{...a,holds:[...new Set([...(a.holds||[]),rid])]}:null)));
 }
 async function settle(rid,selected){
  const pending=[...assets.values()].filter(a=>a.holds?.includes(rid));
  await Promise.all(pending.map(item=>update(item.id,a=>{
    if(!a)return null;
    const holds=(a.holds||[]).filter(i=>i!==rid),used=a.used||a.id===selected;
    return a.favorite||a.linked||holds.length||used?{...a,holds,used}:null;
  })));
 }
 return {load,add,fromSource,knownSource,change,remove,holdOptions,settle,library,catalog,get:id=>assets.get(id),url:id=>urls.get(id)};
})();
