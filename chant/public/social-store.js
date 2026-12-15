'use strict';
// One family-owned record on this device, included in the existing encrypted vault.
const ChantSocial = (() => {
 const key = 'rp_hub_chant_social_v1';
 let current, connection, opening;
 function db() {
  return connection ||= new Promise((resolve,reject) => {
   const r = indexedDB.open('RPHubDB',1);
   r.onupgradeneeded = () => r.result.createObjectStore('store');
   r.onsuccess = () => resolve(r.result);
   r.onerror = () => {connection=null;reject(r.error)};
  });
 }
 async function transaction(edit) {
  if(localStorage.getItem('rp_hub_full_backup_pending_v1'))throw Error('正在恢复备份，等恢复完成后再试。');
  const store=(await db()).transaction('store',edit?'readwrite':'readonly');
  return new Promise((resolve,reject)=>{
   let value,error;
   const table=store.objectStore('store'), r=table.get(key);
   r.onsuccess=()=>{try {
    value=r.result;
    if(edit){value=edit(value);table.put(value,key)}
   }catch(e){error=e;store.abort()}};
   store.oncomplete=()=>{current=value;resolve(value)};
   store.onabort=()=>reject(error||Error('这次没有存好，请检查本机空间再试。'));
  });
 }
 const write=edit=>navigator.locks.request('rp-hub-local-data-v1',{mode:'shared'},()=>transaction(edit));
 async function initialize(){
  if(await transaction())return;
  const response=await (parent.ChantConnection?.request||fetch.bind(window))('/chant-family/bootstrap',{headers:{'X-Chant-Local':'1'},cache:'no-store',redirect:'error'});
  if(!response.ok)throw Error('家庭资料暂时打不开，请稍后再试。');
  const seed=await response.json();
  if(seed.profiles?.length!==10||new Set(seed.profiles.map(p=>p.id)).size!==10)throw Error('家庭资料没有读完整，请重新打开。');
  await write(old=>old||{v:1,profiles:seed.profiles,groups:seed.groups,posts:[],images:{}});
 }
 function load(){return opening||=initialize().catch(e=>{opening=null;throw e})}
 function person(id){return current?.profiles.find(p=>p.id===id)}
 function friends(s,a,b){
  if(a===b||a==='self'||b==='self')return true;
  if([a,b].some(id=>['muchuan','xingzhou'].includes(id)))
    return [a,b].every(id=>['muchuan','xingzhou'].includes(id)&&s.profiles.some(p=>p.id===id));
  if(a==='qi'||b==='qi')return !!s.profiles.find(p=>p.id===(a==='qi'?b:a))?.qiFriend;
  return false; // Unspecified NPC-to-NPC relationships are private.
 }
 function visible(s,p,id){
  return (id==='self'||id==='qi'||s.profiles.some(a=>a.id===id)) &&
   (id===p.author || (p.viewers.includes(id)&&friends(s,p.author,id)));
 }
 function feed(id='self'){
  if(!current)return [];
  return current.posts.filter(p=>visible(current,p,id)).map(p=>{
   const comments=[];
   for(const c of p.comments)if(visible(current,p,c.author)&&friends(current,c.author,id)&&(!c.reply||comments.some(x=>x.id===c.reply)))comments.push(c);
   const {viewers,...content}=p;
   if(p.author===id)content.viewers=[...viewers];
   return {...content,likes:p.likes.filter(a=>visible(current,p,a)&&friends(current,a,id)),comments};
  }).sort((a,b)=>b.at-a.at);
 }
 async function savePost(id,text,photos,viewers,place=''){
  place=place.trim();
  if([...place].length>80)throw Error('地点名称最多可以写 80 个字。');
  if(!text.trim()&&!photos.length)throw Error('写几句话，或选一张照片吧。');
  return write(s=>{
   if(s.posts.some(p=>p.id===id))return s;
   const known=new Set(['qi',...s.profiles.map(p=>p.id)]);
   if(viewers.some(v=>!known.has(v)))throw Error('请重新选择谁可以看。');
   for(const photo of photos)s.images[photo.id]=photo.src;
   s.posts.push({id,author:'self',text:text.trim(),at:Date.now(),photos:photos.map(p=>p.id),
    ...(place?{place}:{}),viewers:[...new Set(viewers)],likes:[],comments:[]});return s;
  });
 }
 function onPost(id,edit){return write(s=>{
  const p=s.posts.find(p=>p.id===id);
  if(!p||!visible(s,p,'self'))throw Error('这条朋友圈已经看不到了。');
  edit(s,p);return s;
 })}
 function like(id,wanted){return onPost(id,(_,p)=>{
  p.likes=p.likes.filter(a=>a!=='self');if(wanted)p.likes.push('self');
 })}
 function comment(post,id,text,sticker,reply){return onPost(post,(s,p)=>{
  if(p.comments.some(c=>c.id===id))return;
  if(!text.trim()&&!sticker)throw Error('写点什么，或选一个表情吧。');
  if(reply&&!p.comments.some(c=>c.id===reply))throw Error('这条评论已经找不到了。');
  if(sticker)s.images[sticker.id]=sticker.src;
  p.comments.push({id,author:'self',at:Date.now(),text:text.trim(),sticker:sticker?.id||'',reply});
 })}
 function remove(id){return onPost(id,(s,p)=>{
  if(p.author!=='self')throw Error('只能删除自己发的朋友圈。');
  s.posts=s.posts.filter(x=>x.id!==id);
  const used=new Set(s.posts.flatMap(x=>[...x.photos,...x.comments.map(c=>c.sticker)]));
  for(const img of Object.keys(s.images))if(!used.has(img))delete s.images[img];
 })}
 function remark(id,text){return write(s=>{const p=s.profiles.find(p=>p.id===id);if(!p)throw Error('找不到这位朋友。');p.remark=text.trim();return s})}
 async function receive(results){
  if(!results?.length)return;
  await write(s=>{
   for(const result of results){
    const retain=id=>{if(id&&result.images?.[id])s.images[id]=result.images[id]};
    for(const p of result.posts){
     if(p.author==='self'||(!s.profiles.find(a=>a.id===p.author)?.publish&&p.author!=='qi')||
        !visible(s,p,'self')||s.posts.some(old=>old.id===p.id))continue;
     for(const id of p.photos)retain(id);
     s.posts.push(p);
    }
    for(const {post,comment:c} of result.comments){
     const p=s.posts.find(p=>p.id===post);
     if(!p||!visible(s,p,'self')||!visible(s,p,c.author)||c.author==='self'||
        (c.author!=='qi'&&!s.profiles.find(a=>a.id===c.author)?.comment)||
        p.comments.some(old=>old.id===c.id||(!c.reply&&!old.reply&&old.author===c.author&&p.author==='self'))||(c.reply&&!p.comments.some(old=>old.id===c.reply)))continue;
     retain(c.sticker);p.comments.push(c);
    }
   }
   return s;
  });
 }
 return {load,feed,person,receive,savePost,like,comment,remove,remark,get ready(){return !!current},
  get people(){return current?.profiles||[]},get groups(){return current?.groups||{}},image:id=>current?.images[id]};
})();
