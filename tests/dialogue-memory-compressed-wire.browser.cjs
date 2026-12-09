const assert = require('node:assert/strict');
const {launch, appEval, syntheticFixture} = require('./residence-harness.cjs');

async function run() {
    const fixture = syntheticFixture();
    const record = key => fixture.records.find(row => row.key === 'rp_hub_' + key);
    const history = [];
    const secret = '翠石钟楼的禁室';
    for (let turn = 1; turn <= 36; turn++) {
        const marked = turn === 2 || turn === 6;
        history.push({id:'u'+turn,role:'user',content:marked ? '我梦见了'+secret : '普通话题'+turn,worldDiscussion:marked});
        history.push({id:'a'+turn,role:'assistant',content:marked ? secret+'里有钟。别怕。' : '普通回应'+turn,worldDiscussion:marked});
    }
    const leaves = Array.from({length:6}, (_, i) => {
        const turn = i + 1;
        const marked = turn === 2 || turn === 6;
        return {id:'leaf'+turn, no:turn, turn, enabled:true, classicMemory:true,
            sourceUserIds:['u'+turn], sourceAssistantIds:['a'+turn],
            summary:marked ? '主线谈到梦境，角色安慰了用户'+turn : '合成摘要'+turn,
            ...(marked ? {worldDiscussion:true, dialogueMemoryVersion:1} : {})};
    });
    const children = leaves.slice(0, 5);
    const parent = {id:'composite',no:99,turn:5,turnStart:1,turnEnd:5,classicMemory:true,enabled:true,
        secondaryCompressed:true,sourceMemories:children,sourceUserIds:children.flatMap(x=>x.sourceUserIds),
        sourceAssistantIds:children.flatMap(x=>x.sourceAssistantIds),summary:'五轮小结，主线曾谈梦与安慰'};
    record('chat_char-a').value = history;
    record('classic_memories_char-a').value = [parent, leaves[5]];
    Object.assign(record('memory_settings').value, {enabled:true, summaryKeepFloors:10, worldRecall:false, classicModel:'', mode:'classic'});
    const {browser, context, page} = await launch({fixture});
    try {
        await page.waitForFunction(() => document.querySelector('#app').__vue_app__._container._vnode.component.proxy.displayedClassicMemories.some(memory => memory.no === 99));
        let request;
        await context.route('https://offline.invalid/**', async route => {
            if (!route.request().url().endsWith('/chat/completions')) return route.fulfill({json:{data:[]}});
            const body = route.request().postDataJSON();
            if (body.model === 'ordinary-synthetic') request = body;
            return route.fulfill({json:{choices:[{message:{role:'assistant',content:'合成回应'},finish_reason:'stop'}]}});
        });
        await appEval(page, async app => {
            Object.assign(app.settings, {apiUrl:'https://offline.invalid',apiKey:'fixture',model:'ordinary-synthetic',stream:false,uiTemplateEnabled:false});
            app.userInput = '普通测试';
            await app.sendMessage();
        });
        assert.ok(request, '应截获主聊天请求');
        const wire = JSON.stringify(request.messages);
        for (const expected of ['[M99]',parent.summary,'[M6]',leaves[5].summary]) assert.ok(wire.includes(expected), expected);
        assert.ok(!wire.includes(secret));
        console.log('PASS rendered old floors: both the secondary group and the single-turn summary reach the mocked main request; foreign canary absent.');
    } finally {
        await browser.close();
    }
}
run().catch(error => {console.error(error); process.exitCode = 1;});
