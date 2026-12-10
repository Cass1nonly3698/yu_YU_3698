const assert = require('node:assert/strict');
const {launch, syntheticFixture, appEval} = require('./residence-harness.cjs');

const api = 'https://fry-stream.invalid';
const day = '2026-12-10';
const note = '宝宝，今天你第一次伸出小手。\n爹地听见妈咪说："再来一次"。🐟';
const reply = '我写好了。等你长大，我们一起翻到这一页。';
const invitation = '把今天伸出小手的事写给宝宝吧。';

function stream(deltas, finishReason) {
    const frames = [...deltas.map(delta => ({index:0, delta})), {index:0, delta:{}, finish_reason:finishReason}];
    return {contentType:'text/event-stream', body:frames.map(frame => 'data: '+JSON.stringify({choices:[frame]})+'\n\n').join('')+'data: [DONE]\n\n'};
}

function toolStream(name, id, args) {
    const json = JSON.stringify(args);
    const parts = json.match(/[\s\S]{1,3}/gu);
    const deltas = parts.map((part, i) => ({tool_calls:[{
        index:0,
        ...(i === 0 ? {id, type:'function', extra_content:{google:{thought_signature:'signed-'+id}}} : {}),
        function:{...(i === 0 ? {name:name.slice(0,4)} : i === 1 ? {name:name.slice(4)} : {}), arguments:part}
    }]}));
    return stream(deltas, 'tool_calls');
}

(async () => {
    const fixture = syntheticFixture();
    fixture.records.find(r => r.key === 'rp_hub_memory_settings').value.enabled = false;
    const {browser, page, context, errors} = await launch({fixture});
    const readName = 'fry_journal_find', writeName = 'fry_journal_write';
    const writeArgs = {action:'create', day, text:note};
    const packets = [];
    const responses = [
        toolStream(readName, 'qa-read', {day}),
        toolStream(writeName, 'qa-write', writeArgs),
        stream([], 'stop'),
        toolStream('output_reply', 'qa-reply', {content:reply})
    ];
    try {
        await context.route(api+'/**', route => {
            if (!route.request().url().endsWith('/chat/completions')) return route.fulfill({json:{data:[]}});
            packets.push(route.request().postDataJSON());
            const next = responses[packets.length - 1];
            return route.fulfill(next ?? {status:400, json:{error:{message:'Unexpected extra request'}}});
        });
        await page.clock.setFixedTime(new Date(day+'T18:30:00+08:00'));
        await appEval(page, async (app, config) => {
            await app.openResidenceEntry('chat');
            Object.assign(app.settings, {apiUrl:config.api, apiKey:'synthetic', model:'gemini-stream-test',
                stream:true, preventTruncation:true, uiTemplateEnabled:false});
            app.userInput = config.invitation;
            await app.sendMessage();
        }, {api, invitation});

        assert.equal(packets.length, 4, '查手札、写手札、空回、抗截断重试');
        function checkPair(packet, id, name, args) {
            const index = packet.messages.findIndex(m => m.tool_calls?.some(c => c.id === id));
            assert.ok(index >= 0, id);
            const call = packet.messages[index].tool_calls.find(c => c.id === id);
            assert.equal(call.function.name, name);
            assert.deepEqual(JSON.parse(call.function.arguments), args);
            assert.equal(call.extra_content.google.thought_signature, 'signed-'+id);
            const result = packet.messages[index+1];
            assert.equal(result.role, 'tool');
            assert.equal(result.tool_call_id, id);
            const receipt = JSON.parse(result.content);
            assert.equal(receipt.status, 'ok');
            return receipt.results[0];
        }
        for (const packet of packets) {
            assert.equal(packet.stream, true);
            assert.ok(packet.tools?.some(t => t.function.name === 'output_reply'));
            const input = packet.messages.find(m => m.role === 'tool' && JSON.parse(m.content).source === 'user_input');
            assert.ok(JSON.parse(input.content).text.includes(invitation));
        }
        assert.ok(packets[0].tools.some(t => t.function.name === readName));
        assert.ok(packets[1].tools.some(t => t.function.name === writeName));
        assert.equal(checkPair(packets[1], 'qa-read', readName, {day}).count, 0);
        const entry = checkPair(packets[2], 'qa-write', writeName, writeArgs).entry;
        assert.ok(entry);
        assert.equal(checkPair(packets[3], 'qa-write', writeName, writeArgs).entry, entry);
        assert.ok(!packets[3].tools.some(t => t.function.name === writeName));
        const state = await appEval(page, async app => ({
            book:FryJournal.bookFor(await FryJournal.read(app.calendarDatabase()), app.currentCharacter.uuid),
            reply:app.chatHistory.at(-1).content
        }));
        assert.equal(state.reply, reply);
        assert.equal(state.book.entries.length, 1);
        const written = state.book.entries[0];
        assert.equal(written.id, entry);
        assert.equal(written.day, day);
        assert.deepEqual(written.notes.map(n => [n.by,n.text]), [['dad',note]]);
        assert.deepEqual(errors, []);
        console.log('PASS Gemini 流式分片查询与写入、签名与回执配对、空回重试、output_reply 续答、完整原文仅入库一次');
    } finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode = 1;});
