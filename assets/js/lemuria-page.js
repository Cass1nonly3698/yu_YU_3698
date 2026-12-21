// V3 stationery is isolated from the chat theme and its global event handlers.
const {h,ref,onMounted,onBeforeUnmount}=Vue;
const S=window.LemuriaPost;
const art={12:'12',36:'11',98:'19',622:'16'};
for(const n of Object.keys(art))art[n]=new URL('../images/lemuria-v1/'+art[n]+'.webp',import.meta.url).href;
const stampNames={36:'翘尾巴',98:'落在你心上',622:'如愿以偿',12:'小螺邮差'};
const sha=s=>S.digest(new TextEncoder().encode(s));
const need=(v,msg)=>{if(!v)throw Error(msg)};
const reason=e=>e?.name==='QuotaExceededError'?'本机空间不够，请保留编辑，腾出空间后重试。':
    e?.name==='Error'&&/[\u4e00-\u9fff]/.test(e.message)?e.message:'未能确认保存结果，请保留编辑并重试。';

// Inert parsing only. Never render an imported fragment or evaluate its scripts.
// Card ranges refer to one normalized visible text, so manual and whole-card
// selections of the same passage identify the same original.
function visible(text){
    if(!/<[a-z][^>]*>/i.test(text))return {plain:text,cards:[]};
    const html=document.createElement('template');
    html.innerHTML=text;
    const frag=html.content;
    for(const el of frag.querySelectorAll('iframe[srcdoc]')){
        const f=document.createElement('template');f.innerHTML=el.getAttribute('srcdoc');el.replaceWith(f.content);
    }
    frag.querySelectorAll('script,style,template,head,title,link,meta,iframe,object,embed,svg,math,canvas,noscript,button,input,textarea,select,[hidden],[aria-hidden="true"]').forEach(el=>el.remove());
    for(const el of frag.querySelectorAll('[style]'))if(el.style.display==='none'||['hidden','collapse'].includes(el.style.visibility))el.remove();
    let plain='';
    const cards=[],block='article,section,div,main,p,blockquote,ul,ol,li,table,tr,header,footer,pre,h1,h2,h3,h4,h5,h6';
    function walk(node){
        for(const el of node.childNodes){
            if(el.nodeType===3){if(!el.data.trim()&&el.data.includes('\n')&&node!==frag)continue;plain+=el.data;continue}
            if(el.nodeType!==1)continue;
            if(el.tagName==='BR'){plain+='\n';continue}
            const boundary=el.matches(block);
            if(boundary&&plain&&!plain.endsWith('\n'))plain+='\n';
            const start=plain.length;
            walk(el);
            const end=plain.length-(plain.slice(start).match(/\n+$/)?.[0]?.length||0);
            if(el.matches('article,section,main,blockquote,table,div')&&end>start &&
                !cards.some(c=>c.start===start&&c.end===end))cards.push({start,end});
            if(boundary&&(plain.length===start||!plain.endsWith('\n')))plain+='\n';
        }
    }
    walk(frag);
    return {plain:plain.replace(/\n$/,''),cards:cards.sort((a,b)=>a.start-b.start||b.end-a.end)};
}
export default {
    props:{owner:String,bridge:Object,request:Object},emits:['back'],
    setup(p,{emit}){
        const host=ref(null);
        let dispose;
        onMounted(()=>{dispose=mount(host.value,p.bridge,p.owner,p.request,()=>emit('back'))});
        onBeforeUnmount(()=>dispose?.());
        return ()=>h('div',{ref:host,class:'lemuria-page'});
    }
};
const template=`<svg xmlns="http://www.w3.org/2000/svg" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true">
<defs>
<symbol id="conch" viewBox="0 0 64 60">
<g stroke="currentColor" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round" fill="none">
<path d="M43 49C35 59 20 59 10 49 1 40 0 25 7 15 13 6 23 2 34 3 51 4 62 18 61 35 61 43 57 50 52 51 48 52 46 48 43 49Z"/>
<path d="M43 49C52 37 47 20 34 17 22 14 12 22 13 33 14 43 24 48 32 43 39 39 38 30 33 27 28 24 22 27 22 32 22 35 25 38 28 36"/>
<path d="M43 49Q48 35 60.9 35M7 15Q14 16 18 21M20 5Q26 10 26 16.6M35 3Q37 10 34 17M49 8.5Q49 16 42 21.5M58.5 20.5Q54 27 46.5 29" stroke-width="2.55"/>
</g></symbol>
<symbol id="crest" viewBox="0 0 86 64">
<g fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="2.6" stroke-linecap="round">
<rect x="5" y="9" width="76" height="47" rx="5"/><path d="M7 11l15 13M79 11L64 24M7 54l15-13M79 54L64 41"/>
</g><use href="#conch" x="21" y="12" width="44" height="41.25"/></symbol>
<symbol id="pen" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.55"><path d="M13 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="m9 12 10-10 3 3L12 15l-4 1zM17 4l3 3"/></g></symbol>
<symbol id="lock" viewBox="0 0 20 20"><g fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3.5" y="8" width="13" height="10" rx="2"/><path d="M6 8V5.7a4 4 0 0 1 8 0V8m-4 4v3"/></g></symbol>
<symbol id="open" viewBox="0 0 20 20"><g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M2 8l8-6 8 6v9H2zM2 8l8 5 8-5"/></g></symbol>
<symbol id="x" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"/></symbol>
</defs></svg>
<div class="postal"><main>
<section class="cab" aria-label="小螺信箱">
<header class="crown">
<button class="info" aria-label="返回" data-act="back"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="m15 5-7 7 7 7"/></svg></button>
<svg class="logo" aria-hidden="true"><use href="#crest"/></svg>
<h1>小螺信箱</h1>
<button class="slot" data-act="write"><span><svg aria-hidden="true"><use href="#pen"/></svg><b id="tabTitle">写一封信</b></span></button>
</header>
<section class="door">
<nav aria-label="信件分类">
<button data-filter="all">全部</button><button data-filter="ready">待拆</button><button data-filter="sealed">封存</button><button data-filter="opened">已拆</button>
<button data-act="import" id="importBtn">＋ 收录</button></nav>
<div id="box"></div>
</section>
<footer><i></i>LEMURIA POST<i></i></footer>
</section>
<section class="desk" id="desk" aria-label="看信区"></section>
</main></div>
<dialog id="panel" aria-labelledby="headline"></dialog>
<div id="toast" role="status" hidden></div>
`;
function mount(host,bridge,owner,request,back){
    const root=host.attachShadow({mode:'open'}),desktop=matchMedia('(min-width:870px)');
    root.innerHTML=template;
    const style=document.createElement('link');
    style.rel='stylesheet';style.href=new URL('../css/lemuria-post.css?v=1',import.meta.url).href;
    root.prepend(style);
    const $=q=>root.querySelector(q),panel=$('#panel'),today=bridge.today;
    const state=a=>S.state(a,today());
    const db=bridge.db(),urls=new Map(),images=new Map();
    let letters=[],drafts=[],revision,focused,filter='all',view='',toastTimer,editing,review,picking;
    let locked=false,active=true,timer,day=today(),queue=Promise.resolve(),delayed,checkSource=null,discardFrom;
    const valid=()=>active&&bridge.live(owner);
    const ensure=()=>need(valid(),'已离开原主线，信箱没有继续写入。');

    const icon=id=>`<svg aria-hidden="true"><use href="#${id}"/></svg>`,conch=icon('conch');
    const esc=t=>String(t??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const fmt=d=>d?d.replaceAll('-','.'):'日期未详';
    const letterById=id=>letters.find(a=>a.id===id);
    const status=a=>`<span class="status ${state(a)} ${a.due&&state(a)==='ready'?'due':''}">${state(a)==='sealed'?icon('lock')+'封存至 '+fmt(a.due):a.wasOpen?icon('open')+'已拆阅':a.due?'到期可拆':'待拆阅'}</span>`;
    const feedback=s=>{clearTimeout(toastTimer);$('#toast').hidden=false;$('#toast').textContent=s;toastTimer=setTimeout(()=>$('#toast').hidden=true,2700)};
    function error(msg){const e=$('#warning');if(e){e.textContent=msg;e.scrollIntoView({block:'nearest'})}else feedback(msg)}
    function stamp(a,big=false){
    const n=a.stamp,tag=big?'button':'span';
    return `<${tag} ${big?'data-act="stamp" aria-label="放大邮票"':'role="img"'} class="postage"><img alt="${stampNames[n]} · ${n}" src="${art[n]}"></${tag}>`
    }
    function postmark(a){
    const date=a.day?fmt(a.day):'';
    return `<svg class="postmark" viewBox="0 0 140 76" fill="none" stroke="currentColor" aria-hidden="true">
    <g stroke-width="1.45"><circle cx="38" cy="38" r="34"/><circle cx="38" cy="38" r="30.8" stroke-width=".9"/><path d="M6 29h64M6 47h64"/></g>
    <g stroke="none" fill="currentColor" text-anchor="middle" font-family="Georgia,serif" font-weight="bold"><text x="38" y="24" font-size="8.1" letter-spacing=".6">LEMURIA</text><text x="38" y="41.8" font-size="10.7">${date}</text><text x="38" y="59" font-size="9" letter-spacing="2">POST</text></g>
    <g stroke-width="1.65">${[24,32,40,48].map(y=>`<path d="M74 ${y}q10-6 21 0t22 0t21 0"/>`).join('')}</g></svg>`
    }
    const title=a=>esc(a.title||'给'+a.to+'的信');
    function card(a){return `<button class="letter t${a.stamp}" data-id="${a.id}" aria-current="${a.id===focused}">${status(a)}<strong>${title(a)}</strong><span class="who">${esc(a.from)} 寄给 ${esc(a.to)}</span><time class="day">${fmt(a.day)}</time>${stamp(a)}${postmark(a)}</button>`}
    function envelope(a){return `<div class="envelope t${a.stamp}"><strong>${title(a)}</strong><div class="dest">${esc(a.from)}　寄给　${esc(a.to)}</div><time class="day">${a.day?fmt(a.day):'写信日未详'}</time>${stamp(a,true)}${postmark(a)}<div class="bars"></div></div>`}
    const label=a=>state(a)==='sealed'?'提前看看，保留封存':a.wasOpen?'再读一遍':'拆开这封信';
    const headline=t=>`<div class="overline">${t}</div>`;
    function stage(a,desk=false){
    return `<div class="stage">${desk?headline('LEMURIA POST'):''}${envelope(a)}${status(a)}
    <p class="small">${a.wasOpen?(a.opened?'第一次拆信于 '+fmt(a.opened):'首次拆信日未详'):state(a)==='sealed'?'提前看看，约定那天还可以一起拆。':a.due?'约好在 '+fmt(a.due)+' 拆开':'信还封着，等你来拆。'}</p>
    <div style="margin:19px 0 6px"><button class="waxBtn" data-act="read"><span class="wax">${conch}</span>${label(a)}</button></div>
    </div>`
    }
    const empty=()=>`<div class="empty"><img alt="小螺邮差" src="${art[12]}">${{ready:'没有待拆的信',sealed:'没有封存的信',opened:'还没有拆过信',all:'还没有信'}[filter]}</div>`;
    function render(){
     const show=letters.filter(a=>filter==='all'||filter===state(a));
     // A midnight filter change must never substitute the next envelope under a tap.
     if((!panel.open||!letterById(focused))&&!show.some(a=>a.id===focused))focused=show[0]?.id;
     root.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.filter===filter));
     $('#box').innerHTML=show.length?show.map(card).join(''):empty();
     $('#tabTitle').textContent=drafts.some(a=>a.kind==='write')?'继续写信':'写一封信';
     $('#importBtn').textContent=drafts.some(a=>a.kind!=='write')?'＋ 续录':'＋ 收录';
     $('#desk').innerHTML=focused?stage(letterById(focused),true):headline('LEMURIA POST');
    }
    function modal(page,h,s){
     view=page;panel.innerHTML=`<div class="panelTop"><h2 id="headline">${h}</h2><button class="close" aria-label="关闭" data-act="close">${icon('x')}</button></div>${s}<div id="warning" role="alert" class="warn" style="padding-inline:18px"></div>`;
     if(!panel.open)panel.showModal();
     panel.scrollTop=0;
    }
    const btn=(a,t,soft=false)=>`<button type="button" class="${soft?'lite':'bttn'}" data-act="${a}">${t}</button>`;
    function seeEnvelope(){const a=letterById(focused);modal('env','看信封',`<div class="pad">${stage(a)}</div>`)}

    const fresh=kind=>({owner,id:crypto.randomUUID(),kind,draft:true,photos:[],stamp:S.stamp(),stampVersion:1,
        attached:kind!=='write',operator:bridge.operator(),reader:'',from:kind==='write'?bridge.operator():'',
        to:'',title:'',day:kind==='write'?today():'',mode:'now',due:'',opened:'',wasOpen:false,source:null,
        body:'',collectedAt:0,replaces:''});
    const photo=id=>urls.get(id);
    function release(){
        for(const url of urls.values())URL.revokeObjectURL(url);
        urls.clear();images.clear();
    }
    async function loadImages(a,verify=false){
        if(!a.photos.length)return;
        const pool=await S.read(db,S.media);
        for(const id of a.photos){
            const image=pool?.[id];
            need(image && await S.digest(image.bytes)===id,'随信照片没有读完整，请重开信箱核对。');
            ensure();
            if(!verify&&!urls.has(id))urls.set(id,URL.createObjectURL(new Blob([image.bytes],{type:image.type})));
        }
    }
    function adopt(book){
        revision=book.revision;letters=book.items.filter(a=>!a.draft);drafts=book.items.filter(a=>a.draft);
    }
    async function change(op,check){
        ensure();
        const id=await S.mutate(db,owner,revision,()=>valid()&&(!check||check()),op);
        const result=await S.list(db,owner),stored=result.items.find(a=>a.id===id);
        ensure();
        if(op.item){
            need(stored && JSON.stringify(stored)===JSON.stringify(op.item),'信件状态已变化，请重开信箱核对。');
            if(!stored.draft)await loadImages(stored,true);
        }
        if(op.action==='discard')need(!stored,'草稿没有移除，请重试。');
        adopt(result);return stored;
    }
    function shut(){
        clearTimeout(delayed);editing=null;review=null;checkSource=null;picking=null;view='';
        panel.close();panel.replaceChildren();release();
    }
    async function run(fn){
        if(locked||!active)return;
        locked=true;
        try{await fn()}catch(e){if(active)error(reason(e))}
        finally{locked=false}
    }
    async function openLetter(){
        let a=letterById(focused);
        const latest=await S.list(db,owner);
        ensure();
        need(latest.revision===revision&&a,'信箱有了变化，请重新进入。');
        await loadImages(a);
        if(state(a)==='ready'){
            a=await change({action:'open',id:a.id,today:today()});
            need(a?.wasOpen,'未记录拆信日，请再打开一次。');
            render();
        }
        const peek=!a.wasOpen;
        modal('reader',peek?'提前看看':'读信',`${peek?'<div class="notice">仍在封存中，这次不记拆信日。</div>':''}
            <article class="reading">${headline('LEMURIA POST')}<h3>${title(a)}</h3>
            <div class="meta">${esc(a.from)} 写给 ${esc(a.to)}<br>${a.day?fmt(a.day):'写信日未详'}</div>
            <div class="readbody" dir="auto">${esc(a.body)}</div>
            ${pictures(a)}<svg class="readfoot"><use href="#conch"/></svg>
            <p class="small">${a.due?'约定拆信日 '+fmt(a.due)+'<br>':''}${a.wasOpen?(a.opened?'首次拆信日 '+fmt(a.opened):'首次拆信日未详'):'仍在封存中'}
            ${a.reader?'<br>'+esc(a.reader)+' 朗读':''}</p>
            <div class="actions">${a.source?btn('locate','回到原信',true):''}${btn('close',peek?'放回信封':'收好这封信')}</div></article>`);
        focused=a.id;
    }
    const pictures=a=>a.photos.map((id,i)=>`<img class="photo" alt="随信照片 ${i+1}" src="${photo(id)}">`).join('');
    function choose(){
        const pending=drafts.filter(d=>d.kind!=='write');
        modal('import','收录家书',`<div class="pad choices">${pending.map(d=>`<button class="resume" data-resume="${d.id}">继续收录 · ${esc(d.title||d.from||'未署名的信')}</button>`).join('')}
            ${drafts.some(d=>d.kind==='import')?'':'<button data-act="paste"><b>粘贴原信</b><span>可以记下已经拆过的旧信。</span></button>'}
            <p class="small">收录聊天里的信，请在主线原消息下轻点信封。</p></div>`);
    }
    async function pick(s){
        const row=await bridge.source(s);
        ensure();
        need(row.version===s.version,'原消息已改动，请从聊天重新选取。');
        const {plain,cards}=visible(row.text);
        need(plain.trim(),'消息中没有能收录的文字。');
        picking={plain,s,row,cards};
        modal('pick','从主线收录',`<div class="pad"><p class="small">只选已经写完的原信和落款。一次收一封，旁白留在聊天里。</p>
            <div class="controls">${btn('all','整段文字',true)}${cards.map((_,i)=>`<button class="lite" data-card="${i}">整卡${cards.length>1?' '+(i+1):''}</button>`).join('')}</div>
            <textarea readonly id="pick" aria-label="选择原信文字"></textarea>
            <div class="actions">${btn('range','收录选中文字')}</div></div>`);
        $('#pick').value=plain;
    }
    async function select(start,end){
        const {plain,s,row}=picking;
        const body=plain.slice(start,end);
        need(body.trim(),'请先选中一封完整的信。');
        const source={...s,start,end,selection:await sha(body)};
        ensure();need(row.current(),'原消息已改变，请重新选取。');
        const related=[...drafts,...letters].filter(a=>a.source&&S.match({id:s.id,role:s.role},a.source));
        // Only an exact selection in the same revision identifies a stored range.
        // In a different revision even identical text may belong to a second letter.
        const same=related.find(a=>S.sourceKey(a.source)===S.sourceKey(source));
        if(same){
            need(same.source.selection===source.selection&&same.body===body,'选段与原信不一致，请重新核对。');
            return same.draft?resume(same):showExisting(same);
        }
        const updating=new Set(related.filter(a=>a.replaces).map(a=>a.replaces));
        const previous=related.filter(a=>a.source.version!==source.version&&!updating.has(a.id));
        checkSource=row.current;
        editing={...fresh('story'),source,body,reader:row.reader||''};
        if(!previous.length)return compose(editing);

        // An earlier text that is still present can be the opening of a longer
        // letter. Use similarity only to order choices, never to decide a write.
        const rank=a=>{
            if(a.body===body)return 0;
            if(body.includes(a.body)||a.body.includes(body))return 1;
            return plain.includes(a.body)?3:2;
        };
        previous.sort((a,b)=>rank(a)-rank(b)||Math.abs(a.source.start-start)-Math.abs(b.source.start-start));
        const [one]=previous;
        if(previous.length===1&&!one.draft&&one.body===body&&one.source.selection===source.selection&&
           plain.indexOf(body)===plain.lastIndexOf(body))return showExisting(one);
        // Distinguish same-title drafts before the first action that can rebind
        // a source. Only read media for this message. Closed letters stay closed.
        const order=new Map();
        const revisions=new Map();
        for(const a of previous){
            if(!revisions.has(a.source.version))revisions.set(a.source.version,[]);
            revisions.get(a.source.version).push(a);
        }
        for(const group of revisions.values())if(group.length>1){
            group.sort((a,b)=>a.source.start-b.source.start||a.source.end-b.source.end);
            group.forEach((a,i)=>order.set(a.id,'原文第 '+(i+1)+' 处'));
        }
        const preview=a=>a.draft||a.wasOpen;
        const refs=new Set(previous.filter(preview).flatMap(a=>a.photos));
        if(refs.size){
            await loadImages({photos:[...refs]});
            need(row.current(),'原消息已改变，请重新选取。');
        }
        const option=a=>{
            const sameText=a.body===body;
            const label=a.draft?(a.replaces?'更新草稿':'草稿'):'已收录';
            const caption=[order.get(a.id),a.from||'未署名',a.to?'写给 '+a.to:'',a.title,a.photos.length?a.photos.length+' 张照片':''].filter(Boolean);
            return `<section data-choice="${a.id}"><div class="line"></div><p class="small" style="overflow-wrap:anywhere">${label} · ${esc(caption.join(' · '))}</p>
                ${sameText?'<p class="small">这段原文没有变化。</p>':'<div class="previewbody">'+esc(a.body)+'</div>'}
                ${preview(a)&&a.photos.length?`<div style="display:flex;gap:8px;flex-wrap:wrap">${a.photos.map((id,i)=>
                    `<img class="thumb" loading="lazy" alt="${order.get(a.id)||label} · 随信照片 ${i+1}" src="${photo(id)}">`).join('')}</div>`:''}
                <div class="actions">${a.draft?
                    btn('close','保留草稿',true)+'<button class="bttn" data-rebind="'+a.id+'">用这段原文更新草稿</button>':
                    '<button class="lite" data-keep="'+a.id+'">保留原信</button><button class="bttn" data-replace="'+a.id+'">用新版核对</button>'}
                </div></section>`;
        };
        // Keep unrelated changes out of the way when a passage matches exactly.
        const primary=[],others=[];
        for(const a of previous){
            if(one.body===body ? a.body===body : rank(a)<3)primary.push(a);
            else others.push(a);
        }
        modal('compare','核对原消息',`<div class="pad">
            <p class="small">这次选取的原文</p><div class="previewbody">${esc(body)}</div>
            ${primary.map(option).join('')}
            ${others.length?`<details><summary class="link">同条消息里的其他信件（${others.length}）</summary>${others.map(option).join('')}</details>`:''}
            <div class="actions">${btn('another','这是另一封信',true)}</div></div>`);
    }
    async function verifySelection(item){
        const {source:s,body}=item;
        const row=await bridge.source(s,true);
        ensure();
        need(row.version===s.version&&visible(row.text).plain.slice(s.start,s.end)===body&&
            await sha(body)===s.selection&&row.current(),'原信已改动，请回到原消息重新核对。');
        return row.current;
    }
    async function reconcileSelection(id,isDraft){
        const a=(isDraft?drafts:letters).find(item=>item.id===id);
        const {source,body}=editing;
        need(view==='compare'&&a?.source&&a.source.version!==source.version&&
            S.match(source,a.source)&&a.owner===owner,'请回到原消息重新选择。');
        await loadImages(a);
        checkSource=await verifySelection(editing);
        const next={...a,source,body,photos:[...a.photos]};
        if(isDraft){
            // Only the explicit choice from the new selection may rebind the
            // existing draft. Commit together with its metadata or keep it intact.
            await change({id:a.id,item:next,images},checkSource);
            compose(next);
        }else{
            compose({...next,id:editing.id,replaces:a.id,draft:true,wasOpen:false,
                opened:a.mode==='past'?a.opened:'',collectedAt:0});
        }
    }
    function showExisting(a){
        shut();filter='all';focused=a.id;render();seeEnvelope();
    }
    async function resume(a){
        if(a.source){
            try{
                const row=await bridge.source(a.source);
                need(row.version===a.source.version && visible(row.text).plain.slice(a.source.start,a.source.end)===a.body,
                    '原消息已变，请重新选取。');
                checkSource=row.current;
            }catch{
                editing=a;
                modal('stale','原消息已变化',`<div class="pad">这份草稿不能直接收录，请从原消息重新选取。<div class="previewbody">${esc(a.body)}</div><div class="actions">${btn('close','保留草稿',true)}${btn('discardAsk','舍弃草稿')}</div></div>`);return;
            }
        }
        await loadImages(a);compose({...a,photos:[...a.photos]});
    }

    function saveDraft(){
        clearTimeout(delayed);
        const item=structuredClone(editing),check=checkSource;
        const task=queue.then(async()=>{
            if(JSON.stringify(drafts.find(d=>d.id===item.id))!==JSON.stringify(item))
                await change({id:item.id,item,images},check);
            if($('#draftmsg'))$('#draftmsg').textContent='草稿已存到本机';
        });
        queue=task.catch(()=>{});
        return task;
    }
    function snapshot(){
        const f=$('#form');
        if(!f)return;
        Object.assign(editing,Object.fromEntries(new FormData(f)));
        if(editing.mode!=='later')editing.due='';
        if(editing.mode!=='past')editing.opened='';
    }
    function schedule(){
        snapshot();clearTimeout(delayed);
        $('#draftmsg').textContent='正在保存草稿…';
        delayed=setTimeout(()=>saveDraft().catch(e=>{
            if($('#draftmsg'))$('#draftmsg').textContent='草稿尚未保存';
            error(reason(e));
        }),240);
    }
    function compose(d){
        editing=d;review=null;
        const write=d.kind==='write',story=d.kind==='story';
        const inp=(name,label,placeholder='',type='text',extra='')=>`<label>${label}<input type="${type}" name="${name}" value="${esc(d[name])}" placeholder="${placeholder}" ${extra}></label>`;
        modal('form',write?'写一封信':story?'核对主线原信':'收录原信',`<form class="pad form" id="form" autocomplete="off">
            <div class="row">${inp('from','写信人','可联名','text','required maxlength="60"')}${inp('to','收信人','写给谁','text','required maxlength="60"')}</div>
            ${story?inp('reader','朗读者 · 可留空','没人代读可留空','text','maxlength="60"'):''}
            ${inp('title','题字','选填','text','maxlength="90"')}
            <label>${write?'正文':'原信和落款'}<textarea rows="5" name="body" required ${story?'readonly':''} placeholder="${write?'我想在今天，给你写一封信……':'粘贴原文，保留空行与署名。'}"></textarea></label>
            <label class="attach" tabindex="0">＋ 随信照片<input hidden type="file" accept="image/png,image/jpeg,image/webp" id="photos" multiple></label>
            <div id="photoList"></div>
            <div class="row">${inp('day',write?'写信日':'原日期 · 可留空','','date',`max="${today()}" ${write?'required':''}`)}
            <label>何时拆信<select name="mode"><option value="now">现在可拆</option><option value="later">约定日期拆</option>${write?'':'<option value="past">已拆过的信</option>'}</select></label></div>
            <div class="more" id="later">${inp('due','封存至','','date',`min="${today()}" required`)}</div>
            <div class="more" id="past">${inp('opened','第一次拆信 · 不记得可留空','','date',`max="${today()}"`)}</div>
            ${story?'<label class="verify"><input type="checkbox" id="complete" required>已核对完整原信，未把写信约定和旁白收进来</label>':''}
            <div class="line"></div><p class="small" id="draftmsg">草稿只保存在本机。</p>
            <div class="actions">${btn('draft','存草稿',true)}<button class="bttn" type="submit">${write?'装进信封':'核对原信'}</button></div>
            <button type="button" class="link" data-act="discardAsk" style="display:block;margin:10px auto 0">舍弃草稿</button>
            </form>`);
        const f=$('#form');
        f.elements.mode.value=d.mode;f.elements.body.value=d.body;
        function sync(){
            for(const k of ['later','past']){
                const el=$('#'+k);
                el.hidden=f.elements.mode.value!==k;el.querySelector('input').disabled=el.hidden;
            }
        }
        if(d.replaces){
            f.elements.mode.disabled=true;f.elements.due.readOnly=true;f.elements.opened.readOnly=true;
            f.elements.due.removeAttribute('min');
        }
        sync();photoRow();
        f.oninput=e=>{if(e.target.id==='photos')return;sync();schedule();$('#warning').textContent=''};
        f.elements.mode.onchange=()=>{sync();schedule()};
        $('#photos').onchange=e=>{
            const files=Array.from(e.target.files);e.target.value='';
            run(async()=>{
                for(const file of files){
                    need(['image/png','image/jpeg','image/webp'].includes(file.type)&&file.size<=15*1024*1024,
                        '请选择 15 MB 内的 JPG、PNG 或 WebP 照片。');
                    const bytes=new Uint8Array(await file.arrayBuffer()),id=await S.digest(bytes);
                    const url=URL.createObjectURL(file),img=new Image();
                    try{
                        img.src=url;await img.decode();ensure();
                        if(!urls.has(id)){urls.set(id,url);images.set(id,{bytes,type:file.type})}
                        d.photos.push(id);photoRow();snapshot();await saveDraft();
                    }finally{if(urls.get(id)!==url)URL.revokeObjectURL(url)}
                }
            });
        };
        f.onsubmit=e=>{
            e.preventDefault();
            run(async()=>{
                snapshot();
                need(d.from.trim()&&d.to.trim()&&d.body.trim(),'请写好写信人、收信人和正文。');
                need(!d.opened||!d.day||d.opened>=d.day,'首次拆信日不能早于写信日。');
                if(story)need($('#complete').checked&&await sha(d.body)===d.source.selection,'请重新核对选中的原信。');
                f.inert=true;
                try{await saveDraft();review=d;confirmLetter()}finally{f.inert=false}
            });
        };
    }
    function photoRow(){
        $('#photoList').innerHTML=editing.photos.map((id,i)=>`<div class="controls"><img class="thumb" src="${photo(id)}" alt="随信照片">
            <button type="button" class="link" data-remove="${i}">移除照片 ${i+1}</button></div>`).join('');
    }
    function confirmLetter(){
        const d=review,write=d.kind==='write';
        modal('review',write?'封好这封信':'确认收录',`<div class="pad stage">
            <div class="coverPreview">${envelope(d)}</div>
            <p class="small">${d.mode==='past'?'已拆过 · '+fmt(d.opened):d.due?'约定 '+fmt(d.due)+' 拆信':'入箱后即可拆阅'}${d.photos.length?' · '+d.photos.length+' 张照片':''}</p>
            <details style="text-align:left;margin-top:12px"><summary class="link">再读一遍原文</summary><div class="previewbody">${esc(d.body)}</div>${pictures(d)}</details>
            <div class="actions">${btn('edit','再改改',true)}${btn('commit',write?'盖戳投信':d.replaces?'确认更新原信':'确认收录')}</div>
            <p class="small" style="margin-top:12px">${d.replaces?'更新原信，保留邮票和拆信记录。':d.source?'删除主线原消息时，这封信也会一并移除。':'只放进小螺信箱。'}</p></div>`);
        if(write)$('.coverPreview .postmark').remove();
        if(write&&!d.attached){
            const pic=$('.coverPreview .postage');
            pic.hidden=true;
            const b=document.createElement('button');b.className='stick';b.dataset.act='stick';
            b.innerHTML='轻点<br>贴邮票';pic.before(b);$('[data-act="commit"]').disabled=true;
        }
    }
    async function commit(){
        if(!review?.attached)return;
        await saveDraft();
        await loadImages(review,true);
        if(review.source)checkSource=await verifySelection(review);
        const a={...review,from:review.from.trim(),to:review.to.trim(),title:review.title.trim(),draft:false,
            replaces:'',wasOpen:review.mode==='past',collectedAt:Date.now()};
        const saved=await change({item:a,id:a.id,images},checkSource);
        shut();filter='all';focused=saved.id;render();$('#box').scrollTop=0;host.scrollTop=0;
        feedback(a.kind!=='write'?'已收录原信':a.due?'已封存至 '+fmt(a.due):'信已投好');
    }
    async function leave(){
        if(view==='zoom'){if(review)confirmLetter();else seeEnvelope();return}
        if(view==='discard'&&discardFrom==='form'){compose(editing);schedule();return}
        if(view==='compare'||view==='stale'||view==='discard'){shut();return}
        if(editing){
            snapshot();
            const d=editing;
            if(drafts.some(a=>a.id===d.id)||d.to||d.body||d.title||d.day!==(d.kind==='write'?today():'')||d.photos.length||d.mode!=='now'||d.from!==(d.kind==='write'?bridge.operator():'')){
                await saveDraft();feedback('草稿已留在本机');
            }
        }
        shut();render();
    }
    async function act(el){
        const {act,id,filter:f,remove,resume:r,card:k,keep,replace}=el.dataset;
        if(act==='back')return back();
        if(act==='retry')return init();
        ensure();
        if(id){focused=id;render();if(!desktop.matches)seeEnvelope();return}
        if(f){filter=f;render();$('#box').scrollTop=0;return}
        if(r)return resume(drafts.find(d=>d.id===r));
        if(remove!=null){editing.photos.splice(Number(remove),1);photoRow();snapshot();await saveDraft();return}
        if(k!=null){const c=picking.cards[k];return select(c.start,c.end)}
        if(keep)return showExisting(letterById(keep));
        if(el.dataset.rebind)return reconcileSelection(el.dataset.rebind,true);
        if(replace)return reconcileSelection(replace,false);
        switch(act){
            case 'all':return select(0,picking.plain.length);
            case 'range':return select($('#pick').selectionStart,$('#pick').selectionEnd);
            case 'another':return compose(editing);
            case 'write':return resume(drafts.find(d=>d.kind==='write')||fresh('write'));
            case 'import':return choose();
            case 'paste':return compose(fresh('import'));
            case 'stick':
                review.attached=true;
                try{await saveDraft();confirmLetter()}catch(e){review.attached=false;throw e}
                return;
            case 'read':return openLetter();
            case 'locate':return bridge.locate(letterById(focused).source);
            case 'close':case 'draft':return leave();
            case 'edit':return compose(editing);
            case 'discardAsk':{
                discardFrom=view;clearTimeout(delayed);snapshot();await queue;
                modal('discard','舍弃这份草稿？',`<div class="pad explain">这份草稿和随附照片会一起移除。<div class="actions">${btn('close','取消',true)}${btn('discard','舍弃')}</div></div>`);
                return;
            }
            case 'discard':
                if(drafts.some(a=>a.id===editing.id))await change({action:'discard',id:editing.id});
                shut();render();return;
            case 'commit':return commit();
            case 'stamp':{
                const n=(review||letterById(focused)).stamp;
                modal('zoom','邮票 · '+n,`<div class="pad stage"><img class="stampbig" alt="${stampNames[n]}" src="${art[n]}"><h3>《${stampNames[n]}》</h3><div class="actions">${btn('close','回到信封',true)}</div></div>`);
            }
        }
    }
    root.addEventListener('click',e=>{
        const el=e.target.closest('button');
        if(el&&!el.disabled&&el.getAttribute('type')!=='submit')run(()=>act(el));
    });
    panel.addEventListener('cancel',e=>{e.preventDefault();run(leave)});
    root.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.classList.contains('attach'))$('#photos').click()});
    function resize(){
        if(!window.visualViewport)return;
        const v=visualViewport;
        host.style.setProperty('--visible',v.height+'px');
        host.style.setProperty('--top',v.offsetTop+'px');
        host.style.setProperty('--bottom',Math.max(0,innerHeight-v.offsetTop-v.height)+'px');
    }
    function wake(){
        if(document.hidden){if(delayed&&view==='form')saveDraft().catch(e=>error(reason(e)));return}
        clearTimeout(timer);
        if(valid()&&revision!==undefined){
            if(today()!==day){day=today();render();if(view==='env'&&letterById(focused))seeEnvelope()}
            else if(!panel.open)render();
        }
        timer=setTimeout(wake,60000-Date.now()%60000);
    }
    async function init(){
        $('.door nav').inert=true;$('.slot').disabled=true;
        try{
            const book=await S.list(db,owner);
            ensure();adopt(book);render();
        }catch{
            $('#box').innerHTML=`<p>信箱没有读完整，请先保留原资料。</p>${btn('retry','重新读取',true)}`;
            return;
        }
        $('.door nav').inert=false;$('.slot').disabled=false;
        if(request)await pick(request);
    }
    const listeners=[[document,'visibilitychange',wake],[window,'pageshow',wake],[desktop,'change',wake],
        [window.visualViewport,'resize',resize],[window.visualViewport,'scroll',resize]];
    for(const [target,type,fn] of listeners)target?.addEventListener(type,fn);
    resize();wake();run(init);
    return ()=>{
        active=false;clearTimeout(timer);clearTimeout(delayed);clearTimeout(toastTimer);
        for(const [target,type,fn] of listeners)target?.removeEventListener(type,fn);
        if(panel.open)panel.close();release();
    };
}
