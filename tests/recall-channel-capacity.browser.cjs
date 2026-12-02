// Isolated UI / persistence regression. Test models, credentials and data are synthetic.
const {launch,syntheticFixture,appEval,origin}=require('./residence-harness.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const output=process.env.RECALL_CAPACITY_OUTPUT;
async function waitForStored(page,predicate){
    const deadline=Date.now()+10000;
    while(Date.now()<deadline){
        if(await page.evaluate(predicate))return;
        await new Promise(resolve=>setTimeout(resolve,25));
    }
    throw Error('Expected synthetic storage transaction did not commit.');
}
(async()=>{
 const {page,context,browser,errors,blocked}=await launch({fixture:syntheticFixture()});
 try{
    let list=[],calls=0;
    await context.route('https://offline.invalid/**',async r=>{
        if(!r.request().url().endsWith('/models')){calls++;return r.fulfill({status:400});}
        return r.fulfill({json:{data:list}});
    });
    const onModel=()=>appEval(page,a=>{a.currentView='models';});
    // Stall the ordinary one-second autosave. Explicit capacity edits must save
    // this tab's own new route even if that debounce never runs before the click.
    await page.evaluate(()=>{
        const original=window.setTimeout;
        window.setTimeout=(fn,ms,...args)=>original(fn,ms===1000?60000:ms,...args);
        window.restoreSyntheticTimers=()=>{window.setTimeout=original};
    });
    await appEval(page,async a=>{
        a.settings.apiProviderId='custom';a.settings.apiUrl='https://offline.invalid';a.settings.apiKey='synthetic-only-key';
        a.settings.qualityModel=a.settings.model='gemini-synthetic-model';a.currentView='models';await a.$nextTick();
    });
    const area=page.locator('#recall-channel-capacity'),input=page.locator('#recall-limit-number');
    assert.ok(await area.isVisible());
    assert.match(await area.innerText(),/通道尚未提供容量/);
    await input.fill('-1');await area.getByText('保存容量').click();
    assert.match(await area.innerText(),/请输入大于零的整数/);
    await page.locator('#recall-limit-kind').selectOption('total');await input.fill('160000');
    assert.notEqual(await page.evaluate(async()=>(await RPHubStorage.getStoredValue('settings')).apiKey),'synthetic-only-key');
    await area.getByText('保存容量').click();
    await page.waitForFunction(()=>{const a=document.querySelector('#app').__vue_app__._container._vnode.component.proxy;return !a.capacitySaving;});
    await page.getByRole('status').filter({hasText:'当前模型的容量已保存'}).waitFor();
    await page.evaluate(()=>window.restoreSyntheticTimers());
    assert.equal(await page.evaluate(async()=>(await RPHubStorage.getStoredValue('settings')).apiKey),'synthetic-only-key');
    const stats=()=>appEval(page,a=>a.getRecallCapacity().room([{role:'user',content:'合成'}],[]));
    assert.equal((await stats()).inputLimit,155904);
    list=[{id:'gemini-synthetic-model',inputTokenLimit:145000}];
    await appEval(page,a=>a.fetchModels());assert.equal((await stats()).inputLimit,145000);
    assert.match((await area.innerText()).replace(/,/g,''),/通道最大输入 145000/);
    await appEval(page,async a=>{a.settings.model='model-b';await a.$nextTick()});
    assert.equal(await input.inputValue(),'');
    await appEval(page,async a=>{a.settings.model='gemini-synthetic-model';await a.$nextTick()});
    assert.equal(await input.inputValue(),'160000');
    // Verify on reload after the original model preference transaction commits.
    await waitForStored(page,async()=>{const prefs=await RPHubStorage.getStoredValue('chat_preferences_v2');
        return prefs.qualityModel===prefs.model && prefs.model==='gemini-synthetic-model';});
    await page.reload();await page.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?._container?._vnode?.component?.proxy?.startupChatReady);
    await onModel();assert.equal(await input.inputValue(),'160000');assert.equal(await page.locator('#recall-limit-kind').inputValue(),'total');
    if(output){await fs.mkdir(output,{recursive:true});await area.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,'模型容量设置.png')});}
    const persisted=await appEval(page,a=>a.settings.recallChannelLimits);
    assert.equal(persisted.length,1);assert.equal(persisted[0].models[0].value,160000);
    assert.deepEqual(Object.keys(persisted[0]).sort(),['models','provider','scope']);
    assert.ok(!JSON.stringify(persisted).includes('synthetic-only-key')&&!JSON.stringify(persisted).includes('offline.invalid'));
    // Real encrypted backup and restore. Modify only this isolated browser's synthetic settings.
    await page.goto(origin+'/full-backup.html');
    const restored=await page.evaluate(async()=>{
        const api=RPHubFullBackup.create(), password='synthetic-capacity-password';
        const archive=await api.decrypt((await api.backup(password)).text,password);
        const db=await new Promise((ok,no)=>{const r=indexedDB.open('RPHubDB');r.onsuccess=()=>ok(r.result);r.onerror=no;});
        await new Promise((ok,no)=>{const tx=db.transaction('store','readwrite'),store=tx.objectStore('store'),q=store.get('rp_hub_settings');
            q.onsuccess=()=>{const s=q.result;delete s.recallChannelLimits;store.put(s,'rp_hub_settings')};tx.oncomplete=ok;tx.onerror=no;});db.close();
        const plan=await api.preflight(archive);
        if(!plan.changes.some(c=>c.key==='rp_hub_settings'))throw Error('expected a settings difference');
        await api.restore(plan,password,{planDigest:plan.planDigest,replaceConflicts:true});
        const data=await api.capture();return data.records.find(r=>r.key==='rp_hub_settings').value.recallChannelLimits;
    });
    assert.deepEqual(restored,persisted);
    await page.goto(origin+'/index.html');await page.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?._container?._vnode?.component?.proxy?.startupChatReady);
    await onModel();assert.equal(await input.inputValue(),'160000');
    const staleTab=await context.newPage();
    await staleTab.goto(origin+'/index.html');
    await staleTab.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?._container?._vnode?.component?.proxy?.startupChatReady);
    // Represent a second tab's write in the same isolated IndexedDB. Save a
    // single model here and prove its stale in-memory form cannot overwrite
    // that tab's unrelated configuration, unknown fields or other model limit.
    await page.bringToFront();
    await appEval(page,async a=>{a.settings.fontSize=18;await a.saveRealTimePreference();});
    await waitForStored(page,async()=>(await RPHubStorage.getStoredValue('settings')).fontSize===18);
    await page.evaluate(async()=>{
        const db=RPHubStorage.getMainDb(),tx=db.transaction('store','readwrite'),store=tx.objectStore('store');
        const req=store.get('rp_hub_settings');
        req.onsuccess=()=>{const s=req.result;s.futureSyntheticOption={keep:7};s.fontSize=19;
            s.recallChannelLimits[0].models.push({id:'other-model',kind:'input',value:70000});
            store.put(s,'rp_hub_settings');};
        await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=no;});
    });
    await input.fill('150500');await area.getByText('保存容量').click();
    await page.getByRole('status').filter({hasText:'当前模型的容量已保存'}).waitFor();
    const kept=await page.evaluate(async()=>{
        const s=await RPHubStorage.getStoredValue('settings');
        return [s.futureSyntheticOption.keep,s.fontSize,s.recallChannelLimits[0].models.map(m=>m.value).sort()];
    });
    assert.deepEqual(kept,[7,19,[150500,70000]]);
    assert.equal(await appEval(staleTab,a=>a.settings.recallChannelLimits[0].models[0].value),160000);
    await staleTab.bringToFront();
    await appEval(staleTab,async a=>{a.settings.fontSize=21;await a.saveRealTimePreference();});
    await waitForStored(staleTab,async()=>(await RPHubStorage.getStoredValue('settings')).fontSize===21);
    const afterStaleSave=await page.evaluate(async()=>(await RPHubStorage.getStoredValue('settings')).recallChannelLimits[0].models.map(m=>m.value).sort());
    assert.deepEqual(afterStaleSave,[150500,70000]);
    await staleTab.close();
    await area.getByText('清除手动值').click();
    await page.getByRole('status').filter({hasText:'已清除当前模型的手动容量'}).waitFor();
    assert.equal(await input.inputValue(),'');
    await input.fill('150000');await area.getByText('保存容量').click();await page.getByRole('status').filter({hasText:'当前模型的容量已保存'}).waitFor();
    // Same-provider endpoint and credential changes are separate generations.
    await appEval(page,async a=>{a.settings.apiKey='rotated-synthetic';await a.$nextTick();});
    assert.equal(await input.inputValue(),'');assert.equal((await stats()).limitSource,'compat');
    await input.fill('150000');await area.getByText('保存容量').click();await page.getByRole('status').filter({hasText:'当前模型的容量已保存'}).waitFor();
    await appEval(page,async a=>{a.settings.apiUrl='https://offline.invalid/other';await a.$nextTick()});
    assert.equal(await input.inputValue(),'');assert.equal((await stats()).limitSource,'compat');
    // Simulate an already-in-flight list reply while the configuration changes.
    let release,arrived;
    const seen=new Promise(resolve=>{arrived=resolve;});
    await context.route('**/other/v1/models',async r=>{arrived();await new Promise(resolve=>{release=resolve;});await r.fulfill({json:{data:[{id:'gemini-synthetic-model',inputTokenLimit:999999}]}})});
    const pending=appEval(page,a=>a.fetchModels());
    await seen;await appEval(page,async a=>{a.settings.apiUrl='https://offline.invalid/third';await a.$nextTick()});
    release();await pending;
    assert.equal((await stats()).limitSource,'compat');
    await appEval(page,a=>a.saveRealTimePreference());
    await waitForStored(page,async()=>(await RPHubStorage.getStoredValue('settings')).apiUrl.endsWith('/third'));
    await page.evaluate(async()=>{
        const db=RPHubStorage.getMainDb(),tx=db.transaction('store','readwrite'),store=tx.objectStore('store');
        const req=store.get('rp_hub_settings');
        req.onsuccess=()=>{const s=req.result;s.apiKey='other-tab-active';
            s.apiProviderKeys[s.apiProviderId]=s.apiKey;store.put(s,'rp_hub_settings');};
        await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=no;});
    });
    // Edit this stale tab's route immediately before saving as well. Neither
    // the narrow transaction nor its later regular save may replace the winner.
    await appEval(page,async a=>{a.settings.apiUrl='https://offline.invalid/competing';a.settings.fontSize=22;await a.$nextTick();});
    await input.fill('333333');await area.getByText('保存容量').click();
    await page.getByRole('status').filter({hasText:'通道或容量已变动'}).waitFor();
    await appEval(page,a=>a.saveRealTimePreference());
    await waitForStored(page,async()=>(await RPHubStorage.getStoredValue('settings')).fontSize===22);
    assert.deepEqual(await page.evaluate(async()=>{const s=await RPHubStorage.getStoredValue('settings');return [s.apiKey==='other-tab-active',s.apiUrl,JSON.stringify(s.recallChannelLimits).includes('333333')];}),[true,'https://offline.invalid/third',false]);
    assert.equal(calls,0);assert.deepEqual(errors,[]);
    assert.ok(blocked.every(url=>!url.includes('/chat/completions')));
    console.log('PASS capacity UI, validation, route isolation, reload, encrypted restore, bidirectional concurrent settings/capacity preservation, stale credential rejection, credential rotation, stale list rejection, zero model requests');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
