'use strict';
const Moments=(()=>{
 const store=ChantSocial, urls=new Map();
 let postDraft,commentDraft,busy=false,reading=false,loadError=false;
 function imageURL(src){
  if(!src||!/^data:image\/(jpeg|png|gif|webp);base64,/.test(src))return '';
  if(!urls.has(src)){
   const split=src.indexOf(','),raw=atob(src.slice(split+1));
   const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
   urls.set(src,URL.createObjectURL(new Blob([bytes],{type:src.slice(5,src.indexOf(';'))})));
  }
  return urls.get(src);
 }
 function display(id){return id==='self'?ChantProfile.current.nickname:id==='qi'?name:store.person(id)?.remark||store.person(id)?.nickname||'朋友'}
 function portrait(id){
  const profile=store.person(id);
  return profile?'<img class="face" alt="" src="'+imageURL(profile.avatar)+'">':avatar(id==='self'?'self':'qi');
 }
 function face(id){return '<button class="face-link" data-person="'+esc(id)+'" aria-label="'+esc(display(id))+'的资料">'+portrait(id)+'</button>'}
 function photo(id,label){return '<button class="moment-photo" data-photo-id="'+esc(id)+'"><img alt="'+label+'" src="'+imageURL(store.image(id))+'"></button>'}
 const filling=new Set();
 function remaining(p){
   return p.author==='self'&&active&&(p.viewers||[]).some(id=>id!=='suisui'&&(id==='qi'||store.person(id)?.comment)&&!p.comments.some(c=>c.author===id&&!c.reply));
 }
 async function fillComments(id){
   if(filling.has(id))return;
   filling.add(id);
   try{
     await socialWork;
     const p=store.feed().find(v=>v.id===id);
     if(!p||!remaining(p))return;
     const source=JSON.stringify([p.id,p.text,[...p.viewers].sort(),p.place||'',!!p.photos.length]);
     const digest=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source)))))
       .replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
     const preview=await socialRequest({op:'preview',id,digest});
     if(!preview)return;
     if(!preview.count){say('大家都已留言。');return}
     if(!['moments','friend'].includes(view)||!store.feed().some(v=>v.id===id))return;
     const cost=[preview.cookie&&preview.cookie+' 小饼干',preview.orange&&preview.orange+' 橘子'].filter(Boolean).join('、');
     if(!confirm('请还没留言的 '+preview.count+' 位朋友来评论？这次最多使用 '+cost+'。已有评论会保留。'))return;
     say('正在等大家的回复…');
     await socialRequest({op:'fill',id,digest,stamp:preview.stamp});
     const latest=store.feed().find(v=>v.id===id);
     if(latest&&!remaining(latest))say('评论已补齐。');
   }catch(e){
     say(e.status===409?'动态或评论有变化，请同步后再看看。':'暂时没能确认结果，请重新打开朋友圈查看。','alert');
   }finally{filling.delete(id)}
 }
 function story(p){
  const comments=p.comments.map(c=>{
   const to=p.comments.find(other=>other.id===c.reply);
   return '<button class="comment" data-respond="'+esc(p.id)+'" data-parent="'+esc(c.id)+'"><b>'+esc(display(c.author))+'</b>'+
    (to?' 回复 <b>'+esc(display(to.author))+'</b>':'')+'：'+renderFaces(c.text)+(c.sticker?'<img class="tiny-sticker" alt="表情" src="'+imageURL(store.image(c.sticker))+'">':'')+'</button>';
  }).join('');
  const liked=p.likes.includes('self');
  return '<article class="moment">'+face(p.author)+'<div><button class="author" data-person="'+esc(p.author)+'">'+esc(display(p.author))+'</button>'+
   (p.text?'<p class="moment-copy">'+renderFaces(p.text)+'</p>':'')+
   (p.photos.length?'<div class="moment-photos '+(p.photos.length===1?'single':'')+'">'+p.photos.map((id,i)=>photo(id,'动态照片 '+(i+1))).join('')+'</div>':'')+
   (p.place?'<p class="moment-place">'+icon('mapPin')+esc(p.place)+'</p>':'')+
   '<div class="moment-foot"><time>'+esc(date(p.at,true))+'</time>'+(p.author==='self'?'<button data-drop="'+esc(p.id)+'">删除</button>':'')+
   (remaining(p)?'<button class="fill-comments" data-fill="'+esc(p.id)+'">补齐评论</button>':'')+
   '<button class="like" aria-label="'+(liked?'取消赞':'赞')+'" aria-pressed="'+liked+'" data-like="'+esc(p.id)+'">'+icon('heart')+'</button><button aria-label="评论" data-respond="'+esc(p.id)+'">'+icon('messages')+'</button></div>'+
   (p.likes.length||comments?'<div class="reactions">'+(p.likes.length?'<div class="likes">♡ '+p.likes.map(a=>esc(display(a))).join('、')+'</div>':'')+comments+'</div>':'')+'</div></article>';
 }
 function timeline(author){
  const list=store.feed().filter(p=>!author||p.author===author);
  return list.length?list.map(story).join(''):'<p class="quiet-empty">这里还没有动态</p>';
 }
 // The main contact is part of the directory view, never part of the ten NPC records.
 function directory(){
  const ids=['qi',...store.people.map(p=>p.id).filter(id=>id!=='qi')];
  return ids.map(id=>'<button class="friend-row" data-person="'+esc(id)+'">'+portrait(id)+'<span>'+esc(display(id))+'</span>'+arrow+'</button>').join('');
 }
 function contactProfile(){
  const nick=parent.ChantGroups?.labels?.qi||'祁煜';
  const signature=stored('qiSignature','');
  const history=store.ready?timeline('qi'):familyStatus();
  const cover=ChantProfile.coverURL||'../../assets/images/cottage/balcony-dusk-v2.png';
  return '<img class="profile-cover qi-cover" src="'+esc(cover)+'" alt="朋友圈封面">'+
   '<div class="friend-card qi-details">'+avatar('qi')+'<div><h2>'+esc(name)+'</h2>'+
   '<small>昵称　'+esc(nick)+'</small><small>备注　'+esc(stored('remark','')||'未设置')+'</small>'+
   '<small>Chant ID　'+esc(ChantProfile.current.qiHandle||'qi')+'</small><p>'+esc(signature||'还没有写签名')+'</p></div>'+
   '<button class="qi-edit" data-go="contact">编辑资料</button></div>'+
   section('朋友圈')+history;
 }
 function profile(id){
  const p=store.person(id);
  const signature=p?.signature||(id==='self'?ChantProfile.current.signature:stored('qiSignature',''));
  return (id==='self'?'<div class="my-profile-cover"></div>':p?.cover?'<img class="profile-cover" alt="朋友圈封面" src="'+imageURL(p.cover)+'">':'')+
   '<div class="friend-card">'+portrait(id)+'<div><h2>'+esc(display(id))+'</h2>'+(p?'<small>'+esc(p.nickname)+(p.handle?' · '+esc(p.handle):'')+'</small>':'')+
   (signature?'<p>'+esc(signature)+'</p>':'')+'</div></div>'+
   (p?'<details class="edit-remark"><summary>设置备注</summary><label>我的备注 <input id="friendRemark" maxlength="48" value="'+esc(p.remark)+'"></label><button data-remark="'+esc(id)+'">保存</button></details>':'')+
   section('朋友圈')+timeline(id);
 }
 function fresh(){return {id:crypto.randomUUID(),text:'',photos:[],place:'',scope:'friends',selected:[]}}
 function recentPlaces(){
  const chat=stored('thread:qi',null)?.messages||[];
  const rows=store.feed().filter(p=>p.author==='self'&&p.place).map(p=>({at:p.at,name:p.place}));
  for(const m of chat)if(m.author==='user'&&m.kind==='place'&&m.payload?.text)rows.push({at:m.at,name:m.payload.text});
  return [...new Set(rows.sort((a,b)=>b.at-a.at).map(r=>r.name))].slice(0,8);
 }
 function editPlace(){
  const recent=recentPlaces();
  showDialog('所在位置','<label class="field">地点名称<input id="placeName" placeholder="输入一个地点" value="'+esc(postDraft.place)+'"></label>'+
   (recent.length?'<p class="caption">最近用过</p><div class="recent-places">'+recent.map((p,i)=>'<button data-use-place="'+i+'">'+esc(p)+'</button>').join('')+'</div>':'')+
   '<div class="place-choices"><button data-clear-place>不显示位置</button><button data-set-place class="primary">完成</button></div>');
 }
 function compose(){
  const d=postDraft;
  return '<div class="moment-compose"><textarea id="momentText" aria-label="动态正文" placeholder="这一刻的想法…" rows="5">'+esc(d.text)+'</textarea>'+
   '<div class="compose-grid">'+d.photos.map((p,i)=>'<div><img src="'+imageURL(p.src)+'" alt="待发布照片"><button aria-label="移除照片 '+(i+1)+'" data-unpick="'+i+'">×</button></div>').join('')+
   (d.photos.length<9?'<label class="add-photo">'+icon('album')+'<span>加照片</span><input type="file" id="momentFiles" multiple accept="image/*"></label>':'')+'</div>'+
   '<button class="visibility place-row" data-edit-place>所在位置<span>'+esc(d.place||'不显示位置')+'</span></button>'+
   '<label class="visibility">谁可以看<select id="momentScope">'+[['friends','全部朋友'],['some','部分可见'],['self','仅自己']].map(([v,label])=>'<option value="'+v+'" '+(d.scope===v?'selected':'')+'>'+label+'</option>').join('')+'</select></label>'+
   (d.scope==='some'?'<div class="audience">'+['qi',...store.people.map(p=>p.id)].map(id=>'<label><input type="checkbox" data-audience="'+esc(id)+'" '+(d.selected.includes(id)?'checked':'')+'>'+esc(display(id))+'</label>').join('')+'</div>':'')+
   '</div>';
 }
 function familyStatus(){return '<div class="quiet-empty">'+(loadError?'家庭资料暂时打不开。<button data-load-family>重新读取</button>':'正在翻开朋友圈…')+'</div>';
 }
 function screen(){
  if(view==='friend'&&target==='qi')return contactProfile();
  if(!store.ready)return familyStatus();
  if(view==='friends')return directory();
  if(view==='friend')return profile(target);
  if(view==='publish')return compose();
  return '<div class="cover"><button class="cover-self" data-person="self">'+esc(display('self'))+avatar('self')+'</button></div>'+
   '<div class="friends-link"><button data-go="friends">我的朋友 '+arrow+'</button></div>'+timeline();
 }
 const active=!!parent.ChantConnection;
 let socialWork=Promise.resolve();
  async function socialRequest(body){
   if(parent.ChantConnection&&body.op==='foreground')body={...body,calendar:await parent.ChantConnection.calendar()};
   const res=await (parent.ChantConnection?.request||fetch.bind(window))('/chant-social/events',{method:'POST',cache:'no-store',redirect:'error',
    headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   if(res.status===409)throw Object.assign(Error(),{status:409});
   if(res.status===400){say('这条内容已留在本机，这次没有生成互动。','alert');return}
   if(!res.ok)throw Error('朋友圈暂时连不上。请回到朋友圈再看一次。');
   const response=await res.json();await store.receive(response.results);if(['moments','friend'].includes(view))refresh();
   if(response.notice==='deferred')say('今天的次数或额度不够了，恢复后再打开朋友圈会继续。');
   else if(response.notice==='incomplete')say('还有朋友没能留言，想继续时可点「补齐评论」。');
   else if(response.notice==='busy')say('大家还在回复中，稍后再看。');
   else if(response.waiting)say('这次互动还没有回音。你的原文已经保存。');
   else if(response.notice==='limit')say('内容已保存。这次互动的次数或预算已用完。');
   else if(response.notice==='unpriced')say('内容已保存。确认通道价格后才能生成互动。');
   else if(response.notice==='size')say('内容已保存。这段对话较长，这次先不生成互动。');
   return response.preview;
 }
 function syncSocial(event){
  if(!active)return;
  // Only new, explicit actions go in the outbox. A paid fill is never queued for replay.
  const out=key('social-outbox:');
  const ticket=event.op==='foreground'?'':out+(event.id||event.post)+':'+event.op;
  if(ticket){
   // Keep only local references. Reconstruct the text and current audience after reopening.
   const {op,id,post,at}=event;
   localStorage.setItem(ticket,JSON.stringify({op,id,post,at}));
  }
  socialWork=socialWork.then(async()=>{
   await store.load();
   const entries=Object.keys(localStorage).filter(k=>k.startsWith(out)).map(k=>[k,JSON.parse(localStorage.getItem(k))])
    .sort((a,b)=>(a[1].at||0)-(b[1].at||0));
   for(const [id,job] of entries){
    const post=store.feed().find(p=>p.id===(job.post||job.id));
    let body;
    if(job.op==='post'&&post?.author==='self')body={...job,text:post.text,place:post.place,viewers:post.viewers,hasPhotos:!!post.photos.length};
    if(job.op==='reply'){
     const c=post?.comments.find(c=>c.id===job.id&&c.author==='self');
     if(c)body={...job,parent:c.reply,text:c.text,hasSticker:!!c.sticker};
    }
    if(job.op==='delete')body=job;
    if(body && (body.text||'').length<=4000)await socialRequest(body);
    localStorage.removeItem(id);
   }
   if(event.op==='foreground')await socialRequest(event);
  }).catch(()=>say('互动暂时没同步。回到朋友圈可以再看看。','alert'));
 }
 function refresh(){if(['moments','friend','friends','publish'].includes(view))render(page.scrollTop)}
 async function init(){
  try{await store.load();refresh();if(['group','groupInfo'].includes(view))render(page.scrollTop);if(view==='messages'&&el('rows'))el('rows').innerHTML=listBody()}
  catch{loadError=true;refresh()}
 }
 function showDialog(title,body){
  el('mediaTitle').textContent=title;el('mediaBody').innerHTML=body;el('mediaError').textContent='';
  const d=el('mediaDialog');d.dataset.kind='social';if(!d.open)d.showModal();
 }
 function respond(post,reply){
  const p=store.feed().find(x=>x.id===post);if(!p)return;
  commentDraft={post,reply,id:crypto.randomUUID(),sticker:null};
  const who=p.comments.find(c=>c.id===reply);
  showDialog(who?'回复'+display(who.author):'写评论','<textarea id="momentComment" rows="3" placeholder="说点什么…" aria-label="评论内容"></textarea>'+
    '<div class="comment-stickers">'+ChantMedia.library().map(a=>'<button aria-label="'+esc(a.label)+'" data-comment-sticker="'+esc(a.id)+'" aria-pressed="false"><img src="'+ChantMedia.url(a.id)+'" alt=""></button>').join('')+'</div><button data-send-comment class="primary">发送</button>');
  el('momentComment').focus();
 }
 function fileText(blob){return new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=no;r.readAsDataURL(blob)})}
 async function photos(files,d){
  if(files.length+d.photos.length>9)throw Error('一次最多选九张照片。');
  const added=[];
  for(const f of files){
   if(f.size>20*1024*1024)throw Error('照片太大了，换一张小一些的吧。');
   const u=URL.createObjectURL(f),img=new Image();
   try{img.src=u;await img.decode();
    const scale=Math.min(1,1440/Math.max(img.naturalWidth,img.naturalHeight)),canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
    added.push({id:crypto.randomUUID(),src:canvas.toDataURL('image/jpeg',0.86)});
   }catch{throw Error('这张照片打不开，换一张再试。')}finally{URL.revokeObjectURL(u)}
  }
  d.photos.push(...added);if(view==='publish'&&d===postDraft)refresh();
 }
 async function click(b){
  if(b.dataset.fill){await fillComments(b.dataset.fill);return true}
  if(b.hasAttribute('data-edit-place')){editPlace();return true}
  if(b.matches('[data-use-place],[data-clear-place],[data-set-place]')){
   const place=b.hasAttribute('data-clear-place')?'':b.hasAttribute('data-use-place')?b.textContent:el('placeName').value.trim();
   if([...place].length>80){el('mediaError').textContent='地点名称最多可以写 80 个字。';return true}
   postDraft.place=place;el('mediaDialog').close();refresh();return true;
  }
  if(b.hasAttribute('data-load-family')){await init();return true}
  if(b.id==='action'&&view==='moments'){if(!store.ready)return true;postDraft=fresh();go('publish');return true}
  if(b.dataset.person){if(view!=='friend'||target!==b.dataset.person)go('friend',b.dataset.person);return true}
  if(b.dataset.photoId){showDialog('查看照片','<img class="social-large" alt="动态照片" src="'+imageURL(store.image(b.dataset.photoId))+'">');return true}
  if(b.hasAttribute('data-unpick')){postDraft.photos.splice(Number(b.dataset.unpick),1);refresh();return true}
  if(b.dataset.respond){respond(b.dataset.respond,b.dataset.parent||'');return true}
  if(b.dataset.commentSticker){
   const id=b.dataset.commentSticker;
   commentDraft.sticker=commentDraft.sticker===id?null:id;
   for(const btn of el('mediaBody').querySelectorAll('[data-comment-sticker]'))btn.setAttribute('aria-pressed',btn.dataset.commentSticker===commentDraft.sticker);
   return true;
  }
  if(!b.matches('[data-publish],[data-like],[data-drop],[data-send-comment],[data-remark]'))return false;
  if(busy||reading)return true;busy=true;b.disabled=true;
  try{
   if(b.hasAttribute('data-publish')){
    const d=postDraft,ids=d.scope==='friends'?['qi',...store.people.map(p=>p.id)]:d.scope==='some'?d.selected:[];
    if(d.scope==='some'&&!ids.length)throw Error('选几位可以看到这条动态的朋友吧。');
    await store.savePost(d.id,d.text,d.photos,ids,d.place);
    back();say('已发表');syncSocial({op:'post',id:d.id,text:d.text.trim(),at:store.feed().find(p=>p.id===d.id).at,viewers:ids,place:d.place});
   }else if(b.hasAttribute('data-send-comment')){
    const d=commentDraft,a=ChantMedia.get(d.sticker);
    await store.comment(d.post,d.id,el('momentComment').value,a?{id:a.id,src:await fileText(a.blob)}:null,d.reply);
    const c=store.feed().find(p=>p.id===d.post).comments.find(c=>c.id===d.id);
    el('mediaDialog').close();refresh();say('评论已发送');
    syncSocial({op:'reply',id:d.id,post:d.post,parent:c.reply,text:c.text,at:c.at});
   }else if(b.dataset.like){await store.like(b.dataset.like,b.getAttribute('aria-pressed')!=='true');refresh()}
   else if(b.dataset.remark){await store.remark(b.dataset.remark,el('friendRemark').value);refresh();say('备注已保存')}
   else if(confirm('删除这条朋友圈和下面的评论？')){await store.remove(b.dataset.drop);syncSocial({op:'delete',id:b.dataset.drop,at:Date.now()});refresh();say('已删除')}
  }catch(e){if(el('mediaDialog').open)el('mediaError').textContent=e.message;else say(e.message,'alert')}
  finally{busy=false;b.disabled=false}
  return true;
 }
 document.addEventListener('input',e=>{if(e.target.id==='momentText')postDraft.text=e.target.value});
 document.addEventListener('change',async e=>{
  if(e.target.id==='momentScope'){postDraft.scope=e.target.value;refresh()}
  if(e.target.dataset.audience){const id=e.target.dataset.audience;postDraft.selected=postDraft.selected.filter(v=>v!==id);if(e.target.checked)postDraft.selected.push(id)}
  if(e.target.id==='momentFiles'){
   if(reading)return;reading=true;
   try{await photos([...e.target.files],postDraft)}catch(err){say(err.message,'alert')}finally{reading=false}
  }
 });
 return {screen,click,init,display,portrait,imageURL,showDialog,foreground:()=>syncSocial({op:'foreground'})};
})();
