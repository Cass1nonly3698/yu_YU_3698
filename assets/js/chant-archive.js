// Local source references only. Never materialize a second copy of the mainline transcript.
window.ChantArchive=(()=>{
 const toolName='archive_sent_wechat';
 const definition={type:'function',function:{name:toolName,description:'仅当本轮双方或一方确实已通过微信发送消息时使用。用 reply 给出本轮正常的完整主线回复。sent 按实际顺序抄录已发送的文字，从当前用户原文及本轮可见回复逐字选取，去掉旁白。不是未来打算、假设、梦境、转述、面对面交流。仅一方发送时只选那一方。不因归档另行写回复。',parameters:{type:'object',additionalProperties:false,required:['reply','sent'],properties:{reply:{type:'string'},sent:{type:'array',minItems:1,maxItems:16,items:{type:'object',required:['sender','text'],additionalProperties:false,properties:{sender:{type:'string',enum:['user','assistant']},text:{type:'string'},when:{type:'string',description:'可选。仅在该发送者本轮原文明确交代这条微信的实际发送时间时，逐字引用该时间；不使用聊天记录创建时间。'}}}}}}}};
 const fields=definition.function.parameters.properties.sent.items.properties;
 Object.assign(fields,{
   group:{type:'string',enum:Object.keys(ChantGroups.names),description:'群聊必填。私聊省略。'},
   speaker:{type:'string',description:'实际群内发言人的账号，可能与原文的叙述者不同。'},
   via:{type:'string',enum:['self','qi'],description:'仅当原文明示父母用孩子的账号代发时使用。'},
   image:{type:'integer',minimum:1,description:'仅选该侧原文实际发进这个群的现有图片，按原文顺序从1编号。纯图片消息的 text 填空串。'},
   occurrence:{type:'integer',minimum:1,description:'同一侧原话重复时，指明从1起的出现次数。'}
 });
 fields.sender.description='承载这句话或图片的主线原文属于用户还是本轮回复。';
 let access, database, sourceRows;
 function bind(getSource,getDB,selectRows){access=getSource;database=getDB;sourceRows=selectRows}
 async function toolDefinition(){
   const family=await ChantGroups.read(database(),'rp_hub_chant_social_v1').catch(()=>null);
   const memberName=id=>{
     const person=family?.profiles?.find(p=>p.id===id);
     const names=[ChantGroups.labels[id],person?.nickname,person?.remark].filter(Boolean);
     return id+'='+[...new Set(names)].join('/');
   };
   const roster=Object.entries(ChantGroups.names).map(([id,name])=>id+' '+name+'：'+
     ChantGroups.roster(family?.groups,id).map(memberName).join('、')).join('。');
   const people=[...new Set(Object.keys(ChantGroups.names).flatMap(group=>ChantGroups.roster(family?.groups,group)))];
   const def=structuredClone(definition);
   def.function.parameters.properties.sent.items.properties.speaker.enum=people;
   return {...def,function:{...def.function,description:def.function.description+
     ' 群内实际发送的消息也用同一次调用，逐条注明 group 和 speaker。每项只归入实际收件的会话。'+
     '不把旁白或假设当发言，不编造图片、时间或回复。保持消息顺序。父母代孩子发送须注明 via。'+roster}};
 }
 const localImage=value=>typeof value==='string'&&/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/i.test(value);
 function attachmentImages(items){return (Array.isArray(items)?items:[]).map(i=>i?.dataUrl).filter(localImage)}
 function visibleSource(content,images){
   if(!/<[a-z][^>]*>/i.test(content))return content;
   const fragment=document.createElement('template');
   fragment.innerHTML=content;
   fragment.content.querySelectorAll('script,style,template,iframe,object,svg,[hidden],[aria-hidden="true"]').forEach(n=>n.remove());
   fragment.content.querySelectorAll('[style]').forEach(n=>{
     if(n.style.display==='none'||n.style.visibility==='hidden'||n.style.opacity==='0')n.remove();
   });
   if(images)for(const img of fragment.content.querySelectorAll('img')){const src=img.getAttribute('src');if(localImage(src))images.push(src)}
   fragment.content.querySelectorAll('br').forEach(n=>n.replaceWith('\n'));
   fragment.content.querySelectorAll('p,div,article,section,li,tr').forEach(n=>n.append('\n'));
   return fragment.content.textContent;
 }
 function adjacent(src){
   if(!src)return [];
   const found=[];
   for(let i=1;i<src.length;i++){
     const u=src[i-1],a=src[i];
     if(u?.role==='user'&&a?.role==='assistant')found.push({u,a});
   }
   return found;
 }
 async function pairs(ids){
   if(ids&&!ids.size)return [];
   return adjacent(await access?.(ids));
 }
 const key=u=>'chant:c:archive:'+ChantLab.owner()+':main:'+encodeURIComponent(u);
 async function version(pair){
   const encoded=new TextEncoder().encode(JSON.stringify([pair.u.id,pair.u.content,pair.a.id,pair.a.content]));
   return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoded)),v=>v.toString(16).padStart(2,'0')).join('');
 }
 function read(k){try{return JSON.parse(localStorage.getItem(k))}catch{return null}}
 function ranges(pair,sent){
   if(!Array.isArray(sent)||!sent.length||sent.length>16)throw Error('没有可以保存的微信选段。');
   const out=[],cursor={user:0,assistant:0};
   for(const part of sent){
     const {sender,text}=part||{};
     if(!['assistant','user'].includes(sender)||typeof text!=='string'||!text.trim())throw Error('请核对发送人与原文。');
     const source=(sender==='user'?pair.u:pair.a).content;
     const start=source.indexOf(text,cursor[sender]);
     if(start<0||source.indexOf(text,start+text.length)>=0)throw Error('这段文字无法唯一定位，请从原文里选一段更完整的话。');
     cursor[sender]=start+text.length;
     const span={sender,start,end:cursor[sender]};
     if(part.when){
       const timeStart=typeof part.when==='string'?source.indexOf(part.when):-1;
       if(timeStart>=0&&part.when.length<=80)Object.assign(span,{timeStart,timeEnd:timeStart+part.when.length});
     }
     out.push(span);
   }
   return out;
 }
 async function savePrivate(user,assistant,quotes,{revision,manual=false}={}){
   const pair=(await pairs(new Set([user]))).find(p=>p.u.id===user&&p.a.id===assistant);
   if(!pair)throw Error('这段主线聊天已经变化，请重新打开。');
   const sig=await version(pair);
   if(revision&&sig!==revision)throw Error('原文已修改，请重新选择。');
   const spans=ranges(pair,quotes),k=key(user),old=read(k);
   const chosen=manual&&old?.sig===sig?[...old.spans]:[];
   for(const span of spans)if(!chosen.some(s=>s.sender===span.sender&&s.start===span.start&&s.end===span.end))chosen.push(span);
   if(manual)chosen.sort((a,b)=>a.sender===b.sender?a.start-b.start:a.sender==='user'?-1:1);
   localStorage.setItem(k,JSON.stringify({sig,spans:chosen,savedAt:old?.sig===sig?old.savedAt:Date.now()}));
 }
 function referenced(){
   const ids=new Set();
   for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k?.startsWith(key('')))ids.add(decodeURIComponent(k.slice(key('').length)));}
   return ids;
 }
 async function cleanPrivate(history){
   const ids=referenced();if(!ids.size)return;
   const originals=new Map([...ids].map(id=>[id,localStorage.getItem(key(id))]));
   const valid=new Map(adjacent(await access?.(ids,history)).map(pair=>[pair.u.id,pair]));
   for(const [id,raw] of originals){
     const pair=valid.get(id);
     if(!pair||JSON.parse(raw)?.sig!==await version(pair)){
       if(localStorage.getItem(key(id))===raw)localStorage.removeItem(key(id));
     }
   }
 }
 async function projection(){
   const out=[],ids=referenced();
   for(const pair of await pairs(ids)){
     const entry=read(key(pair.u.id));
     if(!entry||entry.sig!==await version(pair))continue;
     for(const {sender,start,end,timeStart,timeEnd} of entry.spans){
       const row=sender==='user'?pair.u:pair.a;
       const id='shore:'+encodeURIComponent(row.id)+':'+entry.sig+':'+start+'-'+end;
       const when=Number.isInteger(timeStart)?row.content.slice(timeStart,timeEnd):null;
       // Only an explicitly zoned timestamp represents an unambiguous story instant.
       const instant=when&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/.test(when)?Date.parse(when):NaN;
       const occurredAt=Number.isFinite(instant)?instant:null;
       out.push({id,eventId:id,author:sender==='user'?'user':'character',at:occurredAt,sortAt:occurredAt??entry.savedAt,
         recordedAt:row.realAt,archivedAt:entry.savedAt,source:'岸上的微信',when,sourceId:row.id,revision:entry.sig,payload:{text:row.content.slice(start,end)}});

     }
   }
   return out;
 }
 async function choices(){return Promise.all((await pairs()).reverse().map(async pair=>({...pair,revision:await version(pair)})))}
 function groupVersion(pair){
   return version({...pair,u:{...pair.u,content:JSON.stringify([pair.u.content,pair.u.images])},
                          a:{...pair.a,content:JSON.stringify([pair.a.content,pair.a.images])}});
 }
 function livePair(history,id){return adjacent(sourceRows(history,new Set([id]))).find(p=>p.u.id===id)}
 function sameSource(a,b){
   return a&&b&&['u','a'].every(k=>a[k].id===b[k].id&&a[k].content===b[k].content&&
        a[k].images.length===b[k].images.length&&a[k].images.every((v,i)=>v===b[k].images[i]));
 }
 function groupSpan(pair,part,config){
   if(!ChantGroups.roster(config,part.group).includes(part.speaker)||
      !['user','assistant'].includes(part.sender))throw Error('请核对群名和发言人。');
   if(part.speaker==='suisui'?!['qi','self'].includes(part.via):part.via!=null)throw Error('请注明由谁代孩子发送。');
   const row=part.sender==='user'?pair.u:pair.a, text=part.text;
   const image=part.image==null?null:part.image-1;
   if(image!==null&&(!Number.isInteger(part.image)||!row.images[image]))throw Error('这张图片在原消息里找不到了。');
   if(typeof text!=='string'||(!text.trim()&&image===null))throw Error('请选择已发送的原话或照片。');
   let start=0;
   if(text){
     start=row.content.indexOf(text);
     if(part.occurrence!=null){
       if(!Number.isSafeInteger(part.occurrence)||part.occurrence<1)throw Error('请核对原话的位置。');
       for(let i=1;i<part.occurrence&&start>=0;i++)start=row.content.indexOf(text,start+text.length);
     }else if(start>=0&&row.content.indexOf(text,start+text.length)>=0)throw Error('这句话出现了几次，请选定原文位置。');
     if(start<0)throw Error('找不到这段原话，请重新选择。');
   }
   const timeStart=typeof part.when==='string'&&part.when?row.content.indexOf(part.when):-1;
   return {group:part.group,speaker:part.speaker,via:part.via??null,sender:part.sender,start,end:start+text.length,image,
     timeStart:timeStart<0?null:timeStart,timeEnd:timeStart<0?null:timeStart+part.when.length};
 }
 function placeSpan(spans,span){
   const match=spans.find(s=>s.group===span.group&&s.sender===span.sender&&(
     (span.end>span.start&&s.start===span.start&&s.end===span.end) || (span.image!==null&&s.image===span.image)));
   if(!match){spans.push(span);return}
   if(match.speaker!==span.speaker||match.via!==span.via)throw Error('这条消息已有发言人，请核对原文。');
   if(span.end>span.start&&match.end>match.start&&(match.start!==span.start||match.end!==span.end) ||
      span.image!==null&&match.image!==null&&match.image!==span.image)throw Error('这段原话或照片已用于另一条消息。');
   if(match.end===match.start&&span.end>span.start){match.start=span.start;match.end=span.end}
   if(match.image===null)match.image=span.image;
   if(match.timeStart===null){match.timeStart=span.timeStart;match.timeEnd=span.timeEnd}
 }
 async function save(user,assistant,quotes,options={}){
   if(!Array.isArray(quotes)||!quotes.length||quotes.length>16)throw Error('请选择已经发送的微信。');
   const groupQuotes=quotes.filter(p=>p&&Object.hasOwn(p,'group'));
   const direct=quotes.filter(p=>!p||!Object.hasOwn(p,'group'));
   if(direct.some(p=>!p||p.speaker!=null||p.via!=null||p.image!=null))throw Error('群消息需要注明收件群。');
   if(groupQuotes.length){
     const pair=(await pairs(new Set([user]))).find(p=>p.u.id===user&&p.a.id===assistant);
     if(!pair)throw Error('原聊天已变化，请重新选择。');
     const sig=await groupVersion(pair);
     if(options.revision&&sig!==options.revision)throw Error('原聊天已修改，请重新选择。');
     await ChantGroups.update(database(),(all,config,history)=>{
       if(!sameSource(pair,livePair(history,user)))throw Error('原聊天已变化，请重新选择。');
       const old=all.find(e=>e.user===user&&e.sig===sig);
       const spans=[...(old?.spans||[])];
       for(const part of groupQuotes){
         placeSpan(spans,groupSpan(pair,part,config));
       }
       if(options.manual){
         // Insert manually recovered lines where they occur, preserving the original tool order elsewhere.
         for(const added of spans.slice(old?.spans.length||0)){
           const end=spans.indexOf(added);
           const before=spans.findIndex((s,i)=>i<end&&s.group===added.group&&
             (s.sender===added.sender?(added.end>added.start&&s.start>added.start):added.sender==='user'));
           if(before>=0){spans.splice(end,1);spans.splice(before,0,added)}
         }
       }
       return [...all.filter(e=>e.user!==user),{user,assistant,sig,savedAt:old?.savedAt??Date.now(),spans}];
     });
     dispatchEvent(new Event('chant-archives-changed'));
   }
   if(direct.length)await savePrivate(user,assistant,direct,options);
 }
 async function afterCommit(history){
   await cleanPrivate(history);
   const records=await ChantGroups.read(database());
   if(!records?.length)return;
   const stale=new Map();
   const current=new Map(adjacent(sourceRows(history,new Set(records.map(e=>e.user)))).map(p=>[p.u.id,p]));
   for(const e of records){
     const p=current.get(e.user);
     if(!p||await groupVersion(p)!==e.sig)stale.set(e.user,{entry:e,pair:p});
   }
   if(!stale.size)return;
   await ChantGroups.update(database(),(all,_,latest)=>all.filter(e=>{
     const match=stale.get(e.user);
     if(!match||match.entry.sig!==e.sig)return true;
     const now=livePair(latest,e.user);
     return now?!sameSource(now,match.pair):false;
   }));
   dispatchEvent(new Event('chant-archives-changed'));
 }
 async function groupProjection(){
   if(!database?.())return [];
   const entries=await ChantGroups.read(database())||[], result=[];
   const byId=new Map(entries.map(e=>[e.user,e]));
   for(const pair of await pairs(new Set(byId.keys()))){
     const entry=byId.get(pair.u.id);
     if(!entry||entry.assistant!==pair.a.id||entry.sig!==await groupVersion(pair))continue;
     for(const s of entry.spans){
       const row=s.sender==='user'?pair.u:pair.a;
       const when=s.timeStart===null?'':row.content.slice(s.timeStart,s.timeEnd);
       const at=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/.test(when)?Date.parse(when):null;
       const id=['shore-group',s.group,encodeURIComponent(row.id),entry.sig,s.start,s.end,s.image??''].join(':');
       result.push({id,group:s.group,speaker:s.speaker,via:s.via,text:row.content.slice(s.start,s.end),image:s.image===null?null:row.images[s.image],
          when,at:Number.isFinite(at)?at:null,sourceId:row.id,revision:entry.sig,archivedAt:entry.savedAt});
     }
   }
   return result;
 }
 async function groupChoices(){return Promise.all((await pairs()).reverse().map(async p=>({...p,revision:await groupVersion(p)})))}
 return {toolName,definition,toolDefinition,visibleSource,attachmentImages,bind,save,afterCommit,projection,choices,groupChoices,groupProjection};
})();
