const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {IDBFactory}=require('fake-indexeddb');
const J=require('../assets/js/fry-journal.js'),S=require('../assets/js/shell-store.js'),V=require('../assets/js/full-backup.js');
global.FryJournal=J;require('../assets/js/fry-chat.js');
const pass='synthetic-journal-123',day='2026-12-06',owner='char-a';
async function env(vault=V){
    const idb=new IDBFactory(),local=new Map(),state={};
    const db=await new Promise(ok=>{const r=idb.open('RPHubDB',1);r.onupgradeneeded=()=>r.result.createObjectStore('store');r.onsuccess=()=>ok(r.result);});
    const api=vault.create({indexedDB:idb,crypto,localStorage:{getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)},
        locks:{request:(_k,_o,fn)=>fn({})},estimate:async()=>null,failpoint:async step=>{if(step===state.stop)throw Object.assign(Error('interrupt'),{code:'SIMULATED_CRASH'});}});
    return {api,db,state,write:(a,c={})=>J.write(db,{guard:()=>true,world:'main',owner,by:'mom',...c},a),book:async()=>J.bookFor(await J.read(db),owner)};
}
const create={op:'create',day,text:'  今天的第一串泡泡。\n\n保留换行。 '};
test('正式空手札、基准日期、30句本地文案、扩充去重与同日快照',async()=>{
    const t=await env(),book=J.newBook(owner);
    assert.equal(book.entries.length,0);
    assert.equal(J.phrases.length,30);
    assert.equal(new Set(J.phrases).size,30);
    assert.equal(J.snapshot(book,'2026-12-05').weight,null);
    for(const d of [day,'2026-12-08','2027-05-01']){
        const {phrase,...state}=J.snapshot(book,d);
        assert.ok(J.phrases.includes(phrase));
        assert.equal(J.snapshot(structuredClone(book),d).phrase,phrase);
        assert.deepEqual(state,{weight:178,length:6.4,tint:'月光白渐浅粉',nest:'恒温水晶瓶',toy:'发光小海螺'});
    }
    const found=new Set();
    for(let i=0;i<730;i++)found.add(J.snapshot(book,new Date(Date.UTC(2026,11,6+i)).toISOString().slice(0,10)).phrase);
    assert.equal(found.size,30);
    await t.write(create);
    const before=await t.book(),original=before.entries[0].snapshot;
    await t.write({op:'rules',revision:before.revision,day,patch:{phrases:[...J.phrases,J.phrases[0],'新增的合成短句']}});
    await t.write(create);
    const after=await t.book();
    assert.equal(after.rules.at(-1).patch.phrases.length,31);
    assert.deepEqual(after.entries.map(e=>e.snapshot),[original,original]);
});
test('多人同天补写、并发重试、权限及编辑竞争',async()=>{
    const t=await env();const a=await t.write(create),b=await t.write(create);assert.notEqual(a.id,b.id);
    const q={by:'dad',request:'turn-12'};const x=await Promise.all([t.write({op:'append',id:a.id,rev:1,text:'午后'},q),t.write({op:'append',id:a.id,rev:1,text:'重试'},q)]);
    assert.equal(x.filter(r=>r.repeated).length,1);let e=(await t.book()).entries[0];assert.equal(e.notes[0].text,create.text);
    await assert.rejects(t.write({op:'edit',id:e.id,rev:2,note:e.notes[0].id,text:'覆盖'}, {by:'dad'}),/自己的/);
    await assert.rejects(t.write({op:'append',id:e.id,rev:1,text:'过时'}),/新留言/);
    await t.write({op:'edit',id:e.id,rev:2,note:e.notes[1].id,text:'晚安'}, {by:'dad'});
    assert.throws(()=>t.write(create,{world:'side'}),/主线/);
    await assert.rejects(t.write(create,{guard:()=>false}),/变化/);
    await t.write({op:'remove',id:e.id,rev:3});await assert.rejects(t.write({op:'append',id:e.id,rev:1,text:'重来'},q),/已移除/);
});
test('每日状态确定性、连续增长、回填、短句与历史快照',async()=>{
    const t=await env();assert.equal(J.snapshot(null,day).weight,null);
    await t.write({op:'rules',revision:0,day:'2026-11-01',patch:{weight:12.1,length:5.2,weightRate:.43,lengthRate:.21,phrases:['慢慢游 ♡'],nest:'珊瑚盅'}});
    const a=await t.write(create);const b=await t.book(),s=J.snapshot(b,day);
    assert.deepEqual(s,J.snapshot(structuredClone(b),day));assert.equal(s.phrase,'慢慢游 ♡');
    const deltas=new Set();for(let i=1;i<27;i++){const d=n=>'2026-11-'+String(n).padStart(2,'0');const delta=J.snapshot(b,d(i+1)).weight-J.snapshot(b,d(i)).weight;assert.ok(delta>=.2&&delta<=.61);deltas.add(delta.toFixed(1));}assert.ok(deltas.size>1);
    assert.equal(J.snapshot(b,'2026-10-31').weight,null);await t.write({op:'rules',revision:b.revision,day:'2026-12-02',patch:{weight:30,nest:'水晶瓶'}});
    const e=(await t.book()).entries[0];assert.deepEqual(e.snapshot,s);await t.write({op:'correct',id:a.id,rev:e.rev,patch:{weight:13.22}});assert.equal((await t.book()).entries[0].snapshot.weight,13.2);
});
test('尾长保留原始精度，新增记录、更正和保险柜往返均不重算旧篇',async()=>{
    const t=await env();
    const old=await t.write(create);
    const previous=(await t.book()).entries[0];
    const later='2026-12-08';
    await t.write({op:'rules',revision:(await t.book()).revision,day:later,patch:{length:6.4157}});
    const fresh=await t.write({...create,day:later});
    let book=await t.book();
    assert.equal(book.rules.at(-1).patch.length,6.4157);
    const current=book.entries.find(e=>e.id===fresh.id);
    assert.equal(current.snapshot.length,6.4157);
    await t.write({op:'correct',id:fresh.id,rev:current.rev,patch:{weight:178.26}});
    book=await t.book();
    assert.equal(book.entries[1].snapshot.weight,178.3);
    assert.equal(book.entries[1].snapshot.length,6.4157);
    await t.write({op:'correct',id:fresh.id,rev:book.entries[1].rev,patch:{length:6.41}});
    book=await t.book();
    assert.equal(book.entries[1].snapshot.length,6.41);
    assert.deepEqual(book.entries.find(e=>e.id===old.id),previous);
    assert.equal(previous.snapshot.length,6.4);
    const dst=await env(), archive=await t.api.backup(pass);
    const plan=await dst.api.preflight(await dst.api.decrypt(archive.text,pass));
    await dst.api.restore(plan,pass,{planDigest:plan.planDigest});
    assert.deepEqual(await dst.book(),book);
});
test('主线本机工具、角色权限、明确请求、读取分页、拒绝跨线和停止门禁',async()=>{
    const t=await env(),ctx={world:'main',owner,today:day,source:'u1',text:'帮我在成长手札写下今天的留言',current:()=>true},sg=new AbortController().signal;
    const call=(c,n,a)=>FryChat.execute(t.db,c,'fry_journal_'+n,a,sg);
    const a=await call(ctx,'write',{action:'create',text:'鱼苗'.repeat(1800)});
    assert.match((await call(ctx,'write',{action:'create',text:'重试'})).status,/未重复/);
    const res=await call(ctx,'find',{entry:a.entry});assert.equal(res.next,2000);
    assert.equal((await call(ctx,'find',{entry:a.entry,offset:2000})).next,null);
    await assert.rejects(call({...ctx,world:'side'},'find',{}),/主线/);
    await assert.rejects(call({...ctx,text:'假如今天写日记'},'write',{action:'create',text:'跳过'}),/明确/);
    await assert.rejects(call({...ctx,text:'更新成长手札鱼窝'},'write',{action:'state',nest:'深海'}),/确认/);
    await assert.rejects(call({...ctx,current:()=>false},'find',{}),/主线/);
});
test('同一段当轮发言决定写工具与执行权限，查阅及无关剧情仅可读',async()=>{
    const t=await env(),sg=new AbortController().signal,source='natural';
    const ctx={world:'main',owner,today:day,source,current:()=>true};
    const offered=text=>FryChat.toolsFor(text).find(t=>t.callName==='fry_journal_write')?.definition.function.parameters.properties.action.enum||[];
    const write=(text,args,overrides={})=>FryChat.execute(t.db,{...ctx,text,...overrides},'fry_journal_write',args,sg);
    const line='（我轻轻摇了摇拨浪鼓）爹地，快把成长手札翻开给咱家宝宝记上值得珍藏的一笔吧！';
    for(const wording of [line,'（我把奶瓶放下）祁煜，拿出手札，把刚才那个瞬间记下来吧。',
        '爹地，给咱们宝宝留两句吧。','亲爱的，打开手札，给小鱼添几句吧！']){
        assert.ok(FryChat.relevant(wording));assert.deepEqual(offered(wording),['create']);
    }
    for(const wording of ['老公，快把成长手札拿出来看看你上次记下的一笔。','老公，把手札拿出来，我自己来写。','把手札拿出来，等明天再记上。',
        '如果方便，快把手札拿出来记上一笔','她说：“快把手札拿出来记上。”','快把成长手札拿出来，别给宝宝记上。','老公，拿出宝宝的成长记录。','宝宝好可爱。']){
        assert.equal(offered(wording).length,0);await assert.rejects(write(wording,{action:'create',text:'跳过'}));
    }
    for(const op of ['state','edit','correct','remove','append'])await assert.rejects(write(line,{action:op,weight:178}));
    await assert.rejects(write(line,{action:'create',day:'2020-01-01',text:'历史'}));
    await assert.rejects(write(line,{action:'create',text:'跨线'},{world:'side'}));
    const args={action:'create',text:'今天，爹地听见你的笑声。'};
    await write(line,args);await write(line,{...args,text:'模拟重新生成'});
    const book=await t.book();assert.equal(book.entries.length,1);assert.equal(book.entries[0].notes[0].by,'dad');
    assert.equal(book.entries[0].notes[0].text,args.text);
});
test('图文独立保留、精确归属、密文、预检、旧库兼容、回退版双向恢复、中断恢复与回滚',async()=>{
    const src=await env(),d=await src.write(create);
    const raw=new Uint8Array([137,80,78,71,13,10,26,10,42]),hash=await S.digest(raw);
    const reply={raw:'合成图文原稿',html:'<img src="shore-image:'+hash+'">',role:'assistant',day,when:day+' 11:00',name:'合成角色'};
    const img={type:'image/png',bytes:raw},item={id:'shell-test',owner,world:'main',worldName:'主线',source:{id:'m1',index:1,key:'m1',fingerprint:hash},savedAt:12,title:'小海螺',summary:'合成图文',reply,context:null,refs:[hash],generated:{},links:[]};
    await S.save(src.db,item,{[hash]:img});await S.save(src.db,{...item,id:'offworld',world:'side'},{[hash]:img});
    await assert.rejects(src.write({op:'links',id:d.id,rev:1,links:['offworld']}),/主线/);
    await src.write({op:'links',id:d.id,rev:1,links:[item.id]});await S.remove(src.db,item.id,owner);
    const media=await J.read(src.db,J.mediaKey);assert.equal(media.items[0].reply.raw,reply.raw);assert.deepEqual(media.pool[hash],img);
    const archive=await src.api.backup(pass);assert.equal(archive.counts.fryImages,1);assert.ok(!archive.text.includes(create.text));
    await assert.rejects(src.api.decrypt(archive.text,'incorrect-passphrase'));
    const dir=process.env.FRY_COMPAT_DIR;assert.ok(dir);
    const old=await env(require(path.join(dir,'old/full-backup.js'))), rb=require(path.join(dir,'rollback/full-backup.js'));
    assert.equal((await src.api.preflight(await src.api.decrypt((await old.api.backup(pass)).text,pass))).changes.length,0);
    const t=await env(rb),plan=await t.api.preflight(await t.api.decrypt(archive.text,pass));assert.equal(await t.book(),undefined);
    await t.api.restore(plan,pass,{planDigest:plan.planDigest});assert.deepEqual(await t.book(),await src.book());assert.deepEqual(await J.read(t.db,J.mediaKey),media);
    assert.equal((await src.api.preflight(await src.api.decrypt((await t.api.backup(pass)).text,pass))).changes.length,0);
    for(const mode of ['rollback','resume']){
        const target=await env();await target.write({...create,text:'恢复前'});const before=await target.book();
        const plan=await target.api.preflight(await target.api.decrypt(archive.text,pass));target.state.stop='after-main';
        await assert.rejects(target.api.restore(plan,pass,{planDigest:plan.planDigest,replaceConflicts:true}),{code:'SIMULATED_CRASH'});
        target.state.stop='';await target.api.recover(pass,mode==='rollback'?mode:undefined);assert.deepEqual(await target.book(),mode==='rollback'?before:await src.book());
        assert.deepEqual(await J.read(target.db,J.mediaKey),mode==='rollback'?J.emptyMedia():media);
    }
    const plain=await env();await plain.write(create);
    const plainFile=await plain.api.backup(pass);
    const plainPlan=await t.api.preflight(await t.api.decrypt(plainFile.text,pass));
    assert.ok(plainPlan.changes.some(c=>c.key===J.mediaKey&&c.conflict));
    await t.api.restore(plainPlan,pass,{planDigest:plainPlan.planDigest,replaceConflicts:true});
    assert.deepEqual(await J.read(t.db,J.mediaKey),J.emptyMedia());
    assert.equal(V.allowed('rp_hub_fry_journal_unknown'),false);
});
