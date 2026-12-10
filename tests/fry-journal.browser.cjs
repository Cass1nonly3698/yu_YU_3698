const {launch,syntheticFixture,appEval}=require('./residence-harness.cjs');
const assert=require('node:assert/strict');
(async()=>{
 const f=syntheticFixture();f.records.find(r=>r.key==='rp_hub_memory_settings').value.enabled=false;
 const {browser,page,context,errors}=await launch({fixture:f});
 const go=v=>appEval(page,(a,v)=>a.openResidenceEntry(v),v);
 const book=()=>appEval(page,async a=>FryJournal.bookFor(await FryJournal.read(a.calendarDatabase()),a.currentCharacter.uuid));
 try{
    const turnDay='2026-12-04';
    await page.clock.setFixedTime(new Date(turnDay+'T12:00:00+08:00'));
    await go('study');await page.getByRole('button',{name:'鱼苗成长手札'}).click();
    await page.getByRole('button',{name:/翻开手札/}).click();
    await page.getByRole('button',{name:/新写一篇/}).click();await page.getByLabel('日记日期').fill('2026-12-03');
    await page.getByLabel('妈咪的留言').fill('昨日的小泡泡\n\n留着以后一起看。');await page.getByRole('button',{name:'保存',exact:true}).click();
    await page.locator('.fry-note').waitFor();
    await go('calendar');await page.getByRole('button',{name:/2026-12-03/}).click();
    await page.getByRole('button',{name:/当日手札/}).click();await page.locator('.fry-note p').filter({hasText:'昨日的小泡泡'}).waitFor();
    assert.match(await page.locator('.fry-writing time').innerText(),/2026 · 12 · 03/);
    // Reuse the real bookmark flow and original HTML image renderer, then remove the source.
    await go('chat');
    await page.locator('[data-chat-index="1"] .shell-bookmark').click();
    await page.getByText('这一刻已拾起',{exact:true}).waitFor();
    await go('fry');await page.getByRole('button',{name:/翻开手札/}).click();await page.getByText('整理本篇').click();await page.getByRole('button',{name:'关联拾贝'}).click();await page.locator('.fry-check input').check();await page.getByRole('button',{name:'保存',exact:true}).click();
    await appEval(page,async a=>a.removeShell(a.shellItems[0]));
    await page.getByRole('button',{name:/^拾贝 ·/}).click();
    await page.frameLocator('.fry-index iframe').last().getByText(/他把画笔/).waitFor();
    await page.getByRole('button',{name:'收起拾贝'}).click();
    await page.getByRole('button',{name:'成长设置'}).click();
    await page.getByLabel(/每日短句/).fill('窗边的小泡泡 ♡');await page.getByLabel(/小胖鱼体重/).fill('12.3');await page.getByRole('button',{name:'保存',exact:true}).click();
    await page.locator('.fry-dashboard').waitFor();assert.equal((await book()).entries[0].snapshot.weight,null);
    await page.getByText('整理本篇').click();await page.getByRole('button',{name:'更正快照'}).click();await page.getByLabel(/小胖鱼体重/).fill('11.4');await page.getByRole('button',{name:'保存',exact:true}).click();
    await page.locator('.fry-dashboard').getByText('11.4 g').waitFor();
    await go('chat');const api='https://fry-mock.invalid';const packets=[];let pending=null,receipt; const following=[];
    await context.route(api+'/**',route=>{
        if(!route.request().url().endsWith('/chat/completions'))return route.fulfill({json:{data:[]}});
        const body=route.request().postDataJSON();packets.push(body);const call=pending;pending=following.shift();
        const result=body.messages.findLast(m=>m.role==='tool'&&m.tool_call_id?.startsWith('fake-'));
        if(result)receipt=JSON.parse(result.content);
        const message=call?{role:'assistant',content:null,tool_calls:[{id:'fake-'+packets.length,type:'function',function:{name:call.name,arguments:JSON.stringify(call.args)}}]}:{role:'assistant',content:'合成应答'};
        return route.fulfill({json:{choices:[{finish_reason:call?'tool_calls':'stop',message}],usage:{prompt_tokens:120,completion_tokens:5}}});
    });
    await appEval(page,(a,url)=>Object.assign(a.settings,{apiUrl:url,apiKey:'offline-only',model:'journal-mock',stream:false,preventTruncation:false,uiTemplateEnabled:false}),api);
    const send=async(text,name,args)=>{const i=packets.length;receipt=null;pending=name?{name,args}:null;
        await appEval(page,async(a,t)=>{a.userInput=t;await a.sendMessage();},text);await page.waitForFunction(()=>!document.querySelector('#app').__vue_app__._container._vnode.component.proxy.isConversationBusy);
        assert.ok(packets.length>i);return packets[i];};
    const w='fry_journal_write',read='fry_journal_find';
    const known=(await book()).entries[0];
    const ordinary=await send('今天晚餐吃什么？');assert.ok(ordinary.tools?.some(t=>t.function.name===w));assert.ok(!JSON.stringify(ordinary).includes('昨日的小泡泡'));
    const request=await send('请翻一下成长手札的昨日记录。',read,{entry:known.id});assert.ok(request.tools.some(t=>t.function.name===read));assert.match(receipt.results[0].text,/昨日的小泡泡/);
    await send('请写下你给遂遂的留言，补进这篇成长手札。',w,{action:'append',entry:known.id,rev:known.rev,text:'窗边的光是暖的。'});
    assert.equal(receipt.status,'ok');assert.equal((await book()).entries[0].notes[1].by,'dad');
    await send('请给成长手札补录 2026-12-03 的一篇。',w,{action:'create',day:'2026-12-03',text:'次篇'});assert.equal((await book()).entries.length,2);
    const nextCall='fake-'+(packets.length+1);
    pending={name:w,args:{action:'create',day:'2026-12-03',text:'重新生成后的措辞'}};
    const replay=page.waitForResponse(r=>r.url().endsWith('/chat/completions')&&r.request().postDataJSON().messages.some(m=>m.role==='tool'&&m.tool_call_id===nextCall));
    await appEval(page,async a=>{await a.regenerateMessage(a.chatHistory.length-1);a.handleConfirm();});
    await replay;await page.waitForFunction(()=>!document.querySelector('#app').__vue_app__._container._vnode.component.proxy.isConversationBusy);
    assert.match(receipt.results[0].status,/未重复/);assert.equal((await book()).entries.length,2);
    await page.evaluate(()=>{const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(v,k){if(k===FryJournal.key){IDBObjectStore.prototype.put=put;throw Error('合成写入失败');}return put.apply(this,arguments);};});
    await send('今天的成长手札请再写一篇。',w,{action:'create',day:turnDay,text:'失败测试'});
    assert.equal(receipt.status,'error');assert.match(receipt.error,/合成写入失败/);assert.equal((await book()).entries.length,2);
    // Replay a prior offer followed by a direct role-play invitation through both tool turns.
    await appEval(page,a=>a.chatHistory.push({id:crypto.randomUUID(),role:'assistant',content:'等我回家，我想给遂遂记一篇手札。'}));
    const count=(await book()).entries.length;
    following.push({name:w,args:{action:'create',day:turnDay,text:'宝宝，爹地记得你今天的笑容。'}});
    const start=packets.length;
    await send('（我轻轻摇了摇拨浪鼓）爹地，快把成长手札翻开给咱家宝宝记上值得珍藏的一笔吧！',read,{});
    assert.ok(packets.length>=start+3);
    for(const packet of packets.slice(start,start+2)){
        const schema=packet.tools.find(t=>t.function.name===w).function.parameters;
        assert.deepEqual(schema.properties.action.enum,['create','append']);
        assert.ok(!schema.properties.weight&&!schema.properties.note);
    }
    assert.equal(receipt.status,'ok',JSON.stringify(receipt));
    const after=await book();assert.equal(after.entries.length,count+1);
    const written=after.entries.find(e=>e.notes.some(n=>n.text==='宝宝，爹地记得你今天的笑容。'));assert.equal(written.day,turnDay);assert.equal(written.notes[0].by,'dad');
    const off=await send('平行世界里的遂遂也有自己的手札。');assert.ok(!off.tools?.some(t=>t.function.name===read));
    await appEval(page,a=>a.switchStoryBranch('side'));const branch=await send('查成长手札');assert.ok(!branch.tools?.some(t=>t.function.name===read));await go('fry');await page.getByText(/回到主线后/).waitFor();assert.equal(await page.locator('.fry-note').count(),0);
    assert.deepEqual(errors,[]);console.log('PASS 实际书房入口、手札手写补录、日历原日定位、主线原生工具发包及续答、按需读取、共同写入、失败回执、番外隔离');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
