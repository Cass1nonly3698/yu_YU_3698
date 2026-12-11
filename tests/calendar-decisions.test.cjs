const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {IDBFactory} = require('fake-indexeddb');
const Calendar = require('../assets/js/couple-calendar.js');
const Vault = require('../assets/js/full-backup.js');

const owner = 'synthetic-family';
function proposal(source='u2', original='a1', extras={}) {
    const cmd = {scope:'create',annual:false,value:{
        title:'去看海',category:'未来安排',date:'2026-12-13',time:'',zone:'',note:'',
        timing:'时间待定',status:'已约定',...extras
    }};
    const evidence = [...new Set([original,source])].map(id=>({
        id,role:id===source?'user':'assistant',fingerprint:createHash('sha256').update(id).digest('hex')
    }));
    return {source,proposal:original,agreement:source,cmd,evidence};
}
async function env(vault=Vault) {
    const idb = new IDBFactory();
    const req=idb.open('RPHubDB',1);
    const db=await new Promise((ok,no)=>{
        req.onupgradeneeded=()=>req.result.createObjectStore('store');
        req.onsuccess=()=>ok(req.result); req.onerror=()=>no(req.error);
    });
    const map=new Map();
    const localStorage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
    const api=vault.create({indexedDB:idb,localStorage,crypto,locks:{request:(k,o,work)=>work({})},estimate:()=>null});
    return {db,api};
}
test('候选事务独立于日历事项，重生成换名不改卡，多轮补充使旧卡失效',async()=>{
    const {db}=await env();
    const row=proposal(), {decision}=await Calendar.offer(db,owner,row);
    const d=await Calendar.read(db);
    assert.equal(d.changes.length,0);
    assert.deepEqual(Calendar.query(d,owner,{from:'2026-12-13',to:'2026-12-13'}),[]);
    assert.deepEqual(Calendar.decisionStates(d,'other'),[]);
    const rename=await Calendar.offer(db,owner,proposal('u2','a1',{title:'看海'}));
    assert.equal(rename.decision.id,decision.id);assert.equal(rename.decision.rev,1);assert.equal(rename.decision.cmd.value.title,'去看海');
    const update=await Calendar.offer(db,owner,proposal('u5','a1',{note:'东门见'}));
    assert.equal(update.decision.id,decision.id);assert.equal(update.decision.rev,2);
    await assert.rejects(Calendar.offer(db,owner,proposal('u6','a1',{date:'',timing:'日期待定'})),/原候选已有/);
    await assert.rejects(Calendar.decide(db,owner,decision.id,1,'confirm'),/后续修改/);
    await assert.rejects(Calendar.decide(db,owner,decision.id,2,'confirm',()=>false),/已变化/);
    assert.equal((await Calendar.read(db)).changes.length,0);
    const hits=await Promise.all([1,2].map(()=>Calendar.decide(db,owner,decision.id,2,'confirm')));
    assert.ok(hits.every(x=>x.state==='written'));assert.equal(hits.filter(x=>x.duplicate).length,1);
    assert.equal(hits[0].change.confirmedBy,'user');assert.equal(hits[0].change.value.note,'东门见');
    assert.equal((await Calendar.read(db)).changes.length,1);
    const data=await Calendar.read(db);
    assert.equal(Calendar.decisionStates(data,owner)[0].change.id,hits[0].change.id);
    assert.deepEqual(Calendar.validate(data),data);db.close();
});
test('跨轮补充地点时保留先前的日期来源和指纹，明确改期使用新的原消息',async()=>{
    const {db}=await env();
    const first=proposal();
    const earlier={id:'a0',role:'assistant',fingerprint:'a'.repeat(64)};
    assert.throws(()=>Calendar.offer(db,owner,{...first,dateSource:'a0'}),/日期来源/);
    const saved=await Calendar.offer(db,owner,{...first,evidence:[earlier,...first.evidence],dateSource:'a0'});
    assert.equal(saved.decision.dateSource,'a0');
    const later=proposal('u3','a1',{note:'东门'});
    await assert.rejects(Calendar.offer(db,owner,later),/保留.*日期/);
    await assert.rejects(Calendar.offer(db,owner,{...later,evidence:[{...earlier,fingerprint:'b'.repeat(64)},...later.evidence]}),/保留.*日期/);
    const updated=await Calendar.offer(db,owner,{...later,evidence:[earlier,...later.evidence]});
    assert.equal(updated.decision.dateSource,'a0');
    const reschedule=proposal('u4','a1',{date:'2026-12-14',note:'东门'});
    await assert.rejects(Calendar.offer(db,owner,reschedule),/改期请提供/);
    const next=await Calendar.offer(db,owner,{...reschedule,dateSource:'u4'});
    assert.equal(next.decision.dateSource,'u4');
    assert.equal(next.decision.rev,3);assert.equal(next.decision.cmd.value.date,'2026-12-14');
    assert.equal(Calendar.validate(await Calendar.read(db)).decisions[0].dateSource,'u4');
    db.close();
});
test('两个页面同时补充同一版，过期的增量不能覆盖地点或时间',async()=>{
    const {db}=await env();
    const {decision}=await Calendar.offer(db,owner,{...proposal(),expectedRev:0});
    const first={...proposal('u3','a1',{note:'东门'}),expectedRev:1};
    const second={...proposal('u4','a1',{timing:'具体时间',time:'18:00',zone:'Asia/Shanghai'}),expectedRev:1};
    const race=await Promise.allSettled([Calendar.offer(db,owner,first),Calendar.offer(db,owner,second)]);
    assert.equal(race[0].status,'fulfilled');assert.equal(race[0].value.decision.rev,2);
    assert.equal(race[1].status,'rejected');assert.match(race[1].reason.message,/后续修改/);
    const offerAgain=await Calendar.offer(db,owner,{...first,expectedRev:0});
    assert.equal(offerAgain.duplicate,true);
    await assert.rejects(Calendar.offer(db,owner,{...second,expectedRev:0}),/后续修改/);
    await assert.rejects(Calendar.offer(db,owner,{...proposal('u10','a9'),expectedRev:2}),/原候选已变化/);
    const current=Calendar.decisionState(await Calendar.read(db),owner,decision.id).decision;
    const refresh={...second,expectedRev:current.rev,cmd:{...second.cmd,value:{...second.cmd.value,note:current.cmd.value.note}}};
    const renewed=await Calendar.offer(db,owner,refresh);
    assert.equal(renewed.decision.rev,3);assert.equal(renewed.decision.cmd.value.note,'东门');
    assert.equal(renewed.decision.cmd.value.time,'18:00');
    await Calendar.decide(db,owner,decision.id,3,'skip');
    assert.equal((await Calendar.offer(db,owner,{...proposal('u5','a1'),expectedRev:1})).state,'skipped');
    db.close();
});
test('略过、撤销以及旧直接写入在改标题、改模型或改来源别名后均保留',async()=>{
    const {db}=await env();
    const {decision}=await Calendar.offer(db,owner,proposal());
    assert.equal((await Calendar.decide(db,owner,decision.id,1,'skip')).state,'skipped');
    assert.equal((await Calendar.decide(db,owner,decision.id,1,'confirm')).state,'skipped');
    assert.equal((await Calendar.offer(db,owner,proposal('u4','a1',{title:'到海滩散步'}))).state,'skipped');
    assert.equal((await Calendar.offer(db,owner,proposal('u4','a3',{title:'海边会合'}))).state,'skipped');
    await assert.rejects(Calendar.write(db,owner,proposal().cmd,{by:'character',source:'u4',request:'changed-model'}),/原卡/);
    const next=await Calendar.offer(db,owner,proposal('u8','a7'));
    const saved=await Calendar.decide(db,owner,next.decision.id,1,'confirm');
    const c=saved.change;
    await Calendar.write(db,owner,{scope:'undo',id:c.event,target:c.id,rev:c.id});
    assert.equal((await Calendar.offer(db,owner,proposal('u8','a6',{title:'重新起名'}))).state,'undone');
    assert.equal(Calendar.decisionState(await Calendar.read(db),owner,next.decision.id).state,'undone');
    const legacy=await Calendar.write(db,owner,proposal().cmd,{by:'character',source:'old-user',request:'old-contract'});
    await assert.rejects(Calendar.offer(db,owner,proposal('new-turn','old-user')),/已有写入/);
    const old=legacy.change;
    await Calendar.write(db,owner,{scope:'undo',id:old.event,target:old.id,rev:old.id});
    await assert.rejects(Calendar.offer(db,owner,proposal('new-turn','old-user',{title:'改名'})),/已撤销/);
    await assert.rejects(Calendar.write(db,owner,proposal('old-user','a1',{title:'另一个名字'}).cmd,
        {by:'character',source:'old-user',request:'new-title'}),/已撤销/);
    await Calendar.skipLegacy(db,owner,'previously-dismissed');
    await assert.rejects(Calendar.offer(db,owner,proposal('latest','previously-dismissed')),/略过/);
    await assert.rejects(Calendar.write(db,owner,proposal().cmd,{by:'character',source:'previously-dismissed'}),/略过/);
    assert.equal((await Calendar.offer(db,'another-parent',proposal('latest','previously-dismissed'))).state,'pending');
    db.close();
});
test('事务提交中断时不会给出成功回执，恢复写入仅产生一条正式变更',async()=>{
    const {db}=await env();
    const {decision}=await Calendar.offer(db,owner,proposal());
    const failing={transaction:(...args)=>{
        const tx=db.transaction(...args),store=tx.objectStore('store');
        const put=store.put.bind(store);
        store.put=(...values)=>{
            const req=put(...values);
            req.onsuccess=()=>tx.abort();
            return req;
        };
        return tx;
    }};
    await assert.rejects(Calendar.decide(failing,owner,decision.id,1,'confirm'));
    const unchanged=await Calendar.read(db);
    assert.equal(unchanged.changes.length,0);
    assert.equal(Calendar.decisionState(unchanged,owner,decision.id).state,'pending');
    assert.equal((await Calendar.decide(db,owner,decision.id,1,'confirm')).state,'written');
    assert.equal((await Calendar.read(db)).changes.length,1);db.close();
});
test('竞争的确认与略过只执行一个，后续人工修改阻止撤销',async()=>{
    const {db}=await env();
    const {decision:d}=await Calendar.offer(db,owner,proposal());
    const results=await Promise.all([Calendar.decide(db,owner,d.id,1,'skip'), Calendar.decide(db,owner,d.id,1,'confirm')]);
    assert.ok(results.every(x=>x.state==='skipped'));assert.equal((await Calendar.read(db)).changes.length,0);
    const next=await Calendar.offer(db,owner,proposal('u4','a3'));
    const c=(await Calendar.decide(db,owner,next.decision.id,1,'confirm')).change;
    await Calendar.write(db,owner,{scope:'single',id:c.event,rev:c.id,value:{...c.value,note:'我补充的地点'}});
    await assert.rejects(Calendar.write(db,owner,{scope:'undo',id:c.event,target:c.id,rev:c.id}),/后续修改/);
    const data=await Calendar.read(db);
    assert.equal(Calendar.occurrence(Calendar.index(data,owner).get(c.event),0).note,'我补充的地点');
    assert.equal(Calendar.decisionState(data,owner,next.decision.id).state,'written');
    db.close();
});
test('候选只可单次新增，拒绝番外角色、缺失证据、越权字段及还原期间写入',async()=>{
    const {db}=await env();const {cmd,...info}=proposal();
    for (const bad of [{...cmd,annual:true},{...cmd,scope:'single'},{...cmd,id:'other'},{...cmd,value:{...cmd.value,status:'已完成'}}]) {
        assert.throws(()=>Calendar.offer(db,owner,{...info,cmd:bad}),/仅支持/);
    }
    assert.throws(()=>Calendar.offer(db,'char__branch__side',proposal()),/主线/);
    assert.throws(()=>Calendar.offer(db,owner,{...info,cmd,evidence:[]}),/来源/);
    global.localStorage={getItem:()=>true};
    try {await assert.rejects(Calendar.offer(db,owner,proposal()),/恢复/);}finally{delete global.localStorage;}
    assert.deepEqual(await Calendar.read(db),{version:1,changes:[]});db.close();
});
test('完整加密备份及恢复保留候选、略过、日历实际记录与撤销',async()=>{
    const original=await env(),target=await env(), pass='synthetic-calendar-decisions';
    await Calendar.offer(original.db,owner,proposal());
    const b=await Calendar.offer(original.db,owner,proposal('u4','a3'));
    await Calendar.decide(original.db,owner,b.decision.id,1,'skip');
    const c=await Calendar.offer(original.db,owner,proposal('u6','a5'));
    const written=(await Calendar.decide(original.db,owner,c.decision.id,1,'confirm')).change;
    await Calendar.write(original.db,owner,{scope:'undo',id:written.event,rev:written.id,target:written.id});
    await Calendar.skipLegacy(original.db,owner,'prior-release-skip');
    const backup=await original.api.backup(pass);
    assert.equal(backup.counts.calendarItems,0);assert.equal(backup.counts.calendarChanges,2);
    assert.ok(!backup.text.includes('prior-release-skip'));
    const plan=await target.api.preflight(await target.api.decrypt(backup.text,pass));
    assert.deepEqual(await Calendar.read(target.db),Calendar.empty());
    await target.api.restore(plan,pass,{planDigest:plan.planDigest});
    const persisted=await Calendar.read(target.db);
    assert.deepEqual(persisted,await Calendar.read(original.db));
    assert.deepEqual(Calendar.decisionStates(persisted,owner).map(r=>r.state),['pending','skipped','undone']);
    for (const invalid of [
        d=>{d.decisions[1].changeId='missing';},
        d=>{d.decisions[1].keys.push(d.decisions[0].source);},
        d=>{d.decisions[2].changeId='missing';},
        d=>{d.decisions[0].evidence[0].fingerprint='bad';}
    ]) {const data=structuredClone(persisted); invalid(data); assert.throws(()=>Calendar.validate(data));}
    original.db.close();target.db.close();
});
const rollbackDir=process.env.CALENDAR_SEMANTIC_ROLLBACK_DIR, baselineDir=process.env.CALENDAR_SEMANTIC_BASE_DIR;
test('正式基线归档和兼容回退版双向恢复，回退期间旧工具不能绕过略过与撤销',
    {skip:!rollbackDir || !baselineDir}, async()=>{
        const path=require('node:path');
        const rollbackStore=require(path.join(rollbackDir,'couple-calendar.js'));
        const source=await env(),back=await env(require(path.join(rollbackDir,'full-backup.js')));
        const original=await env(require(path.join(baselineDir,'full-backup.js')));
        const pass='synthetic-calendar-backout';
        const manual=proposal('old','original',{title:'基线原有事项'}).cmd;
        await require(path.join(baselineDir,'couple-calendar.js')).write(original.db,owner,manual);
        async function transfer(from,to) {
            const backup=await from.api.backup(pass),clear=await to.api.decrypt(backup.text,pass);
            const plan=await to.api.preflight(clear);
            await to.api.restore(plan,pass,{planDigest:plan.planDigest,replaceConflicts:true});
        }
        await transfer(original,source);
        const first=await Calendar.offer(source.db,owner,{...proposal(),dateSource:'a1'});
        await Calendar.decide(source.db,owner,first.decision.id,1,'skip');
        const second=await Calendar.offer(source.db,owner,proposal('u4','a3'));
        const confirmed=await Calendar.decide(source.db,owner,second.decision.id,1,'confirm');
        const c=confirmed.change;
        await Calendar.write(source.db,owner,{scope:'undo',id:c.event,rev:c.id,target:c.id});
        await Calendar.offer(source.db,owner,proposal('u6','a5',{title:'尚在商量'}));
        await transfer(source,back);
        assert.deepEqual(await rollbackStore.read(back.db),await Calendar.read(source.db));
        for(const sourceId of ['u2','u4','u6']) {
            await assert.rejects(rollbackStore.write(back.db,owner,proposal().cmd,
                {by:'character',source:sourceId,request:'renamed:'+sourceId}),/原卡/);
        }
        await rollbackStore.skipLegacy(back.db,owner,'rollback-dismiss');
        await transfer(back,source);
        assert.deepEqual(Calendar.decisionStates(await Calendar.read(source.db),owner).map(x=>x.state),
            ['skipped','undone','pending']);
        assert.equal((await Calendar.read(source.db)).decisions[0].dateSource,'a1');
        await assert.rejects(Calendar.offer(source.db,owner,proposal('u8','rollback-dismiss')),/略过/);
        // Even the unchanged baseline vault preserves the whole calendar value byte-for-byte on export/restore.
        await transfer(source,original);
        assert.deepEqual(await Calendar.read(original.db),await Calendar.read(source.db));
        for(const ctx of [original,source,back]) ctx.db.close();
    });
