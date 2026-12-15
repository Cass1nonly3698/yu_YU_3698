// Open from either side. Only a range in the persisted, current mainline can be saved.
window.ChantPicker=(()=>{
 const A=window.ChantArchive,G=window.ChantGroups;
 const esc=v=>String(v??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
 let dialog;
 const can=msg=>ChantLab.enabled&&ChantLab.owner()&&msg?.id&&['user','assistant'].includes(msg.role)&&!msg.responseError&&!msg.proactive&&!msg.worldDiscussion&&!msg.chantSource;
 const directory=async()=>{
   if(!G.names.family)await ChantConnection.session();
   return A.directory();
 };
 async function open(id=null,hint=''){
   if(dialog?.open)return;
   const d=dialog=document.createElement('dialog');
   d.className='chant-select';d.setAttribute('aria-label','补存微信');
   document.body.appendChild(d);
   d.innerHTML='<header><button id="dismiss">取消</button><strong>补存微信</strong><button id="save" disabled>保存</button></header><section>正在找原文…</section><footer role="status"></footer>';
   const $=key=>d.querySelector('#'+key),area=d.querySelector('section'),feedback=d.querySelector('footer');
   const note=t=>feedback.textContent=t;
   $('dismiss').onclick=()=>d.close();
   d.addEventListener('close',()=>{d.remove();if(d===dialog)dialog=null},{once:true});
   d.showModal();
   try{
     const dir=await directory(),pairs=await A.sources(id);
     if(!pairs.length)throw Error('没有找到可核对的主线对话。请回到配对的主线，等本轮保存完再试。');
     if(!d.open)return;
     const name=k=>G.labels[k]||dir.names(k)[1]||(k==='self'?'我':k);
     const opt=(id,label)=>'<option value="'+esc(id)+'">'+esc(label)+'</option>';
     area.innerHTML=(id==null?'<label>岸上的对话<select id="pair">'+pairs.map((p,i)=>opt(i,(p.u.content||p.a.content).slice(0,38))).join('')+'</select></label>':'')+
       '<label>补存到<select id="dest">'+opt('private','和'+name('qi')+'的私聊')+Object.keys(G.names).map(k=>opt(k,G.names[k])).join('')+'</select></label>'+
       '<div id="selection"></div><details id="manual"><summary>从原文选一段</summary><label>原消息<select id="side">'+opt('user',name('self'))+opt('assistant',name('qi'))+'</select></label>'+
       '<label id="speakerRow">群里是谁说的<select id="speaker"></select></label><label id="viaRow">由谁代发<select id="via">'+opt('','请选择')+opt('self',name('self'))+opt('qi',name('qi'))+'</select></label>'+
       '<label>长按选取原话<textarea id="raw" readonly rows="6"></textarea></label><label id="photos">原图<select id="photo"></select><img id="thumb" alt="所选原图" hidden style="width:min(144px,100%);height:auto"></label>'+
       '<div id="favorite" hidden><input maxlength="40" id="meaning" placeholder="表情名称或含义" aria-label="表情名称或含义"><button id="collect">收藏为 Chant 表情</button></div>'+
       '<label>消息形式<select id="kind"></select></label>'+
       '<button id="add">加入待补存</button></details>';
     let pair,quotes=[],selected,extra=[],busy=false,range,revision,token=0;
     const dest=()=>$('dest').value;
     const side=()=>$('side').value;
     const source=()=>side()==='user'?pair.u:pair.a;
     const kinds=image=>image?opt('image','图片')+opt('sticker','表情'):opt('text','文字')+opt('voice','模拟语音');
     $('photo').onchange=()=>{
       const src=source().images[Number($('photo').value)-1];
       $('thumb').hidden=$('favorite').hidden=!src;
       $('meaning').value='';
       if(src)$('thumb').src=src;else $('thumb').removeAttribute('src');
       $('kind').innerHTML=kinds(!!src);
     };
     $('collect').onclick=async()=>{
       $('collect').disabled=true;
       try{
         await ShoreAssets.fromSource(source().images[Number($('photo').value)-1],$('meaning').value);
         note('已收入我的表情。没有发送，也没有新增使用权限。');
       }catch(e){note(e.name==='Error'?e.message:'收藏没成功，请检查本机空间后重试。')}
       finally{$('collect').disabled=false}
     };
     function update(){
       $('save').disabled=!selected.size||busy;
       note(A.review(pair.u.id)?'这轮有部分微信需要核对，请从原文选出实际发出的内容。':selected.size?'已选 '+selected.size+' 条，请确认都是实际发出的微信。':'请选择要补存的微信。');
     }
     function preview(){
       const root=$('selection');
       root.innerHTML=quotes.length?'<div class="pick-all"><strong>核对原话</strong><button id="all">全选 / 取消全选</button></div>'+quotes.map((q,i)=>
         '<label class="pick"><input type="checkbox" data-i="'+i+'" '+(selected.has(i)?'checked':'')+'><span><b>'+esc(name(q.speaker||q.privateActor||(q.sender==='user'?'self':'qi')))+'</b> <small>'+esc(q.when||'')+'</small><br>'+'<span style="white-space:pre-wrap">'+esc(q.text)+'</span>'+(q.image?'<img alt="已选原图" src="'+esc((q.sender==='user'?pair.u:pair.a).images[q.image-1])+'">':'')+'</span></label><select aria-label="第 '+(i+1)+' 条的形式" data-medium="'+i+'">'+kinds(q.image)+'</select>').join(''):'';
       for(const field of root.querySelectorAll('[data-medium]')){
         const q=quotes[Number(field.dataset.medium)];
         field.value=q.medium||(q.image?'image':'text');
       }
       root.onchange=e=>{if(e.target.hasAttribute('data-medium')){quotes[Number(e.target.dataset.medium)].medium=e.target.value;return}const i=Number(e.target.dataset.i);e.target.checked?selected.add(i):selected.delete(i);update()};
       if($('all'))$('all').onclick=()=>{selected=selected.size===quotes.length?new Set():new Set(quotes.keys());preview()};
       update();
     }
     function pickSide(){
       $('raw').value=source().content;
       range=null;
       $('photo').innerHTML=opt('','不选图片')+source().images.map((_,i)=>opt(i+1,'第 '+(i+1)+' 张')).join('');
       $('photos').hidden=!source().images.length;
       if(source().images.length===1&&!source().content.trim())$('photo').value='1';
       $('photo').onchange();
       if([...$('speaker').options].some(o=>o.value===(side()==='user'?'self':'qi')))$('speaker').value=side()==='user'?'self':'qi';
       $('speaker').onchange();
     }
     async function target(){
       const n=++token,key=dest();
       $('save').disabled=true;
       $('speakerRow').hidden=key==='private';
       $('speaker').innerHTML=G.roster(dir.groups,key).map(k=>opt(k,name(k))).join('');
       $('speaker').onchange=()=>$('viaRow').hidden=$('speaker').value!=='suisui';
       pickSide();
       const rows=[pair.u,pair.a].flatMap(r=>id!=null&&id!==r.id?[]:A.segments(r,dir,key)).filter(r=>(r.quote.group||'private')===key);
       extra=[];quotes=rows.map(r=>r.quote);selected=new Set(quotes.keys());
       $('manual').open=!quotes.length;
       const sig=await (key==='private'?A.version:A.groupVersion)(pair);
       if(n!==token)return;
       revision=sig;
       preview();
     }
     function choose(){
       pair=pairs[Number($('pair')?.value||0)];
       const focused=id===pair.u.id?pair.u:pair.a;
       $('side').value=focused.role;
       const found=A.segments(focused,dir)[0]?.quote;
       $('dest').value=hint||(found?.group||'private');
       target();
     }
     $('side').onchange=pickSide;
     if($('pair'))$('pair').onchange=choose;
     $('dest').onchange=target;
     const capture=()=>{
       const t=$('raw');
       if(t.selectionEnd>t.selectionStart)range=[t.selectionStart,t.selectionEnd];
     };
     for(const ev of ['select','selectionchange','touchend','keyup','mouseup'])$('raw').addEventListener(ev,capture);
     $('add').onpointerdown=capture;
     $('add').onclick=()=>{
       capture();
       const t=$('raw'),start=range?.[0]??0,text=range?t.value.slice(...range):'';
       const image=Number($('photo').value);
       if(!text.trim()&&!image)return note('请先长按选中要补存的原话。');
       const q={sender:side(),text,occurrence:text?t.value.slice(0,start).split(text).length:1};
       if(dest()!=='private'){
         Object.assign(q,{group:dest(),speaker:$('speaker').value});
         if(q.speaker==='suisui'){
           if(!$('via').value)return note('请选择由谁代发。');
           q.via=$('via').value;
         }
         }
       if(image)q.image=image;
       q.medium=$('kind').value;
       range=null;t.setSelectionRange(0,0);$('photo').value='';$('photo').onchange();
       selected.add(quotes.length);quotes.push(q);
       preview();$('manual').open=false;$('selection').lastChild.scrollIntoView({block:'nearest'});
     };
     $('save').onclick=async()=>{
       if(!selected.size||busy)return;
       busy=true;update();area.inert=true;
       $('dismiss').disabled=true;d.oncancel=e=>e.preventDefault();
       try{
         const batch=quotes.filter((_,i)=>selected.has(i));
         await A.save(pair.u.id,pair.a.id,batch,{manual:true,revision});
         const read=await (batch[0].group?A.groupProjection():A.projection());
         if(!batch.every(q=>read.some(r=>r.sourceId===(q.sender==='user'?pair.u:pair.a).id&&
           r.group===q.group&&r.speaker===q.speaker&&(!q.medium||(r.kind||(r.image?'image':'text'))===q.medium)&&(r.payload?.text??r.text)===q.text&&(!q.image||r.image))))
           throw Error('还没核实保存结果，请回到聊天查看。');
         A.review(pair.u.id,false);area.textContent='已收进'+$('dest').selectedOptions[0].textContent+'。';
         $('save').hidden=true;$('dismiss').textContent='返回';note('已保存，重复选取的原话只保留一份。');
       }catch(e){
         busy=false;update();note(e.name==='Error'?e.message:'没能确认保存，请检查本机空间后再试。');
       }finally{area.inert=false;$('dismiss').disabled=false;d.oncancel=null}
     };
     choose();
   }catch(e){area.textContent=e.name==='Error'?e.message:'取不到原文，请回到主线再试。'}
 }
 return {open,can};
})();
