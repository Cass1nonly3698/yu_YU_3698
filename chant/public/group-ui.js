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
    const stamp=last?(date(last.at)||last.when||(Number.isFinite(last.recordedAt)?'主线 '+date(last.recordedAt,false,Date.now(),'Asia/Shanghai'):'')):'';
    const summary=last?display(last.speaker)+'：'+(last.text||'[图片]'):'暂无聊天记录';
    return {id:group,at:last?.at??last?.recordedAt??last?.archivedAt??0,html:'<button class="listrow" data-group="'+group+'">'+mosaic(group)+
      '<span class="column"><span class="rowtop"><span class="name">'+esc(title(group))+'</span><span class="stamp">'+esc(stamp)+
      '</span></span><span class="snippet">'+esc(summary)+'</span></span></button>'};
  }
  function transcript(group){
    const entries=rows.filter(r=>r.group===group);
    if(!entries.length)return '<p class="quiet-empty">这里还没有收进来的群消息。</p>';
    let previous;
    return '<div class="chat group-chat">'+entries.map(r=>{
      const stamp=r.at!=null?(ChantTime.starts(r.at,previous?.at)?date(r.at,true):''):
        (!previous||previous.at!=null||previous.when!==r.when||(!r.when&&previous.recordedAt!==r.recordedAt)?r.when||shoreTime(r.recordedAt):'');
      previous=r;
      const who=display(r.speaker);
      return (stamp?'<p class="time">'+esc(stamp)+'</p>':'')+'<div class="line'+(r.speaker==='self'?' mine':'')+'">'+
        '<button class="member-face" data-person="'+esc(r.speaker)+'" aria-label="'+esc(who)+'的资料">'+portrait(r.speaker)+'</button>'+
        '<div class="group-message"><div class="speaker">'+esc(who)+(r.via?' · '+esc(display(r.via))+'代发':'')+'</div>'+
        (r.asset?bubbleContent({source:true,kind:'sticker',payload:{id:r.asset,text:r.text}}):r.kind==='voice'?bubbleContent({kind:'voice',payload:{text:r.text}}):r.image?'<button class="group-photo" data-group-photo="'+esc(r.id)+'"><img src="'+Moments.imageURL(r.image)+'" alt="群聊图片"></button>':'')+
        (!r.asset&&r.kind!=='voice'&&r.text?'<p class="bubble">'+renderFaces(r.text)+'</p>':'')+'</div></div>';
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
  return {title,mosaic,listItem,transcript,info,showPhoto,refresh};
})();
