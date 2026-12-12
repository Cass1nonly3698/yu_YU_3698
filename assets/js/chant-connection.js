// One installation and one authenticated household. Session credentials stay outside RPHubDB and its vault.
window.ChantConnection=(()=>{
  const meta=document.querySelector('meta[name="chant-service"]');
  if(!meta?.content)return null;
  const origin=new URL(meta.content,location.origin).origin;
  if(!origin.startsWith('https://') && location.hostname!=='127.0.0.1')return null;
  const name='ChantAccess:'+new URL('./',location.href).pathname;
  let state, opening;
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
    const headers=new Headers(options.headers);
    headers.delete('X-Chant-Preview-Key');
    if(state.token)headers.set('Authorization','Bearer '+state.token);
    const response=await fetch(origin+path,{...options,cache:'no-store',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',headers});
    if(response.status===401)state.invalid=true;
    return response;
  }
  async function api(path,body){
    const r=await request(path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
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
  async function session(){
    const current=await api('/chant-family/session');
    if(state.family!==current.family||state.remoteOwner!==current.owner)throw Error('这台设备的家庭资料不匹配。');
    ChantGroups.configure(current.directory);
    return {...current,owner:state.owner};
  }
  async function reconcile(){
    const {removed}=await api('/chant-api/removed');
    await window.ChantHistory.reconcile(removed);
  }
  async function ensure(){
    await load();
    if(state.token&&!state.invalid){
      try{const s=await session();await reconcile();return s}catch(e){if(!state.invalid)throw e}
    }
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
  async function calendar(){
    if(!main())return [];
    const {grants}=await session();
    const result=[];
    const data=await CoupleCalendar.read(RPHubStorage.getMainDb());
    const index=CoupleCalendar.index(data,owner());
    for(const g of grants.filter(g=>g.kind==='calendar')){
      const record=index.get(g.sourceId);
      if(record?.rev!==g.revision)continue;
      const event=CoupleCalendar.occurrence(record,g.year);
      if(!event)continue;
      const phase={'待确认':'计划中','已约定':g.postponedFromRevision?'已延期':'已确认','已取消':'已取消','已完成':'已发生'}[event.status];
      const facts={title:event.title,phase};
      if(g.fields.includes('date')&&event.date)facts.date=event.date;
      if(facts.date&&g.fields.includes('time')&&event.time&&event.zone)Object.assign(facts,{time:event.time,zone:event.zone});
      if(await digest(JSON.stringify(facts))===g.digest)result.push({actor:g.actor,sourceId:g.sourceId,revision:g.revision,facts});
    }
    return main()?result.slice(0,16):[];
  }
  async function sync(){
    if(!main()||document.hidden||!owner())return;
    const grant=await api('/chant-api/sharing');
    if(!grant.incoming||grant.paused)return;
    const access=await session(),app=main();
    if(!app)return;
    const items=[];
    for(const g of access.grants.filter(g=>g.kind==='life'&&g.actor==='qi')){
      if(items.length>=8)break;
      const item=app.chatHistory.find(m=>m.id===g.sourceId&&!m.worldDiscussion&&!m.proactive&&!m.responseError&&['user','assistant'].includes(m.role));
      if(!item||typeof item.content!=='string'||item.content.length>360||await digest(item.content)!==g.digest)continue;
      items.push({sourceId:g.sourceId,revision:g.revision,excerpt:item.content});
    }
    const text=items.length?JSON.stringify(items):null;
    if(!main()||text===grant.snapshot&&(!text||grant.expires>Date.now()+3600000))return;
    await api('/chant-api/snapshot',{items,previous:grant.source_version,generation:grant.generation});
  }
  return {owner,ensure,pair,subscribe,reconcile,api,request,calendar,sync,session};
})();
