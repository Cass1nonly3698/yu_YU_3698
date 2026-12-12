const assert = require('node:assert/strict');
const {launch, syntheticFixture, appEval} = require('./residence-harness.cjs');
const text = '窗边的蓝杯子留给你。';
const frame = (delta, finish_reason) => ({choices:[{index:0, delta, finish_reason}]});
const stream = (...frames) => ({
    contentType:'text/event-stream',
    body:frames.map(f => 'data: ' + (typeof f === 'string' ? f : JSON.stringify(f)) + '\n\n').join('')
});
const normal = stream(frame({content:text}, 'stop'), '[DONE]');
const letter = '海'.repeat(1010) + '\n一抹晚霞。你醒来时再拆。\n**晚安** <抱抱> 💌';
const longLetter = letter.padEnd(1056, '。');
const recoveryText = longLetter + '这份合成原信只在本机补存。';
const literal = '<img src=x onerror="window.__mailboxExecuted=true">\n*第一行\n第二行*\n```\n晚安\n```\n<';
const full = value => ({choices:[{message:{content:value}, finish_reason:'stop'}]});
const replyTool = args => ({tool_calls:[{index:0,id:'example',type:'function',
    function:{name:'output_reply',arguments:args}}]});

async function main() {
    const fixture = syntheticFixture();
    fixture.local.find(r => r.key === 'rp_hub_proactive_config_v1').value = JSON.stringify({enabled:true,intervalHours:2,dailyLimit:3});
    fixture.records.find(r => r.key === 'rp_hub_memory_settings').value.enabled = false;
    const {browser,context,page,errors} = await launch({fixture});
    const modelOrigin = 'https://note.invalid';
    let reply = normal, calls = 0;
    const rawModelLogs = [];
    page.on('console', entry => {
        if (/模型输出|Gemini抗截断|private-error-sentinel/.test(entry.text())) rawModelLogs.push(entry.text());
    });
    try {
        await context.route(modelOrigin + '/**', route => {
            if (!route.request().url().endsWith('/chat/completions')) return route.fulfill({json:{data:[]}});
            calls++;
            return route.fulfill(reply);
        });
        await appEval(page, async (app, apiUrl) => {
            await app.openResidenceEntry('chat');
            Object.assign(app.settings, {apiUrl, apiKey:'synthetic', model:'gemini-4C-fixture', stream:true, preventTruncation:false});
            app.proactiveSettings.enabled = true;
            app.mailboxDevelopmentEnabled = true;
        }, modelOrigin);
        await page.waitForFunction(() => document.querySelector('#app').__vue_app__._container._vnode.component.proxy.proactiveOfferVisible);
        const cases = [
            ['normal', normal, text],
            ['full long original', stream(frame({content:longLetter}, 'stop'), '[DONE]'), longLetter],
            ['literal markup', {json:full(literal)}, literal],
            ['hide analysis', {json:full('<think>合成思考</think>' + longLetter)}, longLetter],
            ['unfinished thinking', {json:full('只显示了一半<think>合成思考')}],
            ['full snapshot', stream(frame({content:text.slice(0,3)}), full(text), '[DONE]'), text],
            ['full snapshot with empty delta',stream(frame({content:'窗边'}),{choices:[{delta:{},message:{content:text},finish_reason:'stop'}]}),text],
            ['equal deltas', stream(frame({content:'慢'}),frame({content:'慢来'},'stop')), '慢慢来'],
            ['JSON', {json:full(text)}, text], ['empty', stream('[DONE]')],
            ['reasoning only', stream(frame({reasoning_content:'思考'},'stop'))],
            ['cut off', stream(frame({content:'未完'}))],
            ['length', stream(frame({content:'未完'},'length'),'[DONE]')],
            ['filter', stream(frame({content:'未完'},'content_filter'),'[DONE]')],
            ['bad JSON', stream(frame({content:'未完'}), '{"choices":')],
            ['error frame', stream({error:{message:'private-error-sentinel'}})],
            ['rate limit', {status:429,json:{error:{message:'private-error-sentinel'}}}],
            ['reply tool',stream(frame(replyTool(JSON.stringify({content:text})), 'tool_calls'),'[DONE]'),text],
            ['incomplete tool JSON',stream(frame(replyTool('{"content":"部分'), 'tool_calls'),'[DONE]')],
            ['recover first read',normal,text], ['persistent read error',normal,text], ['save error', {json:full(recoveryText)}],
            ['clear old read error',normal,text], ['wrong tool',stream(frame({tool_calls:[
                {index:0,id:'other',type:'function',function:{name:'unused',arguments:'{}'}}]},'tool_calls'))]
        ];
        const recoveryDay = cases.findIndex(([name]) => name === 'save error');
        for (const [index,[name,fixtureReply,expected]] of cases.entries()) {
            // Keep the failed write and the subsequent reload inside the draft's 24h lifetime.
            const day = Math.min(index, recoveryDay);
            await page.clock.setFixedTime(new Date(Date.UTC(2026,11,12+day,4+(index-day)*3)));
            reply = fixtureReply;
            const sent = calls;
            const result = await appEval(page, async (app,name) => {
                const M = RPHubMailbox, db = app.calendarDatabase(), owner = app.currentCharacter.uuid;
                const rows = () => M.read(db,owner);
                const before = (await rows()).length;
                const chatBefore = JSON.stringify(app.chatHistory);
                app.settings.preventTruncation = name.includes('tool') && name !== 'wrong tool';
                app.showMailbox = false;
                let reads = 0;
                const fail = () => { throw Error('private-error-sentinel'); };
                if (name === 'clear old read error') {
                    window.RPHubMailbox = {...M,read:fail};
                    await app.openMailbox();
                }
                window.RPHubMailbox = {...M,read:(...args) => {
                    reads++;
                    if (name === 'persistent read error' || (reads === 1 && name === 'recover first read')) fail();
                    return M.read(...args);
                },append:name === 'save error' ? fail : M.append};
                try { await app.requestMailboxDevelopmentTest(); }
                finally { window.RPHubMailbox = M; }
                const list = await rows(), state = await RPHubProactive.read(db);
                return {added:list.length-before,last:list.at(-1)?.content,reads,error:app.mailboxLoadError,
                    canonical:list.at(-1)?.canonical,chatUnchanged:chatBefore === JSON.stringify(app.chatHistory),
                    day:state.daily[RPHubProactive.dayKey(Date.now())],busy:app.isConversationBusy,
                    notice:app.toasts.at(-1)?.message,trace:sessionStorage.getItem('shore_mailbox_diagnostics_v1')};
            },name);
            assert.equal(calls-sent,1,name + " " + result.notice);
            assert.equal(result.added,expected ? 1 : 0,name);
            if (expected) assert.equal(result.last,expected,name);
            if (expected && name !== 'persistent read error') {
                assert.equal(await page.locator('[aria-labelledby="mailbox-title"] ol li p').first().textContent(),expected,name);
                assert.equal(await page.locator('[aria-labelledby="mailbox-title"] ol li p img').count(),0);
            }
            assert.equal(result.day,1 + index - day,name);
            assert.equal(result.busy,false,name);
            assert.equal(result.chatUnchanged,true,name);
            if (expected) assert.equal(result.canonical,false,name);
            assert.doesNotMatch(result.notice || '',/private-error-sentinel|429|API Error/i);
            assert.doesNotMatch(result.trace,/窗边|private-error-sentinel|https:|apiKey/i);
            if (name.includes('read') && name !== 'clear old read error') assert.equal(result.reads,2);
            if (name === 'persistent read error') {
                await page.getByRole('button',{name:'重新读取'}).click();
                await page.waitForFunction(() => !document.querySelector('#app').__vue_app__._container._vnode.component.proxy.mailboxLoadError);
                assert.equal(calls-sent,1);
            } else if (expected) assert.equal(result.error,'');
            console.log('PASS', name);
        }
        await page.reload();
        await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__?._container?._vnode?.component?.proxy?.startupChatReady);
        const beforeReopen = calls;
        await appEval(page, app => app.openMailbox());
        const inbox = page.getByRole('dialog', {name:/老公的留言箱/});
        await inbox.getByText('这次收到的是操作请求，没有收到一封信。').waitFor();
        const copy = inbox.getByRole('region',{name:'待收好的原信'});
        await copy.locator('summary').click();
        assert.equal(await copy.locator('details p').textContent(), recoveryText);
        await appEval(page, async app => {
            const module = window.RPHubMailbox;
            window.RPHubMailbox = {...module,append:async()=>{ throw new Error('synthetic storage error'); }};
            try { await app.restoreMailboxDraft(app.mailboxDrafts[0].key); }
            finally { window.RPHubMailbox = module; }
        });
        assert.equal(await copy.count(),1);
        const original = await appEval(page, app => {
            const {id,createdAt,characterId} = app.mailboxDrafts[0].record;
            return {id,createdAt,characterId};
        });
        await copy.getByRole('button',{name:'补存原信'}).dblclick();
        await page.waitForFunction(() => !document.querySelector('#app').__vue_app__._container._vnode.component.proxy.mailboxDrafts.length);
        const recovered = await appEval(page,async (app,{id,characterId}) =>
            (await RPHubMailbox.read(app.calendarDatabase(),characterId)).filter(row=>row.id===id),
            original);
        assert.equal(recovered.length,1); assert.equal(recovered[0].content,recoveryText);
        assert.equal(recovered[0].createdAt,original.createdAt); assert.equal(recovered[0].canonical,false);
        assert.equal(await copy.count(),0); assert.equal(calls,beforeReopen);
        console.log('PASS local recovery after reload, failed save, original date and idempotent restore');
        await inbox.getByRole('button',{name:'知道了'}).click();
        assert.equal(await inbox.getByRole('status').count(),0);
        assert.equal(calls,beforeReopen);
        reply = normal;
        // Start a fresh eligible visit each time, retaining the synthetic IndexedDB.
        const guards = ['busy','stale','unsent','double'];
        for (const [i,phase] of guards.entries()) {
            await page.clock.setFixedTime(new Date(Date.UTC(2027,2,1+i,4)));
            await page.reload();
            await page.waitForFunction(() => document.querySelector('#app')?.__vue_app__?._container?._vnode?.component?.proxy?.startupChatReady);
            await appEval(page, async (app,apiUrl) => {
                await app.openResidenceEntry('chat');
                Object.assign(app.settings,{apiUrl,apiKey:'synthetic',model:'fixture',stream:true,preventTruncation:false});
            },modelOrigin);
            await page.waitForFunction(() => document.querySelector('#app').__vue_app__._container._vnode.component.proxy.proactiveOfferVisible);
            const start = calls;
            const usage = await appEval(page,async (app,phase) => {
                const P = RPHubProactive;
                if (phase === 'busy') {
                    app.isGenerating = true;
                    window.dispatchEvent(new Event('pageshow'));
                    app.isGenerating = false;
                } else if (phase === 'double') {
                    await Promise.all([app.confirmProactiveMessage(),app.confirmProactiveMessage()]);
                } else {
                    if (phase === 'stale') app.chatHistory.at(-1).content += '未保存的测试修改';
                    if (phase === 'unsent') window.RPHubProactive = {...P,claim:async (...args) => {
                        const claim = await P.claim(...args);
                        app.proactiveSettings.enabled = false;
                        return claim;
                    }};
                    try { await app.confirmProactiveMessage(); } finally { window.RPHubProactive = P; }
                    app.proactiveSettings.enabled = true;
                }
                return (await P.read(app.calendarDatabase())).daily[P.dayKey(Date.now())] || 0;
            },phase);
            assert.equal(calls-start,phase === 'double' ? 1 : 0,phase);
            assert.equal(usage,phase === 'double' ? 1 : 0,phase);
            if (phase !== 'double') await page.waitForFunction(() =>
                document.querySelector('#app').__vue_app__._container._vnode.component.proxy.proactiveOfferVisible);
            console.log('PASS',phase);
        }
        assert.deepEqual(rawModelLogs,[]);
        assert.deepEqual(errors,[]);
    } finally { await browser.close(); }
}
main().catch(error=>{ console.error(error); process.exitCode=1; });
