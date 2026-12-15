// One installation and one authenticated household. Session credentials stay outside RPHubDB and its vault.
window.ChantConnection=(()=>{
  const meta=document.querySelector('meta[name="chant-service"]');
  if(!meta?.content)return null;
  const origin=new URL(meta.content,location.origin).origin;
  if(!origin.startsWith('https://') && location.hostname!=='127.0.0.1')return null;
  const name='ChantAccess:'+new URL('./',location.href).pathname;
  let state, opening, calendarAccess=false;
  const bytes64=a=>btoa(String.fromCharCode(...a)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
  function storage(value){
    return new Promise((resolve,reject)=>{
      const request=indexedDB.open(name,1);
      request.onupgradeneeded=()=>request.result.createObjectStore('keys');
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const db=request.result,tx=db.transaction('keys',value?'readwrite':'readonly'),store=tx.objectStore('keys');
        const r=value?store.put(value,origin):store.get(origin);
        tx.oncomplete=()=>{db.close();resolve(value||r.result)};
        tx.onabort=()=>{db.close();reject(tx.error)};
      };
    });
  }
  const load=()=>opening ||= storage().then(v=>state=v||{});
  async function request(path,options={}){
    if(!/^\/chant-(api|social|family)\/[\w/-]+$/.test(path))throw Error('地址不正确。');
    await load();
    // Direct chat may use the same individually released facts as social, never the calendar.
    if(calendarAccess && options.method==='POST' && /^\/chant-api\/(dialogue(-photo)?|reply\/[\w-]+)$/.test(path) && main()){
      try{
        const consent=await api('/chant-api/sharing');
        if(consent.incoming && !consent.paused){
          const todayCalendar=await calendar(true);
          if(todayCalendar.length && main()){
            const json=JSON.stringify({...JSON.parse(options.body),todayCalendar:todayCalendar.slice(0,3)});
            if(new TextEncoder().encode(json).length<32768)options={...options,body:json};
          }
        }
      }catch{ /* No verified context. Send only the original message. */ }
    }
    const headers=new Headers(options.headers);
    headers.delete('X-Chant-Preview-Key');
    if(state.token)headers.set('Authorization','Bearer '+state.token);
    const response=await fetch(origin+path,{...options,cache:'no-store',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',headers});
    if(response.status===401)state.invalid=true;
    return response;
  }
  async function api(path,body,signal){
    const r=await request(path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:signal?{signal}:{});
    if(!r.ok)throw Error(r.status===401?'请先在这台手机上完成家庭配对。':r.status===409?'这次操作已经处理过了。请查看原来的结果。':
      r.status===429?'今天的可用额度已用完。':'这次没有完成，请检查配对和网络。');
    return r.json();
  }
  async function pair(code){
    const app=current();
    const localOwner=app?.currentCharacter?.uuid;
    if(!localOwner||app.activeStoryBranchId!=='main'||localStorage.getItem('rp_hub_full_backup_pending_v1'))throw Error('请在祁煜的主线页面配对。');
    await load();
    const token=state.pending||bytes64(crypto.getRandomValues(new Uint8Array(32)));
    state=await storage({...state,pending:token});
    const v=await api('/chant-family/pair',{code,token});
    if(state.family&&state.family!==v.family)throw Error('这台设备已经属于另一个家庭。');
    state=await storage({token,owner:localOwner,remoteOwner:v.owner,family:v.family});
    localStorage.setItem(name+':owner',localOwner);
    return v;
  }
  const owner=()=>state?.owner||localStorage.getItem(name+':owner');
  let verifying,entering;
  function session(signal){
    if(signal)return verifySession(signal);
    return verifying||=verifySession().finally(()=>{verifying=null});
  }
  async function verifySession(signal){
    const current=await api('/chant-family/session',undefined,signal);
    if(state.family!==current.family||state.remoteOwner!==current.owner)throw Error('这台设备的家庭资料不匹配。');
    calendarAccess=!!current.grants?.some(g=>g.kind==='calendar' && g.actor==='qi' && g.fields?.includes('date'));
    ChantGroups.configure(current.directory);
    return {...current,owner:state.owner};
  }
  async function reconcile(){
    const {removed}=await api('/chant-api/removed');
    await window.ChantHistory.reconcile(removed);
  }
  async function ensure(noPrompt=false){
    await load();
    if(state.token&&!state.invalid){
      try{
        return await (entering||=Promise.all([session(),api('/chant-api/removed')]).then(async ([s,r])=>{
          await window.ChantHistory.reconcile(r.removed);
          return s;
        }).finally(()=>{entering=null}));
      }catch(e){if(!state.invalid)throw e}
    }
    if(noPrompt)return null;
    const code=prompt('请确认当前是祁煜的主线，再输入家庭配对码。换手机时请用换机码。')?.trim();
    if(!code)return;
    await pair(code);
    await reconcile();
    return session();
  }
  async function subscribe(){
    if(!window.Notification||!navigator.serviceWorker)throw Error('请从主屏幕上的「岸」打开。');
    if(await Notification.requestPermission()!=='granted')throw Error('请先在手机设置里允许通知。');
    const access=await session();
    const script=new URL('./sw-push-v3.js',location.href),scope=new URL('./',script).href;
    const prior=await navigator.serviceWorker.getRegistration(scope);
    if(prior?.scope===scope&&prior.active&&prior.active.scriptURL!==script.href)throw Error('已有其他通知服务，请先检查原来的通知设置。');
    await navigator.serviceWorker.register(script,{scope,updateViaCache:'none'});
    const reg=await navigator.serviceWorker.ready;
    if(reg.scope!==scope||reg.active?.scriptURL!==script.href)throw Error('通知服务尚未就绪，稍后请再试。');
    const key=Uint8Array.from(atob(access.key.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
    const existing=await reg.pushManager.getSubscription();
    if(existing?.options.applicationServerKey&&bytes64(new Uint8Array(existing.options.applicationServerKey))!==access.key){
      throw Error('原来的通知仍在使用。请先核对家庭通知配置，原订阅已保留。');
    }
    const sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({applicationServerKey:key,userVisibleOnly:true});
    await api('/chant-family/subscribe',sub.toJSON());
    return true;
  }
  async function digest(s){return bytes64(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))))}
  const current=()=>document.querySelector('#app')?.__vue_app__?._container?._vnode?.component?.proxy;
  function main(){
    const app=current();
    return app?.currentCharacter?.uuid===owner()&&app.activeStoryBranchId==='main'&&!localStorage.getItem('rp_hub_full_backup_pending_v1')?app:null;
  }
  async function calendar(direct=false){
    if(!main())return [];
    const {grants}=await session();
    const result=[];
    const target=owner();
    const data=await CoupleCalendar.read(RPHubStorage.getMainDb());
    const index=CoupleCalendar.index(data,owner());
    const today=main()?.calendarClock?.()?.display?.localMinute?.slice(0,10);
    let occurrences;
    for(const g of grants.filter(g=>g.kind==='calendar')){
      if(direct && (g.actor!=='qi'||!g.fields.includes('date')))continue;
      const record=index.get(g.sourceId);
      if(record?.rev!==g.revision)continue;
      let event;
      if(CoupleCalendar.series(record)){
        if(!CoupleCalendar.validDate(today) || g.year && g.year!==Number(today.slice(0,4)))continue;
        occurrences??=CoupleCalendar.query(data,owner(),{from:today,to:today});
        const matching=occurrences.filter(e=>e.id===g.sourceId);
        if(matching.length!==1)continue;
        event=matching[0];
      }else event=CoupleCalendar.occurrence(record,g.year);
      if(!event || direct && (event.date!==today || event.status!=='已约定'))continue;
      const phase={'待确认':'计划中','已约定':g.postponedFromRevision?'已延期':'已确认','已取消':'已取消','已完成':'已发生'}[event.status];
      const facts={title:event.title,phase};
      if(g.fields.includes('date')&&event.date)facts.date=event.date;
      if(facts.date&&g.fields.includes('time')&&event.time&&event.zone)Object.assign(facts,{time:event.time,zone:event.zone});
      if(await digest(JSON.stringify(facts))===g.digest)result.push({actor:g.actor,sourceId:g.sourceId,revision:g.revision,facts});
    }
    return main() && target===owner()?result.slice(0,16):[];
  }
  // This queue is scoped to the local character. Raw turns and revision hashes never
  // leave the device. Only an acknowledged consent epoch can create a new item.
  const lifetime=72*3600000, pending=new Map();
  const lifeKey=()=>name+':life-v1:'+owner();
  const usable=g=>g?.incoming&&!g.paused&&g.generation;
  let work=Promise.resolve();
  function queue(fn){
    work=work.then(fn).catch(()=>{});
    return work;
  }
  function consent(){
    if(!main()||!owner()||document.hidden)return null;
    const ticket={};
    api('/chant-api/sharing').then(g=>{if(usable(g))ticket.epoch=g.generation}).catch(()=>{});
    return ticket;
  }
  function safe(m){
    return m?.id&&typeof m.content==='string'&&m.content.trim()&&!m.proactive&&!m.responseError&&
      !m.worldDiscussion&&!m.worldRecallSources?.length&&!m.hidden&&!m.deleted&&!m.secret&&!m.confidential&&
      !m.private&&!m.isPrivate&&!m.noSync&&!m.sensitive&&!m.imageAttachments?.length&&(!m.branchId||m.branchId==='main');
  }
  function pairSpec(rows,u,a){
    const i=rows.findIndex(m=>m?.id===u),x=rows[i],y=rows[i+1];
    if(i>=0&&x.role==='user'&&y?.id===a&&y.role==='assistant'&&safe(x)&&safe(y))
      return JSON.stringify([x.content,y.content]);
  }
  function readLocal(){
    try{const data=JSON.parse(localStorage.getItem(lifeKey()));if(Array.isArray(data))return data}catch{}
    return [];
  }
  function completed(ticket,u,a,withSummary=false){
    const spec=ticket?.epoch&&pairSpec(main()?.chatHistory||[],u,a);
    if(!spec||document.hidden)return;
    const rec={u,a,id:crypto.randomUUID(),epoch:ticket.epoch,at:Date.now(),topic:'daily',state:'unknown'};
    if(withSummary){
      pending.set(a,rec);
      if(pending.size>8)pending.delete(pending.keys().next().value);
    }
    queue(async()=>{
      rec.rev=await digest(spec);
      if(!withSummary)await transmit(rec);
    });
  }
  function forTurn(job){
    const a=job.sourceAssistantIds?.[0],rec=pending.get(a);
    if(!rec||job.sourceAssistantIds.length!==1||job.sourceUserIds?.length!==1||job.sourceUserIds[0]!==rec.u||
       job.worldDiscussion||!main()||job.characterId!==owner()||Date.now()-rec.at>=lifetime)return;
    pending.delete(a);
    return {prompt:'\n在正常总结之后另起一行写 [CHANT:主题:状态]，只看本轮两人已知、已发生、可分享的日常。主题从 daily（日常交流）、meal（饮食）、walk（散步）、home（居家）、work（工作）、trip（出行）、care（互相关心）、rest（休息）中选一个英文代号。状态仅在结尾明确时选 resting（正在睡觉或休息）、together（此刻在一起）、apart（明确分开），否则 unknown。勿将计划当成现状。任何保密、第三方隐私、假设、转述、其他世界或不宜分享的内容一律写 [CHANT:omit:unknown]。不写额外细节。',finish(summary){
      const match=summary.match(/(?:^|\n)\s*\[CHANT:(daily|meal|walk|home|work|trip|care|rest|omit):(resting|together|apart|unknown)\]\s*$/);
      const plain=summary.replace(/(?:^|\n)\s*\[CHANT:[^\n]*\s*$/,'').trim();
      if(plain&&main()&&job.characterId===owner()&&match?.[1]!=='omit'){
        const [,topic,state]=match||['','daily','unknown'];
        queue(()=>transmit({...rec,topic,state}));
      }
      return plain;
    }};
  }
  async function transmit(fresh){
    if(!main()||document.hidden||!owner())return;
    const key=lifeKey(), grant=await api('/chant-api/sharing');
    if(!grant.incoming){localStorage.removeItem(key);pending.clear();return}
    if(!usable(grant)||!main()||key!==lifeKey())return;
    const access=await session(),app=main();
    if(!app||key!==lifeKey())return;
    const items=[];
    for(const g of access.grants.filter(g=>g.kind==='life'&&g.actor==='qi')){
      if(items.length>=8)break;
      const item=app.chatHistory.find(m=>m.id===g.sourceId&&safe(m)&&['user','assistant'].includes(m.role));
      if(!item||item.content.length>360||await digest(item.content)!==g.digest)continue;
      items.push({sourceId:g.sourceId,revision:g.revision,excerpt:item.content});
    }
    const before=readLocal(),prev=grant.snapshot?JSON.parse(grant.snapshot):[];
    let kept=before.filter(r=>r.epoch===grant.generation&&r.at>Date.now()-lifetime);
    if(fresh&&fresh.epoch===grant.generation&&fresh.at>Date.now()-lifetime){
      kept=kept.filter(r=>r.u!==fresh.u&&r.a!==fresh.a);
      kept.push(fresh);
    }
    const valid=[];
    for(const r of kept){
      const spec=pairSpec(app.chatHistory,r.u,r.a);
      if(spec&&r.rev===await digest(spec))valid.push(r);
    }
    if(!main()||lifeKey()!==key||document.hidden)return;
    const rows=valid.sort((a,b)=>b.at-a.at).slice(0,8-items.length);
    const recent=rows.map(({id,at,topic,state})=>({id,at,topic,state}));
    const old=prev.filter(r=>r.kind==='daily').map(({id,at,topic,state})=>({id,at,topic,state}));
    // An empty new phone does not own a different installation's entries.
    if(!fresh&&!before.length&&old.length)return;
    if(JSON.stringify(old)!==JSON.stringify(recent)||JSON.stringify(items)!==JSON.stringify(prev.filter(r=>r.kind!=='daily'))){
      const result=await api('/chant-api/snapshot',{items,recent,previous:grant.source_version,generation:grant.generation});
      if(!result.updated)return;
    }
    if(rows.length)localStorage.setItem(key,JSON.stringify(rows));else localStorage.removeItem(key);
  }
  const sync=()=>queue(()=>transmit());
  let review;
  function afterSave(scope){
    if(scope===owner()&&main()&&readLocal().length){
      clearTimeout(review);
      review=setTimeout(()=>void sync(),700);
    }
  }
  return {owner,ensure,pair,subscribe,reconcile,api,request,calendar,sync,session,completed,consent,forTurn,afterSave};
})();
