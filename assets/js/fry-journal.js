// Local family journals. Chat and the handwritten pages commit through the same guarded transaction.
(function(root,factory){
    const api=factory(typeof module==='object'&&module.exports?require('./shell-store.js'):root.ShoreShells);
    if(typeof module==='object'&&module.exports) module.exports=api; else root.FryJournal=api;
})(globalThis,function(S){
    'use strict';
    const key='rp_hub_fry_journal_v1',mediaKey='rp_hub_fry_keepsakes_v1';
    const empty=()=>({version:1,books:[]}), emptyMedia=()=>({items:[],pool:{}});
    const phrases=[
        '今天也是软乎乎的一小条 ♡','小小一条，大大可爱','今日份小鱼正在长大','胖了一点，可爱多了','小尾巴摇呀摇',
        '今天的泡泡也圆滚滚','慢慢长大的小珍珠','被爱包围的小鱼苗','小鱼窝里有好多好梦','今天也有认真做一条好小鱼',
        '今天也在努力胖乎乎','小鱼不大，福气很大','咕噜咕噜，长大一点点','今日营业：可爱与吐泡泡','小尾巴有自己的小快乐',
        '世界很大，先在爹地妈咪怀里长大','不着急呀，小鱼有小鱼的时间','今天也被爱得圆滚滚','小胖鱼找妈妈','小胖鱼找爸爸',
        '小胖鱼找教父','小胖鱼今天不想起床','小胖鱼抱紧了阿贝贝','小胖鱼正在咕噜咕噜','小胖鱼今天也有好好长大',
        '小胖鱼的肚肚圆又圆','小胖鱼想要亲亲','小胖鱼是全家的小宝贝','小鱼有点困，泡泡替我说晚安','本鱼今日含爱量超标'
    ];
    const metrics=['weight','length'], attributes=['tint','nest','toy'];
    const defaults={weight:null,length:null,tint:'待确认',nest:'待确认',toy:'发光小海螺'};
    function need(ok,msg){if(!ok)throw Error(msg);}
    function date(s){
        if(typeof s!=='string'||!/^\d{4}-\d\d-\d\d$/.test(s))return false;
        const t=Date.parse(s+'T12:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s;
    }
    const nonnegative=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1e8;
    const dayNo=d=>Math.floor(Date.parse(d+'T12:00:00Z')/86400000);
    function hash(text){let h=2166136261;for(const c of text)h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0;}
    const bookFor=(data,owner)=>data.books.find(b=>b.owner===owner);
    function newBook(owner){
        const day='2026-12-06';
        const patch={weight:178,length:6.4,tint:'月光白渐浅粉',nest:'恒温水晶瓶',toy:'发光小海螺'};
        return {owner,opened:false,revision:0,rules:[{day,at:Date.UTC(2026,11,6),by:'mom',patch}],entries:[],receipts:[]};
    }
    function validRules(patch){
        need(patch&&Object.keys(patch).length,'请填写要更新的项目');
        for(const [k,v] of Object.entries(patch)){
            if(metrics.includes(k)||['weightRate','lengthRate'].includes(k))need(nonnegative(v),'数值须为有效非负数');
            else if(attributes.includes(k))need(typeof v==='string'&&v.trim().length>0,'请填写状态描述');
            else if(k==='phrases')need(Array.isArray(v)&&v.length>0&&v.every(s=>typeof s==='string'&&s.trim()&&!/[。.]$/.test(s.trim())),'每日短句至少保留一句，末尾不加句号');
            else throw Error('未知成长字段');
        }
    }
    function snapshot(book,day){
        need(date(day),'日期无效');
        const state={...defaults},rates={weight:0,length:0};let library=phrases,previous=day;
        const owner=book?.owner||'';
        // Bounded day-to-day variation telescopes across intervals and never reverses positive growth.
        function advance(to){
            const span=dayNo(to)-dayNo(previous);
            for(const k of metrics)if(state[k]!==null&&span>0&&rates[k]){
                const wiggle=d=>hash(owner+'|'+k+'|'+d)/4294967296;
                state[k]+=rates[k]*(span+0.16*(wiggle(to)-wiggle(previous)));
            }
            previous=to;
        }
        for(const r of (book?.rules||[]).filter(r=>r.day<=day).sort((a,b)=>a.day.localeCompare(b.day))){
            advance(r.day);
            for(const [k,v] of Object.entries(r.patch)){
                if(k.endsWith('Rate'))rates[k.slice(0,-4)]=v;
                else if(k==='phrases')library=v;else state[k]=v;
            }
        }
        advance(day);
        if(state.weight!==null)state.weight=Math.round(state.weight*10)/10;
        const recorded=book?.entries.find(e=>e.day===day);
        return {...state,phrase:recorded?.snapshot.phrase??library[hash(owner+day)%library.length]};
    }
    function validSnapshot(s){
        need(s&&metrics.every(k=>s[k]===null||typeof s[k]==='number'&&Number.isFinite(s[k])&&s[k]>=0)&&
          [...attributes,'phrase'].every(k=>typeof s[k]==='string'&&s[k].length),'成长快照损坏');
    }
    const token=()=>crypto.randomUUID();
    function checkBook(b){
        need(typeof b?.owner==='string'&&b.owner&&!b.owner.includes('__branch__')&&typeof b.opened==='boolean'&&Number.isSafeInteger(b.revision)&&Array.isArray(b.entries)&&Array.isArray(b.rules)&&Array.isArray(b.receipts),'成长手札结构无效');
        const ids=new Set(),notes=new Set(),requests=new Set();
        for(const r of b.rules){need(date(r.day)&&['mom','dad'].includes(r.by),'成长规则无效');validRules(r.patch);}
        for(const e of b.entries){
            need(e.id&&!ids.has(e.id)&&date(e.day)&&Number.isSafeInteger(e.rev)&&Number.isFinite(e.at)&&Array.isArray(e.notes)&&Array.isArray(e.links)&&new Set(e.links).size===e.links.length,'日记无效');ids.add(e.id);validSnapshot(e.snapshot);
            for(const n of e.notes){need(n.id&&!notes.has(n.id)&&['dad','mom'].includes(n.by)&&typeof n.text==='string'&&n.text.trim()&&Number.isFinite(n.at),'留言无效');notes.add(n.id);}
        }
        for(const r of b.receipts){need(typeof r.request==='string'&&!requests.has(r.request)&&typeof r.entry==='string','写入回执损坏');requests.add(r.request);
            if(Object.hasOwn(r,'op'))need(['create','append'].includes(r.op)&&typeof r.note==='string'&&r.note&&Number.isSafeInteger(r.rev)&&r.rev>=1&&
                (!Object.hasOwn(r,'undone')||typeof r.undone==='boolean'),'落笔撤销回执损坏');
        }
    }
    function validate(data,media){
        need(data?.version===1&&Array.isArray(data.books)&&new Set(data.books.map(b=>b.owner)).size===data.books.length,'成长手札版本或主人无效');
        need(media&&Array.isArray(media.items)&&media.pool&&typeof media.pool==='object','手札图文缺失');
        const items=new Map(media.items.map(i=>[i.id,i])),images=new Set(),links=new Set();
        need(items.size===media.items.length,'图文重复');
        for(const b of data.books){checkBook(b);for(const e of b.entries)for(const id of e.links){
            const item=items.get(id);need(item&&item.owner===b.owner&&item.world==='main','成长手札图文归属无效');links.add(id);
        }}
        need(links.size===items.size,'手札存在未关联图文');
        for(const item of media.items){
            const pool=Object.fromEntries(item.refs.map(id=>[id,media.pool[id]]));
            S.validate({...S.empty(),items:[item]},pool);item.refs.forEach(id=>images.add(id));
        }
        need(images.size===Object.keys(media.pool).length,'手札原图引用无效');
    }
    async function read(db,which=key){
        return new Promise((ok,no)=>{const req=db.transaction('store').objectStore('store').get(which);
            req.onsuccess=()=>ok(req.result??(which===key?empty():emptyMedia()));req.onerror=()=>no(req.error);});
    }
    function receiptFor(b,source,request){
        // Older releases keyed a journal receipt by operation or target. The same
        // user turn must also deduplicate after an upgrade or a different model choice.
        const legacyKeys=source?['create','append','journal-direct','journal-invitation'].map(op=>JSON.stringify([source,op])):[];
        return request&&b?.receipts.find(r=>r.request===request ||
            legacyKeys.some(k=>r.request===k||r.request.startsWith(k.slice(0,-1)+',')));
    }
    // Keep original newline bytes. A CRLF counts as one break, even next to a blank line.
    function gapParts(text){
        return text.split(/((?:\r\n|\r(?!\n)|\n)(?:[ \t\u3000\u00a0]*(?:\r\n|\r(?!\n)|\n))+)/);
    }
    function formatGaps(text,cuts){
        const parts=gapParts(text);
        need(Array.isArray(cuts)&&cuts.length===(parts.length-1)/2&&cuts.some(Boolean),'请先选要去掉的空行');
        return parts.map((s,i)=>{
            if(i%2===0)return s;
            const ends=Array.from(s.matchAll(/\r\n?|\n/g)),cut=cuts[(i-1)/2];
            need(Number.isSafeInteger(cut)&&cut>=0&&cut<ends.length,'请重新核对空行');
            const last=ends[ends.length-1-cut];
            return s.slice(0,last.index+last[0].length);
        }).join('');
    }
    function change(b,a,who,media,catalog,pool){
        const {by,request}=who;
        const prior=receiptFor(b,who.source,request);
        if(prior?.undone)throw Object.assign(Error('这次落笔已撤销，重新生成不会恢复它'),{code:'JOURNAL_CLOSED'});
        if(prior){
            if(prior.annotationNote)need(b.entries.some(e=>e.id===prior.entry&&e.notes.some(n=>n.id===prior.annotationNote)),'这条批注已移除，不会重新添加');
            if(prior.entry&&!b.entries.some(e=>e.id===prior.entry))throw Object.assign(Error('此前记录已移除'),{code:'JOURNAL_CLOSED'});
            return {id:prior.entry,repeated:true};
        }
        const now=Date.now();
        let e=b.entries.find(x=>x.id===a.id);
        if(who.source && ['create','append'].includes(a.op)){
            need(who.manual||!b.receipts.some(r=>r.request===JSON.stringify([who.source,'journal-mom'])),'本轮已作妈咪批注，不重复落笔');
            const measured=b.receipts.find(r=>r.request===JSON.stringify([who.source,'state','','']));
            if(measured?.measurementDay)need(a.day===measured.measurementDay,'日期和本轮已保存的测量不一致');
        }
        if(who.source && a.op==='append' && !a.id){
            const candidates=b.entries.filter(x=>x.day===a.day);
            need(candidates.length===1,'当天没有唯一可补写的篇目，请先核对');
            e=candidates[0];
        }
        if(who.source && a.op==='append'){
            if(a.explicitDay)need(e?.day===a.day,'日期与目标篇目不符');
            if(e && who.turnDay)need(e.day<=who.turnDay,'目标篇目在原消息日期之后');
        }
        if(a.id){need(e,'找不到这篇日记');need(e.rev===a.rev,a.op==='undo-dad'?'这篇已有后续修改，无法撤销此次落笔':'日记已有新留言，请重新打开');}
        const mom=by==='mom';
        function note(){need(typeof a.text==='string'&&a.text.trim(),'请先写下留言');return {id:token(),at:now,by,text:a.text};}
        let id=e?.id||'';
        switch(a.op){
        case 'open': need(mom,'操作不允许');b.opened=true;break;
        case 'create':{
            need(date(a.day),'请选择日记日期');const n=note();id=token();
            b.entries.push({id,day:a.day,at:now,rev:1,notes:[n],snapshot:snapshot(b,a.day),links:[]});break;
        }
        case 'append':need(e,'请选择要补写的日记');e.notes.push(note());break;
        case 'annotate':{
            const src=who.userExcerpt;
            need(mom&&!who.source&&src?.id&&request===JSON.stringify([src.id,'journal-mom']),'批注只能来自妈咪的原话');
            need(e&&e.notes.some(n=>n.by==='dad')&&e.rev===a.rev,'请重新核对爹地的原篇');
            need(!receiptFor(b,src.id,JSON.stringify([src.id,'journal-text'])),'本轮已记录过手札正文');
            need(Number.isSafeInteger(src.start)&&Number.isSafeInteger(src.end)&&src.start>=0&&src.end>src.start&&
                typeof src.text==='string'&&src.end<=src.text.length,'请重新选取原话');
            const text=src.text.slice(src.start,src.end);
            need(text.trim()&&!Object.hasOwn(a,'text'),'批注只保留原话');
            e.notes.push({id:token(),at:now,by,text,annotation:true});
            break;
        }
        case 'spacing':{
            const stale='这段留言有变化，请重新打开核对';
            need(mom&&!request&&!who.source&&!who.userExcerpt&&e&&date(a.day)&&a.day===e.day&&a.revision===b.revision,stale);
            need(b.entries.filter(x=>x.day===e.day||x.id===e.id).length===1,stale);
            const dad=e.notes.filter(n=>n.by==='dad');
            need(dad.length===1&&a.note&&dad[0].id===a.note&&!dad[0].edited,stale);
            const receipts=b.receipts.filter(r=>r.entry===e.id&&r.note===a.note&&!r.undone);
            need(receipts.length===1&&['create','append'].includes(receipts[0].op)&&receipts[0].request===a.receipt,stale);
            const formatted=formatGaps(a.original,a.cuts);
            need(dad[0].text===(a.restore?formatted:a.original),stale);
            dad[0].text=a.restore?a.original:formatted;
            if(receipts[0].rev===e.rev)receipts[0].rev++;
            break;
        }
        case 'undo-dad':{
            const receipt=b.receipts.find(r=>r.request===a.request && r.entry===id && r.note);
            need(mom && receipt && !receipt.undone && e?.rev===receipt.rev,'这篇已有后续修改，无法撤销此次落笔');
            const n=e.notes.at(-1);
            need(n?.by==='dad' && n.id===receipt.note,'原留言已变化');
            if(receipt.op==='create'){
                need(e.notes.length===1 && !e.links.length,'此篇已有其他内容');
                b.entries=b.entries.filter(x=>x!==e);
            }else{
                need(receipt.op==='append' && e.notes.length>1,'原篇已变化');
                e.notes.pop();
            }
            receipt.undone=true;break;
        }
        case 'edit':{
            const n=e?.notes.find(n=>n.id===a.note);need(n?.by===by,'只能改写自己的原文');n.text=note().text;n.edited=now;break;
        }
        case 'remove-note':need(mom&&e?.notes.some(n=>n.id===a.note),'请选择要管理的留言');need(e.notes.length>1,'最后一条留言请使用移除整篇');e.notes=e.notes.filter(n=>n.id!==a.note);break;
        case 'remove':need(mom&&e,'只有妈咪可以移除整篇');b.entries=b.entries.filter(x=>x!==e);break;
        case 'confirm-measurement':{
            // Only the local confirmation can submit measurements. Reuse the state receipt
            // and growth rules; never create a second entry or modify an unrelated snapshot.
            const src=a.turn;
            need(mom&&!who.source&&typeof src==='string'&&src&&request===JSON.stringify([src,'state','','']),'请先核对本轮测量');
            need(date(a.day)&&b.revision===a.revision,'手札已变化，请重新打开核对');
            validRules(a.patch);
            need(Object.keys(a.patch).length&&Object.keys(a.patch).every(k=>metrics.includes(k)),'只能补存体重和尾长');
            need(a.patch.weight===undefined||a.patch.weight===Math.round(a.patch.weight*10)/10,'体重请核对到 0.1 克');
            const receipt=receiptFor(b,src,JSON.stringify([src,'journal-text']));
            if(receipt){
                need(!receipt.undone && e && e.id===receipt.entry && e.day===a.day &&
                    e.notes.some(n=>n.by==='dad'&&n.id===receipt.note&&
                        (receipt.rev===e.rev || who.manual && !n.edited &&
                        receipt.manual?.key===who.manual.key && receipt.manual.digest===who.manual.digest)),
                    '原篇已变化，请到手札核对爹地的原留言');
                Object.assign(e.snapshot,a.patch);
                receipt.rev=e.rev+1;
            }else need(!e&&!a.id,'请先核对原篇');
            b.rules.push({day:a.day,at:now,by,patch:a.patch});
            break;
        }
        case 'rules':
            need(date(a.day),'请选择生效日期');need(a.revision===b.revision,'成长记录已有变化，请重新打开设置');
            validRules(a.patch);need(mom||Object.keys(a.patch).every(k=>[...metrics,...attributes].includes(k)),'只有妈咪可以维护成长规则和短句');
            b.rules.push({day:a.day,at:now,by,patch:a.patch.phrases
                ? {...a.patch,phrases:[...new Set(a.patch.phrases.map(s=>s.trim()))]} : a.patch});break;
        case 'correct':
            need(e,'请选择快照');validRules(a.patch);need(Object.keys(a.patch).every(k=>[...metrics,...attributes].includes(k)),'仅可更正本篇实际状态');
            Object.assign(e.snapshot,a.patch);
            if(Object.hasOwn(a.patch,'weight'))e.snapshot.weight=Math.round(a.patch.weight*10)/10;
            break;
        case 'links':{
            need(mom&&e&&Array.isArray(a.links),'请选择主线拾贝');
            for(const id of new Set(a.links)){
                const item=media.items.find(x=>x.id===id)||catalog.items.find(x=>x.id===id);
                need(item&&item.owner===b.owner&&item.world==='main','只能关联本主线的拾贝');
                if(!media.items.some(i=>i.id===id)){media.items.push(item);for(const ref of item.refs){need(pool[ref],'收藏原图缺失');media.pool[ref]??=pool[ref];}}
            }
            e.links=[...new Set(a.links)];break;
        }
        default:throw Error('未知手札操作');
        }
        if(e)e.rev++;
        b.revision++;
        if(request){
            const receipt={request,entry:id};
            if(who.manual){
                const origin=who.manual;
                need(typeof origin.key==='string' && origin.key && /^[0-9a-f]{64}$/.test(origin.digest) &&
                    origin.role===(a.op==='confirm-measurement'||!mom?'assistant':'user'),'消息来源有变化，请重新打开原消息');
                receipt.manual={...who.manual};
                if(mom&&['create','append'].includes(a.op))receipt.annotationNote=(e||b.entries.at(-1)).notes.at(-1).id;
            }
            if(a.op==='confirm-measurement')receipt.measurementDay=a.day;
            if(a.op==='annotate'){
                const {start,end}=who.userExcerpt;
                Object.assign(receipt,{annotationNote:e.notes.at(-1).id,start,end});
            }
            if(who.source){
                const target=e||b.entries.at(-1);
                Object.assign(receipt,{op:a.op,note:target.notes.at(-1).id,rev:target.rev});
            }
            b.receipts.push(receipt);
        }
        return {id,repeated:false};
    }
    function write(db,ctx,a){
        const {owner,by,guard}=ctx;
        need(owner&&typeof owner==='string'&&!owner.includes('__branch__')&&['mom','dad'].includes(by)&&ctx.world==='main'&&typeof guard==='function','手札仅供主线家庭读写');
        const withMedia=['links','remove'].includes(a.op);
        const run=()=>new Promise((ok,no)=>{
            const tx=db.transaction('store','readwrite'),store=tx.objectStore('store');
            const keys=[key,...(withMedia?[mediaKey]:[]),...(a.op==='links'?[S.catalogKey,S.poolKey]:[])];
            const requests=keys.map(k=>store.get(k));let failure,result;
            requests.at(-1).onsuccess=()=>{
                try{
                    need(guard()&&!globalThis.RPHubStorage?.writesArePaused?.()&&!globalThis.localStorage?.getItem('rp_hub_full_backup_pending_v1'),'会话已变化或保险柜正在恢复');
                    const [saved,assets,catalog,pool]=requests.map(r=>r.result),data=saved??empty(),media=assets??emptyMedia();
                    let b=bookFor(data,owner);if(!b){b=newBook(owner);data.books.push(b);}
                    result=change(b,a,ctx,media,catalog??S.empty(),pool??{});
                    if(result.repeated)return;
                    if(withMedia){
                        const used=new Set(data.books.flatMap(b=>b.entries.flatMap(e=>e.links)));
                        media.items=media.items.filter(x=>used.has(x.id));const refs=new Set(media.items.flatMap(x=>x.refs));
                        for(const k of Object.keys(media.pool))if(!refs.has(k))delete media.pool[k];
                        validate(data,media);store.put(media,mediaKey);
                    }else checkBook(b);
                    store.put(data,key);
                }catch(err){failure=err;tx.abort();}
            };
            tx.oncomplete=()=>ok(result);tx.onabort=tx.onerror=()=>no(failure||tx.error||Error('手札写入失败'));
        });
        if(!globalThis.navigator?.locks)return run();
        return navigator.locks.request('rp-hub-local-data-v1',{mode:'shared',ifAvailable:true},lock=>{need(lock,'保险柜正忙');return run();});
    }
    return {gapParts,formatGaps,key,mediaKey,phrases,metrics,attributes,empty,emptyMedia,bookFor,newBook,snapshot,validate,validRules,date,read,write,receiptFor};
});
