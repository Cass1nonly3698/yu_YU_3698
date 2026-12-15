'use strict';
const ChantMedia=window.ShoreAssets;
async function setGrants(asset,patch){
 const active=patch.allowed&&patch.background;
 if(active||asset.background){
   if(!connection)throw Error('请先确认家庭配对。');
   await connection.api('/chant-api/sticker-option',{id:asset.id,label:patch.label,allow:!!active});
 }
 try{
   const changed=await ChantMedia.change(asset.id,{...patch,...(active?{linked:true}:{}),background:!!active,groups:patch.allowed?patch.groups:[]});
   if(!changed)throw Error('这张表情已移除。');
 }catch(e){
   if(active)await connection.api('/chant-api/sticker-option',{id:asset.id,allow:false});
   throw e;
 }
}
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
 const grant='<label class="field">允许祁煜选用<input id="mediaAllow" type="checkbox" class="slide" '+(item?.allowed?'checked':'')+'></label><p class="caption">主线和私聊可选用。只提供标签和编号，原图留在本机。</p>'+
 '<label class="field">主动微信也可以用<input id="mediaAuto" type="checkbox" class="slide" '+(item?.background?'checked':'')+'></label><p class="caption">开启后，家庭后台保留这张表情的标签和编号，直到关闭。</p>'+
 '<details><summary>允许发到哪些群</summary>'+Object.entries(parent.ChantGroups.names).map(([k,n])=>'<label class="field">'+esc(n)+'<input class="slide" role="switch" type="checkbox" data-allow-group="'+k+'" '+(item?.groups?.includes(k)?'checked':'')+'></label>').join('')+'</details>';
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
  if(confirm('从我的表情里移除？聊天里发过的图会保留。')){try{const a=ChantMedia.get(id);if(a?.background)await setGrants(a,{label:a.label,allowed:false});await ChantMedia.remove(id)}catch{say('没能关闭后台使用权限，请联网后再试。');return}dialog.close();if(view==='stickers')render();say('已移出我的表情')}
  return true;
 }
 if(b.id!=='mediaConfirm')return true;
 b.disabled=true;
 try{
  if(kind==='upload'||kind==='manage'){
   const label=el('mediaLabel').value.trim(),allowed=el('mediaAllow').checked;
   if(!label)throw Error('给表情写个标签吧。');
   const groups=[...nodeGroups()].map(b=>b.dataset.allowGroup);
   function nodeGroups(){return dialog.querySelectorAll('[data-allow-group]:checked')}
   const background=el('mediaAuto').checked;
   if(!allowed&&(groups.length||background)&&!id)throw Error('请先开启「允许祁煜选用」。');
   const asset=id?ChantMedia.get(id):await ChantMedia.add(el('mediaFile').files[0],label,true,false,true);
   await setGrants(asset,{label,allowed,favorite:true,groups,background});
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
