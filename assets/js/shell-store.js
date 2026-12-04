// One small catalogue and one content-addressed pool travel together through the vault.
(function(root, factory) {
    const api=factory();
    if(typeof module==='object' && module.exports) module.exports=api;
    else root.ShoreShells=api;
})(globalThis,function(){
    'use strict';
    const catalogKey='rp_hub_shells_v1', poolKey='rp_hub_shell_assets_v1';
    const empty=()=>({version:1,revision:'',items:[]});
    const hashPattern=/^[a-f0-9]{64}$/;
    const mimePattern=/^image\/(?:png|jpeg|webp|gif|avif|svg\+xml|bmp|x-icon)$/;
    const need=(ok,message)=>{if(!ok)throw Error(message);};
    const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
    function validate(catalog,pool) {
        need(catalog?.version===1 && typeof catalog.revision==='string' && Array.isArray(catalog.items) && pool && typeof pool==='object' && !Array.isArray(pool),'拾贝资料结构无效');
        const ids=new Set(),sources=new Set(),used=new Set();
        for(const item of catalog.items) {
            need(item && typeof item.id==='string' && item.id && !ids.has(item.id) && item.owner && item.world &&
                typeof item.owner==='string' && typeof item.world==='string' && typeof item.worldName==='string' &&
                Number.isSafeInteger(item.savedAt) && Number.isInteger(item.source?.index) && item.source.index>=0 &&
                typeof item.source.id==='string' && typeof item.source.key==='string' && hashPattern.test(item.source.fingerprint) &&
                typeof item.title==='string' && item.title.length<=120 && typeof item.summary==='string' &&
                Array.isArray(item.refs) && typeof item.generated==='object' && item.generated && Array.isArray(item.links),'拾贝记录无效');
            const source=JSON.stringify([item.owner,item.world,item.source.key]);
            need(!sources.has(source),'拾贝来源重复');sources.add(source);ids.add(item.id);
            for(const part of [item.reply,...(item.context?[item.context]:[])]) {
                need(part && ['user','assistant'].includes(part.role) && ['raw','html','name','day','when'].every(k=>typeof part[k]==='string') &&
                    (!part.day || /^\d{4}-\d\d-\d\d$/.test(part.day)), '拾贝正文或日期无效');
                for(const match of (part.html+part.raw).matchAll(/shore-image:([a-f0-9]{64})/g)) need(item.refs.includes(match[1]),'拾贝图文关联不完整');
            }
            for(const [key,id] of Object.entries(item.generated))need(hashPattern.test(key) && item.refs.includes(id),'生成图关联无效');
            for(const id of item.refs){need(hashPattern.test(id) && Object.hasOwn(pool,id),'拾贝原图缺失');used.add(id);}
        }
        for(const [id,image] of Object.entries(pool))need(used.has(id) && mimePattern.test(image?.type) && image.bytes instanceof Uint8Array && image.bytes.length,'拾贝图片结构无效');
    }
    function read(db,key=catalogKey) {
        return new Promise((ok,no)=>{const req=db.transaction('store').objectStore('store').get(key);
            req.onsuccess=()=>ok(req.result ?? (key===catalogKey?empty():{}));req.onerror=()=>no(req.error);});
    }
    function mutate(db,fn,withImages,guard) {
        const run=()=>transaction(db,fn,withImages,guard);
        if(!globalThis.navigator?.locks)return run();
        return navigator.locks.request('rp-hub-local-data-v1',{mode:'shared',ifAvailable:true},lock=>{
            need(lock,'保险柜正在处理资料，请稍后再试');
            return run();
        });
    }
    function transaction(db,fn,withImages,guard) {
        return new Promise((ok,no)=>{
            const tx=db.transaction('store','readwrite'),store=tx.objectStore('store');
            const a=store.get(catalogKey),b=withImages?store.get(poolKey):null;
            let failure,result,applied=false;
            function apply(){
                if(applied || a.readyState!=='done' || b && b.readyState!=='done')return;
                applied=true;
                try{
                    need(!globalThis.RPHubStorage?.writesArePaused?.() && !globalThis.localStorage?.getItem('rp_hub_full_backup_pending_v1'),'恢复期间无法修改拾贝集');
                    need(!guard || guard(),'会话或原文已变化，请重新打开');
                    const catalog=a.result ?? empty(),pool=b?.result ?? {};
                    result=fn(catalog,pool);
                    if(result.changed){
                        catalog.revision=crypto.randomUUID();
                        if(b){validate(catalog,pool);if(result.mediaChanged!==false)store.put(pool,poolKey);}
                        else if(a.result===undefined)store.add({},poolKey);
                        store.put(catalog,catalogKey);
                    }
                    result.revision=catalog.revision;
                }catch(e){failure=e;tx.abort();}
            }
            a.onsuccess=apply;if(b)b.onsuccess=apply;
            tx.oncomplete=()=>ok(result);tx.onerror=tx.onabort=()=>no(failure||tx.error||Error('拾贝未能写入'));
        });
    }
    function save(db,item,images,guard){
        return mutate(db,(c,p)=>{
            const same=c.items.find(i=>i.owner===item.owner && i.world===item.world && i.source.key===item.source.key);
            if(same)return {item:same,changed:false};
            let mediaChanged=false;
            for(const [id,image] of Object.entries(images))if(!Object.hasOwn(p,id)){p[id]=image;mediaChanged=true;}
            if(!item.refs.length)validate({...empty(),items:[item]},images);
            c.items.push(item);return {item,changed:true,mediaChanged};
        },item.refs.length>0,guard);
    }
    function remove(db,id,owner,guard){
        return mutate(db,(c,p)=>{
            const at=c.items.findIndex(i=>i.id===id && i.owner===owner);
            need(at>=0,'这条收藏已经移除');
            const [item]=c.items.splice(at,1),images={};
            const used=new Set(c.items.flatMap(i=>i.refs));
            for(const key of item.refs)if(!used.has(key)){images[key]=p[key];delete p[key];}
            return {changed:true,item,images,mediaChanged:Object.keys(images).length>0};
        },true,guard);
    }
    function undo(db,removed,guard){
        return mutate(db,(c,p)=>{
            need(c.revision===removed.revision,'拾贝集已有后续修改，无法直接撤销');
            Object.assign(p,removed.images);c.items.push(removed.item);return {changed:true,mediaChanged:Object.keys(removed.images).length>0};
        },true,guard);
    }
    function rename(db,id,owner,oldTitle,title,guard){
        return mutate(db,c=>{
            const item=c.items.find(i=>i.id===id && i.owner===owner);
            need(item && item.title===oldTitle,'收藏已变化，请重新打开');
            need(typeof title==='string' && title.trim().length<=120,'标题最多 120 字');
            item.title=title.trim();return {changed:true};
        },false,guard);
    }
    return {catalogKey,poolKey,empty,digest,mimePattern,validate,read,save,remove,undo,rename};
});
