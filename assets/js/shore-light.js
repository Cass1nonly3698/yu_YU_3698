/* 探照灯 · offline candidate. No access to the application's storage, network or logger. */
(() => {
'use strict';
const DB='shore-light-v1', lifetime=7*86400000, cap=100;
const num=x=>Number.isSafeInteger(x)&&x>=0&&x<=2147483647?x:null;
const kind=n=>({tool_grep:'grep',fry_journal_find:'journal',fry_journal_write:'note',
    fry_journal_annotate:'note',family_calendar_find:'calendar',family_calendar_record:'calendar',
    family_calendar_propose:'calendar'}[n] || 'other');
// V numbers denote observed record incarnations, never a digest or proof of equal words.
function version(s,m){
    if(!m?.id||!num(m.no))return null;
    const seen=s.editions.get(m.no);
    if(seen&&seen.id===m.id&&seen.time===m.timestamp)return seen.v;
    if(s.editions.size>=4096)return null;
    const v=++s.next;
    s.editions.set(m.no,{id:m.id,time:m.timestamp,v});
    return v;
}
function copy(s,m){
    const entry=x=>({no:num(x?.no),v:version(s,x)});
    return {...entry(m),type:m.secondaryCompressed?'group':'leaf',
        children:m.secondaryCompressed&&Array.isArray(m.sourceMemories)?m.sourceMemories.slice(0,16).map(entry):[]};
}
const day=24*60*60*1000;
// A one-session generation never implies consent to resume.
function authorized(grant,now=Date.now()){
    return !!grant && typeof grant.token==='string' && /^\d+(?:\.\d+){3}$/.test(grant.token) &&
        Number.isSafeInteger(grant.since) && grant.since>0 && grant.since<=now &&
        grant.until===grant.since+day && now<grant.until;
}
const stamp=()=>Math.floor(Date.now()/60000)*60000;
// Only application-internal namespace IDs, never content, names, message IDs or request material.
async function partition(owner,branch){
    if(!owner||!branch)throw Error();
    const bytes=new TextEncoder().encode(JSON.stringify([owner,branch]));
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes),0,16),b=>b.toString(16).padStart(2,'0')).join('');
}
function open(sweepOnly){
    return new Promise((resolve,reject)=>{
        const q=indexedDB.open(DB,1);
        q.onupgradeneeded=()=>{
            if(sweepOnly){q.transaction.abort();return}
            q.result.createObjectStore('rounds',{keyPath:'id',autoIncrement:true}).createIndex('time','at');
            q.result.createObjectStore('eras');
        };
        q.onsuccess=()=>resolve(q.result);
        q.onerror=q.onblocked=e=>{e.preventDefault();e.stopPropagation();reject(Error())};
    });
}
// A generation check and the write are in the same transaction. A stale page cannot undo clear.
async function transact(op,scope,live,row){
    const db=await open(op==='sweep'||op==='resume');
    try{
        const execute=op=>new Promise((resolve,reject)=>{
            const tx=db.transaction(['rounds','eras'],'readwrite'), rows=tx.objectStore('rounds'), eras=tx.objectStore('eras');
            let result,denied=false;
            tx.onerror=e=>{e.preventDefault();e.stopPropagation();try{tx.abort()}catch{}};
            tx.onabort=()=>reject(Error());
            tx.oncomplete=()=>denied?reject(Error()):resolve(result);
            const safe=fn=>e=>{try{fn(e.target.result)}catch{tx.abort()}};
            if(op==='resume'||op==='stop'){
                eras.get(scope).onsuccess=safe(grant=>{
                    if(authorized(grant)&&op==='resume')result=grant;
                    else if(grant && ('until' in grant || 'since' in grant) && (!row||row===grant.token))eras.delete(scope);
                });
                return;
            }
            const expires=Date.now()-lifetime;
            rows.index('time').openKeyCursor(IDBKeyRange.upperBound(expires)).onsuccess=safe(c=>{
                if(c){rows.delete(c.primaryKey);c.continue();return}
                if(op==='sweep'){
                    eras.openCursor().onsuccess=safe(x=>{
                        if(!x)return;
                        if(x.value.at<=expires||('until' in x.value&&!authorized(x.value)))x.delete();
                        x.continue();
                    });
                    return;
                }
                if(op==='read'||op==='clear'){
                    result=[];
                    rows.openCursor(null,'prev').onsuccess=safe(x=>{
                        if(!x)return;
                        if(x.value.scope===scope){
                            if(op==='clear')x.delete();
                            else result.push(x.value);
                        }
                        x.continue();
                    });
                    if(op==='clear')eras.delete(scope);
                    return;
                }
                if(op==='begin'){
                    if(live()){
                        if('until' in row&&!authorized(row)){denied=true;return}
                        eras.put(row,scope);
                        eras.count().onsuccess=safe(n=>{
                            if(n<=cap)return;
                            let oldest,at=Infinity;
                            eras.openCursor().onsuccess=safe(x=>{
                                if(!x){if(oldest)eras.delete(oldest);return}
                                if(x.key!==scope&&x.value.at<at){at=x.value.at;oldest=x.key}
                                x.continue();
                            });
                        });
                    }
                    return;
                }
                eras.get(scope).onsuccess=safe(era=>{
                    if(!live()||row.data.at<=Date.now()-lifetime)return;
                    if(era?.token!==row.era || era.until!==row.until || (row.until&&!authorized(era))){denied=true;return}
                    if(row.id){
                        rows.get(row.id).onsuccess=safe(prev=>{
                            if(!prev||!live()||prev.scope!==scope)return;
                            rows.put({...row.data,scope,id:row.id});
                        });
                    }else{
                        rows.add({...row.data,scope}).onsuccess=safe(id=>{result=id});
                        rows.count().onsuccess=safe(n=>{
                            if(n<=cap)return;
                            rows.openKeyCursor().onsuccess=safe(x=>{if(x)rows.delete(x.primaryKey)});
                        });
                    }
                });
            });
        });
        if(op!=='clear')return await execute(op);
        // Enqueue both transactions together, even without Web Locks. Revoke even if
        // deleting observations aborts, and never clear a later start from another tab.
        const [stop,clear]=await Promise.allSettled([execute('stop'),execute('clear')]);
        if(stop.status==='fulfilled'||clear.status==='fulfilled')live();
        if(clear.status==='rejected')throw clear.reason;
        return clear.value;
    }finally{db.close()}
}
// Reserve the order of clear/start at admission, before a slow panel read or key derivation.
// No scope identifiers in lock names. IndexedDB still serializes transactions without Web Locks.
async function control(fn){
    return navigator.locks?.request ? navigator.locks.request(DB+'-control',fn) : fn();
}
function mount(getScope){
    let hide=()=>{}, active=null,queue=Promise.resolve(),failed=false,epoch=0,timer;
    const tasks=new WeakMap(), association=new Map();
    const pause=()=>{clearTimeout(expiryTimer);++epoch;active=null;association.clear()};
    function fault(s){
        if(s!==active)return;
        pause();failed=true;
        if(s?.until)revoke(s.scope,s.era);
    }
    const valid=s=>!!s&&s===active&&!suspended&&!expired(s)&&s.scope.every((x,i)=>getScope()[i]===x);
    function guarded(f,s=active){try{return f()}catch{fault(s)}}
    function job(f){queue=queue.then(f,f);return queue}
    function sweep(){
        job(async()=>{try{
            if(!indexedDB.databases || (await indexedDB.databases()).some(x=>x.name===DB))await transact('sweep');
        }catch{}});
        clearTimeout(timer);
        timer=setTimeout(sweep,60000);
    }
    let suspended=false,expiryTimer,channel;
    const clearing=new Map(), clearErrors=new Set(),stopping=new Map(),stopErrors=new Set();
    const tagOf=scope=>JSON.stringify(scope);
    const expired=s=>s?.until && (Date.now()<s.since||Date.now()>=s.until||performance.now()>=s.limit);
    function session(key,scope,grant){
        const next={key,scope,era:grant.token,editions:new Map(),next:0};
        if(grant.until){
            if(!authorized(grant))return;
            const left=grant.until-Date.now();
            Object.assign(next,{since:grant.since,until:grant.until,limit:performance.now()+left});
            expiryTimer=setTimeout(()=>{if(active===next)expire()},Math.max(1,left));
        }
        active=next;failed=false;
    }
    function expire(){
        if(!expired(active))return;
        const {key,era}=active;
        pause();
        // Expiry is enforced independently of this best-effort cleanup.
        transact('stop',key,null,era).catch(()=>{});
    }
    function remaining(){
        expire();
        return active?.until && valid(active)
            ? Math.max(0,Math.min(active.until-Date.now(),active.limit-performance.now())) : 0;
    }
    function state(){
        expire();
        const tag=tagOf(getScope());
        if(clearing.has(tag))return 'clearing';
        if(stopping.has(tag))return 'stopping';
        if(stopErrors.has(tag))return 'stop-failed';
        if(clearErrors.has(tag))return 'clear-failed';
        return failed?'failed':valid(active)?'on':'off';
    }
    function restore(){
        const scope=[...getScope()],tag=tagOf(scope),pin=epoch;
        const match=()=>pin===epoch&&!suspended&&tag===tagOf(getScope())&&!clearing.has(tag)&&
            !stopping.has(tag)&&!stopErrors.has(tag)&&!clearErrors.has(tag)&&!failed;
        if(!scope[0]||!scope[1]||!match()||(active&&!active.until))return;
        return job(async()=>{
            try{
                if(!match())return;
                const key=await partition(...scope);
                const grant=indexedDB.databases&&!(await indexedDB.databases()).some(x=>x.name===DB)
                    ? null : await transact('resume',key);
                if(!match())return;
                if(active?.until && active.era===grant?.token){expire();return}
                if(active)pause();
                if(authorized(grant))session(key,scope,grant);
            }catch{if(match()&&active)fault(active)}
        });
    }
    function changed(){try{channel?.postMessage(1)}catch{}}
    try{
        channel=new BroadcastChannel(DB+'-revoked');
        channel.onmessage=()=>{if(active?.until)restore()};
    }catch{}
    // app.js invokes pause synchronously on character/branch changes. The panel uses command().
    let currentTag=tagOf(getScope());
    function pauseScope(){
        hide();
        const next=tagOf(getScope());
        if(currentTag===next)return command('pause');
        currentTag=next;
        pause();failed=false;restore();
    }
    sweep();
    restore();
    window.addEventListener('pagehide',()=>{suspended=true;pause();hide()});
    window.addEventListener('pageshow',()=>{suspended=false;sweep();restore()});
    document.addEventListener('visibilitychange',()=>{expire();if(!document.hidden)restore()});
    function revoke(scope,token){
        const tag=tagOf(scope);
        if(stopping.has(tag))return stopping.get(tag);
        const task=control(async()=>transact('stop',await partition(...scope),null,token)).then(()=>{
            stopErrors.delete(tag);changed();
            if(!token&&tag===tagOf(getScope()))failed=false;
            return true;
        },()=>{stopErrors.add(tag);return false}).finally(()=>stopping.delete(tag));
        stopping.set(tag,task);
        return task;
    }
    async function command(op){
        expire();
        const scope=[...getScope()],tag=tagOf(scope),pending=clearing.get(tag);
        const start=op==='start'||op==='day';
        if(op==='clear'){
            if(pending)return pending;
            pause();
            // Pin the target now. Revocation survives an aborted deletion of observations.
            let revoked=false;
            const task=control(async()=>{
                const key=await partition(...scope);
                await transact('clear',key,()=>{revoked=true});
                stopErrors.delete(tag);
                changed();
            }).then(()=>{
                clearErrors.delete(tag);
                if(tag===tagOf(getScope()))failed=false;
                return true;
            },()=>{
                if(!revoked)stopErrors.add(tag);
                else {stopErrors.delete(tag);changed()}
                clearErrors.add(tag);
                return false;
            }).finally(()=>clearing.delete(tag));
            clearing.set(tag,task);
            return task;
        }
        if(op==='stop'||(op==='pause'&&active?.until)){
            if(pending)return pending;
            pause();
            return revoke(scope);
        }
        if(start&&(suspended||pending||stopping.has(tag)||stopErrors.has(tag)||clearErrors.has(tag)))return [];
        if(op==='day'&&active?.until)return command('read');
        if(op==='pause'||start)pause();
        const pin=epoch,match=()=>pin===epoch&&!suspended&&tag===tagOf(getScope());
        try{
            if(start){
                const since=Date.now();
                await control(async()=>{
                    const key=await partition(...scope);
                    if(!match())return;
                    const grant={token:crypto.getRandomValues(new Uint32Array(4)).join('.'),at:stamp()};
                    if(op==='day')Object.assign(grant,{since,until:since+day});
                    await transact('begin',key,match,grant);
                    if(match())session(key,scope,grant);
                    changed();
                });
            }
            return await job(async()=>{
                if(pending)await pending;
                if(stopping.has(tag))await stopping.get(tag);
                if(!match())return [];
                if(op==='read'&&indexedDB.databases&&!(await indexedDB.databases()).some(x=>x.name===DB))return [];
                const list=await transact('read',await partition(...scope));
                return match()?list:[];
            });
        }catch{if(match())fault(active);return []}
    }

    function store(r){
        const s=r.session;
        if(!valid(s)||r.data.at<=Date.now()-lifetime||r.pending)return;
        r.pending=true;
        job(async()=>{
            try{
                r.pending=false;
                if(!valid(s)||r.dropped)return;
                const id=await transact('put',s.key,()=>valid(s),{id:r.id,era:s.era,until:s.until,data:r.data});
                if(!r.id){r.id=id;r.dropped=!id}
            }catch{fault(s)}
        });
    }
    function frame(turn,depth,user){
        const session=active;
        if(!valid(session))return;
        let r=tasks.get(turn);
        if(!depth){
            r={session,data:{at:stamp(),packets:[],saved:[]},tools:new Map()};
            tasks.set(turn,r);
            if(user?.id){
                association.set(user.id,r);
                if(association.size>cap)association.delete(association.keys().next().value);
            }
        }
        if(!r||r.session!==session)return;
        // Objects are used transiently to verify actual final fragments. Only projected numbers reach store().
        const placed=[],found=[],denied=[],ordered=[],submitted=[];
        let sourceCount=null,ranking='off',overflow=false;
        const limit=96;
        function watch(f){return (...args)=>guarded(()=>{if(valid(session))return f(...args)},session)}
        return {
            count:watch(n=>{sourceCount=num(n)}),
            placed:watch(m=>{if(placed.length<limit)placed.push(m);else overflow=true}),
            candidates:watch(n=>{ranking=n?'unknown':'empty'}),
            skip:watch((m,why)=>{
                if(denied.length<limit)denied.push({no:num(m.no),why:['threshold','index','excluded'].includes(why)?why:'unknown'});
                else overflow=true;
            }),
            ranks:watch((list,k)=>{
                ranking='ranked';
                for(let i=0;i<Math.min(limit,list.length);i++)if(!list[i].chantSource)ordered.push({no:num(list[i].no),rank:i+1,why:i<k?'in':'limit'});
                if(list.length>limit)overflow=true;
            }),
            failed:watch(()=>{ranking='error'}),
            selected:watch(rows=>{for(const m of rows.slice(0,limit))if(!m.chantSource)found.push(m)}),
            raw:watch(source=>{if(source?.id){submitted.push(source);if(submitted.length>limit)submitted.shift()}}),
            reply:watch(id=>{if(id)r.reply=id}),
            response:watch((n,finish)=>{
                const last=r.data.packets.at(-1);
                if(last && !r.data.partial && last.layer===depth && (n>0 || (n===0&&finish==='stop'))){
                    last.response=n?'requested':'none';store(r);
                }
            }),
            packet:watch((messages,attempt)=>{
                if(r.data.packets.length>=24){r.data.partial=true;store(r);return}
                const out={phase:attempt>1?'retry':depth?'next':'first',layer:num(depth),seen:sourceCount,
                    response:'unknown',ranking,rank:ordered.concat(denied),paths:[],tools:[],partial:overflow};
                const paths=out.paths;
                const text=m=>typeof m.content==='string'?m.content:
                    Array.isArray(m.content)?m.content.filter(x=>x?.type==='text').map(x=>x.text).join('\n'):'';
                // Gemini may transport the user input as a synthetic tool result. It is not a tool execution.
                const wrappers=new Set();
                for(const m of messages)if(m.role==='assistant'&&Array.isArray(m.tool_calls)){
                    for(const call of m.tool_calls)if(call?.id&&call.function?.name==='read_user_input')wrappers.add(call.id);
                }
                const wrapped=m=>m.role==='tool'&&wrappers.has(m.tool_call_id);
                const inputs=messages.filter(m=>m.role==='user'||wrapped(m));
                const assistants=messages.filter(m=>m.role==='assistant').map(text);
                for(const m of placed){
                    const track=copy(session,m);
                    const head='[M'+track.no+']\n';
                    const full=head+m.summary;
                    const hits=assistants.filter(s=>s.includes(full));
                    track.check=hits.length===1&&track.no!==null&&m.summary?'full':'unknown';
                    paths.push(track);
                }
                // A final ID alone is insufficient. Compare the actual XML fragment emitted by the existing formatter.
                for(const m of found){
                    const item=copy(session,m);
                    const expected=window.RPHubContextUtils.appendEnhancedMemoryRecall([{role:'user',content:''}],[m])[0].content;
                    const f=expected.slice(expected.lastIndexOf('<memory_fragment '),expected.lastIndexOf('</memory_fragment>')+18);
                    item.type='search';
                    const escaped=JSON.stringify(f).slice(1,-1);
                    item.check=f.startsWith('<memory_fragment ')&&inputs.filter(x=>text(x).includes(wrapped(x)?escaped:f)).length===1?'full':'unknown';
                    paths.push(item);
                    for(const x of submitted){
                        if(m.sourceAssistantIds?.includes(x?.id)&&x.content&&assistants.filter(t=>t===x.content || (!t.includes('[M')&&t.includes(x.content))).length===1){
                            paths.push({type:'raw',no:item.no,v:item.v,children:[],check:'full'});break;
                        }
                    }
                }
                for(const message of messages){
                    if(message.role!=='tool'||wrapped(message))continue;
                    const t=r.tools.get(message.tool_call_id);
                    if(out.tools.length===24){out.partial=true;break}
                    out.tools.push(t?{...t}:{kind:'other',state:'unknown',cut:'unknown'});
                }
                r.data.packets.push(out);store(r);
            })
        };
    }
    function tool(turn,id,name,state,part,cut){
        const r=tasks.get(turn);
        if(!r||!valid(r.session)||r.tools.size>=48)return;
        const type=kind(name);
        r.tools.set(id,{seq:r.tools.size+1,kind:typeof type==='string'?type:'other',
            state:['ok','empty','error'].includes(state)?state:'unknown',
            part:['list','detail','page'].includes(part)?part:null,
            cut:cut===true?'yes':cut===false?'no':'unknown'});
    }
    function ticket(){
        const s=active;
        if(!valid(s))return;
        const touched=[];
        return {
            mark:m=>guarded(()=>{
                if(!valid(s)||m.chantSource||touched.length>=cap)return;
                const records=new Set((m.sourceUserIds||[]).map(id=>association.get(id)).filter(Boolean));
                for(const r of records){
                    if(!r.reply||!m.sourceAssistantIds?.includes(r.reply))continue;
                    if(touched.length>=cap)break;
                    touched.push({r,meta:copy(s,m)});
                }
            },s),
            end:ok=>guarded(()=>{
                if(!valid(s))return;
                for(const {r,meta} of touched){
                    if(r.data.saved.length>=24)continue;
                    r.data.saved.push({...meta,result:ok===true?'saved':ok===false?'failed':'unknown'});
                    store(r);
                }
                touched.length=0;
            },s)
        };
    }
    const api={pause:pauseScope,command,state,remaining,
        show:()=>{hide();restore();hide=openPanel(api)},
        frame:(...a)=>guarded(()=>frame(...a)),tool:(...a)=>guarded(()=>tool(...a)),ticket:()=>guarded(ticket)};
    return api;
}
// Styles and artwork stay inside the dialog. Variable data only goes through textContent.
function openPanel(api) {
    const dialog=document.createElement('dialog');
    dialog.setAttribute('aria-label','探照灯');
    dialog.style.cssText='margin:auto;border:0;padding:0;background:#fcfbfa;border-radius:20px;width:min(100%,520px);max-width:100vw;max-height:96dvh;overflow:hidden';
    const root=dialog.appendChild(document.createElement('div')).attachShadow({mode:'open'});
    root.innerHTML=`<style>
    *{box-sizing:border-box}main{--ink:#403c40;--rose:#a65374;--hint:#746b73;--mint:#376e68;--line:#ebe5e6;
    font:15px/1.52 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;color:var(--ink);background:#fcfbfa;
    padding:0 clamp(14px,4.6vw,24px) max(21px,env(safe-area-inset-bottom));overflow:auto;height:94dvh;overscroll-behavior:contain;
    overflow-wrap:anywhere;font-variant-numeric:tabular-nums;-webkit-text-size-adjust:100%;color-scheme:light}
    header,header div,nav,section,footer,h3{display:flex;align-items:center;gap:9px}
    h1,h2,h3,p{margin:0}h1,h2,h3,strong{font-weight:600}h1{font-size:21px;letter-spacing:1px}
    header{padding-top:8px;position:sticky;top:0;background:#fcfbfa;z-index:2;justify-content:space-between;min-height:63px}
    header div>span,h3 span{display:grid;place-items:center;color:var(--rose);border-radius:50%;background:#f5e3e9;width:33px;height:33px}
    .icon{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linejoin:round;stroke-linecap:round}
    button,select,summary{cursor:pointer;touch-action:manipulation;color:var(--rose);min-height:44px;font:inherit;font-weight:500;
    background:none;border:0;border-radius:12px;padding:8px 10px}button:focus-visible,summary:focus-visible{outline:2px solid var(--rose)}
    button:hover,button[aria-pressed=true]{background:#f5e3e9}
    header button{font-size:25px;width:44px;padding:0;color:var(--hint)}small{font-size:12px;color:var(--hint)}
    header small{border-left:1px solid #e3dbe2;padding-left:9px;font-size:13px}
    aside{position:relative;background:linear-gradient(115deg,#f8e8ec,#f5e1dc);border-radius:17px;overflow:hidden;padding:21px 8px 20px 17px;min-height:125px}
    aside svg{position:absolute;right:-5px;bottom:0;width:44%;height:100%}
    aside h2{font-size:19px;line-height:1.35;letter-spacing:.4px;margin:4px 0 7px}
    aside p,aside h2,aside strong{position:relative;max-width:64%}aside strong{color:#92516b;font-size:12px}
    aside p{font-size:13px;color:#63565d}
    footer{margin:9px 0;justify-content:space-between;font-size:14px}footer button:first-child{background:#f5e3e9;padding:10px 14px}
    footer button:disabled{opacity:.48;cursor:default}
    #clear-note:empty{display:none}
    select{width:100%;margin:5px 0 0;padding:9px 13px;background:white;border:1px solid #e9e0e4;color:var(--ink)}
    nav{gap:3px;flex-wrap:wrap;margin:8px 0}nav button{flex:1;padding:6px;min-width:62px;font-size:14px}
    article{margin-top:9px;background:white;border:1px solid var(--line);border-radius:16px;padding:0 15px}
    section{display:block;padding:14px 0}section+section{border-top:1px solid var(--line)}h3{font-size:16px;margin-bottom:6px}
    h3 span{width:28px;height:28px}h3 .icon{width:17px;height:17px}
    p{font-size:14px}p+p{margin-top:5px}.tip,article small{font-size:13px;line-height:1.58;color:var(--hint);display:block;margin-top:4px}
    .good{color:var(--mint);font-weight:500}.warn{color:var(--rose)}summary{padding:10px 0;font-size:14px}details p{font-size:13px}
    .repeat{color:#546789;margin:9px 0 4px;padding:10px 12px;background:#f1f4fa;border-radius:10px}
    #mode{display:flex;gap:3px;margin-top:14px;padding:3px;background:#f4efef;border-radius:14px}
    #mode button{flex:1;font-size:14px;color:var(--hint);padding:5px}
    #mode button[aria-pressed=true]{background:#fff;color:var(--rose);font-weight:600}
    #duration{margin-top:9px}#duration.running{color:var(--mint);font-size:15px;font-weight:600;margin-top:15px}
    #mode[hidden],#duration[hidden]{display:none}
    footer{gap:3px;white-space:nowrap}footer button,footer button:first-child{min-width:44px;padding:8px 6px}
    </style>
    <svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true">
<defs>
<linearGradient id="hill" x2="1" y2="1"><stop stop-color="#96819c"/><stop offset="1" stop-color="#626e88"/></linearGradient>
<linearGradient id="sea" x2=".3" y2="1"><stop stop-color="#bcc7d6"/><stop offset="1" stop-color="#8390ab"/></linearGradient>
<linearGradient id="beam"><stop stop-color="#fffbef" stop-opacity="0"/><stop offset="1" stop-color="#fffbef"/></linearGradient>
<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#e7dcec"/><stop offset=".66" stop-color="#fed8c3"/><stop offset="1" stop-color="#fff2dc"/></linearGradient>
<linearGradient id="fade"><stop stop-color="white" stop-opacity="0"/><stop offset=".43" stop-color="white"/></linearGradient>
<mask id="haze" maskUnits="userSpaceOnUse" x="0" y="0" width="170" height="160"><rect width="170" height="160" fill="url(#fade)"/></mask>
<symbol id="beacon" viewBox="0 0 170 160">
 <g mask="url(#haze)">
 <rect x="0" y="0" width="170" height="160" fill="url(#sky)"/>
 <circle cx="92" cy="97" r="28" fill="#fff7db" opacity=".93"/>
 <path fill="#e3bdbe" d="M0 109q36-1 49-4l17-6 12 3 12 6 12 2 22-7 20-10 17-1 13-5v28H0Z"/>
 <path fill="#e7a8a7" d="M111 110q21-4 27-7 17-10 34-6v20Z"/>
 <path fill="url(#sea)" d="M0 110H170V160H0Z"/>
 <path fill="#ffe2ca" opacity=".9" d="M51 110H131L94 113 110 115 84 116 108 119 75 121 109 124 64 126 83 129 63 131 88 132 43 136 71 138 25 141 78 134 52 130 76 125 46 124 86 118 67 115 85 113Z"/>
 <g fill="none" stroke="#fff6e8" stroke-width="1.3" stroke-linecap="round" opacity=".86"><path d="M48 113h27m38 1h9m-61 5h13m-32 3h10m0 7h18m-38 10h33m22-24h12m-30 7h16m-2 4h12m-35 8h36m-63 12h22m26-6h13m-11 11h37"/></g>
 <path fill="#766684" d="M107 117l8-13 9-4 17-1 12 3 6-1 11-5v64h-44l2-12-33-2-11-5 14-4 8-9 18-2-12-5-19-1z"/>
 <path fill="url(#hill)" d="M170 109l-20 8-25 5-15-2-10-2 14-7 10-1 14-5 11 2 21-9Z"/>
 <path fill="#4e5874" d="M170 114l-17 5-14 1-17 9-10 1-11 8-14 3 19 3 12 1 11 7-17 4-21 4h79Z"/>
 <path fill="none" stroke="#ffe0da" d="M83 142l25 4 8 1 11 4-32-2-16 2 17 1m-8-31h19l9 3M55 158l40-1 10-2"/>
 <path fill="url(#beam)" d="M124 47 0 10v77l124-37Z"/>
 <path d="M129 48l41-14v26l-41-9" fill="#fff8dc" opacity=".5"/>
 <g stroke="#664d6a" stroke-linecap="round" stroke-linejoin="round">
 <path d="M118 61l-7 46q16 4 32-2l-7-44Z" fill="#fff6ea" stroke-width="1.5"/>
 <path d="M132 62l3 45 8-2-7-44Z" fill="#d5bcc5" stroke="none"/>
 <path d="M116 74l21-6 2 11-25 6Zm-3 20 27-8 2 11-31 9Z" fill="#bb6278" stroke="none"/>
 <path d="M117 56h20v5h-20Z" fill="#85536b"/>
 <path d="M119 55V43h16v12" fill="#ffdf90"/>
 <path d="M115 43q3-7 12-10 8 3 12 10Z" fill="#994f68"/>
 <path d="M127 33v-5m-15 25h30m-29 0v4h28v-4m-25 0v4m22-4v4m-14-14v10m6-10v10" fill="none" stroke-width="1.3"/>
 <path d="M127 67v3m0 11v4m-2 20v-5q2-5 5 0v5" stroke-width="2.5" fill="#5a4865"/>
 <path d="M140 96h16v11h-16Z" fill="#fff5e3"/>
 <path d="M136 96l12-7 11 7Z" fill="#aa5367"/><path d="M148 100v3" stroke-width="2"/>
 </g>
 <circle cx="127" cy="48" r="3.7" fill="#fffbea"/>
 <g stroke="#8f6980" stroke-width="1.45" fill="none" stroke-linecap="round"><path d="M64 61q5-1 7 2 2-5 7-5m-24 11q3-1 5 2 2-4 5-4m23-45q4-1 6 2 1-4 5-4"/></g>
 <g fill="#fff9eb"><path d="M146 14l1 5 4 1-4 1-1 5-1-5-4-1 4-1Z"/><circle cx="111" cy="15" r="1.5"/><circle cx="76" cy="32" r="1.2"/><circle cx="158" cy="30" r="1.2"/></g>
 </g>
</symbol>
<symbol id="mark" viewBox="0 0 24 24"><path d="M10 3h4m-4 5h4l1.5 10h-7L10 8Zm-2-1h8l-4-4Zm-.5 4-5.5 2m14.5-2 5.5 2M7 7 2 6m15 1 5-1M4 21c3-3 5 2 8 0s5 2 8 0M9.6 14l5-2"/></symbol>

<symbol id="book" viewBox="0 0 24 24"><path d="M5 18V5a2 2 0 0 1 2-2h12v18H7a2 2 0 0 1 0-4h12M10 3v8l2-1.6 2 1.6V3"/></symbol>
<symbol id="find" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5m-14-11 2.5 2.5 4-4"/></symbol>
<symbol id="paper" viewBox="0 0 24 24"><path d="m3 10 18-7-7 18-3-8-8-3Zm8 3 10-10"/></symbol>
</defs></svg>
    <main><header><div><span><svg class="icon"><use href="#mark"/></svg></span><h1>探照灯</h1><small>仅本机</small></div>
    <button aria-label="关闭">×</button></header>
    <aside><svg preserveAspectRatio="xMaxYMax slice" viewBox="0 0 170 160"><use href="#beacon"/></svg>
    <strong></strong><h2></h2><p></p></aside>
    <div id="mode" role="group" aria-label="观察时长" hidden>
        <button id="single" type="button">单次观察</button>
        <button id="daily" type="button" aria-label="连续观察 24 小时">连续 24 小时</button>
    </div>
    <p id="duration" hidden></p>
    <footer></footer><p id="clear-note" role="status" aria-live="polite"></p><div id="rounds"></div><nav aria-label="切换请求包"></nav><div id="body"></div>
    <p class="tip" id="legend">只看开启后的记录。连续观察仅在原角色和分支恢复。全机最多 100 轮，保留 7 天。</p></main>`;
    const $=q=>root.querySelector(q);
    function add(el,tag,label,css){
        const n=document.createElement(tag);if(label!=null)n.textContent=label;
        if(css)n.className=css;el.append(n);return n;
    }
    function button(el,name,fn){const b=add(el,'button',name);b.type='button';b.onclick=fn;return b}
    const names={leaf:'逐轮',group:'二压',search:'检索',raw:'近期原话'};
    const phase={first:'首包',next:'续包',retry:'重试'};
    const why={in:'入选',limit:'超出名额',threshold:'低于门槛',index:'索引不可用',excluded:'不参与索引'};
    const status={saved:'已保存',failed:'保存失败',unknown:'未确认'};
    const tools={grep:'原话检索',journal:'手札',note:'手札记录',calendar:'日历',other:'其他工具'};
    const pages={list:'列表',detail:'详情',page:'翻页'};
    const outcomes={ok:'成功',empty:'无结果',error:'调用失败',unknown:'状态未知'};
    const code=m=>'M'+(m.no??'?'),version=m=>code(m)+(m.v?' · V'+m.v:' · 版本未知');
    const rank=x=>code(x)+(x.rank?' 第 '+x.rank+' 名':'')+' · '+(why[x.why]||'未知');
    const more=(host,label,lines)=>{
        if(!lines.length)return;
        const d=add(host,'details');add(d,'summary',label);
        for(const line of lines)add(d,'p',line);
    };
    let records=[],view=0,part=0,serial=0;
    function draw(){
        const rootBox=$('#body'),nav=$('nav'),r=records[view],p=r?.packets[part];
        rootBox.replaceChildren();nav.replaceChildren();
        const on=api.state()==='on';
        $('aside strong').textContent=api.state()==='failed'?'记录不可用':on?'正在观察 · 当前分支':'观察已暂停';
        $('aside h2').textContent=p?'第 '+(part+1)+' 包 · '+phase[p.phase]:'跟一条记忆走走';
        $('aside p').textContent=p?'能核对带了哪些来源，无法确认细节是否还在。':'只记来源和包序，不留聊天内容。';
        if(api.state()==='stop-failed'){
            $('aside strong').textContent='本页已暂停';
            if(!p)return;
        }
        if(api.state()==='clear-failed'){
            $('aside strong').textContent='清空未完成';
            if(!p)return;
        }
        if(api.state()==='failed')add(rootBox,'p','本机记录暂时不可用，聊天不受影响。请稍后重新开启。','warn');
        if(!p){add(rootBox,'p',on?'还没观察到请求。聊过后，点更新看看。':'开灯后，从下一轮开始记录。','tip');return}
        if(r.packets.length>1)r.packets.forEach((x,i)=>{
            const b=button(nav,(i+1)+' '+phase[x.phase],()=>{part=i;draw()});b.setAttribute('aria-pressed',String(part===i));
        });
        const card=add(rootBox,'article');
        function stage(symbol,label){
            const s=add(card,'section'),h=add(s,'h3');
            add(h,'span').innerHTML='<svg class="icon"><use href="#'+symbol+'"/></svg>';h.append(label);
            return (line,style)=>line?add(s,'p',line,style):s;
        }
        const saved=stage('book','记下了什么');
        if(r.saved.length)for(const m of r.saved){
            saved(names[m.type]+' '+version(m)+' · '+status[m.result],m.result==='saved'?'good':'warn');
            if(m.children.length)saved('来自 '+m.children.map(code).join('、'),'tip');
        }else{
            saved(p.seen===0?'组装时，已加载的记忆库里没有记录。':'这轮还没有逐轮或二压的保存回执。');
            saved('没有回执，不能判定保存失败。','tip');
        }
        const selected=stage('find','找到了什么');
        const chosen=p.rank.filter(x=>x.rank&&x.why==='in');
        if(p.rank.length){
            const all=p.rank.map(rank);
            if(chosen.length)selected('入选 · '+chosen.slice(0,3).map(x=>code(x)+' 第 '+x.rank+' 名').join('，')+(chosen.length>3?'…':''),'good');
            else selected(p.rank.slice(0,2).map(rank).join('，'));
            more(selected(),'看候选和落选原因（'+p.rank.length+'）',all);
        }
        if(p.ranking!=='ranked'||!p.rank.length)
            selected(({off:'未见排序记录',empty:'没有可用候选',error:'检索失败',unknown:'没有完整排名',ranked:'没有已知入选项'})[p.ranking],'tip');
        if(!p.tools.length && p.response!=='none')selected('本包没有工具回执。','tip');
        const prior=r.packets.slice(0,part);
        for(const t of p.tools){
            const again=t.seq&&prior.some(x=>x.tools.some(j=>j.seq===t.seq));
            selected([tools[t.kind],pages[t.part],outcomes[t.state],t.cut==='yes'?'片段截短':t.part==='list'?'仅预览':t.cut==='no'?'片段完整':'',again?'沿用':''].filter(Boolean).join(' · '),t.state==='error'?'warn':'');
        }
        selected(p.response==='none'?'这次回复未调用工具。':p.response==='requested'?'这次回复提出了工具请求。':'未见完整回复，是否又调用工具未知。','tip');
        const wire=stage('paper','最后带去什么');
        const seen=p.paths.filter(x=>x.check==='full'),unverified=p.paths.filter(x=>x.check!=='full');
        if(!seen.length)wire('这包没有可核实的摘要片段。');
        if(p.tools.length)wire('已带入 '+p.tools.length+' 份工具回执，具体内容未知。');
        for(const type of ['group','search','raw','leaf']){
            const rows=seen.filter(x=>x.type===type);
            if(!rows.length)continue;
            if(type==='group')for(const x of rows){
                wire('二压 '+version(x),'good');
                wire(x.children.length?'关联 '+x.children.map(code).join('、')+'，不能据此确认逐条内容。':'逐轮来源不详。','tip');
            }else{
                wire(names[type]+' · '+rows.slice(0,3).map(code).join('、')+(rows.length>3?' 等 '+rows.length+' 条':''),'good');
            }
        }
        const keys=new Map(),key=x=>x.no&&x.v?x.no+'-'+x.v:null;
        for(const m of seen)for(const x of [m,...m.children]){
            if(!key(x))continue;
            if(!keys.has(key(x)))keys.set(key(x),{source:code(x),items:new Set()});
            keys.get(key(x)).items.add(names[m.type]);
        }
        const overlap=[...keys.values()].filter(x=>x.items.size>1);
        if(overlap.length)wire('来源交叠 · '+overlap.map(x=>x.source+'（'+[...x.items].join('、')+'）').join('，')+'。不表示内容相同。','repeat');
        const repeat=seen.filter(m=>key(m)&&prior.some(q=>q.paths.some(x=>x.check==='full'&&x.type===m.type&&key(m)===key(x))));
        if(repeat.length)wire('随包再次带入 '+repeat.length+' 项 · '+repeat.slice(0,3).map(code).join('、')+(repeat.length>3?'…':''),'repeat');
        if(unverified.length)wire(unverified.length+' 项未在这包中完整核实。','tip');
        if(p.partial||r.partial)wire('记录达到上限，仅显示已核实部分。','warn');
        more(wire(),'核对各来源版本',p.paths.map(x=>names[x.type]+' '+version(x)+' · '+(x.check==='full'?'已核对':'未知')));
        add(rootBox,'p','包序以准备发送时为准。不能证明对方已收到、理解或采用。M 是记忆编号，V 仅区分本次开灯看到的记录版本。','tip');
    }
    let choice='start',busy=false,lastState='',clock;
    function duration(){
        const left=api.remaining?.()||0,on=api.state()==='on';
        const seconds=Math.ceil(left/1000);
        const time=[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60]
            .map(n=>String(n).padStart(2,'0')).join(':');
        $('#mode').hidden=on||busy||['clearing','stopping','stop-failed','clear-failed'].includes(api.state());
        $('#single').setAttribute('aria-pressed',String(choice==='start'));
        $('#daily').setAttribute('aria-pressed',String(choice==='day'));
        const tip=$('#duration');
        tip.className=left?'running':'tip';
        tip.textContent=left?'连续观察 · 剩余 '+time:
            on?'单次观察 · 切换角色、分支或重开即暂停。':
            choice==='day'?'仅限当前角色和分支。关闭岸后照常计时，重开继续。':'单次观察 · 切换角色、分支或重开即暂停。';
        tip.hidden=!on&&$('#mode').hidden;
    }
    function controls(bar){
        bar.replaceChildren();
        const state=api.state(),on=state==='on';
        const timed=on&&api.remaining?.()>0,retry=state==='stop-failed';
        const primary=retry?'重试停止':timed?'停止观察':on?'暂停观察':choice==='day'?'开启 24 小时':'开启观察';
        const action=retry||timed?'stop':on?'pause':choice;
        button(bar,primary,()=>refresh(action)).disabled=state==='clear-failed';
        button(bar,'更新',()=>refresh('read'));
        button(bar,'清空本分支',()=>refresh('clear'));
        if(busy||state==='clearing'||state==='stopping')for(const b of bar.children)b.disabled=true;
        lastState=state;
        duration();
    }
    for(const [selector,value] of [['#single','start'],['#daily','day']]){
        $(selector).onclick=()=>{if(!busy){choice=value;controls($('footer'))}};
    }
    async function refresh(op){
        const pin=++serial;
        const bar=$('footer'),picker=$('#rounds'),note=$('#clear-note');
        const result=api.command(op);
        note.textContent='';
        busy=op!=='read'||['clearing','stopping'].includes(api.state());
        if(busy)controls(bar);
        if(api.state()==='clearing'){
            records=[];picker.replaceChildren();$('nav').replaceChildren();$('#body').replaceChildren();
            $('aside strong').textContent='观察已暂停';
            $('aside h2').textContent='正在清空…';
            $('aside p').textContent='只清理本分支的观察记录。';
            note.className='tip';note.textContent='清空完成前无法开启观察。';
        }else if(api.state()==='stopping'){
            $('aside strong').textContent='正在停止…';
            note.className='tip';note.textContent='正在取消本分支的连续观察。';
        }
        const next=await result;
        if(pin!==serial||!dialog.open)return;
        busy=false;
        if(op!=='read')choice='start';
        records=op==='clear'?[]:op==='stop'?records:next;view=0;part=0;
        note.textContent='';
        if(api.state()==='stop-failed'){
            note.className='warn';
            note.textContent='已暂停本页，但未能取消自动恢复。请点「重试停止」。';
        }else if(api.state()==='clear-failed'){
            note.className='warn';
            note.textContent='清空未完成，原记录可能还在。请再点「清空本分支」重试。';
        }else if(op==='clear'&&next===true){
            note.className='good';note.textContent='本分支的观察记录已清空。';
        }else if(op==='stop'&&next===true){
            note.className='good';note.textContent='已停止连续观察，已有记录保留。';
        }
        picker.replaceChildren();
        controls(bar);
        if(records.length){
            const menu=add(picker,'select');menu.setAttribute('aria-label','选择观察轮次');
            records.forEach((r,i)=>menu.add(new Option((i?'往前 '+i+' 轮':'最新一轮')+' · '+r.packets.length+' 包',i)));
            menu.onchange=()=>{view=+menu.value;part=0;draw()};
        }
        draw();
    }
    function tick(){
        if(!dialog.open||busy||!lastState)return;
        if(lastState!==api.state()){
            if(api.state()==='stop-failed'||lastState==='stopping'){refresh('read');return}
            choice='start';
            $('#clear-note').textContent='';
            controls($('footer'));draw();
        }else if(api.remaining?.())duration();
    }
    if(api.remaining)clock=setInterval(tick,1000);
    const close=()=>{clearInterval(clock);serial++;records=[];dialog.remove()};

    $('header button').onclick=close;
    dialog.onclose=close;
    document.body.append(dialog);dialog.showModal();refresh('read');
    return close;
}

window.ShoreLight=Object.freeze({mount});
})();
