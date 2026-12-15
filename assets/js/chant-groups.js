// Group archives hold references into the original mainline conversation.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.ChantGroups = api;
})(globalThis, function () {
    const key = 'rp_hub_chant_group_archives_v1';
    const names={family:'',art:'',sea:''};
    const labels=Object.fromEntries('self qi father mother tang tang_wife tanling nanny suisui anmeng muchuan xingzhou'.split(' ').map(id=>[id,'']));
    let members={};
    function configure(dir){
        if(!dir?.names||!dir.labels||!dir.groups)throw Error('家庭资料暂未就绪，请稍后重开。');
        for(const g of Object.keys(names)){
            if(!Array.isArray(dir.groups[g])||typeof dir.names[g]!=='string')throw Error('群聊资料没有读完整。');
            names[g]=dir.names[g];members[g]=dir.groups[g].slice();
        }
        for(const id of Object.keys(labels))if(typeof dir.labels[id]==='string')labels[id]=dir.labels[id];
    }
    function roster(config, group) {
        if (!Object.hasOwn(names,group)) return [];
        return (config?.[group] ?? members[group] ?? []).filter(id=>Object.hasOwn(labels,id));
    }
    function validate(records) {
        const exact=(obj,fields)=>obj && Object.keys(obj).length===fields.length && fields.every(k=>Object.hasOwn(obj,k));
        const offset=n=>Number.isSafeInteger(n)&&n>=0;
        const ids=new Set();
        if (!Array.isArray(records)) throw Error('群聊档案格式有误');
        for (const entry of records) {
            if (!exact(entry,['user','assistant','sig','savedAt','spans']) ||
                ![entry.user,entry.assistant].every(id=>(typeof id==='string'&&id.length>0)||Number.isSafeInteger(id)) ||
                ids.has(entry.user)||!offset(entry.savedAt)||!/^[a-f0-9]{64}$/.test(entry.sig)||
                !Array.isArray(entry.spans)||!entry.spans.length) throw Error('群聊来源有误');
            ids.add(entry.user);
            for (const s of entry.spans) {
                const {kind,asset,action,proof,...base}=s;
                if (kind!==undefined&&!['voice','sticker','image','text'].includes(kind)||
                    asset!==undefined&&!/^[a-f0-9]{64}$/.test(asset)||
                    action!==undefined&&(!offset(action)||action<1||action>16)||
                    proof!==undefined&&(!Array.isArray(proof)||proof.length!==2||!proof.every(offset)||proof[1]<=proof[0])||
                    !exact(base,['group','speaker','via','sender','start','end','image','timeStart','timeEnd'])||
                    !Object.hasOwn(names,s.group)||!Object.hasOwn(labels,s.speaker)||
                    (s.speaker==='suisui'?!['self','qi'].includes(s.via):s.via!==null)||
                    !['user','assistant'].includes(s.sender)||!offset(s.start)||!offset(s.end)||s.end<s.start||
                    !(s.image===null||offset(s.image))||(s.start===s.end&&s.image===null&&!asset)||
                    !(s.timeStart===null&&s.timeEnd===null||offset(s.timeStart)&&offset(s.timeEnd)&&s.timeEnd>s.timeStart))
                    throw Error('群聊选段有误');
            }
        }
        return records;
    }
    function read(db, name=key) {
        return new Promise((resolve,reject)=>{
            const req=db.transaction('store').objectStore('store').get(name);
            req.onsuccess=()=>resolve(req.result);
            req.onerror=()=>reject(req.error);
        });
    }
    // Check the source, current roster and prior selections in the same transaction.
    function update(db, edit) {
        return navigator.locks.request('rp-hub-local-data-v1',{mode:'shared'},()=>new Promise((resolve,reject)=>{
            if (localStorage.getItem('rp_hub_full_backup_pending_v1')) throw Error('正在恢复备份，请稍后再试。');
            const tx=db.transaction('store','readwrite'), store=tx.objectStore('store');
            const entries=store.get(key), family=store.get('rp_hub_chant_social_v1'), chat=store.get('rp_hub_chat_'+(globalThis.ChantLab?.owner?.()||''));
            let problem;
            chat.onsuccess=()=>{
                try {
                    const next=edit(entries.result||[],family.result?.groups,chat.result||[]);
                    if(next) store.put(validate(next),key);
                } catch(e){problem=e;tx.abort()}
            };
            tx.oncomplete=()=>resolve();
            tx.onabort=()=>reject(problem||tx.error||Error('群聊档案没有存好。'));
        }));
    }
    return {key,names,labels,configure,roster,validate,read,update};
});
