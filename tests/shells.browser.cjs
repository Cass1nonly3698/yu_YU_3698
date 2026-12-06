// All transports are intercepted. Uses actual Vue, storage, renderer, media job UI and vault.
const {launch,syntheticFixture,appEval,origin}=require('./residence-harness.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const output=process.env.CALENDAR_QA_OUTPUT;
const media=origin+'/qa-media', request=media+'/generate?tag=synthetic&token=TEST_ONLY';
async function main(){
 const fixture=syntheticFixture(),records=fixture.records;
 const row=k=>records.find(r=>r.key===k).value;
 const chat=row('rp_hub_chat_char-a');
 chat[0].content='你还记得那天我们一起看过的海吗？';
 chat[1].content='**那天的约定**\n\n我们约好，潮水退下去的时候，一起去捡贝壳。';
 const stamp={version:1,instant:Date.UTC(2026,11,4,5,12),zone:'Asia/Shanghai',localMinute:'2026-12-04T13:12',offsetMinutes:480};
 chat[1].realTimeDisplay=stamp;
 const {page,context,browser,errors}=await launch({fixture});
 let posts=0,reads=0; const proof=[];
 const bytes=await fs.readFile(path.join(__dirname,'../assets/images/studio/day.webp'));
 await context.route(media+'/**',async r=>{
    const url=new URL(r.request().url());
    if(url.pathname==='/qa-media/generate')throw Error('unexpected generator GET');
    return r.fulfill({status:404});
 });
 // The native generator uses the configured host's /api/jobs path.
 await context.route(origin+'/api/jobs**',async r=>{
    if(r.request().method()==='POST'){posts++;return r.fulfill({json:{status:'done',id:'existing-image',imageUrl:origin+'/api/jobs/existing-image/content'}});}
    if(r.request().url().includes('/content')){reads++;return r.fulfill({contentType:'image/webp',body:bytes});}
    return r.fulfill({status:404});
 });
 const index=()=>page.locator('[data-chat-index="1"]');
 const bookmark=()=>index().locator('.shell-bookmark');
 const openStudy=async()=>{await appEval(page,a=>a.openResidenceEntry('study'));await page.getByRole('button',{name:'拾贝集',exact:true}).click();};
 const go=v=>appEval(page,(a,v)=>a.openResidenceEntry(v),v);
 const listed=()=>page.evaluate(async()=>ShoreShells.read(document.querySelector('#app').__vue_app__._container._vnode.component.proxy.calendarDatabase()));
 const png=n=>page.screenshot({path:path.join(output,n+'.png'),animations:'disabled'});
 const until=async fn=>{let last;for(let i=0;i<100;i++){try{return await fn();}catch(e){last=e;await new Promise(r=>setTimeout(r,50));}}throw last;};
 try {
    await page.evaluate(async()=>{
        const snap=await import('/assets/js/shell-snapshot.js?v=1');
        const picture='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jCwkAAAAASUVORK5CYII=';
        const rows=[{role:'user',content:'记录原图',imageAttachments:[{dataUrl:picture}]},{role:'assistant',content:'看到了'}];
        const {item}=await snap.capture({rows,index:1,rowElement:null,contextElement:null,render:r=>r.content,owner:'char-a',world:'main',worldName:'主线',userName:'我',charName:'合成角色',zone:'Asia/Shanghai'});
        if(item.refs.length!==1 || !item.context.html.includes('shore-image:') || item.reply.day)throw Error('未渲染的前文附件或历史缺失时间不正确');
        rows[1].id='later-id';rows.unshift({role:'user',id:'other',content:'较早消息'});
        if(await snap.locate(item,rows)!==2)throw Error('旧消息后来分配 ID 后应可核对');
        rows.push({...rows[2],id:'duplicated'});
        if(await snap.locate(item,rows)!==-1)throw Error('同文异源定位不应猜测');
    });
    proof.push('前文原图、旧消息缺失时间、后补标识及同文歧义');
    // A real HTML frame plus a completed native image card in the same reply.
    await appEval(page,async(a,url)=>{
        const m=a.chatHistory[1];
        m.uiTemplateBlocks={top:['<div class="generated-image-card is-generating" style="aspect-ratio:1.8;max-height:175px;overflow:hidden;border-radius:12px" data-image-request="'+url+'"><img style="width:100%;object-fit:cover"><div class="generated-image-progress"><span class="generated-image-progress-label"></span></div></div>']};
        m.content+='\n\n```html\n<div style="background:#f5f1f4;border-radius:14px;padding:10px"><b>我们的聊天</b><p style="background:#e7f0f7;padding:8px">一起去海边吧。</p></div>\n```';
        await RPHubStorage.setScopedStoredValue('chat',a.activeStoryBranchId==='main'?'char-a':'char-a__branch__'+a.activeStoryBranchId,a.chatHistory);
    },request);
    await index().locator('.generated-image-card[data-image-job-state="done"]').waitFor();
    await index().locator('iframe').waitFor(); await page.waitForFunction(()=>document.querySelector('[data-chat-index="1"] iframe')?.contentDocument?.body?.textContent.includes('一起去海边吧'));
    const initial=posts;assert.ok(initial>=1);
    // Simulate a failed IndexedDB write in this isolated origin. The catalogue and pool commit together.
    await page.evaluate(()=>{const put=IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put=function(value,key){if(key===ShoreShells.catalogKey){
            IDBObjectStore.prototype.put=put;throw new DOMException('合成写入失败','QuotaExceededError');
        }return put.apply(this,arguments);};});
    await bookmark().click();await page.getByRole('status').filter({hasText:'合成写入失败'}).waitFor();
    assert.equal((await listed()).items.length,0);assert.equal(await page.locator('.shell-notice').count(),0);
    assert.equal(await bookmark().getAttribute('aria-pressed'),'false');
    await page.locator('.toast-item').last().waitFor({state:'hidden'});
    await bookmark().click();await until(async()=>assert.equal((await listed()).items.length,1));
    assert.equal(posts,initial);
    const first=(await listed()).items[0];assert.equal(first.reply.day,'2026-12-04');assert.equal(first.context.raw,chat[0].content);assert.ok(first.reply.raw.includes('我们的聊天'));
    assert.equal(first.refs.length,1);assert.ok(first.reply.html.includes('shore-image:'));assert.ok(!first.reply.html.includes('TEST_ONLY'));
    await until(async()=>assert.equal(await bookmark().getAttribute('aria-pressed'),'true'));
    await bookmark().evaluate(el=>{const s=el.closest('.cottage-message-scroll');s.scrollBy({top:el.getBoundingClientRect().top-460,behavior:'instant'});});
    await png('01-聊天拾贝');
    await bookmark().click();await page.getByRole('button',{name:'撤销',exact:true}).click();
    await until(async()=>assert.equal((await listed()).items.length,1));
    proof.push('真实生图完成后收藏、上下文、同一条取消和撤销、图文分离保存');
    await openStudy();await page.locator('.shell-open').first().click();
    const outer=page.frameLocator('.shell-part iframe').last();
    await outer.getByText(/潮水退下去/).waitFor();
    await outer.frameLocator('iframe').getByText('一起去海边吧。').waitFor();
    await until(async()=>assert.ok(await outer.locator('img').first().evaluate(i=>i.complete&&i.naturalWidth>0)));
    await page.getByRole('button',{name:'修改标题'}).click();await page.getByLabel('自定义标题').fill('潮水退去的那一天');await page.getByRole('button',{name:'保存标题'}).click();
    await page.locator('.shell-open strong').getByText('潮水退去的那一天').waitFor();
    await page.locator('.shell-notice').waitFor({state:'hidden'});await page.locator('.shell-page .page-scroll').evaluate(scroller=>scroller.scrollTop=0);await png('02-展开完整图文');
    await page.getByRole('button',{name:'定位原文'}).click();await bookmark().waitFor();
    await appEval(page,async a=>{a.chatHistory[1].content='修改后的合成正文';await RPHubStorage.setScopedStoredValue('chat',a.activeStoryBranchId==='main'?'char-a':'char-a__branch__'+a.activeStoryBranchId,a.chatHistory);});
    await openStudy();await page.locator('.shell-open').first().click();await outer.getByText(/潮水退下去/).waitFor();
    await page.getByRole('button',{name:'定位原文'}).click();await index().getByText('修改后的合成正文').waitFor();
    await appEval(page,async a=>{await a.switchStoryBranch('side');a.chatHistory[1].realTimeDisplay={...a.chatHistory[1].realTimeDisplay,localMinute:'2026-12-04T08:00'};await RPHubStorage.setScopedStoredValue('chat',a.activeStoryBranchId==='main'?'char-a':'char-a__branch__'+a.activeStoryBranchId,a.chatHistory);});
    await bookmark().click();await until(async()=>assert.equal((await listed()).items.length,2));
    await openStudy();await until(async()=>assert.equal(await page.locator('.shell-open').count(),2));
    await page.locator('.shell-notice').waitFor({state:'hidden'});await page.locator('.toast-item').last().waitFor({state:'hidden'});await png('03-拾贝集与来源');
    await page.getByLabel('来源').selectOption('side');assert.equal(await page.locator('.shell-open').count(),1);
    await page.locator('.shell-open').click();
    await page.locator('.shell-page .page-scroll').evaluate(e=>e.scrollTop=e.scrollHeight);
    await page.getByRole('button',{name:'定位原文'}).click();
    await page.getByRole('button',{name:/返回拾贝集/}).click();
    await page.locator('.shell-page').waitFor();assert.equal(await page.getByLabel('来源').inputValue(),'side');
    assert.equal(await page.locator('.shell-open').getAttribute('aria-expanded'),'true');
    await page.waitForFunction(()=>document.querySelector('.shell-page .page-scroll').scrollTop>0);
    proof.push('支线原文返回拾贝：保留筛选、展开状态和非零滚动位置');
    proof.push('HTML卡片及本地图像离线显示、改标题、编辑后定位、同ID不同世界分别保存与筛选');
    await appEval(page,async a=>{await CoupleCalendar.write(a.calendarDatabase(),'char-a',{scope:'create',value:{title:'选一张相框',date:'2026-12-04',timing:'时间待定',category:'家庭事项',status:'待确认'}},{by:'user'});});
    await go('calendar');await page.getByRole('button',{name:/2026-12-04/}).click();
    await page.getByText('未确认',{exact:true}).waitFor();await page.getByRole('button',{name:'当日拾贝 · 1 条'}).waitFor();await png('04-日历与当日拾贝');
    await page.getByRole('button',{name:'当日拾贝 · 1 条'}).click();
    await page.locator('.shell-open').first().waitFor();assert.equal(await page.locator('.shell-open').count(),1);
    for(const width of [320,390,430]){
      await page.setViewportSize({width,height:844});assert.ok(await page.locator('.shell-page').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    }
    await go('chat');await appEval(page,async a=>{await a.switchStoryBranch('main');});
    await page.reload();await page.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?._container._vnode.component.proxy.startupChatReady);
    await index().locator('.generated-image-card[data-shell-stored]').waitFor();assert.equal(posts,initial);
    await appEval(page,a=>{a.deleteMessage(1);a.handleConfirm();});
    await page.waitForFunction(()=>document.querySelector('#app').__vue_app__._container._vnode.component.proxy.chatHistory.length===1);
    await openStudy();await page.getByRole('button',{name:/潮水退去的那一天/}).click();
    await outer.getByText(/潮水退下去/).waitFor();await page.getByRole('button',{name:'定位原文'}).click();
    await page.getByRole('status').filter({hasText:'无法定位原文'}).waitFor();assert.equal(posts,initial);
    proof.push('日期联动排除支线、320/390/430px、重开不重新生成、删除原文后图文仍在并报告无法定位');
    const before=await listed();
    await page.goto(origin+'/full-backup.html');
    const backup=await page.evaluate(async()=>{
      const api=RPHubFullBackup.create();const file=await api.backup('synthetic-local-only');
      const plan=await api.preflight(await api.decrypt(file.text,'synthetic-local-only'));
      return {text:file.text,changes:plan.changes.length,counts:file.counts};
    });
    assert.equal(backup.changes,0);assert.equal(backup.counts.shellImages,1);assert.equal(backup.counts.shells,2);assert.equal(backup.counts.calendarItems,1);
    assert.ok(!backup.text.includes('潮水退去'));
    // Only the isolated browser fixture is removed, after the verified encrypted export.
    await page.goto(origin+'/seed');await page.evaluate(async()=>{await new Promise((ok,no)=>{const r=indexedDB.deleteDatabase('RPHubDB');r.onsuccess=ok;r.onerror=no;});});
    await page.goto(origin+'/full-backup.html');
    await page.evaluate(async text=>{const api=RPHubFullBackup.create(),pass='synthetic-local-only';const plan=await api.preflight(await api.decrypt(text,pass));await api.restore(plan,pass,{planDigest:plan.planDigest});},backup.text);
    await page.goto(origin+'/index.html');await page.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?._container._vnode.component.proxy.startupChatReady);
    assert.deepEqual(await listed(),before);
    await go('calendar');await page.getByRole('button',{name:/2026-12-04/}).click();
    await page.getByText('未确认',{exact:true}).waitFor();
    await page.getByRole('button',{name:'当日拾贝 · 1 条'}).click();
    await page.locator('.shell-open').first().waitFor();assert.equal(await page.locator('.shell-open').count(),1);
    await openStudy();await page.getByRole('button',{name:/潮水退去的那一天/}).click();await outer.frameLocator('iframe').getByText('一起去海边吧。').waitFor();
    await until(async()=>assert.ok(await outer.locator('img').first().evaluate(i=>i.naturalWidth>0)));assert.equal(posts,initial);
    await page.emulateMedia({reducedMotion:'reduce'});await go('chat');await appEval(page,a=>a.switchStoryBranch('side'));
    assert.equal(await bookmark().evaluate(el=>{el.classList.add('picked');return getComputedStyle(el.querySelector('svg')).animationName;}),'none');
    for(const width of [320,390,430]){
        await page.setViewportSize({width,height:844});
        const geom=await bookmark().evaluate(el=>{const bar=el.closest('.message-action-bar');const buttons=[...bar.children].filter(b=>b.offsetWidth);
            return buttons.every(b=>b.getBoundingClientRect().left>=-1 && b.getBoundingClientRect().right<=innerWidth+1);});
        assert.ok(geom,'操作栏超出 '+width);
    }
    let modelCalls=0;
    await context.route('https://shell-model.invalid/**',route=>{
        const body=route.request().postDataJSON();modelCalls++;assert.ok(!JSON.stringify(body).includes('潮水退去的那一天'));
        assert.ok(!body.tools?.some(t=>/shell|拾贝/.test(t.function.name)));
        return route.fulfill({json:{choices:[{finish_reason:'stop',message:{role:'assistant',content:'合成应答'}}]}});
    });
    await appEval(page,async a=>{await a.switchStoryBranch('main');
        Object.assign(a.settings,{apiUrl:'https://shell-model.invalid',apiKey:'synthetic',model:'offline-mock',stream:false,preventTruncation:false,uiTemplateEnabled:false});
        a.memorySettings.enabled=false;a.userInput='你好。';await a.sendMessage();});
    assert.equal(modelCalls,1);
    proof.push('普通聊天只有一次模拟请求，无拾贝提示或工具；三个宽度支线操作栏均在屏内');
    proof.push('实际保险柜加密、零写入预检、空库恢复及图文复开，减少动态效果');
    assert.deepEqual(errors,[]);console.log(JSON.stringify({proof,initialMockImageJobs:initial,extraImageJobs:posts-initial,mockImageReads:reads,paid:0}));
 }catch(e){console.error('page:',(await page.locator('body').innerText()).slice(-1150));throw e;}
 finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
