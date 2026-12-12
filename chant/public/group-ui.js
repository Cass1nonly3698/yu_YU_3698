'use strict';
const GroupChat=(()=>{
  let rows=[], requestId=0;
  const catalog=parent.ChantGroups;
  function members(group){return catalog.roster(ChantSocial.groups,group)}
  function title(group){return catalog.names[group]+' ('+members(group).length+')'}
  function portrait(id){
    if(id==='self'||id==='qi'||ChantSocial.person(id))return Moments.portrait(id);
    return '<span class="member-initial">'+esc(catalog.labels[id]?.slice(0,1))+'</span>';
  }
  function display(id){return ChantSocial.person(id)||['self','qi'].includes(id)?Moments.display(id):catalog.labels[id]}
  function mosaic(group){
    const ids=members(group);
    return '<span aria-hidden="true" class="group-mosaic'+(ids.length>4?' six':'')+'">'+ids.map(portrait).join('')+'</span>';
  }
  function listItem(group){
    const last=rows.filter(r=>r.group===group).at(-1);
    const stamp=last?(date(last.at)||last.when):'';
    const summary=last?display(last.speaker)+'：'+(last.text||'[图片]'):'暂无聊天记录';
    return {id:group,at:last?.at??last?.archivedAt??0,html:'<button class="listrow" data-group="'+group+'">'+mosaic(group)+
      '<span class="column"><span class="rowtop"><span class="name">'+esc(title(group))+'</span><span class="stamp">'+esc(stamp)+
      '</span></span><span class="snippet">'+esc(summary)+'</span></span></button>'};
  }
  function transcript(group){
    const entries=rows.filter(r=>r.group===group);
    if(!entries.length)return '<p class="quiet-empty">这里还没有收进来的群消息。</p>';
    let previous;
    return '<div class="chat group-chat">'+entries.map(r=>{
      const stamp=r.at!=null?(ChantTime.starts(r.at,previous?.at)?date(r.at,true):''):
        (!previous||previous.at!=null||previous.when!==r.when?r.when||'时间未注明':'');
      previous=r;
      const who=display(r.speaker);
      return (stamp?'<p class="time">'+esc(stamp)+'</p>':'')+'<div class="line'+(r.speaker==='self'?' mine':'')+'">'+
        '<button class="member-face" data-person="'+esc(r.speaker)+'" aria-label="'+esc(who)+'的资料">'+portrait(r.speaker)+'</button>'+
        '<div class="group-message"><div class="speaker">'+esc(who)+(r.via?' · '+esc(display(r.via))+'代发':'')+'</div>'+
        (r.image?'<button class="group-photo" data-group-photo="'+esc(r.id)+'"><img src="'+Moments.imageURL(r.image)+'" alt="群聊图片"></button>':'')+
        (r.text?'<p class="bubble">'+renderFaces(r.text)+'</p>':'')+'</div></div>';
    }).join('')+'</div>';
  }
  function info(group){
    return '<section class="member-grid" aria-label="群成员">'+members(group).map(id=>'<button data-person="'+esc(id)+'">'+
      portrait(id)+'<span class="member-name">'+esc(display(id))+'</span></button>').join('')+'</section>'+
      '<button class="setting" id="groupSupplement">'+icon('archive')+'<span>从岸补存群消息</span>'+arrow+'</button>'+pinToggle(group);
  }
  function showPhoto(id){
    const r=rows.find(r=>r.group===target&&r.id===id);
    if(r?.image)Moments.showDialog('查看照片','<img class="social-large" alt="群聊大图" src="'+Moments.imageURL(r.image)+'">');
  }
  async function refresh(){
    const request=++requestId;
    const data=await parent.ChantArchive.groupProjection();
    if(request!==requestId)return;
    rows=data;
    if(view==='messages'&&el('rows'))el('rows').innerHTML=listBody();
    if(view==='group'){
      const top=page.scrollTop,atEnd=closeToEnd();
      page.innerHTML=transcript(target);
      page.scrollTop=atEnd?page.scrollHeight:top;
    }
  }
  function supplement(group){
    return '<div class="panel"><label class="field">岸上的对话<select id="sourcePair"></select></label>'+
      '<label class="field">原话写在哪一边<select id="sourceAuthor"><option value="user">我的消息</option><option value="assistant">祁煜的回复</option></select></label>'+
      '<label class="field">主线原文<textarea readonly id="groupOriginal" rows="4"></textarea></label>'+
      '<label class="field">群里的发言人<select id="groupSpeaker">'+members(group).map(id=>'<option value="'+id+'">'+esc(display(id))+'</option>').join('')+
      '</select></label><label class="field" id="viaField" hidden>由谁代发<select id="groupVia"><option value="">请选择</option><option value="self">妈咪</option><option value="qi">爹地</option></select></label>'+
      '<label class="field">已发出的原话<textarea id="sourceQuote" rows="3" placeholder="在上方选中原话，或粘贴到这里"></textarea></label>'+
      '<label class="field" id="groupImageField" hidden>随消息发送的图片<select id="groupImage"></select></label><img id="chosenGroupImage" class="chosen-group-image" alt="选中的照片" hidden>'+
      '<label class="field">发送时间（可选）<input id="groupWhen" placeholder="照抄原文中的时间"></label>'+
      '<button class="primary" id="saveQuote">补存到群聊</button></div>';
  }
  function source(pair){
    const side=el('sourceAuthor').value==='user'?'u':'a',row=pair?.[side];
    el('groupOriginal').value=row?.content||'';el('sourceQuote').value='';el('groupWhen').value='';
    el('saveQuote').disabled=!pair;el('groupImageField').hidden=!row?.images?.length;
    el('groupImage').innerHTML='<option value="">不附图片</option>'+(row?.images||[]).map((_,i)=>'<option value="'+(i+1)+'">第 '+(i+1)+' 张</option>').join('');
    const thumb=el('chosenGroupImage');thumb.hidden=true;thumb.removeAttribute('src');
    el('groupImage').onchange=()=>{const image=row?.images[Number(el('groupImage').value)-1];thumb.hidden=!image;if(image)thumb.src=Moments.imageURL(image)};
    el('groupSpeaker').onchange=()=>{el('viaField').hidden=el('groupSpeaker').value!=='suisui'};
    const original=el('groupOriginal');
    original.onselect=()=>{
      if(original.selectionEnd>original.selectionStart)el('sourceQuote').value=original.value.slice(original.selectionStart,original.selectionEnd);
    };
  }
  function selection(){
    const original=el('groupOriginal'),text=el('sourceQuote').value;
    const selected=original.selectionStart!==original.selectionEnd&&text===original.value.slice(original.selectionStart,original.selectionEnd);
    const speaker=el('groupSpeaker').value, image=el('groupImage').value;
    return {group:target,speaker,sender:el('sourceAuthor').value,text,when:el('groupWhen').value,
      ...(selected?{occurrence:original.value.slice(0,original.selectionStart).split(text).length}:{}),
      ...(speaker==='suisui'?{via:el('groupVia').value}:{}),...(image?{image:Number(image)}:{})};
  }
  return {title,mosaic,listItem,transcript,info,showPhoto,refresh,supplement,source,selection};
})();
