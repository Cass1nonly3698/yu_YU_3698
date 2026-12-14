// Local source references only. Never materialize a second copy of the mainline transcript.
window.ChantArchive=(()=>{
 const toolName='archive_sent_wechat';
 const definition={type:'function',function:{name:toolName,description:'按整轮语义识别已经实际发送给对方或群里的微信，无需出现平台名。动作可以在发言前也可以在其后回指，顺着时间线判断发送边界和场景转换。逐条拆分连续发言、卡片内容；不要包括说明、动作和见面后的话。仅提到手机、打算发送、转述、梦境和事后回忆均不归档。用 reply 给出本轮正常的完整主线回复。sent 按实际顺序抄录已发送的文字，从当前用户原文及本轮可见回复逐字选取，去掉旁白。不是未来打算、假设、梦境、转述、面对面交流。仅一方发送时只选那一方。不因归档另行写回复。',parameters:{type:'object',additionalProperties:false,required:['reply','sent'],properties:{reply:{type:'string'},sent:{type:'array',minItems:1,maxItems:16,items:{type:'object',required:['sender','text'],additionalProperties:false,properties:{sender:{type:'string',enum:['user','assistant']},text:{type:'string'},when:{type:'string',description:'可选。仅在该发送者本轮原文明确交代这条微信的实际发送时间时，逐字引用该时间；不使用聊天记录创建时间。'}}}}}}}};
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
 function fragmentOf(content,images){
   const fragment=document.createElement('template');
   fragment.innerHTML=content;
   fragment.content.querySelectorAll('script,style,template,iframe,object,svg,[hidden],[aria-hidden="true"]').forEach(n=>n.remove());
   fragment.content.querySelectorAll('[style]').forEach(n=>{
     if(n.style.display==='none'||n.style.visibility==='hidden'||n.style.opacity==='0')n.remove();
   });
   if(images)for(const img of fragment.content.querySelectorAll('img')){const src=img.getAttribute('src');if(localImage(src))images.push(src)}
   fragment.content.querySelectorAll('br').forEach(n=>n.replaceWith('\n'));
   fragment.content.querySelectorAll('p,div,article,section,li,tr').forEach(n=>n.append('\n'));
   return fragment.content;
 }
 function visibleSource(content,images){
   return /<[a-z][^>]*>/i.test(content)?fragmentOf(content,images).textContent:content;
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
   if(!Array.isArray(sent)||!sent.length)throw Error('没有可以保存的微信选段。');
   const out=[],cursor={user:0,assistant:0};
   for(const part of sent){
     const {sender,text}=part||{};
     if(!['assistant','user'].includes(sender)||typeof text!=='string'||!text.trim())throw Error('请核对发送人与原文。');
     const source=(sender==='user'?pair.u:pair.a).content;
     let start=source.indexOf(text,part.occurrence?0:cursor[sender]);
     if(part.occurrence!=null){
       if(!Number.isSafeInteger(part.occurrence)||part.occurrence<1)throw Error('请核对原话的位置。');
       for(let i=1;i<part.occurrence&&start>=0;i++)start=source.indexOf(text,start+text.length);
     }
     if(start<0||!part.occurrence&&source.indexOf(text,start+text.length)>=0)throw Error('这段文字无法唯一定位，请从原文里选一段更完整的话。');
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
   const chosen=old?.sig===sig?[...old.spans]:[];
   for(const span of spans)if(!chosen.some(s=>s.sender===span.sender&&s.start===span.start&&s.end===span.end))chosen.push(span);
   chosen.sort((a,b)=>a.sender===b.sender?a.start-b.start:a.sender==='user'?-1:1);
   localStorage.setItem(k,JSON.stringify({sig,spans:chosen,savedAt:old?.sig===sig?old.savedAt:Date.now()}));
 }
 function referenced(){
   const ids=new Set();
   for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k?.startsWith(key('')))ids.add(decodeURIComponent(k.slice(key('').length)));}
   return ids;
 }
 async function projection(){
   const out=[],ids=referenced();
   let dir;
   for(const pair of await pairs(ids)){
     const entry=read(key(pair.u.id));
     if(!entry||entry.sig!==await version(pair))continue;
     const stable=new Map();
     for(const {sender,start,end,timeStart,timeEnd} of entry.spans){
       const row=sender==='user'?pair.u:pair.a;
       if(row.html&&!stable.has(row))stable.set(row,idsOf(row,dir??=await directory()));
       const id='shore:'+encodeURIComponent(row.id)+':'+(stable.get(row)?.get('private:'+start+':'+end)??start+'-'+end);
       const when=Number.isInteger(timeStart)?row.content.slice(timeStart,timeEnd):null;
       // Only an explicitly zoned timestamp represents an unambiguous story instant.
       const instant=when&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/.test(when)?Date.parse(when):NaN;
       const occurredAt=Number.isFinite(instant)?instant:null;
       out.push({id,eventId:id,author:sender==='user'?'user':'character',at:occurredAt,sortAt:occurredAt??row.realAt??entry.savedAt,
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
   return a&&b&&['u','a'].every(k=>a[k].id===b[k].id&&a[k].content===b[k].content&&a[k].html===b[k].html&&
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
   if(!Array.isArray(quotes)||!quotes.length||(!options.manual&&quotes.length>16))throw Error('请选择已经发送的微信。');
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
   if(direct.length){await savePrivate(user,assistant,direct,options);signalChange()}
 }
 // Card parsing uses inert DOM and the same visible text as the source verifier.
 // Only an exact family recipient and a roster-backed speaker allow a structured row.
 async function directory(){
   const family=await ChantGroups.read(database(),'rp_hub_chant_social_v1');
   const profiles=family?.profiles||[];
   const names=id=>[id,ChantGroups.labels[id],...profiles.filter(p=>p.id===id).flatMap(p=>[p.nickname,p.remark])].filter(Boolean);
   return {groups:family?.groups,names};
 }
 function segments(row,dir,hint=''){
   const list=[], occupied=new Set();
   const recipient=value=>{
     const v=(value||'').trim().replace(/\s*[(（]\d+[)）]$/,'');
     return Object.keys(ChantGroups.names).find(k=>v&&(k===v||ChantGroups.names[k]===v))||
       (v==='private'||v==='qi'?'private':'');
   };
   function speaker(group,value){
     const roster=group==='private'?['self','qi']:ChantGroups.roster(dir.groups,group);
     const hits=roster.filter(id=>dir.names(id).includes(value?.trim()));
     return hits.length===1?hits[0]:'';
   }
   function add(group,who,raw,start,when,via,photo,structured,external){
     const person=speaker(group,who);
     const text=raw.trim(),offset=start+raw.indexOf(text);
     if(!person||!text&&!photo||text&&row.content.slice(offset,offset+text.length)!==text)return;
     if(group==='private'&&person!==(row.role==='user'?'self':'qi'))return;
     const token=group+'|'+offset+'|'+photo;
     if(occupied.has(token))return;
     occupied.add(token);
     const q={sender:row.role,text,occurrence:text?row.content.slice(0,offset).split(text).length:1};
     if(when&&row.content.includes(when))q.when=when;
     if(group!=='private'){
       Object.assign(q,{group,speaker:person});
       if(photo)q.image=photo;
       if(person==='suisui'){
         if(!['self','qi'].includes(via))return;
         q.via=via;
       }
     }
     list.push({quote:q,offset,structured,external});
   }
   const root=row.html&&fragmentOf(row.html);
   if(root&&root.textContent===row.content){
     const starts=new WeakMap(), pics=new WeakMap();
     let pos=0,photoIndex=row.images.length-root.querySelectorAll('img').length;
     function mark(n){
       starts.set(n,pos);
       if(n.nodeType===3)pos+=n.length;
       if(n.tagName==='IMG'&&localImage(n.getAttribute('src')))pics.set(n,++photoIndex);
       for(const child of n.childNodes)mark(child);
     }
     photoIndex=row.images.length-[...root.querySelectorAll('img')].filter(n=>localImage(n.getAttribute('src'))).length;
     mark(root);
     const channel=el=>{
       for(let node=el;node&&node!==root;node=node.parentElement){
         const explicit=node.getAttribute('data-group')||node.getAttribute('data-chat');
         if(explicit)return recipient(explicit);
         const title=node.querySelector(':scope > :is(header,h1,h2,h3,h4,.title,.group-name,.chat-title,summary)')||node.firstElementChild;
         const key=recipient(title?.textContent);
         if(key&&key!=='private'&&ChantGroups.names[key]&&title!==el&&!title.contains(el))return key;
       }
       return '';
     };
     for(const node of root.querySelectorAll('[data-speaker],.message,.msg,.row,.chat-item,li,tr,p,div')){
       if(node.closest('blockquote,del,s,[data-draft],[data-unsent],[data-quote],[data-hypothetical],[data-world]:not([data-world="main"])'))continue;
       const key=channel(node);
       if(!key)continue;
       const name=node.getAttribute('data-speaker')||node.querySelector(':scope > :is(.sender,.nickname,.name,.speaker,b,strong,th)')?.textContent;
       const external=node.getAttribute('data-message-id')||node.getAttribute('data-msg-id');
       const time=node.querySelector('time,.time')?.textContent.trim();
       const body=node.querySelector(':scope > :is([data-text],.bubble,.content,.msg-text,.text,td:last-child)')||
         (node.hasAttribute('data-speaker')&&!node.children.length?node:null);
       if(name&&body){
         add(key,name,body.textContent,starts.get(body),time,node.dataset.via,pics.get(body.querySelector('img')),true,external);
       }else if(!name&&node.childElementCount===2&&speaker(key,node.firstElementChild.textContent)&&!time){
         const last=node.lastElementChild;
         add(key,node.firstElementChild.textContent,last.textContent,starts.get(last),null,node.dataset.via,pics.get(last.querySelector('img')),true,external);
       }else if(!node.querySelector('p,div,li,tr')){
         const match=/^\s*(?:(\d{1,2}:\d\d)\s+)?([^：:\n]{1,40})[：:]([\s\S]+)$/.exec(node.textContent);
         if(match)add(key,match[2],match[3],starts.get(node)+match[0].length-match[3].length,match[1],node.dataset.via,null,true,external);
       }
     }
   }
   // Plain transcripts are suggestions only. No semantic inference on punctuation.
   if(hint&&!list.length){
     for(const m of row.content.matchAll(/^[ \t]*(?:(\d{1,2}:\d\d)\s+)?([^：:\n]{1,40})[：:]([^\n]+)$/gm))
       add(hint,m[2],m[3],m.index+m[0].length-m[3].length,m[1],null,null,false);
   }
   return list.sort((a,b)=>a.offset-b.offset);
 }
 // Stable HTML message ids, if present, need not change the v1 backup schema.
 function idsOf(row,dir){
   const parts=segments(row,dir), ids=new Map(),seen=new Set();
   for(const p of parts){
     if(!p.external||!/^[a-z0-9_-]{1,96}$/i.test(p.external))continue;
     const id=(p.quote.group||'private')+':'+p.external;
     const k=p.offset+':'+(p.offset+p.quote.text.length);
     if(seen.has(id)){ids.delete(id);continue}
     seen.add(id);ids.set(id,k);
   }
   return new Map([...ids].map(([id,k])=>[id.split(':')[0]+':'+k,'msg:'+id.split(':')[1]]));
 }
 const staged=new Map();
 function beforeEdit(history,index){
   const start=history[index]?.role==='assistant'?index-1:index;
   const pair=adjacent(sourceRows(history.slice(start,start+2)))[0];
   if(pair)staged.set(pair.u.id,pair);
 }
 function exactMove(span,oldPair,pair){
   const side=span.sender==='user'?'u':'a',a=oldPair?.[side],b=pair[side];
   if(!a||a.id!==b.id)return;
   if(span.image!=null&&(!a.images[span.image]||a.images[span.image]!==b.images[span.image]))return;
   if(a.content===b.content)return {...span};
   const quote=a.content.slice(span.start,span.end);
   if(!quote)return;
   // Narrative selections may move intact. A rewrite of the scene needs confirmation.
   const from=a.content.lastIndexOf('\n',Math.max(0,span.start-1))+1;
   const to=a.content.indexOf('\n',span.end);
   const context=a.content.slice(from,to<0?undefined:to);
   const at=b.content.indexOf(context);
   if(at<0||b.content.indexOf(context,at+1)>=0)return;
   const delta=at-from;
   const moved={...span,start:span.start+delta,end:span.end+delta};
   if(span.timeStart!=null){
     const when=a.content.slice(span.timeStart,span.timeEnd);
     const t=b.content.indexOf(when);
     if(t<0)return;
     moved.timeStart=t;moved.timeEnd=t+when.length;
   }
   return moved;
 }
 function rebuild(entry,prior,pair,dir,groups,expand){
   const next=[], cards=[], previous=[];
   let uncertain=false;
   for(const side of ['u','a']){
     for(const part of segments(pair[side],dir))if(!!part.quote.group===groups)cards.push(part);
     if(prior)for(const part of segments(prior[side],dir))if(!!part.quote.group===groups)previous.push(part);
   }
   const same=(s,q)=>s.sender===q.quote.sender&&s.group===q.quote.group&&s.start===q.offset&&s.end===q.offset+q.quote.text.length;
   for(const span of entry?.spans||[]){
     if(previous.some(q=>same(span,q))){
       if(!expand){
         const moved=exactMove(span,prior,pair);
         if(moved&&cards.some(q=>same(moved,q)&&q.quote.speaker===span.speaker))next.push(moved);
         else uncertain=true;
       }
       continue;
     }
     const moved=exactMove(span,prior,pair);
     if(moved){
       if(groups)placeSpan(next,moved);else next.push(moved);
     }else uncertain=true;
   }
   for(const q of cards){
     if(!expand)continue;
     if(groups)placeSpan(next,groupSpan(pair,q.quote,dir.groups));
     else if(!next.some(s=>same(s,q)))next.push(...ranges(pair,[q.quote]));
   }
   if(previous.length&&!cards.length)uncertain=true;
   next.sort((a,b)=>a.sender===b.sender?a.start-b.start:a.sender==='user'?-1:1);
   return {spans:next,uncertain};
 }
 async function allowedNow(){
   if(!ChantGroups.names.family)return false;
   try{
     const grant=await ChantConnection.api('/chant-api/sharing',undefined,AbortSignal.timeout(1500));
     return !!(grant?.incoming&&!grant.paused);
   }catch{return false}
 }
 function signalChange(){dispatchEvent(new Event('chant-archives-changed'))}
 async function afterCommit(history){
   const groups=await ChantGroups.read(database())||[],ids=referenced();
   for(const e of groups)ids.add(e.user);
   for(const id of staged.keys())ids.add(id);
   if(!ids.size)return;
   // localStorage keys are strings, but older conversations can use numeric ids.
   for(const row of history)if(row?.role==='user'&&Number.isSafeInteger(row.id)&&ids.delete(String(row.id)))ids.add(row.id);
   const current=new Map(adjacent(sourceRows(history,ids)).map(p=>[p.u.id,p]));
   let changed=false,warning=false,dir,permitted;
   const updates=new Map(),local=[];
   for(const id of ids){
     const pair=current.get(id),prior=staged.get(id);
     const entry=groups.find(e=>e.user===id),direct=read(key(id));
     if(!pair){
       if(entry)updates.set(id,{old:entry});
       if(direct)local.push({id,old:direct});
       staged.delete(id);
       continue;
     }
     if(!prior)continue; // Earlier revisions without a source snapshot need an explicit selection.
     if(sameSource(pair,prior))continue; // autosave of edit controls, before content changes
     const sig=await groupVersion(pair),privateSig=await version(pair);
     if(!ChantGroups.names.family&&[pair.u,pair.a,prior.u,prior.a].some(r=>r.html)){
       try{await ChantConnection.session(AbortSignal.timeout(1500))}catch{warning=true;continue}
     }
     dir??=await directory();
     const hasCard=[pair.u,pair.a].some(row=>row.html&&segments(row,dir).length);
     if(hasCard)permitted??=await allowedNow();
     for(const isGroup of [true,false]){
       const old=isGroup?entry:direct, revision=isGroup?sig:privateSig;
       if(!old&&!(hasCard&&permitted))continue;
       const known=prior&&(!old||old.sig===await (isGroup?groupVersion:version)(prior));
       if(old&&!known){warning=true;continue}
       const {spans,uncertain}=rebuild(old,prior,pair,dir,isGroup,!!permitted);
       warning||=uncertain;
       // For uncertain, unsupported changes leave stale pointers quarantined until a manual selection.
       if(uncertain&&!spans.length&&old&&(!known||!segments(prior.u,dir).length&&!segments(prior.a,dir).length))continue;
       const value=spans.length?{sig:revision,savedAt:old?.savedAt??Date.now(),spans}:null;
       if(isGroup)updates.set(id,{pair,old,value:value&&{...value,user:id,assistant:pair.a.id}});
       else local.push({id,old,value});
     }
     if(!hasCard&&!entry&&!direct)warning=true;
   }
   if(updates.size)await ChantGroups.update(database(),(all,_,latest)=>{
     const result=all.slice();
     for(const [id,{pair,old,value}] of updates){
       const live=livePair(latest,id);
       if(pair?!sameSource(live,pair):live){warning=true;continue}
       const idx=result.findIndex(e=>e.user===id);
       if(JSON.stringify(result[idx])!==JSON.stringify(old)){warning=true;continue}
       if(idx>=0)result.splice(idx,1);
       if(value)result.push(value);
       changed=true;
     }
     return result;
   });
   for(const {id,old,value} of local){
     const fresh=(await pairs(new Set([id]))).find(p=>p.u.id===id);
     if(value&&(!fresh||!sameSource(fresh,current.get(id)))||!value&&fresh&&!sameSource(fresh,current.get(id))||
        JSON.stringify(read(key(id)))!==JSON.stringify(old)){warning=true;continue}
     if(value)localStorage.setItem(key(id),JSON.stringify(value));
     else localStorage.removeItem(key(id));
     changed=true;
   }
   for(const [id,p] of staged)if(!sameSource(p,current.get(id)))staged.delete(id);
   if(changed)signalChange();
   return warning;
 }
 async function autoCards(user,assistant){
   const pair=(await pairs(new Set([user]))).find(p=>p.u.id===user&&p.a.id===assistant);
   if(!pair||(!pair.a.html&&!pair.u.html))return;
   const dir=await directory();
   const quotes=[...segments(pair.u,dir),...segments(pair.a,dir)].map(q=>q.quote);
   if(!quotes.length)return;
   if(!await allowedNow())throw Error('permission');
   await save(user,assistant,quotes,{manual:true});
 }

 async function groupProjection(){
   if(!database?.())return [];
   const entries=await ChantGroups.read(database())||[], result=[];
   let dir;
   const byId=new Map(entries.map(e=>[e.user,e]));
   for(const pair of await pairs(new Set(byId.keys()))){
     const entry=byId.get(pair.u.id);
     if(!entry||entry.assistant!==pair.a.id||entry.sig!==await groupVersion(pair))continue;
     const stable=new Map();
     for(const s of entry.spans){
       const row=s.sender==='user'?pair.u:pair.a;
       const when=s.timeStart===null?'':row.content.slice(s.timeStart,s.timeEnd);
       const at=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/.test(when)?Date.parse(when):null;
       if(row.html&&!stable.has(row))stable.set(row,idsOf(row,dir??=await directory()));
       const point=stable.get(row)?.get(s.group+':'+s.start+':'+s.end);
       const id=['shore-group',s.group,encodeURIComponent(row.id),point??[s.start,s.end,s.image??''].join(':')].join(':');
       result.push({id,group:s.group,speaker:s.speaker,via:s.via,text:row.content.slice(s.start,s.end),image:s.image===null?null:row.images[s.image],
          when,recordedAt:row.realAt,at:Number.isFinite(at)?at:null,sourceId:row.id,revision:entry.sig,archivedAt:entry.savedAt});
     }
   }
   return result;
 }
 async function groupChoices(){return Promise.all((await pairs()).reverse().map(async p=>({...p,revision:await groupVersion(p)})))}
 async function sources(id){
   const rows=await access?.(null,undefined,id);
   return adjacent(rows).filter(p=>id==null||p.u.id===id||p.a.id===id).reverse();
 }
 return {allowedNow,sources,directory,segments,beforeEdit,autoCards,version,groupVersion,toolName,definition,toolDefinition,visibleSource,attachmentImages,bind,save,afterCommit,projection,choices,groupChoices,groupProjection};
})();
