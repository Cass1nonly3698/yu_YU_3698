const assert = require('node:assert/strict');
const { launch, syntheticFixture, appEval } = require('./residence-harness.cjs');

(async () => {
    const fixture = syntheticFixture();
    const set = (name, data) => { fixture.records.find(r => r.key === 'rp_hub_' + name).value = data; };
    const old = '主线对话曾提及独立平行世界，剧情细节须按需核验原世界。';
    set('chat_char-a', [
        {id:'u',role:'user',content:'我讲了一个昨晚的梦，醒来有点害怕。',worldDiscussion:true},
        {id:'a',role:'assistant',content:'别怕，我会陪着你。',worldDiscussion:true}
    ]);
    set('classic_memories_char-a', [{id:'m',no:1,turn:1,classicMemory:true,enabled:true,worldDiscussion:true,
        sourceUserIds:['u'],sourceAssistantIds:['a'],sourceUserText:old,sourceAssistantText:old,summary:old}]);
    const {browser,page} = await launch({fixture});
    try {
        await appEval(page, app => { app.currentView='memory'; });
        const open = page.getByRole('button', {name:'预览受番外引用影响的旧摘要'});
        // Pin the comparison to all main store entries and local settings after navigation.
        const dump = () => page.evaluate(async () => {
            const db = await new Promise((resolve, reject) => {
                const req = indexedDB.open('RPHubDB');
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => reject(req.error);
            });
            try {
                const store = db.transaction('store').objectStore('store');
                const read = req => new Promise((resolve, reject) => {
                    req.onsuccess = () => resolve(req.result);
                    req.onerror = () => reject(req.error);
                });
                const [keys, values] = await Promise.all([read(store.getAllKeys()), read(store.getAll())]);
                return Object.fromEntries([...keys.map((k,i) => ['db/'+k,JSON.stringify(values[i])]), ...Object.entries(localStorage).map(([k,v]) => ['local/'+k,v])]);
            } finally { db.close(); }
        });
        // Startup normalization schedules an unrelated one-second autosave.
        await page.waitForTimeout(1500);
        const before = await dump();
        await open.click();
        await page.getByText('第 1 轮 · 新旧摘要对照', {exact:true}).click();
        assert(await page.getByText('建议摘要（只读）', {exact:true}).isVisible());
        const proposal = await appEval(page, app => app.dialogueReview[0].proposed);
        assert.ok(proposal && proposal !== old);
        assert(await page.getByText(proposal, {exact:true}).first().isVisible());
        await page.getByRole('button', {name:'收起摘要预览'}).click();
        assert(await open.isVisible());
        assert.equal(await appEval(page, app => app.dialogueReview.length),0);
        await page.waitForTimeout(1500);
        const after = await dump();
        assert.deepEqual([...new Set([...Object.keys(before), ...Object.keys(after)])].filter(k => before[k] !== after[k]), [], '预览不应改变测试资料或本地设置');
        console.log('PASS 主线旧摘要预览、展开对照与收起，合成对话');
    } finally {
        await browser.close();
    }
})().catch(e => { console.error(e); process.exitCode=1; });
