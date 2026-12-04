const {test}=require('node:test'),assert=require('node:assert/strict');
const {IDBFactory}=require('fake-indexeddb');
const S=require('../assets/js/shell-store.js'),V=require('../assets/js/full-backup.js');
const pass='synthetic-test-password';
async function env(vault=V) {
    const idb=new IDBFactory(),local=new Map(),state={};
    const options={indexedDB:idb,crypto,localStorage:{getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)},
        locks:{request:(_k,_o,fn)=>fn({})},estimate:async()=>null,
        failpoint:async step=>{if(step===state.stop)throw Object.assign(Error('test interruption'),{code:'SIMULATED_CRASH'});}};
    const db=await new Promise((ok,no)=>{const r=idb.open('RPHubDB',1);r.onupgradeneeded=()=>r.result.createObjectStore('store');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
    return {db,state,api:vault.create(options)};
}
const bytes=new Uint8Array([137,80,78,71,13,10,26,10,1,2,3]);
async function sample(world='main',id='m1'){
    const hash=await S.digest(bytes),reply={raw:'图文原稿',html:'<img src="shore-image:'+hash+'">',role:'assistant',day:'2026-12-04',when:'2026-12-04 11:00',name:'合成角色'};
    const item={id:crypto.randomUUID(),owner:'char-a',world,worldName:world,source:{id,index:1,key:id,fingerprint:hash},savedAt:123,title:'',summary:'图文',reply,context:null,refs:[hash],generated:{},links:[]};
    return {hash,item,images:{[hash]:{type:'image/png',bytes}}};
}
test('并发同一消息只收藏一次，同ID跨世界分别保存，多个收藏只占一份图片',async()=>{
    const {db}=await env(),a=await sample(),b=await sample('side');
    const pair=await Promise.all([S.save(db,a.item,a.images),S.save(db,{...a.item,id:'other'},a.images)]);
    assert.equal(pair.filter(r=>r.changed).length,1);
    await S.save(db,b.item,b.images);
    assert.equal((await S.read(db)).items.length,2);assert.equal(Object.keys(await S.read(db,S.poolKey)).length,1);
    const remove=await S.remove(db,a.item.id,'char-a');assert.equal(Object.keys(remove.images).length,0);
    await S.remove(db,b.item.id,'char-a');assert.equal(Object.keys(await S.read(db,S.poolKey)).length,0);
    await assert.rejects(S.undo(db,remove),/后续修改/);
});
test('取消及撤销还原同一快照与二进制，来源和标题竞争不覆盖新记录',async()=>{
    const {db}=await env(),{item,images}=await sample();
    await S.save(db,item,images);const del=await S.remove(db,item.id,item.owner);
    await S.undo(db,del);assert.deepEqual((await S.read(db)).items[0],item);
    assert.deepEqual(await S.read(db,S.poolKey),images);await S.rename(db,item.id,item.owner,'','新的标题');
    await assert.rejects(S.rename(db,item.id,item.owner,'','过时标题'),/变化/);
    await assert.rejects(S.remove(db,item.id,item.owner,()=>false),/变化/);
});
test('无效图文和恢复门禁均原子拒绝，未知键及残缺资源保持拒绝',async()=>{
    const {db}=await env(),a=await sample();
    await assert.rejects(S.save(db,a.item,{}),/原图缺失/);assert.deepEqual(await S.read(db),S.empty());
    global.localStorage={getItem:()=>true};try{await assert.rejects(S.save(db,a.item,a.images),/恢复期间/);}finally{delete global.localStorage;}
    assert.deepEqual(await S.read(db,S.poolKey),{});assert.equal(V.allowed('rp_hub_shells_unknown'),false);
    assert.throws(()=>V.validate({schema:1,local:[],records:[{key:S.catalogKey,value:{...S.empty(),items:[a.item]}}]}),/拾贝/);
});
test('日历旧候选导出的加密包保留已有拾贝，兼容回退版可预检、完整恢复及重新导出',{skip:!process.env.SHELL_COMPAT_DIR},async()=>{
    const path=require('node:path'),dir=process.env.SHELL_COMPAT_DIR;
    assert.ok(dir,'set SHELL_COMPAT_DIR to the extracted baseline and rollback vault modules');
    const old=await env(require(path.join(dir,'old/full-backup.js'))),rollback=await env(require(path.join(dir,'rollback/full-backup.js'))),fresh=await env();
    const a=await sample();await S.save(fresh.db,a.item,a.images);
    const oldBackup=await old.api.backup(pass);const oldPlan=await fresh.api.preflight(await fresh.api.decrypt(oldBackup.text,pass));
    assert.equal(oldPlan.changes.length,0);assert.equal((await S.read(fresh.db)).items.length,1);
    const file=await fresh.api.backup(pass);assert.ok(!file.text.includes(a.item.reply.raw));assert.equal(file.counts.shellImages,1);
    const plan=await rollback.api.preflight(await rollback.api.decrypt(file.text,pass));assert.equal((await S.read(rollback.db)).items.length,0);
    await rollback.api.restore(plan,pass,{planDigest:plan.planDigest});
    assert.deepEqual(await S.read(rollback.db,S.poolKey),a.images);
    const back=await rollback.api.backup(pass);assert.equal((await fresh.api.preflight(await fresh.api.decrypt(back.text,pass))).changes.length,0);
});
test('恢复中断后继续和回退，两条路径都核对完整目录与图片池',async()=>{
    const source=await env(),a=await sample();await S.save(source.db,a.item,a.images);
    const file=await source.api.backup(pass);
    for(const op of ['rollback','resume']){
        const target=await env(),b=await sample('other');await S.save(target.db,b.item,b.images);const before=await S.read(target.db);
        const plan=await target.api.preflight(await target.api.decrypt(file.text,pass));target.state.stop='after-main';
        await assert.rejects(target.api.restore(plan,pass,{planDigest:plan.planDigest,replaceConflicts:true}),{code:'SIMULATED_CRASH'});
        assert.ok(target.api.pending());target.state.stop='';await target.api.recover(pass,op==='rollback'?'rollback':undefined);
        assert.deepEqual(await S.read(target.db),op==='rollback'?before:await S.read(source.db));
        assert.deepEqual(await S.read(target.db,S.poolKey),op==='rollback'?b.images:a.images);
    }
});

test('第一条纯文本收藏也能单独通过完整备份，文字写入不会重写现有图片池',async()=>{
    const fresh=await env(),sampled=await sample(),item=sampled.item;
    item.refs=[];item.reply.html='<p>图文原稿</p>';
    await S.save(fresh.db,item,{});
    const file=await fresh.api.backup(pass),plan=await fresh.api.preflight(await fresh.api.decrypt(file.text,pass));
    assert.equal(file.counts.shells,1);assert.equal(file.counts.shellImages,0);assert.equal(plan.changes.length,0);
    const picture=await sample('side');await S.save(fresh.db,picture.item,picture.images);
    await S.save(fresh.db,{...item,id:crypto.randomUUID(),world:'side-b'},{});
    assert.deepEqual(await S.read(fresh.db,S.poolKey),picture.images);
});
