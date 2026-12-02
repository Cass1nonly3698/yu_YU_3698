// Full app and real IndexedDB in a disposable browser. Every HTTP endpoint is fulfilled locally.
const assert=require('node:assert/strict');
const {launch,syntheticFixture,appEval,root}=require('./residence-harness.cjs');
const fixture=syntheticFixture();
const record=(data,k)=>data.records.find(r=>r.key==='rp_hub_'+k).value;
const set=(k,v)=>{const r=fixture.records.find(r=>r.key==='rp_hub_'+k);if(r)r.value=v;else fixture.records.push({key:'rp_hub_'+k,value:v});};
const row=(id,role,content)=>({id,role,content});
const main=[row('common','user','继承暗号为青铜铃。'), row('common-a','assistant','这是共同历史。')];
const pair=[row('u-side','user','潮汐灯塔的钥匙在哪里？'),row('a-side','assistant','潮汐灯塔的钥匙藏在白色贝壳里。')];
const other=[row('u-side','user','潮汐灯塔的钥匙呢？'),row('a-side','assistant','潮汐灯塔的钥匙沉在黑井底。')];
const future=[row('future','assistant','计划在三十年后的月蚀航行，尚未启程。')];
const memory={id:'memory-side',no:1,turn:2,classicMemory:true,enabled:true,summary:'潮汐灯塔的钥匙藏在白色贝壳里。',
 sourceUserIds:['u-side'],sourceAssistantIds:['a-side'],sourceUserText:pair[0].content,sourceAssistantText:pair[1].content,
 embeddingModel:'synthetic-embedding',embeddingApiUrl:'https://offline.invalid',embeddingEncoding:'int8:maxabs:v1',embeddingQ:'fwA=',embeddingDims:2,embeddingScale:1/127};
set('chat_char-a',main);set('classic_memories_char-a',[]);
set('chat_char-a__branch__side',[...main,...pair,...future]);
set('classic_memories_char-a__branch__side',[memory]);
set('chat_char-a__branch__long-side',[...main,...pair,...other.map(r=>({...r,id:'other-'+r.id}))]);
set('classic_memories_char-a__branch__long-side',[]);
const branches=record(fixture,'branches_char-a');
branches.branches[1].name='白礁';branches.branches[2].name='黑井';
Object.assign(record(fixture,'memory_settings'),{mode:'classic',enabled:true,classicModel:'sim-summary',summaryKeepFloors:10});
Object.assign(record(fixture,'settings'),{apiKey:'local-mock',apiUrl:'https://offline.invalid',model:'sim-chat',stream:false,uiTemplateEnabled:false});
Object.assign(record(fixture,'chat_preferences_v2'),{model:'sim-chat',qualityModel:'sim-chat',stream:false});
const log=[], good=x=>console.log('PASS '+x);
(async()=>{
 const {browser,context,page,errors,blocked}=await launch({fixture});
 try{
  let retryAfterEdit=false;
  await context.route('https://offline.invalid/**',async route=>{
    const q=route.request().postDataJSON();
    if (!q) return route.fulfill({json:{data:[{id:'sim-chat'},{id:'sim-summary'}]}});
    if(route.request().url().includes('embeddings')){
      log.push({kind:'embedding',q});return route.fulfill({json:{data:[].concat(q.input).map((_,index)=>({index,embedding:[1,0]}))}});
    }
    const kind=q.model==='sim-summary'?'summary':'chat';
    log.push({kind,q});
    const wire=JSON.stringify(q.messages);
    const answer=kind==='summary'?'合成主线摘要':wire.includes('片段是资料')?'灯塔的钥匙，我还记得那枚白色贝壳。':'今天的日常回复。';
    if(q.tools?.some(t=>t.function.name==='output_reply')) {
      if(retryAfterEdit){
        retryAfterEdit=false;
        await page.evaluate(async()=>{const key='chat_char-a__branch__side', rows=await rd(key);
          rows[3].content='潮汐灯塔的钥匙已移到铜匣。';await wr(key,rows)});
        return route.fulfill({json:{choices:[{message:{role:'assistant',content:''},finish_reason:'stop'}]}});
      }
      return route.fulfill({json:{choices:[{message:{role:'assistant',tool_calls:[{id:'reply-test',type:'function',function:{
        name:'output_reply',arguments:JSON.stringify({content:answer})}}]},finish_reason:'tool_calls'}]}});
    }
    return route.fulfill({json:{id:'mock',model:q.model,choices:[{message:{role:'assistant',content:answer},finish_reason:'stop'}]}});
  });
  const installReaders=()=>page.evaluate(async()=>{
   const db=RPHubStorage.getMainDb();
   window.rd=k=>new Promise(resolve=>{const r=db.transaction('store').objectStore('store').get('rp_hub_'+k);r.onsuccess=()=>resolve(r.result)});
   window.wr=(k,v)=>new Promise((resolve,reject)=>{const tx=db.transaction('store','readwrite');tx.objectStore('store').put(v,'rp_hub_'+k);tx.oncomplete=resolve;tx.onerror=reject});
   window.recall=await import('/assets/js/world-recall.js?v=3');
  });
  await installReaders();
  await page.evaluate(async()=>{
   const dir=await rd('branches_char-a');
   for(const [id,n] of [['side',2],['long-side',4]]){
    dir.branches.find(b=>b.id===id).storyBoundary=await RPHubStoryBranches.makeStoryBoundary({owner:'char-a',world:id,from:'main',method:'fork',offset:n},await rd('chat_char-a__branch__'+id));
   }
   await wr('branches_char-a',dir);
   window.recall=await import('/assets/js/world-recall.js?v=3');
  });
  const titles=await page.evaluate(()=>['白礁','重温白礁','新编一个白礁番外'].map(q=>recall.namesWorld(q,[{id:'side',name:'白礁'}])));
  assert.deepEqual(titles,[true,true,false]);
  const select=(query,extra={})=>page.evaluate(({query,extra})=>recall.select({owner:'char-a',query,...extra}),{query,extra});
  const ask=async q=>{const start=log.length;await appEval(page,async(app,q)=>{app.userInput=q;await app.sendMessage()},q);
   const requests=log.slice(start).filter(r=>r.kind==='chat');assert.ok(requests.length,'正常聊天入口应发出模拟请求');return JSON.stringify(requests.at(-1).q.messages)};
  await appEval(page,app=>{app.settings.apiKey='local-mock';app.settings.apiUrl='https://offline.invalid';app.settings.model='sim-chat';app.settings.stream=false;app.settings.uiTemplateEnabled=false;});
  assert.equal(await appEval(page,app=>app.memorySettings.worldRecall),false);
  assert.ok(!(await ask('还记得白礁番外的潮汐灯塔吗？')).includes('片段是资料'));
  const first=(await select('还记得白礁番外的潮汐灯塔吗？'))[0];
  assert.equal(first.ref.memoryId,'memory-side');assert.equal(first.ref.anchors.length,2);
  for(const q of ['今天吃晚饭了吗','还记得晚饭吗','别提白礁番外的灯塔','只问主线，白礁番外的灯塔不算','番外里的青铜铃','还记得番外潮汐灯塔的钥匙吗？'])assert.deepEqual(await select(q),[],q);
  assert.ok((await select('还记得三十年后的月蚀航行吗？')).some(x=>x.excerpt.includes('尚未启程')));
  assert.ok((await select('黑井番外的灯塔钥匙呢？')).some(x=>x.excerpt.includes('黑井底')));
  assert.ok((await select('黑井番外的灯塔钥匙呢？')).every(x=>x.ref.world==='long-side'&&!x.excerpt.includes('白色贝壳')));
  assert.deepEqual(await select('还记得三十年后的月蚀航行吗？',{localTexts:['主线也安排了三十年后的月蚀航行。']}),[]);
  assert.deepEqual(await select('还记得蓝岛番外的灯塔吗？'),[]);
  const vector={model:'synthetic-embedding',apiUrl:'https://offline.invalid',vector:[1,0]};
  assert.deepEqual(await select('还记得喝果汁吗？',{embedding:vector}),[]);
  assert.ok((await select('白礁番外的信物是什么？',{embedding:vector})).some(x=>x.ref.memoryId==='memory-side'));
  for(const v of [{...vector,model:'different'},{...vector,apiUrl:'other'},{...vector,vector:[1]}])
    assert.ok(!(await select('番外的信物是什么？',{embedding:v})).length);
  for(const b of [{fragments:1,tokens:600},{fragments:3,tokens:10}]){
    const list=await select('白礁番外的潮汐灯塔',{budget:b});assert.ok(list.length<=b.fragments || list.every(p=>p.ref.range.whole));if(b.tokens===10)assert.equal(list.length,0);
  }
  const expanded=await page.evaluate(async()=>{
      const key='chat_char-a__branch__side',before=await rd(key);
      const text=('蓝帆越过河湾。'.repeat(730))+'霜叶信物在晚钟之后出现。';
      try{
          await wr(key,[...before,{id:'wide-panel',role:'assistant',content:text}]);
          const query='《白礁》里的霜叶信物呢？',base=recall.requestBudget([],query,[],true);
          const full=await recall.select({owner:'char-a',query,namedIntent:true,budget:base});
          const late=await recall.fitRequest(full,{...base,tokens:250,total:440},query);
          const verified=await recall.refresh(late,'char-a');
          if(!verified.some(p=>p.excerpt.includes('霜叶信物')) || recall.measureQuotes(recall.quotes(verified)).total>440)
              throw Error('最终请求空间缩小时仍应能核验节选与预算');
          const tight=await recall.select({owner:'char-a',query,namedIntent:true,budget:{...base,tokens:600,total:900}});
          const packed=recall.requestBudget([{role:'system',content:'合'.repeat(30000)}],query,[],true);
          const empty=await recall.select({owner:'char-a',query,namedIntent:true,budget:packed});
          return {full:full.some(p=>p.excerpt===text),tight:tight.some(p=>p.excerpt.includes('霜叶信物')) && !tight.some(p=>p.ref.range.whole),
              noRoom:packed.total===0 && empty.length===0};
      }finally{await wr(key,before)}
  });
  assert.deepEqual(expanded,{full:true,tight:true,noRoom:true});
  // The earlier chat action schedules the normal autosave. Wait for those
  // transactions before attributing any writes to the standalone recall read.
  await page.waitForTimeout(1600);
  const readonlyProbe=await page.evaluate(async()=>{
    const original=IDBDatabase.prototype.transaction, seen=[];
    IDBDatabase.prototype.transaction=function(store,mode,...rest){seen.push(mode||'readonly');return original.call(this,store,mode,...rest)};
    try {const p=await recall.select({owner:'char-a',query:'记得白礁番外的钥匙吗'});await recall.resolve(p[0].ref,'char-a')}
    finally{IDBDatabase.prototype.transaction=original}
    return seen;
  });
  assert.ok(readonlyProbe.length>0&&readonlyProbe.every(mode=>mode==='readonly'));
  await page.evaluate(async()=>{
    let m=await rd('classic_memories_char-a__branch__side');m[0].summary='继承暗号为青铜铃。';
    await wr('classic_memories_char-a__branch__side',m);
  });
  assert.ok((await select('白礁番外的青铜铃')).every(p=>!p.excerpt.includes('青铜铃')));
  assert.deepEqual(await page.evaluate(p=>recall.refresh([p],'char-a'),first),[]);
  await page.evaluate(async text=>{
    let m=await rd('classic_memories_char-a__branch__side');m[0].summary=text;
    await wr('classic_memories_char-a__branch__side',m);
  },memory.summary);
  good('明确及模糊提问、相反剧情、未来计划、日常与否定、继承排除、向量兼容性、可调预算');
  await appEval(page,app=>{app.currentView='memory';app.showMemorySettings=true});
  const toggle=page.getByRole('checkbox',{name:'主线跨世界记忆召回'});await toggle.check({force:true});
  if(process.env.CABINET_OUTPUT) await page.screenshot({path:process.env.CABINET_OUTPUT+'/recall-setting.png'});
  await appEval(page,app=>{app.currentView='chat'});
  let sent=await ask('还记得白礁番外的潮汐灯塔钥匙吗？另外，主线里，明天要修窗。');
  assert.ok(sent.includes('白色贝壳里')&&!sent.includes('沉在黑井底'));
  assert.ok(!JSON.parse(sent).filter(m=>m.role==='system').some(m=>JSON.stringify(m.content).includes('白色贝壳')));
  assert.ok(JSON.parse(sent).filter(m=>m.role==='user').some(m=>JSON.stringify(m.content).includes('白色贝壳')));
  let refs=await appEval(page,app=>app.chatHistory.at(-1).worldRecallSources);
  assert.ok(refs?.length);assert.ok(!JSON.stringify(refs).includes('白色贝壳'));
  await page.getByRole('button',{name:'记忆依据',exact:true}).last().click();
  await page.getByText('本轮参考 · 白礁',{exact:true}).first().waitFor();
  if(process.env.CABINET_OUTPUT) await page.screenshot({path:process.env.CABINET_OUTPUT+'/recall-source.png'});
  await appEval(page,app=>app.closeMemoryCitation());
  assert.ok((await ask('那后来呢？')).includes('片段是资料'));
  sent=await ask('黑井那边呢？');
  assert.ok(sent.includes('黑井底')&&!sent.includes('白色贝壳'));
  assert.ok((await ask('白礁准备什么时候航行？')).includes('尚未启程'));
  sent=await ask('午饭后我们去散步吧。');
  assert.ok(!sent.includes('白色贝壳')&&sent.includes('明天要修窗'));
  assert.equal(log.filter(r=>r.kind==='embedding').length,0);
  good('应用开关、真实聊天入口、记忆依据、主线单独约定、下一轮消除番外细节、基础模式零嵌入');
  // Drive the real extraction and five-turn compression, including the tagged mixed turn.
  await appEval(page,async app=>{
    for(let i=0;i<33;i++) app.chatHistory.push({id:'bu'+i,role:'user',content:'合成日常 '+i},{id:'ba'+i,role:'assistant',content:'散步日记 '+i});
    await app.startBatchMemoryExtraction();
  });
  await page.waitForFunction(()=>{const a=document.querySelector('#app').__vue_app__._container._vnode.component.proxy;return ['done','error'].includes(a.memoryBackfillProgress.status)},null,{timeout:60000});
  const stored=await page.evaluate(()=>rd('classic_memories_char-a'));
  const parent=stored.find(m=>m.secondaryCompressed&&m.sourceMemories?.some(x=>x.worldRecallSources?.length));
  assert.ok(parent,'五轮压缩的子总结应保留来源');assert.ok(parent.sourceMemories.find(x=>x.worldRecallSources?.length).summary.includes('修窗'));
  assert.ok(!log.filter(r=>r.kind==='summary').some(r=>JSON.stringify(r.q.messages).includes('白色贝壳')));
  assert.ok(stored.filter(m=>m.secondaryCompressed).length>=2);
  assert.ok(parent.summary.includes('明天要修窗'));
  await appEval(page,(app,no)=>app.showMemoryCitation(no),parent.no);
  await page.getByText('总结关联原文 · 白礁',{exact:true}).first().waitFor();
  await appEval(page,app=>app.closeMemoryCitation());
  good('实际逐轮补录、连续两组五轮压缩、子总结依据及混合主线约定');
  await appEval(page,async app=>{await app.switchStoryBranch('long-side')});
  assert.ok(!(await ask('记得白礁番外的灯塔吗？')).includes('片段是资料'));
  await appEval(page,async app=>{await app.switchStoryBranch('main')});
  // Export genuine references generated by the chat pipeline, restore with the normal vault in a fresh browser.
  await page.goto('https://an-residence-test.invalid/full-backup.html');
  const encrypted=await page.evaluate(async()=>(await RPHubFullBackup.create().backup('synthetic-world-v1')).text);
  assert.ok(!encrypted.includes('白色贝壳'));
  const restored=await launch({fixture:syntheticFixture()});
  try {
    await restored.page.goto('https://an-residence-test.invalid/seed');
    await restored.page.addScriptTag({url:'/assets/js/full-backup.js'});
    assert.equal(await restored.page.evaluate(async text=>{
      const vault=RPHubFullBackup.create(), plan=await vault.preflight(await vault.decrypt(text,'synthetic-world-v1'));
      return (await vault.restore(plan,'synthetic-world-v1',{planDigest:plan.planDigest,replaceConflicts:true})).status;
    },encrypted),'verified');
    await restored.page.goto('https://an-residence-test.invalid/index.html');
    await restored.page.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?._container._vnode.component.proxy.startupChatReady);
    await appEval(restored.page,app=>app.openMessageCitations(app.chatHistory.find(r=>r.worldRecallSources?.length)));
    await restored.page.getByText('本轮参考 · 白礁',{exact:true}).first().waitFor();
    assert.equal(await appEval(restored.page,app=>app.memorySettings.worldRecall),true);
    const restoredRefs=await appEval(restored.page,app=>app.chatHistory.find(r=>r.worldRecallSources?.length).worldRecallSources);
    assert.deepEqual(restoredRefs,refs,'加密还原保留每个正文位置及追问起点');
    const compatibility=await restored.page.evaluate(async refs=>{
        const api=await import('/assets/js/world-recall.js?v=3'),r=refs.find(ref=>ref.range.focus);
        const {range,...legacy}=r;
        const live=await api.resolve(legacy,'char-a');
        const next=await api.continueRecall([legacy],'char-a');
        const replay=await api.replay(refs,'char-a',undefined,api.requestBudget([], '', [],true));
        assertReplay(replay,refs);
        function assertReplay(picks,original){
            if(picks.length!==original.length || !picks.some(p=>p.type.includes('仅作背景') && p.excerpt.includes('钥匙')))throw Error('工具续接需要保留原提问性质');
        }
        return {readsOld:live.texts.some(s=>s.includes('白色贝壳')),later:next.some(p=>p.excerpt.includes('尚未启程'))};
    },restoredRefs);
    assert.deepEqual(compatibility,{readsOld:true,later:true});
    const original=await require('node:fs/promises').readFile(require('node:path').join(root,'assets/js/app.js'),'utf8');
    const rollback=original.replace('const worldRecallAvailable = true;', 'const worldRecallAvailable = false;');
    assert.notEqual(original,rollback);
    await restored.context.route('**/assets/js/app.js?*',r=>r.fulfill({contentType:'application/javascript',body:rollback}));
    const rollbackChat=[];
    await restored.context.route('https://offline.invalid/**',r=>{
        const req=r.request().postDataJSON();
        if(req?.messages) rollbackChat.push(req);
        return r.fulfill({json:req?.messages?{choices:[{message:{role:'assistant',content:'日常回复。'}}]}:{data:[]}});
    });
    await restored.page.reload();
    await restored.page.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?._container._vnode.component.proxy.startupChatReady);
    await appEval(restored.page,async app=>{
      if(app.worldRecallAvailable || !app.memorySettings.worldRecall) throw Error('回退必须覆盖已开启的授权');
      app.settings.model='sim-chat';app.settings.apiKey='local-mock';app.settings.stream=false;
      app.userInput='还记得白礁番外的潮汐灯塔钥匙吗？';await app.sendMessage();
    });
    assert.ok(rollbackChat.length);
    assert.ok(!JSON.stringify(rollbackChat.at(-1).messages).includes('白色贝壳'));
    await appEval(restored.page,app=>app.openMessageCitations(app.chatHistory.find(r=>r.worldRecallSources?.length)));
    await restored.page.getByText('本轮参考 · 白礁',{exact:true}).first().waitFor();
  } finally {await restored.browser.close()}
  await page.goto('https://an-residence-test.invalid/index.html');
  await page.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?._container._vnode.component.proxy.startupChatReady);
  await installReaders();
  good('应用实际生成的来源经完整加密备份恢复，在全新隔离实例中能重新打开原文');
  // Seed one pre-existing compatible mainline vector, as on an indexed installation.
  await page.evaluate(async()=>{
    const items=await rd('classic_memories_char-a');
    const leaf=RPHubMemoryUtils.getSummarySources(items).find(m=>!m.worldDiscussion);
    Object.assign(leaf,{embeddingQ:'fwA=',embeddingDims:2,embeddingScale:1/127,
      embeddingModel:'synthetic-embedding',embeddingApiUrl:'https://offline.invalid',embeddingEncoding:'int8:maxabs:v1'});
    await wr('classic_memories_char-a',items);
  });
  await page.reload();await page.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?._container._vnode.component.proxy.startupChatReady);
  await installReaders();
  await appEval(page,app=>{app.memorySettings.mode='enhanced';app.memorySettings.embeddingModel='synthetic-embedding'});
  const q='还记得白礁番外的信物是什么？', queryCount=()=>log.filter(r=>r.kind==='embedding'&&r.q.input===q).length;
  await appEval(page,app=>{app.memorySettings.worldRecall=false});
  const oldCount=queryCount();
  assert.ok(!(await ask(q)).includes('片段是资料'));assert.equal(queryCount()-oldCount,1);
  await appEval(page,app=>{app.memorySettings.worldRecall=true});
  assert.ok((await ask(q)).includes('白色贝壳里'));assert.equal(queryCount()-oldCount,2);
  await appEval(page,app=>{app.memorySettings.mode='classic'});
  good('增强模式真实请求探针：开关各一次提问，各一次既有查询向量调用，打开时命中同义线索');
  await appEval(page,app=>{app.settings.model='gemini-sim';app.settings.preventTruncation=true});
  retryAfterEdit=true;
  const beforeRetry=log.length;
  await ask('还记得白礁番外的潮汐灯塔钥匙吗？');
  const retries=log.slice(beforeRetry).filter(r=>r.kind==='chat');
  assert.equal(retries.length,1,'重新核验发现正文已编辑，应本地结束重试');
  assert.ok(retries[0].q.messages.some(m=>m.role==='tool'&&JSON.parse(m.content).平行世界资料?.some(x=>x.片段.includes('白色贝壳'))));
  const stopped=await appEval(page,app=>app.worldRecallReceipts.at(-1));
  assert.deepEqual([stopped.status,stopped.sent],['source_invalid',false]);
  assert.ok(!(await appEval(page,app=>app.chatHistory.at(-1).worldRecallSources?.length)));
  await page.evaluate(async old=>{const k='chat_char-a__branch__side',rows=await rd(k);rows[3].content=old;await wr(k,rows)},pair[1].content);
  await appEval(page,app=>{app.settings.model='sim-chat'});
  good('Gemini 保持原输入工具与抗截断重试；两次发送之间改写来源，本地停止第二次请求且不新增回复依据');
  const owner='char-a',ref=refs[0];
  const live=()=>page.evaluate(async({ref,owner})=>{try{return await recall.resolve(ref,owner)}catch{return null}},{ref,owner});
  await page.evaluate(async()=>{let m=await rd('classic_memories_char-a__branch__side');m[0].enabled=false;await wr('classic_memories_char-a__branch__side',m)});
  assert.equal(await live(),null);
  assert.ok((await select('白礁番外的潮汐灯塔')).every(p=>!p.excerpt.includes('灯塔') && !p.ref.memoryId));
  await page.evaluate(async()=>{let m=await rd('classic_memories_char-a__branch__side');m[0].enabled=true;await wr('classic_memories_char-a__branch__side',m);
    let rows=await rd('chat_char-a__branch__side');rows[3].content='潮汐灯塔的钥匙改放银盒。';await wr('chat_char-a__branch__side',rows)});
  assert.equal(await live(),null);
  assert.deepEqual(await page.evaluate(async p=>recall.refresh([p],'char-a'),first),[]);
  const updated=await select('白礁番外的潮汐灯塔');assert.ok(updated.some(x=>x.excerpt.includes('银盒'))&&!updated.some(x=>x.ref.memoryId));
  await page.evaluate(async()=>{let d=await rd('branches_char-a');d.branches=d.branches.filter(b=>b.id!=='side');await wr('branches_char-a',d)});
  assert.equal(await live(),null);
  assert.deepEqual(await select('还记得番外白色贝壳吗'),[]);
  assert.deepEqual(await select('还记得白礁番外的潮汐灯塔钥匙吗'),[]);
  const performanceCase=await page.evaluate(async()=>{
    const k='chat_char-a__branch__long-side', original=await rd(k),rows=original.slice();
    for(let i=0;i<10000;i++)rows.push({id:'load-'+i,role:'assistant',content:('合成航海日志第'+i+'页。').repeat(24)});
    rows.push({id:'last-page',role:'assistant',content:'深蓝罗盘留在银芒礁的最末页。'});
    await wr(k,rows);
    try {
        const start=performance.now(),p=await recall.select({owner:'char-a',query:'黑井番外的银芒礁呢？'});
        return {ms:Math.round(performance.now()-start),hit:p.some(x=>x.excerpt.includes('最末页'))};
    }finally{await wr(k,original)}
  });
  assert.ok(performanceCase.hit);console.log('合成万条长文检索至末尾 '+performanceCase.ms+' ms');
  await page.reload();await page.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?._container._vnode.component.proxy.startupChatReady);
  assert.equal(await appEval(page,app=>app.memorySettings.worldRecall),true);
  assert.deepEqual(errors,[]);assert.deepEqual(blocked.filter(u=>u.includes('offline.invalid')),[]);
  good('支线隔离、停用／修改／删除实时失效、子世界继承不可复活、全局开关重开保留');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
