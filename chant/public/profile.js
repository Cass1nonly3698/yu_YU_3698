'use strict';
const ChantProfile=(()=>{
 const fields=['selfAvatar','qiAvatar','cover','wallpaper'];
 const urls=new Map();
 let connection,profile={nickname:parent.ChantGroups?.labels?.self||'我',signature:''};
 function db(){
   if(!connection)connection=new Promise((resolve,reject)=>{
     const r=indexedDB.open('chant-local-profile',1);
     r.onupgradeneeded=()=>r.result.createObjectStore('profile');
     r.onsuccess=()=>resolve(r.result);r.onerror=()=>{connection=null;reject(r.error)};
   });
   return connection;
 }
 function apply(data){
   profile={nickname:parent.ChantGroups?.labels?.self||'我',signature:'',...data};
   for(const field of fields){
     const blob=profile[field],previous=urls.get(field);
     if(blob instanceof Blob){
       const url=URL.createObjectURL(blob);urls.set(field,url);
       document.documentElement.style.setProperty('--'+field,'url("'+url+'")');
     }else{
       document.documentElement.style.removeProperty('--'+field);urls.delete(field);
     }
     if(previous)URL.revokeObjectURL(previous);
   }
 }
 async function load(){
   const store=(await db()).transaction('profile').objectStore('profile');
   const data=await new Promise((resolve,reject)=>{const r=store.get('home');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
   apply(data);
 }
 async function validate(file){
   if(!file)return;
   if(!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type)||file.size>8*1024*1024)throw Error('请选择 8 MB 以内的 PNG、JPEG、WebP 或 GIF 图片。');
   const url=URL.createObjectURL(file);
   try{const img=new Image();img.src=url;await img.decode()}catch{throw Error('这张图片打不开，换一张试试。')}finally{URL.revokeObjectURL(url)}
 }
 function save(change){
  return navigator.locks.request('rp-hub-local-data-v1',{mode:'shared'},()=>{
   if(localStorage.getItem('rp_hub_full_backup_pending_v1'))throw Error('正在恢复备份，等恢复完成后再试。');
   return saveLocked(change);
  });
 }
 async function saveLocked(change){
   await Promise.all(fields.map(k=>validate(change[k])));
   const tx=(await db()).transaction('profile','readwrite'),store=tx.objectStore('profile');
   let data;const r=store.get('home');
   r.onsuccess=()=>{data={...r.result,...change};store.put(data,'home')};
   await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(Error('资料没能保存在本机，请检查可用空间后再试。'))});
   apply(data);
 }
 return {load,save,get current(){return profile}};
})();
