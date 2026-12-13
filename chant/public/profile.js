'use strict';
const ChantProfile=(()=>{
 const fields=['selfAvatar','qiAvatar','cover','wallpaper'];
 const urls=new Map();
 const initial=()=>({nickname:parent.ChantGroups?.labels?.self||'我',signature:''});
 let connection,profile=initial(),pending=Promise.resolve();
 function db(){
   if(!connection)connection=new Promise((resolve,reject)=>{
     const r=indexedDB.open('chant-local-profile',1);
     r.onupgradeneeded=()=>r.result.createObjectStore('profile');
     r.onsuccess=()=>resolve(r.result);r.onerror=()=>{connection=null;reject(r.error)};
   });
   return connection;
 }
 function serialize(fn){
   const work=pending.then(fn);pending=work.catch(()=>{});return work;
 }
 // Detach the bytes while the iOS picker file is available. Never persist its temporary handle.
 async function prepare(file){
   if(file===null)return null;
   if(!(file instanceof Blob)||!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type)||!file.size||file.size>8*1024*1024)
     throw Error('请选择 8 MB 以内的 PNG、JPEG、WebP 或 GIF 图片。');
   let url;
   try{
     const blob=new Blob([await file.arrayBuffer()],{type:file.type});
     url=URL.createObjectURL(blob);
     const image=new Image();image.src=url;await image.decode();
     if(!image.naturalWidth)throw Error();
     return {blob,url};
   }catch{
     if(url)URL.revokeObjectURL(url);
     throw Error('这张图片打不开，换一张试试。');
   }
 }
 function apply(field,image){
   const old=urls.get(field),style=document.documentElement.style;
   if(image){
     style.setProperty('--'+field,'url("'+image.url+'")');
     urls.set(field,image.url);
   }else{
     style.removeProperty('--'+field);urls.delete(field);
   }
   if(old)requestAnimationFrame(()=>requestAnimationFrame(()=>URL.revokeObjectURL(old)));
 }
 async function read(){
   const store=(await db()).transaction('profile').objectStore('profile');
   return new Promise((resolve,reject)=>{const r=store.get('home');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
 }
 function load(){
   return serialize(async()=>{
     const data=await read();profile={...initial(),...data};
     const failed=[];
     for(const k of fields){
       try{apply(k,profile[k]?await prepare(profile[k]):null)}
       catch{failed.push(k)}
     }
     return failed;
   });
 }
 function save(change){
   return serialize(async()=>{
     const prepared=new Map(),patch={...change};
     try{
       for(const k of fields){
         if(!Object.hasOwn(patch,k)||patch[k]===undefined){delete patch[k];continue}
         const image=await prepare(patch[k]);
         prepared.set(k,image);patch[k]=image?.blob??null;
       }
       const data=await navigator.locks.request('rp-hub-local-data-v1',{mode:'shared'},async()=>{
         if(localStorage.getItem('rp_hub_full_backup_pending_v1'))throw Error('正在恢复备份，等恢复完成后再试。');
         const dbConn=await db();
         return new Promise((resolve,reject)=>{
           const tx=dbConn.transaction('profile','readwrite'),store=tx.objectStore('profile');
           let merged;
           tx.oncomplete=()=>resolve(merged);
           tx.onabort=()=>reject(Error('资料没能保存，原来的图片还在。请检查手机空间后再试。'));
           const r=store.get('home');
           r.onsuccess=()=>{merged={...r.result,...patch};store.put(merged,'home')};
         });
       });
       profile={...initial(),...data};
       for(const [k,item] of prepared)apply(k,item);
       prepared.clear();
     }finally{
       for(const item of prepared.values())if(item)URL.revokeObjectURL(item.url);
     }
   });
 }
 return {load,save,get current(){return profile}};
})();
