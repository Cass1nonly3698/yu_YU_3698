'use strict';
const ChantProfile=(()=>{
 const fields=['selfAvatar','qiAvatar','qiCover','cover','wallpaper'];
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
 // Only fill missing fields. Recheck inside the transaction, including after a concurrent custom edit.
 async function loadContact(){
   const connection=parent.ChantConnection;
   if(!connection?.owner?.()||!connection.request||(profile.qiHandle&&profile.qiCover))return;
   const res=await connection.request('/chant-family/contact');
   if(!res.ok)throw Error();
   const seed=await res.json();
   if(!seed)return;
   if(typeof seed.handle!=='string'||!seed.handle||seed.handle.length>64||/[\s\u0000-\u001f\u007f]/u.test(seed.handle)
      ||typeof seed.png!=='string'||!seed.png.startsWith('iVBORw0KGgo')||seed.png.length>12*1024*1024)throw Error();
   const patch={};
   if(!profile.qiHandle)patch.qiHandle=seed.handle;
   if(!profile.qiCover){
     const bytes=Uint8Array.from(atob(seed.png),c=>c.charCodeAt(0));
     patch.qiCover=new Blob([bytes],{type:'image/png'});
   }
   await save(patch,true);
 }
 function save(change,defaults=false){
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
           r.onsuccess=()=>{
             if(defaults)for(const k of Object.keys(patch))if(r.result?.[k]!=null){
               delete patch[k];
               if(prepared.get(k))URL.revokeObjectURL(prepared.get(k).url);
               prepared.delete(k);
             }
             merged={...r.result,...patch};
             if(Object.keys(patch).length)store.put(merged,'home');
           };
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
 return {load,loadContact,save,get coverURL(){return urls.get('qiCover')},get current(){return profile}};
})();
