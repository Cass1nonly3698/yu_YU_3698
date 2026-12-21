// Local family letters. No network, model, timers or storage writes on module load.
(function (root, factory) {
    const api=factory();
    if (typeof module==='object' && module.exports) module.exports=api;
    else root.LemuriaPost=api;
})(globalThis, function(){
    'use strict';
    const key='rp_hub_lemuria_v1', media='rp_hub_lemuria_photos_v1';
    const need=(ok,msg='信箱资料无法核对，请先保留备份。')=>{if(!ok)throw Error(msg)};
    const hash=/^[0-9a-f]{64}$/, uuid=/^[a-f0-9-]{36}$/;
    const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
    const empty=()=>({version:1,revision:'',items:[]});
    const stamp=()=>[12,36,98,622][crypto.getRandomValues(new Uint8Array(1))[0]%4];
    const date=d=>typeof d==='string' && (!d || (/^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d));
    const state=(a,today)=>a.wasOpen?'opened':a.due && a.due>today?'sealed':'ready';
    const role=r=>r?.role || (r?.isSelf===true?'user':r?.isSelf===false?'assistant':'');
    const match=(r,s)=>String(r?.id??'')===s.id && role(r)===s.role;
    const sourceKey=s=>JSON.stringify([s.role,s.id,s.version,s.start,s.end]);
    const validShape=(v,fields)=>v && typeof v==='object' && !Array.isArray(v) &&
        Object.keys(v).length===fields.length && fields.every(k=>Object.hasOwn(v,k));
    const textFields=['owner','id','from','to','reader','operator','day','title','body','kind','mode','opened','due'];
    function validate(book,pool){
        need(validShape(book,['version','revision','items']) && book.version===1 && typeof book.revision==='string' &&
            (uuid.test(book.revision) || !book.revision&&!book.items?.length) && Array.isArray(book.items));
        const used=new Set(),ids=new Set(),sources=new Set(),drafts=new Set();
        for(const a of book.items){
            need(validShape(a,[...textFields,'source','draft','photos','stamp','stampVersion','attached','wasOpen','collectedAt','replaces']));
            need(textFields.every(k=>typeof a[k]==='string') && a.owner && !a.owner.includes('__branch__') &&
                uuid.test(a.id) && !ids.has(a.id) && a.operator && ['write','import','story'].includes(a.kind));
            ids.add(a.id);
            need(['now','later','past'].includes(a.mode) && [a.day,a.due,a.opened].every(date) &&
                [a.wasOpen,a.draft,a.attached].every(v=>typeof v==='boolean') && a.stampVersion===1 &&
                [12,36,98,622].includes(a.stamp) && (a.wasOpen || !a.opened || a.draft && a.mode==='past'));
            need(a.draft ? a.collectedAt===0 : a.body.trim() && a.to.trim() && a.from.trim() && a.attached &&
                Number.isSafeInteger(a.collectedAt) && a.collectedAt>0 && (a.kind!=='write'||a.day && a.mode!=='past') &&
                (a.mode==='later')===!!a.due && (a.mode!=='past'||a.wasOpen) &&
                (!a.opened||(!a.day||a.opened>=a.day)&&(!a.due||a.opened>=a.due)) &&
                (!a.due||!a.day||a.day<=a.due));
            need(a.replaces===''||a.kind==='story'&&a.draft&&uuid.test(a.replaces));
            if(a.kind==='story'){
                const s=a.source;
                need(validShape(s,['id','role','version','world','branch','owner','start','end','selection']) &&
                    s.world==='main' && s.branch==='main' && s.owner===a.owner && typeof s.id==='string' && s.id &&
                    ['user','assistant'].includes(s.role) && typeof s.version==='string' && typeof s.selection==='string' && hash.test(s.version) && hash.test(s.selection) &&
                    Number.isSafeInteger(s.start) && s.start>=0 && Number.isSafeInteger(s.end) && s.end>s.start &&
                    s.end-s.start===a.body.length);
                const k=JSON.stringify([a.owner,sourceKey(s)]);
                need(!sources.has(k),'信件来源重复，请核对原信。');sources.add(k);
            }else{
                need(a.source===null);
                if(a.draft){const k=JSON.stringify([a.owner,a.kind]);need(!drafts.has(k));drafts.add(k)}
            }
            need(Array.isArray(a.photos));
            for(const id of a.photos){need(typeof id==='string'&&hash.test(id));used.add(id)}
        }
        if(arguments.length>1){
            need(pool && typeof pool==='object' && !Array.isArray(pool) && Object.keys(pool).length===used.size);
            for(const id of used){
                const img=pool[id];
                need(validShape(img,['type','bytes']) && ['image/png','image/jpeg','image/webp'].includes(img.type) &&
                    img.bytes instanceof Uint8Array && img.bytes.length,'信件照片缺失或不完整，请先核对备份。');
            }
        }
        return used;
    }
    async function checkSelections(book){
        for(const a of book.items)if(a.source)
            need(await digest(new TextEncoder().encode(a.body))===a.source.selection,'选段和原信不一致。');
    }
    function read(db,k){
        return new Promise((ok,no)=>{
            const tx=db.transaction('store'),req=tx.objectStore('store').get(k);
            tx.oncomplete=()=>ok(req.result);tx.onabort=()=>no(tx.error||Error('读取未完成，请重开信箱。'));
        });
    }
    async function list(db,owner){
        need(owner);
        // Distinguish a genuinely new box from either half of a damaged pair.
        const value=await new Promise((ok,no)=>{
            const tx=db.transaction('store'),store=tx.objectStore('store');
            const data=store.get(key),index=store.getKey(key),photos=store.getKey(media);
            tx.onabort=()=>no(tx.error||Error('信箱读取未完成。'));
            tx.oncomplete=()=>{
                if((index.result===undefined)!==(photos.result===undefined) ||
                    (data.result===undefined)!==(index.result===undefined))return no(Error('信件和照片目录没有一同读出。'));
                ok(data.result);
            };
        });
        const book=value===undefined?empty():value;
        validate(book);
        return {revision:book.revision,items:book.items.filter(a=>a.owner===owner)};
    }
    // A draft and its eventual letter share one identifier. A stale editor must not
    // be able to recreate a letter after it has been posted, removed or restored.
    function mutate(db,owner,revision,guard,op){
        const run=()=>new Promise((ok,no)=>{
            const tx=db.transaction('store','readwrite'),store=tx.objectStore('store');
            const get=store.get(key),exists=store.getKey(key),mediaKey=store.getKey(media);
            let failure,id;
            const abort=e=>{failure=e;tx.abort()};
            const safe=()=>{
                globalThis.RPHubStorage.assertPostWrite();
                need(guard() && owner,'角色或原文已变化，请重新打开。');
            };
            tx.onabort=()=>no(failure||tx.error||Error('没有写入，请重试。'));
            tx.oncomplete=()=>ok(id);
            mediaKey.onsuccess=()=>{try{
                safe();
                need((exists.result===undefined)===(mediaKey.result===undefined) &&
                    (get.result===undefined)===(exists.result===undefined),'信箱目录没有读完整，已停止写入。');
                const book=get.result===undefined?empty():get.result;
                const before=validate(book);
                const own=a=>a.owner===owner;
                const old=book.items.find(a=>own(a)&&a.id===op.id);
                const next=op.item;
                if(next?.source && !next.draft){
                    const same=book.items.find(a=>own(a)&&!a.draft&&a.source&&sourceKey(a.source)===sourceKey(next.source));
                    if(same){id=same.id;return}
                }
                if(old && !old.draft && next && !next.draft){id=old.id;return}
                need(book.revision===revision,'信箱在别处有了变动，请保留编辑，重新打开后核对。');
                id=op.id;
                if(op.action==='discard'){
                    need(old?.draft);
                    book.items.splice(book.items.indexOf(old),1);
                }else if(op.action==='open'){
                    need(old && !old.draft);
                    if(old.wasOpen || state(old,op.today)==='sealed')return;
                    old.wasOpen=true;old.opened=op.today;
                }else{
                    need(next && own(next) && next.id===id && (!old||old.draft));
                    if(!next.draft){
                        need(old && old.stamp===next.stamp && old.attached && old.body===next.body &&
                            JSON.stringify(old.source)===JSON.stringify(next.source) &&
                            JSON.stringify(old.photos)===JSON.stringify(next.photos),'请先保存并核对草稿。');
                        if(old.replaces){
                            const target=book.items.find(a=>own(a)&&!a.draft&&a.id===old.replaces);
                            need(target?.source && target.source.id===next.source?.id && target.source.role===next.source.role);
                            book.items.splice(book.items.indexOf(target),1);
                            next.id=id=target.id;next.stamp=target.stamp;next.collectedAt=target.collectedAt;
                            next.opened=target.opened;next.wasOpen=target.wasOpen;
                            next.due=target.due;next.mode=target.mode;
                        }
                    }
                    if(old)book.items.splice(book.items.indexOf(old),1);
                    book.items.unshift(next);
                }
                book.revision=crypto.randomUUID();
                const after=validate(book);
                const changed=[...before].some(k=>!after.has(k))||[...after].some(k=>!before.has(k));
                const write=()=>{safe();store.put(book,key);if(get.result===undefined&&!changed)store.add({},media)};
                if(!changed){write();return}
                const photos=store.get(media);
                photos.onsuccess=()=>{try{
                    const pool=get.result===undefined?{}:photos.result;
                    need(pool && (get.result!==undefined || photos.result===undefined));
                    for(const k of before)if(!after.has(k))delete pool[k];
                    for(const k of after)if(!pool[k])pool[k]=op.images?.get(k);
                    validate(book,pool);
                    store.put(pool,media);write();
                }catch(e){abort(e)}};
            }catch(e){abort(e)}};
        });
        if(!navigator.locks)return run();
        return navigator.locks.request('rp-hub-local-data-v1',{mode:'shared',ifAvailable:true},lock=>{
            need(lock,'保险柜正在处理资料，请稍后再试。');return run();
        });
    }
    // Perform source removal inside the chat transaction. Do not touch unrelated
    // owners, side worlds or hand-written letters when clearing a conversation.
    function reconcile(store,changes,apply,abort){
        const req=store.get(key),index=store.getKey(key),poolKey=store.getKey(media);
        poolKey.onsuccess=()=>{try{
            need((index.result===undefined)===(poolKey.result===undefined) &&
                (req.result===undefined)===(index.result===undefined),'信箱目录没有读完整，请先保留备份。');
            if(req.result===undefined){apply();return}
            const book=req.result,used=validate(book);
            const count=book.items.length;
            for(const {owner,rows,remove} of changes){
                if(!remove && !book.items.some(a=>a.owner===owner&&a.source))continue;
                const live=new Set((rows||[]).map(m=>JSON.stringify([role(m),String(m.id??'')])));
                book.items=book.items.filter(a=>a.owner!==owner || (!remove &&
                    (!a.source || live.has(JSON.stringify([a.source.role,a.source.id])))));
            }
            if(book.items.length===count){apply();return}
            book.revision=crypto.randomUUID();
            const after=validate(book);
            const save=()=>{store.put(book,key);apply()};
            if(used.size===after.size){save();return}
            const photos=store.get(media);
            photos.onsuccess=()=>{try{
                for(const id of used)if(!after.has(id))delete photos.result[id];
                validate(book,photos.result);store.put(photos.result,media);save();
            }catch(e){abort(e)}};
        }catch(e){abort(e)}};
    }
    return Object.freeze({key,media,digest,stamp,state,validate,checkSelections,list,read,mutate,match,sourceKey,reconcile});
});
