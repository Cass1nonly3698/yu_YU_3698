// Exercise real chat assembly in a new, offline browser profile for each protocol.
const assert = require('node:assert/strict');
const {appEval, launch, syntheticFixture} = require('./residence-harness.cjs');

async function run(model, ongoing) {
    const fixture = syntheticFixture();
    const item = key => fixture.records.find(r => r.key === 'rp_hub_' + key);
    const branch = item('branches_char-a').value.branches.find(w => w.id === 'side');
    branch.storyBoundary = {version:1, owner:'char-a', world:'side', from:'main', method:'manual', offset:0,
        anchor:{type:'id', id:'ask', role:'user'}};
    const original = '合成港口的蓝钟敲了七下。';
    item('chat_char-a__branch__side').value = [{id:'ask',role:'user',content:'请写个故事。'},
        {id:'story',role:'assistant',content:original}];
    for (const key of ['classic_memories_char-a','classic_memories_char-a__branch__side','chat_char-a']) item(key).value = [];
    Object.assign(item('memory_settings').value,{enabled:true,worldRecall:true,mode:'classic',classicModel:''});
    const {browser,context,page} = await launch({fixture});
    const wire = [];
    const answer = '<think>隐藏分析样本</think>我在这里听你说，握着你的手。';
    try {
        await context.route('https://offline.invalid/**', route => {
            if (!route.request().url().endsWith('/chat/completions')) return route.fulfill({json:{data:[]}});
            wire.push(JSON.stringify(route.request().postDataJSON().messages));
            return route.fulfill({json:{choices:[{message:{role:'assistant',content:answer.replace('隐藏分析样本','隐藏分析样本'+wire.length)},finish_reason:'stop'}]}});
        });
        await appEval(page,async(a,v)=>{
            Object.assign(a.settings,{apiUrl:'https://offline.invalid',apiKey:'fixture',model:v.model,stream:false,
                preventTruncation:false,uiTemplateEnabled:false});
            await a.openReferences();
            a.referenceId='side';
            a.referenceMode=v.ongoing?'ongoing':'once';
            a.applyReference();
        },{model, ongoing});
        for(const [i,q] of ['我做了一个梦，醒来还有点怕。','再陪我坐一会儿。','晚饭我们煮面吧。'].entries()){
            await appEval(page,async(a,x)=>{if(x.i===2)a.clearReference();a.userInput=x.q;await a.sendMessage();},{i,q});
        }
        assert.equal(wire.length,3);
        assert.ok(wire[0].includes(original));
        assert.equal(wire[1].includes(original),ongoing);
        assert.ok(!wire[2].includes(original));
        for(const text of wire.slice(1)){
            assert.ok(text.includes('醒来还有点怕') && text.includes('我在这里听你说'));
            assert.ok(text.includes('主线对话原话'));
            assert.ok(!text.includes('隐藏分析样本1'));
        }
        console.log('PASS attributed recent conversation, private thinking excluded, scoped evidence:', model, ongoing?'ongoing':'once');
    } finally {await browser.close();}
}
(async()=>{await run('ordinary-4a-synthetic',true);await run('gemini-synthetic',false)})()
    .catch(error=>{console.error(error);process.exitCode=1});
