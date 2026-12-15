'use strict';
const el=id=>document.getElementById(id);
const page=el('page'),tabs=el('tabs'),draft=el('draft');
const groups=Object.entries(parent.ChantGroups.names);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const faces=Object.freeze({'呲牙':'😁','玫瑰':'🌹','爱心':'❤️','微笑':'🙂','捂脸':'🤦','拥抱':'🫂','流泪':'😢','偷笑':'🤭','赞':'👍'});
function renderFaces(text){
 return esc(text).replace(/\[([^\[\]\n]{1,6})\]/gu,(raw,label)=>Object.hasOwn(faces,label)?
  '<span role="img" aria-label="'+raw+'">'+faces[label]+'</span>':raw);
}
const connection=parent.ChantConnection;
const apiFetch=connection?.request||fetch.bind(window);

const key=k=>'chant:a:'+k;
function stored(k,fallback){try{return JSON.parse(localStorage.getItem(key(k)))??fallback}catch{return fallback}}
function cache(k,v){try{localStorage.setItem(key(k),JSON.stringify(v))}catch{/* Current session remains readable when local space is full. */}}
let list=stored('inbox',[]),name=stored('remark','祁煜'),prefs=null,pushId='',filter='',target='';
let latest=stored('latest',null),sharingState=null,memoryItems=[],anchor=null;
let view='messages',stack=[],epoch=0,loading=0,threadData=null,playing=0,toastTimer;
const posting=new Set();
const avatar=(who,flag=false)=>'<span aria-hidden="true" class="avatar '+who+'">'+(flag?'<i class="badge"></i>':'')+'</span>';
const arrow='<span class="chev">'+icon('right')+'</span>';
const row=(action,label,k,extra='')=>'<button class="setting" data-go="'+action+'">'+icon(k)+'<span>'+esc(label)+'</span>'+extra+arrow+'</button>';
const section=(label,aside='')=>'<h2 class="section-name">'+esc(label)+'<span>'+esc(aside)+'</span></h2>';
const note=text=>'<p class="foot">'+esc(text)+'</p>';
const titleMap={publish:'发朋友圈',friends:'我的朋友',friend:'个人资料',stickers:'我的表情',messages:'Chant',moments:'朋友圈',me:'我',chat:'',contact:'个人资料',self:'个人资料',alerts:'消息设置',memory:'聊天同步与隐私',memoryDetails:'同步详情',archive:'补存微信',model:'模型与费用',backup:'数据与备份',group:'群聊档案',groupInfo:'群聊资料',groupArchive:'补存群消息'};
const primary=['messages','moments','me'];
const date=ChantTime.label;
let observedZone='',displayDay='';
async function syncClock(){
 const zone=ChantTime.zone(),day=zone+'|'+new Date().toLocaleDateString('en-CA',{timeZone:zone});
 if(displayDay&&displayDay!==day){
  if(view==='chat'&&threadData){const data=threadData,top=page.scrollTop;threadData=null;paintThread(data,top);}
  else if(view==='messages'&&el('rows'))el('rows').innerHTML=listBody();
  else if(view==='moments')page.innerHTML=screen();
 }
 displayDay=day;
 if(zone!==observedZone){await request('timezone',{zone});observedZone=zone;}
}
function say(text,kind='status'){clearTimeout(toastTimer);el('notice').setAttribute('role',kind);el('notice').textContent=text;el('notice').hidden=false;toastTimer=setTimeout(()=>{el('notice').hidden=true},4500)}
const errors={MESSAGE_MISSING:'这条消息已不在原会话里，请先同步消息。',STALE_DELETE:'聊天有变化，请同步后重新选择。',UNPRICED:'付费通道尚未开启，草稿已保留。',PAIR_REQUIRED:'这台手机需要重新配对，请返回岸后再打开 Chant。',BODY_LIMIT:'这条消息太大，请裁小照片后再试。',VISION_UNAVAILABLE:'当前 Chant 通道还不能看图。可更换支持看图的模型，或关闭看图后发送。',BAD_PHOTO:'这张照片暂时无法处理，请裁小或换一张再试。',VISION_BUDGET:'这张照片超出当前通道的输入预算，请检查模型与费用设置。',BAD_ASSET:'这张图片或表情暂时不能发送，重新选一次吧。',BAD_GIFT:'请检查红包金额和祝福语。',GIFT_MISSING:'找不到这个红包，先同步消息看看。',PLACE_FIELDS:'地点名称最多可以写 80 个字。',ID_CONFLICT:'这条消息已经发过，请同步看看。',MEMORY_GRANT_REQUIRED:'请先开启「从 Chant 同步到岸」，再体验这段记忆。',PAUSED:'主动消息已暂停。可以到消息设置里开启。',PAUSED_OR_QUIET:'现在是休息时间，稍后再收信吧。',IN_PROGRESS:'这条消息还在路上，稍后同步看看。',THREAD_BUSY:'上一条消息还在路上，稍后同步看看。',OUTCOME_UNKNOWN:'还没确认对方是否收到。先同步消息看看。',LIMIT_OR_DEVICE:'暂时不能继续发送，请先同步消息并核对可用额度。',MODEL_TIMEOUT:'回复等得有些久了。草稿已保留，请先同步看看。',MODEL_RATE:'对方暂时忙，请稍后同步消息。',MODEL_NETWORK:'连接中断了，先同步看看这条消息是否送达。',TRIAL_LIMIT:'本次体验的次数已用完。',THREAD_LIMIT:'这段来信已满，请在新的来信里继续。',SAVE_UNCONFIRMED:'还没确认保存成功，先同步消息看看。',CLIP_NOT_AUTHORIZED:'请先在「共同记忆」里开启从 Chant 同步到岸。',BAD_POLICY:'请检查免打扰的起止时间。',LETTER_MISSING:'找不到这段聊天了，回到消息页同步看看。',BAD_ID:'这条消息打不开，回到消息页同步看看。',REPLY_FIELDS:'消息可以写 1 至 500 个字。',ACCESS_EXPIRED:'连接已过期，请重新打开 Chant。',ORIGIN:'请从岸里打开 Chant。',SYNTHETIC_EXCERPT_ONLY:'这次预览只能同步展示的纸船摘记。'};
async function request(path,body){
 let r;try{r=await apiFetch('/chant-api/'+path,{cache:'no-store',method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)})}catch{throw Error(body?'暂时无法确认消息是否送达。草稿还在，联网后请同步看看。':'网络暂时断开，联网后可以同步消息。')}
 let v;try{v=await r.json()}catch{throw Error('暂时没有收到回音，稍后再同步看看。')}
 if(!r.ok)throw Object.assign(Error(errors[v.error]||'这次操作还没确认，请同步后再看看。'),{code:v.error});return v;
}
function button(id,k,label){const b=el(id);b.innerHTML=icon(k);b.setAttribute('aria-label',label);b.title=label}
function go(next,arg='',replace=false){
 if(!replace)stack.push({view,target,top:page.scrollTop,filter,first:threadData?.messages[firstShown]?.id});
 view=next;target=arg;render();
}
function back(){
 if(!stack.length){parent.postMessage('chant-close',location.origin);return}
 const prev=stack.pop();view=prev.view;target=prev.target;filter=prev.filter;restoreFirst=prev.view==='chat'?prev.first:null;render(prev.top);
}
function root(next){stack=[];view=next;target='';render();if(next==='moments')Moments.foreground()}
function paintTabs(){
 tabs.innerHTML=primary.map((k,i)=>'<button data-tab="'+k+'" '+(view===k?'aria-current="page"':'')+'>'+icon(k)+'<span>'+['消息','朋友圈','我'][i]+'</span></button>').join('');
}
function unread(l){return localStorage.getItem(key('read:'+l.id))!==String(l.latest??l.at)}
function readConversation(){let changed=false;for(const l of list)if(unread(l)){localStorage.setItem(key('read:'+l.id),String(l.latest??l.at));changed=true;}if(changed)parent.postMessage('chant-read',location.origin)}
const savedPins=stored('pins',null);
const pinIds=new Set(Array.isArray(savedPins)?savedPins:[]);pinIds.add('qi');
const pinLabel=id=>pinIds.has(id)?'取消置顶':'置顶聊天';
const pinToggle=id=>'<button class="setting" data-pin="'+id+'">'+icon('pin')+pinLabel(id)+'</button>';
function togglePin(id){
 if(!groups.some(g=>g[0]===id))return;
 const next=new Set(pinIds);
 if(next.has(id))next.delete(id);else next.add(id);
 try{localStorage.setItem(key('pins'),JSON.stringify([...next]))}catch{say('未能保存置顶设置，请检查可用空间后再试。');return;}
 pinIds.clear();next.forEach(k=>pinIds.add(k));
 const top=page.scrollTop;render(top);say(next.has(id)?'聊天已置顶':'已取消置顶');
}
function listBody(){
 const q=filter.trim().toLowerCase();
 const items=[];
 if((name+' '+(latest?.text||'')).toLowerCase().includes(q)){
   const summary=latest?.text?.trim().split(/\n+/).at(-1)||'给他发个微信吧';
   items.push({id:'qi',at:Infinity,html:'<button class="listrow" data-letter="qi">'+avatar('qi',list.some(unread))+'<span class="column"><span class="rowtop"><span class="name">'+esc(name)+'</span><span class="stamp">'+esc(date(latest?.at)||latest?.when||(latest?.archived?'时间未注明':''))+'</span></span><span class="snippet">'+esc(summary)+'</span></span></button>'});
 }
 for(const [id,n] of groups)if(n.includes(q))items.push(GroupChat.listItem(id));
 function block(pinned){
  const rows=items.filter(v=>pinIds.has(v.id)===pinned).sort((a,b)=>b.at-a.at);
  if(!rows.length)return '';
  return rows.map(v=>v.html.replace('class="listrow"','class="listrow'+(pinned?' pinned':'')+'" data-convo="'+v.id+'"')).join('');
 }
 return block(true)+block(false)||'<p class="empty">没有找到匹配的会话。</p>';
}
let menuId='',hold=null,swallow=false;
function openPinMenu(button){
 menuId=button.dataset.convo;const dialog=el('pinMenu');el('pinTitle').textContent=menuId==='qi'?name:groups.find(g=>g[0]===menuId)[1];
 el('pinChoice').textContent=pinLabel(menuId);if(!dialog.open)dialog.showModal();
}
page.addEventListener('contextmenu',e=>{const b=e.target.closest('[data-convo]');if(!b)return;e.preventDefault();if(b.dataset.convo==='qi')return;clearTimeout(hold?.timer);openPinMenu(b)});
page.addEventListener('pointerdown',e=>{swallow=false;const b=e.target.closest('[data-convo]');if(!b||b.dataset.convo==='qi'||e.button!==0)return;
 hold={x:e.clientX,y:e.clientY,timer:setTimeout(()=>{swallow=true;openPinMenu(b)},550)};
});
function endHold(){clearTimeout(hold?.timer);hold=null}
page.addEventListener('pointermove',e=>{if(hold&&Math.hypot(e.clientX-hold.x,e.clientY-hold.y)>8)endHold()});
['pointerup','pointercancel','pointerleave'].forEach(type=>page.addEventListener(type,endHold));
page.addEventListener('click',e=>{if(swallow){swallow=false;e.preventDefault();e.stopPropagation()}},true);
el('pinChoice').onclick=()=>{el('pinMenu').close();togglePin(menuId)};
el('pinCancel').onclick=()=>el('pinMenu').close();
function person(who,link=true){const mine=who==='self';return '<'+(link?'button':'div')+' class="person" '+(link?'data-go="'+who+'"':'')+'>'+avatar(mine?'self':'qi')+'<span class="column"><span class="name">'+esc(mine?ChantProfile.current.nickname:name)+'</span><span class="snippet">'+esc(mine?(ChantProfile.current.signature||'查看个人资料'):name==='祁煜'?'联系人':'祁煜')+'</span></span>'+(link?arrow:'')+'</'+(link?'button':'div')+'>'}
function welcome(){
 return stored('introduced',false)?'':'<aside class="welcome"><strong>随时随地，和老公聊天。</strong><p>在岸上聊过的事，发微信时也记得；微信里聊过的话，回到家还能接着聊。</p><button class="primary" data-go="memory">了解聊天同步</button> <button id="later">先聊聊</button></aside>';
}
let profileEdited=false;
page.addEventListener('input',e=>{if(['myName','mySignature'].includes(e.target.id))profileEdited=true});
const photoDraft=new Map();
function clearPhotoDraft(){
 for(const item of photoDraft.values())if(item.url)URL.revokeObjectURL(item.url);
 photoDraft.clear();
}
function imageField(id,label){
 return '<label class="field photo-field">'+label+'<span class="profile-picture preview-'+id+'"></span><span class="photo-label">选择图片</span><input id="'+id+'" type="file" accept="image/png,image/jpeg,image/webp,image/gif"></label>';
}
page.addEventListener('change',e=>{
 const input=e.target,file=input.files?.[0];if(!file||!input.closest('.photo-field'))return;
 if(!file.size||file.size>8*1024*1024||!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type)){
   input.value='';say('请选择 8 MB 以内的 PNG、JPEG、WebP 或 GIF 图片。','alert');return;
 }
 const k=input.id,previous=photoDraft.get(k);
 if(previous?.url)URL.revokeObjectURL(previous.url);
 const item={url:URL.createObjectURL(file),bytes:file.arrayBuffer().then(data=>new Blob([data],{type:file.type})).catch(()=>null)};
 photoDraft.set(k,item);
 input.closest('label').querySelector('.profile-picture').style.backgroundImage='url("'+item.url+'")';
 input.closest('label').querySelector('.photo-label').textContent='重新选择';
});
async function saveDetails(b,patch,fields){
 if(b.disabled)return;
 const stamp=epoch,controls=[...page.querySelectorAll('input,button')];
 for(const c of controls)c.disabled=true;
 try{
   for(const k of fields){
     const entry=photoDraft.get(k);
     if(entry){
       patch[k]=await entry.bytes;
       if(!patch[k])throw Error('这张照片没能读取，请重新选一下。');
     }
   }
   if(stamp!==epoch)return;
   await ChantProfile.save(patch);
   if(stamp!==epoch)return;
   if(view==='contact'&&el('remark').value!==el('remark').defaultValue){name=el('remark').value.trim()||'祁煜';cache('remark',name)}
   render(page.scrollTop);say('资料已保存');
 }finally{for(const c of controls)c.disabled=false}
}
function screen(){
 switch(view){
 case 'messages':return welcome()+'<div class="pad" style="padding:14px 20px"><label class="search">'+icon('search')+'<input id="filter" type="search" aria-label="搜索会话" placeholder="搜索会话" value="'+esc(filter)+'"></label></div><div id="rows">'+listBody()+'</div>';
 case 'moments':case 'publish':case 'friends':case 'friend':return Moments.screen();
 case 'stickers':return libraryScreen();
 case 'me':return person('self')+section('设置')+row('stickers','我的表情','smile')+row('alerts','消息设置','bell')+row('model','模型与费用','wallet')+row('backup','数据与备份','archive');
 case 'contact':return person('contact',false)+(stored('qiSignature','')?note(stored('qiSignature','')):'')+'<div class="panel">'+imageField('qiAvatar','头像')+imageField('qiCover','朋友圈封面')+imageField('wallpaper','聊天背景')+(ChantProfile.current.wallpaper?'<button type="button" id="resetWallpaper">恢复默认背景</button>':'')+'<label class="field">联系人备注<input id="remark" maxlength="28" value="'+esc(name)+'"></label><label class="field">Chant ID<input id="qiHandle" type="text" maxlength="64" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" value="'+esc(ChantProfile.current.qiHandle||'qi')+'"></label><button class="primary" id="saveRemark">保存资料</button></div>';
 case 'self':return person('self',false)+'<div class="panel">'+imageField('selfAvatar','我的头像')+'<label class="field">昵称<input id="myName" maxlength="28" value="'+esc(ChantProfile.current.nickname)+'"></label><label class="field">个性签名<input id="mySignature" maxlength="120" value="'+esc(ChantProfile.current.signature)+'"></label>'+imageField('cover','朋友圈封面')+'<button class="primary" id="saveProfile">保存资料</button></div>';
 case 'group':return GroupChat.transcript(target);
 case 'groupInfo':return GroupChat.info(target);
 case 'model':return '<div class="panel" id="chantModels">正在读取设置…</div>';
 case 'backup':return '<button class="setting" id="socialVault">'+icon('archive')+'<span>完整加密备份</span>'+arrow+'</button>'+row('memory','聊天同步与隐私','leaf')+'<div class="panel"><h2>这台设备上的资料</h2><p class="caption">从这里备份时，会先取齐当前会话。微信原文、已保存的图片和个人资料会一起加密。</p></div>';
 case 'memoryDetails':return detailScreen();
 case 'alerts':case 'memory':return prefScreen();
 default:return '<div id="messages" class="chat"></div>';
 }
}
let threadRequest=0;
function switchControl(id,label,on){
 return '<label class="field">'+label+'<input class="slide" type="checkbox" role="switch" id="'+id+'" '+(on?'checked':'')+'></label>';
}
const incomingScope='岸 → Chant：主线对话模型可看到群名和群成员称呼，用于归档已发出的微信。后台仅供祁煜使用近 72 小时内最多 8 条获准的生活摘记。新对话只同步日常主题和明确的近况，不发原话。两个方向都开启时，在岸内发微信也可带上本次命中的一段本机微信摘要。';
const outgoingScope='Chant → 岸：获准后，文字、模拟语音文字、虚构地点和对应回复可在本机按整段微信整理长期记忆。共享开启后获准的微信摘记。主线每次读取近 72 小时内最近 8 条，每条最多取开头 360 个字，附发送人和时间。';
function detailScreen(){
 const g=sharingState;
 return '<div class="panel"><h2>哪些话会被同步？</h2><p>'+incomingScope+'</p><p>'+outgoingScope+'</p><p>暂停会停止使用和新增同步内容。分别关闭一个方向，会清除该方向的同步副本。原聊天会保留；已经发给模型的内容无法收回，已经形成的记忆需另行处理。</p></div>'+section('可同步的摘记')+
   '<div class="panel">'+(g?.snapshot?'<p>岸 · '+esc(JSON.parse(g.snapshot).map(r=>r.excerpt).join(' · '))+'</p>':'')+memoryItems.map(m=>'<p>微信 · '+esc(m.author==='user'?ChantProfile.current.nickname:name)+' · '+esc(m.text)+'</p>').join('')+
   (!g?.snapshot&&!memoryItems.length?'目前没有摘记。':'')+'</div><button class="setting" id="clearMemory">清除同步副本</button>';
}
function prefScreen(){
 if(!prefs&&view!=='memory')return '<p class="empty">正在读取设置…</p><button class="empty-action" id="retryPrefs">重新读取</button>';
 if(view==='memory'){
   if(!sharingState)return '<p class="empty">正在读取隐私设置…</p>';
   const g=sharingState;
   return '<div class="panel">'+switchControl('share','从岸同步到 Chant',g.incoming)+'<p class="caption">发微信时，也记得岸上的日常。</p>'+
     switchControl('remember','从 Chant 同步到岸',g.outgoing)+'<p class="caption">回到家，还能接着微信里的话题聊。</p>'+
     switchControl('pauseSharing','暂停同步',g.paused)+'<p class="caption">暂时停止同步，保留原有聊天记录。</p>'+
     '<button class="primary" id="save">保存设置</button></div>'+row('memoryDetails','同步范围与隐私详情','leaf');
 }
 return (connection?'<button class="setting" id="subscribeChant">开启锁屏通知</button>':'')+'<div class="panel">'+switchControl('active','主动消息',!prefs.paused)+'<p class="caption">白天最多三次；免打扰时段会安静下来。</p>'+['start','end'].map((k,i)=>'<label class="field">'+(i?'结束免打扰':'开始免打扰')+'<input type="number" id="'+k+'" min="0" max="23" value="'+(i?prefs.quiet_to:prefs.quiet_from)+'"></label>').join('')+'<p class="caption">跟随设备时区。旅行后打开 Chant，即可更新。</p><button class="primary" id="save">保存设置</button></div>';
}
const composeLabels={text:'消息',voice:'模拟语音',place:'剧情位置'};
let composeKind='text';
function draftKey(id,kind){return 'chant:draft:'+id+(kind==='text'?'':':'+kind)}
function setComposeKind(kind){
 composeKind=Object.hasOwn(composeLabels,kind)?kind:'text';
 cache('compose-kind:'+target,composeKind);
 el('composeType').hidden=composeKind==='text';
 el('composeType').querySelector('span').textContent=composeKind==='voice'?'模拟语音 · 用文字写':'剧情位置 · 虚构地点';
 draft.setAttribute('aria-label',composeLabels[composeKind]);draft.placeholder=composeKind==='voice'?'写下想说的话…':composeKind==='place'?'写个地点名称…':'写消息…';
 draft.value=localStorage.getItem(draftKey(target,composeKind))||'';
 sizeDraft();
}
function clearSentDraft(id,kind,text){
 const k=draftKey(id,kind);
 if(localStorage.getItem(k)?.trim()!==text)return;
 localStorage.removeItem(k);
 if(view==='chat'&&target===id&&composeKind===kind)setComposeKind('text');
}
async function loadModels(){
 const box=el('chantModels');if(!box)return;
 try{
   const config=await request('model');
   if(!box.isConnected)return;
   box.innerHTML='<label class="field">祁煜的模型<select id="modelChoice">'+
    config.options.map(o=>'<option value="'+esc(o.key)+'" '+(config.current===o.key?'selected':'')+'>'+esc(o.key)+' · '+esc(o.price)+' 小饼干／次</option>').join('')+'</select></label>'+
    '<p class="caption">用于私聊、主动消息和祁煜的朋友圈，不改变岸、章章或其他朋友的模型。</p>'+
    '<p class="caption">祁煜和章章共用小饼干，其他朋友用橘子。主动来信即使决定不发，也会用掉一次。</p>'+
    (config.wallets?['cookie','orange'].map(k=>'<div class="budgetPair">'+['day','total'].map(t=>
       '<label class="field">'+(t==='day'?'每天':'每月')+' · '+(k==='cookie'?'小饼干':'橘子')+
       '<input type="text" inputmode="decimal" data-wallet="'+k+'" data-period="'+t+'" value="'+esc(config.wallets[k][t]/1000)+'"></label>').join('')+'</div>').join('')+
       '<p class="caption">按北京时间计算。改额度不会清零已用金额，剩余额度不足时暂停付费请求。</p>':'')+
    '<button class="primary" id="chooseModel" disabled>保存设置</button>';
   const pick=el('modelChoice'),save=el('chooseModel'),inputs=[...box.querySelectorAll('[data-wallet]')];
   const changed=()=>{save.disabled=pick.value===config.current&&!inputs.some(i=>i.value!==i.defaultValue)};
   pick.onchange=changed;
   inputs.forEach(i=>i.oninput=changed);
   save.onclick=async()=>{
     if(save.disabled)return;
     const data={model:pick.value,previous:config.current};
     if(inputs.some(i=>i.value!==i.defaultValue)){
       data.rev=config.rev;
       const w=data.wallets={cookie:{},orange:{}};
       for(const i of inputs){
         const {wallet:k,period:t}=i.dataset,v=i.value.trim();
         if(!/^\d{1,7}(?:\.\d{1,3})?$/.test(v)||+v<=0||+v>1000000){say('请输入正数，最多保留三位小数。','alert');i.focus();return}
         w[k][t]=Math.round(+v*1000);
         if(w[k][t]>config.wallets[k][t])data.increase=true;
       }
       if(Object.values(w).some(v=>v.day>v.total))return say('每月额度不能低于每天的额度。','alert');
       if(data.increase&&!confirm('要提高可用额度吗？按每天／每月计算，小饼干 '+w.cookie.day/1000+'／'+w.cookie.total/1000+'，橘子 '+w.orange.day/1000+'／'+w.orange.total/1000+'。保存后立即生效。'))return;
     }
     pick.disabled=save.disabled=true;inputs.forEach(i=>i.disabled=true);
     try{
       const result=await request('model',data);
       if(box.isConnected){say('已保存，下一次会用 '+result.current+'。');await loadModels()}
     }catch{
       if(box.isConnected){say('还没确认是否保存成功，已重新读取设置。','alert');return loadModels()}
     }
   };
 }catch{box.innerHTML='暂时读不到模型设置，请联网后重新进入。'}
}
function render(top){
 clearPhotoDraft();
 if(el('chatMenu').open)el('chatMenu').close();
 ++epoch;++playing;threadData=null;el('tray').hidden=true;el('latest').hidden=true;el('notice').hidden=true;
 const chat=view==='chat';el('composer').hidden=!chat;el('composeType').hidden=true;page.classList.toggle('chant-conversation',chat||view==='group');tabs.hidden=!primary.includes(view);
 el('title').textContent=chat?name:view==='group'?GroupChat.title(target):titleMap[view];el('bar').classList.toggle('brand',view==='messages');
 button('back','back',stack.length?'返回':'回到岸');el('action').hidden=!(chat||view==='group'||view==='messages'||view==='moments'||view==='publish');
 button('action',chat||view==='group'?'dots':view==='moments'?'pen':'sync',chat?'聊天选项':view==='group'?'群聊资料':view==='moments'?'发朋友圈':'同步消息');
 const publish=view==='publish';
 el('action').toggleAttribute('data-publish',publish);
 if(publish){el('action').textContent='发表';el('action').setAttribute('aria-label','发表');el('action').title='发表'}
 paintTabs();page.innerHTML=screen();page.scrollTop=top??0;
 if(view==='model')loadModels();
 if(view==='group'||view==='messages')GroupChat.refresh().catch(()=>say('群聊档案暂时打不开，请重新进入。','alert'));
 if(chat){setComposeKind(stored('compose-kind:'+target,'text'));const saved=!connection&&stored('thread:'+target,null);if(saved)paintThread(saved,top);refreshThread(top).catch(e=>say(e.message,'alert'));}
 if(['memory','memoryDetails'].includes(view)||(view==='alerts'&&!prefs))loadPrefs().catch(e=>say(e.message,'alert'));
}
async function loadPrefs(){const stamp=epoch;prefs=await request('preferences');if(['memory','memoryDetails'].includes(view)){const [g,m]=await Promise.all([request('sharing'),request('memory')]);sharingState=g;memoryItems=m.items;}if(stamp===epoch&&['alerts','memory','memoryDetails'].includes(view))page.innerHTML=view==='memoryDetails'?detailScreen():prefScreen();}
async function refreshList(){
 const stamp=++loading;const [v,archive]=await Promise.all([request('inbox'),parent.ChantArchive.projection()]);if(stamp!==loading)return;
 list=v.letters;latest=v.latest||null;if(!connection)cache('latest',latest);const last=archive.reduce((a,b)=>!a||b.sortAt>=a.sortAt?b:a,null);if(last&&last.sortAt>=(latest?.sort_at??latest?.at??0))latest={archived:true,at:last.at,when:last.when||(Number.isFinite(last.recordedAt)?'主线 '+date(last.recordedAt,false,Date.now(),'Asia/Shanghai'):''),text:last.kind==='voice'?'[语音]':last.payload.text||(last.kind==='sticker'?'[表情]':last.kind==='image'?'[图片]':'')};if(!connection)cache('inbox',list);if(view==='messages'&&el('rows'))el('rows').innerHTML=listBody();
}
function sizeDraft(){draft.style.height='auto';draft.style.height=Math.min(108,Math.max(40,draft.scrollHeight))+'px';el('send').hidden=!draft.value.trim();el('more').hidden=false;el('send').disabled=posting.has(target);el('send').textContent=posting.has(target)?'发送中':'发送'}
new ResizeObserver(()=>{
 const inset=el('shell').getBoundingClientRect().bottom-page.getBoundingClientRect().bottom;
 el('latest').style.bottom=Math.max(8,inset+8)+'px';
}).observe(page);
function closeToEnd(){return page.scrollHeight-page.scrollTop-page.clientHeight<72}
function bottom(){page.scrollTop=page.scrollHeight;el('latest').hidden=true}
page.addEventListener('click',e=>{
 const btn=e.target.closest('[data-source-photo]');
 if(btn)Moments.showDialog('查看照片','<img class="social-large" alt="微信原图" src="'+esc(btn.querySelector('img').src)+'">');
});
function bubbleContent(m){
 const text=renderFaces(m.payload.text),v=m.payload;
 if(m.kind==='image'||m.kind==='sticker'){
  if(m.source&&m.image){
   const photo='<button class="photo '+m.kind+'" data-source-photo="'+esc(m.id)+'"><img loading="lazy" alt="微信原图" src="'+esc(Moments.imageURL(m.image))+'"></button>';
   return text?'<div class="photo-message">'+photo+'<p>'+text+'</p></div>':photo;
  }
  const url=ChantMedia.url(v.id);
  const picture=url?'<button data-view-asset="'+esc(v.id)+'" class="photo '+m.kind+'"><img src="'+url+'" alt="'+esc(v.label)+'"></button>':'<span class="bubble">本机暂无这张'+(m.kind==='image'?'图片':'表情')+'</span>';
  const caption=m.source?v.text:m.kind==='image'&&v.text?.startsWith('【图片】')?v.text.slice(4):'';
  return caption?'<div class="photo-message">'+picture+'<p>'+esc(caption)+'</p></div>':picture;
 }
 if(m.kind==='gift'){
  const canClaim=!v.claimed&&!m.localOnly&&m.author==='character';
  const openable=m.author==='character'&&!m.localOnly;
  const face='<small>'+icon('wallet')+'虚拟红包</small><strong>'+esc(v.note)+'</strong>'+
    (canClaim?'':'<span>'+esc((v.cents/100).toFixed(2))+' 元</span>')+
    '<small>'+(v.claimed?'已领取':m.localOnly?'原会话中待领取':canClaim?'拆红包':'待领取')+'</small>';
  return openable?'<button class="bubble envelope" data-claim="'+esc(v.rid)+'">'+face+'</button>':'<div class="bubble envelope">'+face+'</div>';
 }
 if(m.kind==='voice')return '<details class="bubble voice-card"><summary>'+icon('voice')+'模拟语音 <small class="closed">转文字</small><small class="opened">收起</small></summary><p>'+text+'</p></details>';
 if(m.kind==='place')return '<div class="bubble place-card"><small>'+icon('place')+'剧情位置</small><p>'+text+'</p></div>';
 return '<p class="bubble">'+text+'</p>';
}
function shoreTime(ms){
 if(!Number.isFinite(ms))return '发生时间未注明';
 return '主线发送 '+new Date(ms+28800000).toISOString().slice(0,16).replace('T',' ')+'（北京）';
}
function bubble(m,prev){
 const origin=m.source&&(!prev||prev.source!==m.source||prev.when!==m.when||(!m.when&&m.recordedAt!==prev.recordedAt))?'<p class="time">来自岸 · '+esc(m.at?'微信原文':m.when||shoreTime(m.recordedAt))+'</p>':'';
 const joined=prev&&prev.source===m.source&&prev.author===m.author&&!ChantTime.starts(m.at,prev.at)&&(!m.source||m.when===prev.when);
 const mine=m.author==='user',who=mine?'self':'qi';
 const native=connection&&!m.source&&!m.localOnly?' data-part="'+esc(m.id)+'" tabindex="0" aria-haspopup="dialog"':'';
 const head=mine?avatar(who):'<button type="button" class="avatar qi" data-person="qi" aria-label="'+esc(name)+'的资料"'+(joined?' tabindex="-1"':'')+'></button>';
 return origin+(ChantTime.starts(m.at,prev?.at)?'<p class="time">'+esc(date(m.at,true))+'</p>':'')+'<div'+native+' data-event="'+esc(m.eventId)+'" class="line '+(mine?'mine ':'')+(joined?'join':'')+'">'+head+bubbleContent(m)+'</div>';
}
function renderPart(messages,i){
 const m=messages[i],node=el('messages');node.insertAdjacentHTML('beforeend',bubble(m,messages[i-1]));

}
let firstShown=0,restoreFirst=null;
function drawWindow(messages,start){
 const node=el('messages');
 firstShown=start;
 const html=messages.slice(start).map((m,i)=>bubble(m,i?messages[start+i-1]:undefined)).join('');
 node.innerHTML=(start?'<button id="earlierChat" class="time" style="min-height:44px;width:100%;color:#a65374">查看更早消息</button>':'')+html;
 if(start)el('earlierChat').onclick=()=>{
   const before=page.scrollHeight,top=page.scrollTop;
   drawWindow(threadData.messages,Math.max(0,firstShown-80));
   page.scrollTop=top+page.scrollHeight-before;
 };
}
function paintThread(data,top,animate=false){
 const old=threadData?.messages||[],messages=data.messages,stick=closeToEnd(),was=page.scrollTop;
 if(!anchor&&threadData&&old.length===messages.length&&old.every((m,i)=>m.id===messages[i].id&&m.revision===messages[i].revision&&m.payload.claimed===messages[i].payload.claimed))return;
 const append=animate&&old.length>0&&old.every((m,i)=>messages[i]?.id===m.id&&messages[i]?.revision===m.revision&&messages[i]?.payload.claimed===m.payload.claimed);
 const ticket=++playing;threadData=data;
 if(!append){const focus=anchor?messages.findIndex(m=>m.eventId===anchor):-1;
 const prior=restoreFirst?messages.findIndex(m=>m.id===restoreFirst):-1;restoreFirst=null;
 const start=focus<0&&prior>=0?prior:focus>=0?Math.max(0,Math.min(focus-12,messages.length-80)):old.length?Math.min(firstShown,Math.max(0,messages.length-80)):Math.max(0,messages.length-80);
 drawWindow(messages,start);if(top!==undefined)page.scrollTop=top;else if(!old.length||stick)bottom();else page.scrollTop=was;return;}
 async function show(){for(let i=old.length;i<messages.length;i++){
   if(i>old.length&&messages[i].author==='character'&&messages[i-1].author==='character'&&!matchMedia('(prefers-reduced-motion: reduce)').matches)await new Promise(ok=>setTimeout(ok,1250));
   if(ticket!==playing)return;const follow=closeToEnd();renderPart(messages,i);if(follow)bottom();else el('latest').hidden=false;
 }}show();
}
async function reconcile(id,data){const pending=stored('pending:'+id,null);if(!pending)return;
 if(data.messages.some(m=>m.author==='user'&&m.id.startsWith(pending.id+':u:'))){
  const chosen=data.messages.find(m=>m.eventId===pending.id+':a'&&m.kind==='sticker');
  await ChantMedia.settle(pending.id,chosen?.payload.id);
  localStorage.removeItem(key('pending:'+id));
  clearSentDraft(id,pending.kind||'text',pending.text);
 }}
async function keepConversation(data){
 if(!Array.isArray(data.originals))throw Error('消息服务需要更新，暂时无法确认完整备份。');
 if(connection){
  if(!Array.isArray(data.removed))throw Error('暂时无法核对已删除的消息，请稍后同步。');
  const known=new Set(ChantHistory.known());
  if(data.removed.some(id=>!known.has(id))||localStorage.getItem('chant:prune-pending:v1')||localStorage.getItem('chant:media-cleanup:v1')){
   await parent.ChantHistory.reconcile(data.removed);
   await ChantMedia.load();
  }
 }
 return ChantHistory.use({v:1,messages:data.messages,originals:data.originals,...(data.removed?{removed:data.removed}:{})});
}
let dialogueRequest;
function fetchThread(){
 if(!dialogueRequest){
   const op=request('dialogue').then(data=>({data}),error=>({error})).finally(()=>{if(dialogueRequest===op)dialogueRequest=null});
   dialogueRequest=op;
 }
 return dialogueRequest;
}
async function refreshThread(top,animate=false){
 const id=target,stamp=epoch,sequence=++threadRequest;
 const [response,local]=await Promise.all([fetchThread(),parent.ChantArchive.projection()]);
 if(stamp!==epoch||target!==id||sequence!==threadRequest)return;
 if(response.data){if(!connection)cache('thread:'+id,response.data);cache('qiSignature',response.data.signature||'');}
 const retained=response.data?.originals?await keepConversation(response.data):await ChantHistory.use();
 if(stamp!==epoch||target!==id||sequence!==threadRequest)return;
 const active=new Set((response.data?.messages||[]).map(m=>m.id));
 const original={messages:[
   ...(response.data?.messages||[]).filter(m=>!retained.removed?.includes(m.id)),
   ...retained.messages.filter(m=>!active.has(m.id)).map(m=>({...m,localOnly:true}))
 ]};
 if(!connection&&!response.data&&!original.messages.length)original.messages=stored('thread:'+id,{messages:[]}).messages;
 if(stamp!==epoch||target!==id||sequence!==threadRequest)return;
 const data={...original,messages:[...original.messages,...local].sort((a,b)=>(a.sortAt??a.at)-(b.sortAt??b.at))};
 if(response.error){paintThread(data,top);throw response.error}
 await reconcile(id,data);if(stamp!==epoch||target!==id||sequence!==threadRequest)return;paintThread(data,top,animate&&!anchor);readConversation();if(anchor){const node=el('messages').querySelector('[data-event="'+CSS.escape(anchor)+'"]');if(node){node.scrollIntoView({block:'center'});}else{say('找不到通知里的那条消息，可以继续查看聊天。');}parent.postMessage({chantOpened:anchor,missing:!node},location.origin);anchor=null;}}
async function send(media=null){const id=target,kind=media?.kind||composeKind,text=media?.text||draft.value.trim();if(!text)return;
 if(removing)throw Error('正在删除消息，请稍等。');
 if(posting.has(id))throw Error('上一条还在发送，请稍等。');
 if(!navigator.onLine){throw Error(media?'网络暂时断开，联网后再发吧。':'网络暂时断开，草稿已保留。');}
 let p=stored('pending:'+id,null);if(p&&(!!p.photoAllowed!==!!media?.photo||p.text!==text||(p.kind||'text')!==kind||JSON.stringify(p.card)!==JSON.stringify(media?.card)))throw Error('上一条消息还没确认，先同步看看。');
 if(!p){p={id:crypto.randomUUID(),text,...(media?{card:media.card}:{}),...(media?.photo?{photoAllowed:true}:{}),...(kind==='text'?{}:{kind})};try{localStorage.setItem(key('pending:'+id),JSON.stringify(p))}catch{say('没有可用空间保存这条草稿，清出一些空间后再发。');return;}}
 posting.add(id);sizeDraft();try{
  await syncClock();await parent.ChantLab?.syncExcerpt?.();const selection=await parent.ChantTrial?.recall(text,'chant').catch(()=>null);
  await ChantMedia.load();const choices=ChantMedia.catalog(text);
  await ChantMedia.holdOptions(choices,p.id);
  const {photoAllowed,...message}=p;
  dialogueRequest=null;const receipt=await request(photoAllowed?'dialogue-photo':'dialogue',{...message,...(photoAllowed?{photo:media.photo}:{}),choices,...(selection?{selection}:{})});
  dialogueRequest=null;await ChantMedia.settle(p.id,receipt.sticker);
  if(!media)parent.ChantTrial?.collect().catch(()=>{});
  el('tray').hidden=true;
  clearSentDraft(id,kind,text);
  localStorage.removeItem(key('pending:'+id));await refreshList();if(view==='chat'&&target===id)await refreshThread(undefined,true);
 }catch(error){
  if(['UNPRICED','PAIR_REQUIRED','BODY_LIMIT','BAD_PHOTO','VISION_BUDGET','VISION_UNAVAILABLE','BAD_GIFT','BAD_ASSET','PLACE_FIELDS','REPLY_FIELDS','TRIAL_LIMIT','THREAD_LIMIT','LIMIT_OR_DEVICE','ACCESS_EXPIRED','LETTER_MISSING'].includes(error.code)){await ChantMedia.settle(p.id,null);localStorage.removeItem(key('pending:'+id));}
  throw error;
 }finally{posting.delete(id);if(view==='chat')sizeDraft()}
}
async function savePrefs(){
 if(view==='memory'){
   const b={incoming:el('share').checked,outgoing:el('remember').checked,paused:el('pauseSharing').checked};
   const grants=[b.incoming&&!sharingState.incoming?incomingScope:'',b.outgoing&&!sharingState.outgoing?outgoingScope:''].filter(Boolean);
   if(grants.length&&!confirm(grants.join('\n\n')+'\n\n关闭同步会保留原聊天。已发送给模型的内容无法收回。允许以上同步吗？'))return;
   sharingState=await request('sharing',b);if(connection)await connection.sync();await loadPrefs();cache('introduced',true);
 }else{
   prefs=await request('preferences',{paused:!el('active').checked,quiet_from:Number(el('start').value),quiet_to:Number(el('end').value),context_key:null,share_back:false});
 }
 say('设置已保存');
}
async function sync(){await refreshList();if(view==='chat')await refreshThread(undefined,true);else if(view==='group'||view==='messages')await GroupChat.refresh();say('消息已同步');}
const sendTools=[['form','image','album','相册'],['form','gift','gift','红包'],['write','voice','audioLines','语音'],['write','place','mapPin','位置']];
function tray(kind){
 const node=el('tray'),follow=closeToEnd(),closing=!node.hidden&&node.dataset.kind===kind;
 node.hidden=closing;node.dataset.kind=kind;
 if(kind==='emoji'){
  node.innerHTML=['♡','☺️','🐟','🫧','🌙','🌷'].map(v=>'<button data-emoji="'+v+'">'+v+'</button>').join('')+'<div class="sticker-grid">'+stickerGrid(false)+'</div><button data-go="stickers">我的表情</button>';
 }else{
  node.innerHTML=sendTools.map(([action,value,glyph,label])=>'<button data-'+action+'="'+value+'"><span class="tool-tile">'+icon(glyph)+'</span>'+label+'</button>').join('');
 }
 if(follow)bottom();
}
let removing=false;
if(connection){
 const dialog=el('removeMenu');
 let gesture=null,part='',suppress=0;
 const cancel=()=>{clearTimeout(gesture?.timer);gesture=null};
 function show(row){
  cancel();
  if(view!=='chat'||!row?.isConnected||dialog.open||removing)return;
  part=row.dataset.part;
  const msg=threadData?.messages.find(m=>m.id===part);
  if(!msg||msg.source||msg.localOnly)return;
  if(posting.size){say('上一条还在发送，稍后再删除。');return}
  el('removeNote').textContent=msg.letter&&msg.eventId===msg.letter?
    '整轮只包括这封主动来信，后续聊天会保留。':'整轮包括这次发出的消息和对应的全部回复。';
  dialog.showModal();
 }
 const rowOf=e=>e.target.closest('#messages [data-part]')&&!e.target.closest('.avatar')?e.target.closest('[data-part]'):null;
 page.addEventListener('pointerdown',e=>{
  cancel();suppress=0;
  const row=rowOf(e);
  if(!e.isPrimary||!row||e.button!==0)return;
  gesture={x:e.clientX,y:e.clientY,timer:setTimeout(()=>{suppress=Date.now()+850;show(row)},530)};
 });
 page.addEventListener('pointermove',e=>{
  if(gesture&&Math.hypot(e.clientX-gesture.x,e.clientY-gesture.y)>10)cancel();
 });
 for(const type of ['pointerup','pointercancel','scroll'])page.addEventListener(type,cancel);
 page.addEventListener('contextmenu',e=>{
  const row=rowOf(e);if(!row)return;
  e.preventDefault();suppress=Date.now()+850;show(row);
 });
 page.addEventListener('click',e=>{
  if(rowOf(e)&&Date.now()<suppress){e.preventDefault();e.stopImmediatePropagation()}
 },true);
 page.addEventListener('keydown',e=>{
  if((e.key==='ContextMenu'||e.key==='Delete'||(e.shiftKey&&e.key==='F10'))&&rowOf(e)){
   e.preventDefault();show(rowOf(e));
  }
 });
 el('removeCancel').onclick=()=>dialog.close();
 async function remove(scope){
  const id=part;
  if(removing||!dialog.open||!id)return;
  const label=scope==='one'?'这条消息':'这轮对话';
  if(!confirm('确定删除'+label+'吗？本机、服务器及相关微信记忆会一起清理。旧备份和已发给模型服务商的内容无法撤回。'))return;
  dialog.close();
  if(!navigator.onLine){say('未联网，消息还没删除。联网后再试。','alert');return}
  removing=true;
  let accepted=false;
  const top=page.scrollTop;
  try{
   const receipt=await request('remove',{id,scope});
   if(!receipt.removed?.includes(id))throw Error();
   accepted=true;dialogueRequest=null;
   ++threadRequest;++loading;++playing;
   const removed=new Set(receipt.removed);
   if(view==='chat'&&threadData){
    const rest=threadData.messages.filter(m=>!removed.has(m.id));
    threadData=null;
    paintThread({messages:rest},top);
   }
   latest=null;list=[];memoryItems=[];
   if(!el('mediaDialog').open)el('mediaBody').replaceChildren();
   const saved=await parent.ChantHistory.reconcile(receipt.removed);
   if(!saved?.removed?.includes(id)||saved.messages.some(m=>removed.has(m.id)))throw Error();
   await ChantMedia.load();
   await refreshList();
   if(view==='chat')await refreshThread(top);
   say('已删除'+label+'。');
  }catch(e){
   if(accepted)say('服务器已删除，请联网同步消息，完成本机清理。','alert');
   else if(e.code&&errors[e.code])say(errors[e.code],'alert');
   else say('还没确认删除结果，请联网后同步消息。','alert');
  }finally{removing=false}
 }
 el('removeOne').onclick=()=>remove('one');
 el('removeRound').onclick=()=>remove('round');
 addEventListener('storage',e=>{
  if(e.key!==ChantHistory.fence||removing)return;
  ++loading;++threadRequest;++playing;
  const gone=new Set(ChantHistory.known());
  latest=null;list=[];memoryItems=[];
  if(view==='chat'&&threadData)paintThread({messages:threadData.messages.filter(m=>!gone.has(m.id))},page.scrollTop);
  if(view==='messages'&&el('rows'))el('rows').innerHTML=listBody();
  if(view==='memoryDetails')page.innerHTML=detailScreen();
  sync().catch(()=>{});
 });
}

async function click(e){
 const b=e.target.closest('button');if(!b)return;
 if(b.closest('#removeMenu'))return;
 if(b.id==='subscribeChant'){if(await connection.subscribe())say('这台手机可以接收通知了。');return}
 if(b.closest('#chatMenu'))el('chatMenu').close();
 if(await Moments.click(b))return;
 if(await mediaClick(b))return;
 if(b.dataset.write||b.id==='typeExit'){setComposeKind(b.dataset.write||'text');el('tray').hidden=true;draft.focus();return;}
 if(b.dataset.pin)return togglePin(b.dataset.pin);
 if(b.hasAttribute('data-tab'))return root(b.dataset.tab);
 if(b.dataset.go==='archive')return parent.ChantPicker.open(null,'private');
 if(b.hasAttribute('data-go'))return go(b.dataset.go);
 if(b.dataset.letter){anchor=b.dataset.letter==='qi'?null:b.dataset.letter;return go('chat','qi');}
 if(b.dataset.group)return go('group',b.dataset.group);
 if(b.hasAttribute('data-group-photo'))return GroupChat.showPhoto(b.dataset.groupPhoto);
 if(b.id==='groupSupplement')return parent.ChantPicker.open(null,target);
 if(b.dataset.emoji){if(draft.value.length-(draft.selectionEnd-draft.selectionStart)+b.dataset.emoji.length>draft.maxLength){say('这条消息写满了，分两条发吧。');return;}draft.setRangeText(b.dataset.emoji,draft.selectionStart,draft.selectionEnd,'end');draft.dispatchEvent(new Event('input'));draft.focus();return;}
 switch(b.id){
 case 'later':cache('introduced',true);return render(page.scrollTop);
 case 'socialVault':{
   b.disabled=true;
   try{await keepConversation(await request('dialogue'));const host=parent.document.querySelector('#app')?.__vue_app__?._container?._vnode?.component?.proxy;
     if(!host?.openFullLocalBackup)throw Error();
     if(!await host.openFullLocalBackup(true,true))say('请等当前聊天和记忆整理结束后，再打开备份。','alert')}
   catch{say('还没取齐微信原文。请联网后再点完整加密备份。','alert')}
   finally{b.disabled=false}
   return;
 }
 case 'clearMemory':if(!confirm('清除可供同步的摘记？原聊天会保留。'))return;await request('sharing',{clear:true});await loadPrefs();say('同步副本已清除');return;
 case 'back':return back();case 'action':return view==='group'?go('groupInfo',target):view==='chat'?el('chatMenu').showModal():sync();case 'retryPrefs':return loadPrefs();
 case 'emote':return tray('emoji');case 'more':return tray('more');case 'latest':return bottom();case 'pull':el('tray').hidden=true;return sync();
 case 'saveProfile':{
   const nickname=el('myName').value.trim();if(!nickname)throw Error('给自己留一个昵称吧。');
   return saveDetails(b,{nickname,signature:el('mySignature').value},['selfAvatar','cover']);
 }
 case 'resetWallpaper':{
   await ChantProfile.save({wallpaper:null});const draft=photoDraft.get('wallpaper');
   if(draft)URL.revokeObjectURL(draft.url);photoDraft.delete('wallpaper');
   el('wallpaper').closest('label').outerHTML=imageField('wallpaper','聊天背景');
   b.hidden=true;say('已恢复默认聊天背景');return;
 }
 case 'saveRemark':{
   const qiHandle=el('qiHandle').value.trim();
   if(!qiHandle||/[\s\u0000-\u001f\u007f]/u.test(qiHandle)||qiHandle.length>64){
     el('qiHandle').focus();return say('请填入 1 到 64 个字符的 Chant ID，中间不要留空格。','alert');
   }
   const patch=el('qiHandle').value!==el('qiHandle').defaultValue?{qiHandle}:{};
   return saveDetails(b,patch,['qiAvatar','qiCover','wallpaper']);
 }
 case 'save':b.disabled=true;try{await savePrefs()}finally{b.disabled=false}return;
 }}
el('chatMenu').addEventListener('click',e=>{const r=el('chatMenu').getBoundingClientRect();if(e.target===el('chatMenu')&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))el('chatMenu').close()});
document.addEventListener('click',e=>click(e).catch(err=>say(err.message,'alert')));
el('composer').onsubmit=e=>{e.preventDefault();send().catch(err=>say(err.message,'alert'))};
draft.oninput=()=>{localStorage.setItem(draftKey(target,composeKind),draft.value);sizeDraft()};
page.addEventListener('input',e=>{if(e.target.id==='filter'){filter=e.target.value;el('rows').innerHTML=listBody()}});
page.onscroll=()=>{el('latest').hidden=view!=='chat'||closeToEnd()};
button('emote','smile','表情');button('more','more','更多');el('latest').innerHTML=icon('down');
parent.addEventListener('chant-archives-changed',refreshGroupArchive);
function refreshGroupArchive(){if(view==='chat')refreshThread(page.scrollTop).catch(()=>say('请同步消息后再看。'));if(['group','messages'].includes(view))GroupChat.refresh().catch(()=>{})}
window.addEventListener('pagehide',()=>parent.removeEventListener('chant-archives-changed',refreshGroupArchive),{once:true});
window.addEventListener('offline',()=>say('网络暂时断开，草稿已保留。','alert'));
async function foreground(){if(document.hidden)return;void parent.ChantTrial?.collect().catch(()=>{});void syncClock().catch(()=>{});void parent.ChantLab?.syncExcerpt?.();await refreshList();if(view==='chat')await refreshThread(undefined,true);}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshGroupArchive()});
document.addEventListener('visibilitychange',()=>foreground().catch(()=>{}));window.addEventListener('online',()=>foreground().catch(()=>{}));
setInterval(()=>foreground().catch(()=>{}),20000);
let lastRoute='',lastRouteAt=0;
function openLetter(id){
 if(!/^[a-f0-9-]{36}$/i.test(id))return;
 if(id!==lastRoute||Date.now()-lastRouteAt>3000||!anchor){
   lastRoute=id;lastRouteAt=Date.now();anchor=id;restoreFirst=null;
   if(view==='chat'&&target==='qi')refreshThread().catch(()=>say('暂时没能打开新消息，请联网后同步消息。'));
   else go('chat','qi');
 }

}
window.addEventListener('message',e=>{if(e.origin===location.origin&&e.source===parent&&e.data?.chantLetter)openLetter(e.data.chantLetter)});
function fit(){if(window.visualViewport)document.documentElement.style.setProperty('--vh',Math.min(innerHeight,visualViewport.height)+'px')}
window.visualViewport?.addEventListener('resize',fit);fit();
let previewUrl='';
el('mediaDialog').addEventListener('close',()=>{if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl='';});
el('mediaDialog').addEventListener('change',e=>{if(e.target.id==='seePhoto')el('photoCaption').hidden=!e.target.checked;
 if(e.target.id==='mediaFile'&&el('imagePreview')){
 el('seePhoto').checked=false;el('photoCaption').hidden=true;
 if(previewUrl)URL.revokeObjectURL(previewUrl);const file=e.target.files[0];if(!file)return;
 previewUrl=URL.createObjectURL(file);el('imagePreview').src=previewUrl;el('imagePreview').hidden=false;
}});
Moments.init();
ChantMedia.load().then(()=>{if(view==='chat'&&threadData?.messages.some(m=>['image','sticker'].includes(m.kind)))drawWindow(threadData.messages,firstShown);if(view==='stickers')render();if(view==='group')return GroupChat.refresh()}).catch(()=>say('本机图片暂时打不开，请重新进入。'));
function refreshContact(){
 if(view==='friend'&&target==='qi')render(page.scrollTop);
 if(view==='contact'&&el('qiHandle')?.value===el('qiHandle')?.defaultValue){
   el('qiHandle').value=el('qiHandle').defaultValue=ChantProfile.current.qiHandle||'qi';
 }
}
ChantProfile.load().then(failed=>{
 if(['moments','me'].includes(view))render(page.scrollTop);
 refreshContact();
 ChantProfile.loadContact().then(refreshContact).catch(()=>{
   if(view==='contact'||(view==='friend'&&target==='qi'))say('暂时没能取到家庭资料，联网后重开 Chant 试试。');
 });
 if(view==='self'&&!profileEdited){
   el('myName').value=ChantProfile.current.nickname;el('mySignature').value=ChantProfile.current.signature;
 }
 if(failed.length)say('有图片没能打开，其他资料已保留。可在个人资料中重新选择。','alert');
}).catch(()=>say('暂时读不到本机资料，可稍后重新打开。'));
render();
const direct=new URLSearchParams(location.search).get('letter');if(direct)openLetter(direct);
parent.postMessage('chant-frame-ready',location.origin);
syncClock().catch(()=>{});
loadPrefs().catch(()=>{});
refreshList().then(()=>{if(view==='chat'&&threadData)readConversation()}).catch(e=>say(e.message,'alert'));
