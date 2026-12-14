'use strict';
const ChantMedia=(()=>{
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
  if(!urls.has(a.id))urls.set(a.id,URL.createObjectURL(a.blob));
  assets.set(a.id,a);
 }
 async function load(){
  const r=(await db()).transaction('assets').objectStore('assets').getAll();
  const rows=await new Promise((ok,fail)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error)});
  const valid=new Set(rows.map(a=>a.id));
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
 async function add(file,label,favorite,allowed){
  if(!file||!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type)||file.size>8*1024*1024)throw Error('请选择 8 MB 以内的图片或 GIF。');
  const url=URL.createObjectURL(file);
  try{const img=new Image();img.src=url;await img.decode();if(!img.naturalWidth)throw Error()}catch{throw Error('这张图打不开，换一张试试。')}finally{URL.revokeObjectURL(url)}
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()));
  const id=Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
  return update(id,old=>({...old,id,blob:old?.blob||file,label:favorite?label:(old?.label||label),favorite:!!(favorite||old?.favorite),allowed:favorite?allowed:!!old?.allowed}));
 }
 function change(id,patch){return update(id,old=>old?{...old,...patch}:null)}
 function library(){return [...assets.values()].filter(a=>a.favorite)}
 function catalog(query=''){
  const score=a=>a.label.split(/[、，,\s]+/u).filter(tag=>tag&&query.includes(tag)).length;
  return library().filter(a=>a.allowed).sort((a,b)=>score(b)-score(a)).slice(0,16).map(a=>({id:a.id,label:a.label}));
 }
 async function remove(id){await update(id,a=>a&&(a.used||a.holds?.length)?{...a,favorite:false,allowed:false}:null)}
 async function holdOptions(items,rid){
  await Promise.all(items.filter(i=>!assets.get(i.id)?.used).map(i=>update(i.id,a=>
    a?{...a,holds:[...new Set([...(a.holds||[]),rid])]}:null)));
 }
 async function settle(rid,selected){
  const pending=[...assets.values()].filter(a=>a.holds?.includes(rid));
  await Promise.all(pending.map(item=>update(item.id,a=>{
    if(!a)return null;
    const holds=(a.holds||[]).filter(i=>i!==rid),used=a.used||a.id===selected;
    return a.favorite||holds.length||used?{...a,holds,used}:null;
  })));
 }
 return {load,add,change,remove,holdOptions,settle,library,catalog,get:id=>assets.get(id),url:id=>urls.get(id)};
})();

function stickerGrid(manage){
 return ChantMedia.library().map(a=>'<div class="sticker-item"><button data-'+(manage?'manage':'sticker')+'="'+a.id+'"><img alt="" src="'+ChantMedia.url(a.id)+'"><span>'+esc(a.label)+'</span></button></div>').join('');
}
function libraryScreen(){
 return '<div class="panel media-panel"><button class="primary" data-form="upload">添加表情</button><div class="sticker-grid">'+stickerGrid(true)+'</div>'+
 (ChantMedia.library().length?'':'<p class="caption">把喜欢的图片或 GIF 收在这里，聊天时随手就能发。</p>')+'</div>';
}
function mediaForm(kind,id){
 const dialog=el('mediaDialog'),node=el('mediaBody');
 const item=id?ChantMedia.get(id):null;
 if(id&&!item){say('本机找不到这张图。');return;}
 dialog.dataset.kind=kind;dialog.dataset.id=id||'';
 const field='<label class="field">表情标签<input id="mediaLabel" maxlength="40" placeholder="例如 开心、抱抱" value="'+esc(item?.label||'')+'"></label>';
 const grant='<label class="field">允许祁煜选用<input id="mediaAllow" type="checkbox" class="slide" '+(item?.allowed?'checked':'')+'></label><p class="caption">回复时只提供表情标签和编号，原图留在本机。</p>';
 const img=item?'<img class="media-preview" alt="'+esc(item.label)+'" src="'+ChantMedia.url(id)+'">':'';
 const confirm=(label)=>'<button class="primary" id="mediaConfirm">'+label+'</button>';
 if(kind==='view')node.innerHTML=img+'<button id="favoriteImage">'+(item.favorite?'管理这个表情':'收藏为表情')+'</button>';
 if(kind==='manage')node.innerHTML=img+field+grant+confirm('保存表情')+(item.favorite?'<button id="removeSticker">移出我的表情</button>':'');
 if(kind==='upload')node.innerHTML=imageField('mediaFile','选择图片或 GIF')+field+grant+confirm('添加表情');
 if(kind==='image')node.innerHTML=imageField('mediaFile','选择图片')+'<img id="imagePreview" class="media-preview" hidden alt="待发送的图片"><label class="field">让祁煜看看这张照片<input id="seePhoto" type="checkbox" role="switch" class="slide"></label><p class="caption">开启后，仅这次回复会把压缩图片交给 Chant 的模型，按通道规则计费。原图留在本机。</p><label id="photoCaption" class="field" hidden>想说的话<input id="photoWords" maxlength="500" placeholder="选填"></label>'+confirm('发送图片');
 if(kind==='gift')node.innerHTML='<label class="field">虚拟金额<input id="giftAmount" inputmode="decimal" placeholder="0.00"></label><label class="field">祝福语<input id="giftNote" maxlength="48" value="一点小心意"></label><p class="caption">只在聊天里传递心意，不涉及真实付款。</p>'+confirm('发红包');
 el('mediaTitle').textContent=({view:'查看大图',manage:'我的表情',upload:'添加表情',image:'发图片',gift:'虚拟红包'})[kind];
 el('mediaError').textContent='';
 if(!dialog.open)dialog.showModal();
}
async function mediaClick(b){
 if(b.dataset.form){mediaForm(b.dataset.form);return true}
 if(b.dataset.viewAsset||b.dataset.manage){mediaForm(b.dataset.manage?'manage':'view',b.dataset.manage||b.dataset.viewAsset);return true}
 if(b.dataset.sticker){
  const asset=ChantMedia.get(b.dataset.sticker);
  if(asset?.favorite){await ChantMedia.change(asset.id,{used:true});el('tray').hidden=true;await send({kind:'sticker',text:'表情',card:{id:asset.id,label:asset.label}})}
  return true;
 }
 if(b.dataset.claim){showGift(b.dataset.claim);return true}
 if(b.id==='openGift'){await openGift();return true}
 if(!b.closest('#mediaDialog'))return false;
 const dialog=el('mediaDialog'),kind=dialog.dataset.kind,id=dialog.dataset.id;
 if(b.id==='mediaClose'){dialog.close();return true}
 if(b.id==='favoriteImage'){mediaForm('manage',id);return true}
 if(b.id==='removeSticker'){
  if(confirm('从我的表情里移除？聊天里发过的图会保留。')){await ChantMedia.remove(id);dialog.close();if(view==='stickers')render();say('已移出我的表情')}
  return true;
 }
 if(b.id!=='mediaConfirm')return true;
 b.disabled=true;
 try{
  if(kind==='upload'||kind==='manage'){
   const label=el('mediaLabel').value.trim(),allowed=el('mediaAllow').checked;
   if(!label)throw Error('给表情写个标签吧。');
   if(kind==='upload')await ChantMedia.add(el('mediaFile').files[0],label,true,allowed);
   else await ChantMedia.change(id,{label,allowed,favorite:true});
   dialog.close();if(view==='stickers')render();say('已收进我的表情');
  }else if(kind==='gift'){
   const amount=el('giftAmount').value.trim(),note=el('giftNote').value.trim();
   if(!/^\d{1,14}(?:\.\d{1,2})?$/.test(amount)||!note)throw Error('写一句祝福，金额可以保留两位小数。');
   const [yuan,fen='']=amount.split('.');
   const cents=Number(BigInt(yuan)*100n+BigInt(fen.padEnd(2,'0')));
   if(!Number.isSafeInteger(cents)||cents<1)throw Error('请检查红包金额。');
   await send({kind:'gift',text:'红包',card:{cents,note}});dialog.close();
  }else if(kind==='image'){
   const file=el('mediaFile').files[0];
   const allowed=el('seePhoto').checked;
   const text=(allowed&&el('photoWords').value.trim())||'图片';
   const a=await ChantMedia.add(file,'图片',false,false);
   let photo;
   if(allowed){
    const dataUrl=await parent.RPHubUtils.prepareChatImage(a.blob,true);
    if(!dataUrl.startsWith('data:image/jpeg;base64,')||dataUrl.length>2*1024*1024)throw Error('这张照片压缩后仍超出大小限制，请裁小后再试。');
    photo={consent:'this-reply',parts:parent.RPHubUtils.chatImageContent(text,[{dataUrl}])};
   }
   await ChantMedia.change(a.id,{used:true});await send({kind:'image',text,card:{id:a.id,label:'图片'},photo});dialog.close();
  }
 }catch(error){el('mediaError').textContent=error.message}finally{b.disabled=false}
 return true;
}

const claiming=new Set(),received=new Set();
function giftMessage(id){
 return threadData?.messages.find(m=>m.kind==='gift'&&m.payload.rid===id&&!m.localOnly&&m.author==='character');
}
function showGift(id){
 const m=giftMessage(id);
 if(!m)return say('这份红包已不在本机，请同步消息后再看。');
 const dialog=el('mediaDialog'),v=m.payload;
 dialog.dataset.kind='receive';dialog.dataset.id=id;
 el('mediaTitle').textContent='虚拟红包';
 el('mediaError').textContent='';
 const done=v.claimed||received.has(id),busy=claiming.has(id);
 el('mediaBody').innerHTML='<section class="gift-paper"><span>'+esc(name)+'的红包</span><strong>'+esc(v.note)+'</strong>'+
  (done?'<p class="gift-total">'+esc((v.cents/100).toFixed(2))+' 元<small>已领取</small></p>':
   '<button id="openGift" aria-label="开红包" '+(busy?'disabled class="turning"':'')+'>开</button>')+'</section>';
 if(!dialog.open)dialog.showModal();
}
async function openGift(){
 const dialog=el('mediaDialog'),id=dialog.dataset.id,m=giftMessage(id);
 if(!m||m.payload.claimed||claiming.has(id)||received.has(id)||dialog.dataset.kind!=='receive')return;
 claiming.add(id);
 const active=()=>dialog.open&&dialog.dataset.kind==='receive'&&dialog.dataset.id===id;
 try{
  showGift(id);
  const [result]=await Promise.all([request('claim',{id}),new Promise(ok=>setTimeout(ok,matchMedia('(prefers-reduced-motion: reduce)').matches?0:380))]);
  received.add(id);
  if(active())showGift(id);
  if(view==='chat'&&target==='qi')await refreshThread(page.scrollTop);
  if(active())say(result.already?'这个红包已经领过啦':'红包已领取');
 }catch{
  const hint=received.has(id)?'红包已领取，请同步消息查看。':'还没确认领取结果，请先同步消息再查看。';
  if(active()){el('mediaError').textContent=hint;el('openGift')?.remove()}else say(hint);
 }finally{claiming.delete(id)}
}
