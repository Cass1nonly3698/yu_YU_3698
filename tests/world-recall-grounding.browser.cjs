// Inspect the final chat POST, independently of the placeholder response produced by this mock.
const assert = require('node:assert/strict');
const path = require('node:path');
const {launch, syntheticFixture, appEval} = require('./residence-harness.cjs');
const query = '还记得《雾港》番外里，守塔人怎样认出失散的领航员吗？';
const detail = '三短一长的铜哨';
const setup = '写一篇番外：守塔人怎样认出失散的领航员？请把答案留到结尾。';
const answer = '雨滴落在船板上。'.repeat(22) + '\n潮位一点点下降。\n守塔人认出了领航员。\n靠的是三短一长的铜哨，不是她的脸。\n潮水退去。'.concat('帆布在风里摇晃。'.repeat(18));
const main = [{id:'m-u',role:'user',content:'在家里，我们第一次靠什么认出彼此的？'}, {id:'m-a',role:'assistant',content:'在家里是靠门前的蓝灯。'}];
const fixture = syntheticFixture();
const value = key => fixture.records.find(r => r.key === 'rp_hub_'+key).value;
const set = (key,v) => {
    const data = fixture.records.find(r => r.key === 'rp_hub_'+key);
    if (data) data.value=v; else fixture.records.push({key:'rp_hub_'+key,value:v});
};
set('chat_char-a', main);
set('classic_memories_char-a', []);
set('chat_char-a__branch__side', [...main, {id:'u',role:'user',content:setup}, {id:'a',role:'assistant',content:answer}]);
set('classic_memories_char-a__branch__side', [{id:'s', no:1, turn:2, classicMemory:true, enabled:true,
    sourceUserIds:['u'],sourceAssistantIds:['a'],sourceUserText:setup,sourceAssistantText:answer,summary:'守塔人怎样认出失散的领航员：辨认凭据是铜哨声。'}]);
const branch = value('branches_char-a').branches.find(w => w.id === 'side');
branch.name='雾港';
branch.storyBoundary={version:1,owner:'char-a',world:'side',from:'main',method:'fork',offset:2,anchor:{type:'id',id:'m-a',role:'assistant'}};
Object.assign(value('memory_settings'),{worldRecall:true,enabled:true,mode:'classic',classicModel:''});
const sourceRoot = process.env.RECALL_SOURCE_ROOT || path.resolve(__dirname,'..');
const baseline = process.env.REPORT_BASELINE === '1';
async function run(model, withSummary, promptOnly=false) {
    const data=structuredClone(fixture);
    if (!withSummary) data.records.find(r=>r.key==='rp_hub_classic_memories_char-a__branch__side').value=[];
    if (promptOnly) data.records.find(r=>r.key==='rp_hub_chat_char-a__branch__side').value.pop();
    const {browser,page,context,errors} = await launch({fixture:data, sourceRoot});
    try {
        const posts=[];
        await context.route('https://offline.invalid/**', async route => {
            const body=route.request().postDataJSON();
            if (!body?.messages) return route.fulfill({json:{data:[]}});
            posts.push(body);
            return route.fulfill({json:{choices:[{message:{role:'assistant',content:'合成占位回复。'},finish_reason:'stop'}]}});
        });
        await appEval(page,async(app,opts)=>{
            Object.assign(app.settings,{apiKey:'mock',apiUrl:'https://offline.invalid',model:opts.model,stream:false,preventTruncation:true,uiTemplateEnabled:false});
            app.userInput=opts.query;await app.sendMessage();
        },{model,query});
        assert.equal(posts.length,1);
        const messages=posts[0].messages;
        const tool=messages.find(m=>m.role==='tool' && m.tool_call_id && JSON.parse(m.content).source==='user_input');
        const input=tool ? JSON.parse(tool.content) : null;
        const user=messages.find(m=>m.role==='user' && typeof m.content==='string' && m.content.includes(query));
        const marker='{"平行世界资料":';
        const quoteText=user?.content.split('\n\n').find(s=>s.startsWith(marker));
        const quotes=(tool ? input.平行世界资料 : quoteText && JSON.parse(quoteText).平行世界资料) || [];
        const sys=messages.filter(m=>m.role==='system').map(m=>m.content);
        const refs=await appEval(page,app=>(app.chatHistory.at(-1).worldRecallSources || []).length);
        let dialogHasAnswer=false;
        if (refs) {
            await page.getByRole('button',{name:'记忆依据',exact:true}).last().click();
            await page.getByText('本轮参考 · 雾港',{exact:true}).first().waitFor();
            dialogHasAnswer=await page.locator('.memory-cite-card > p').filter({hasText:detail}).first().isVisible();
        }
        const role=tool?'tool':'user';
        const validRole=model.includes('gemini') ? Boolean(input?.text.includes(query) && messages.some(m=>m.tool_calls?.some(c=>c.id===tool.tool_call_id&&c.function.name==='read_user_input'))) : Boolean(user);
        assert.ok(validRole);assert.ok(sys.every(x=>!x.includes(detail)));
        const positive=sys.some(x=>x.includes('你记得'));
        const result={model,withSummary,promptOnly,role,refs,dialogHasAnswer,quotes,positive};
        console.log(JSON.stringify(result));
        if (!baseline) {
            if (promptOnly) {assert.equal(refs,0);assert.equal(quotes.length,0);}
            else {
                assert.ok(refs>0 && dialogHasAnswer && positive);
                assert.ok(quotes.some(q=>q.世界==='雾港' && q.片段.includes(detail) && q.片段.includes('不是她的脸') && answer.includes(q.片段)), 'request must carry verbatim narrative with qualification');
                assert.ok(sys.every(s=>!s.includes('本轮没有核验到对应剧情')));
            }
        }
        if (!promptOnly && withSummary) {
            for (const [inputText, kind] of [['那后来呢？','followup'],['还记得《雾港》吗？','title']]) {
                const n=posts.length;
                await appEval(page,async(app,text)=>{app.userInput=text;await app.sendMessage();},inputText);
                assert.equal(posts.length,n+1);
                const last=posts.at(-1).messages;
                const dataMessage=last.find(m=>m.role==='tool' && m.tool_call_id)
                    || last.findLast(m=>m.role==='user');
                const attached=dataMessage.role==='tool' ? JSON.parse(dataMessage.content).平行世界资料
                    : JSON.parse(dataMessage.content.split('\n\n').find(x=>x.startsWith(marker)) || '{}').平行世界资料;
                console.log(JSON.stringify({model,kind,quotes:attached || []}));
                if (!baseline) assert.ok(attached?.some(q=>q.世界==='雾港' && answer.includes(q.片段) &&
                    (kind==='title' || (!q.片段.includes(detail) && q.片段.includes('帆布')))));
            }
        }
        if (!baseline && !withSummary && !promptOnly) {
            const [ref]=await appEval(page,app=>app.chatHistory.at(-1).worldRecallSources);
            const invalidated=await page.evaluate(async ref=>{
                const db=RPHubStorage.getMainDb();
                const key='rp_hub_chat_char-a__branch__side';
                await new Promise((ok,no)=>{
                    const tx=db.transaction('store','readwrite'), store=tx.objectStore('store'), read=store.get(key);
                    tx.oncomplete=ok;tx.onerror=no;
                    read.onsuccess=()=>{
                        const rows=read.result;
                        rows.splice(-1,0,{id:'unrelated',role:'user',content:'换个话题。'});
                        store.put(rows,key);
                    };
                });
                const recall=await import('/assets/js/world-recall.js?v=3');
                try {await recall.resolve(ref,'char-a');return false;} catch {return true;}
            },ref);
            assert.ok(invalidated,'edited pairing must invalidate existing provenance');
        }
        assert.deepEqual(errors,[]);
    } finally {await browser.close();}
}
(async()=>{
    for(const model of ['sim-chat','gemini-sim']) for(const withSummary of [true,false]) await run(model,withSummary);
    await run('sim-chat',false,true);
})().catch(e=>{console.error(e);process.exitCode=1});
