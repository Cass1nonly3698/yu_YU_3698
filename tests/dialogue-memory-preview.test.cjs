const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../assets/js/dialogue-memory-preview.js');

const marker = '主线对话曾提及独立平行世界，剧情细节须按需核验原世界。';
function fixture(n = 503) {
    const history = [
        {id:'u', role:'user', content:'我醒来还在害怕。'},
        {id:'a', role:'assistant', content:'别怕，我在。'}
    ];
    const memory = {id:'m', turn:n, worldDiscussion:true, summary:marker,
        sourceUserIds:['u'], sourceAssistantIds:['a'], sourceUserText:marker, sourceAssistantText:marker};
    return {
        owner:'sample', branch:'main', scope:'sample', history,
        turns:[{turn:n, sourceIndexes:[0,1], user:{_sourceIndexes:[0]}, assistant:{_sourceIndexes:[1]}}],
        memories:[memory], visibleText:row => row.content,
        turnSummary:dialogue => dialogue.map(row => row.role + ' / ' + row.content).join('\n')
    };
}
const scan = globalThis.RPHubDialogueMemoryPreview.scan;
test('仅在当前主线提供只读草案，保留嵌套二压和向量原貌', () => {
    const f = fixture();
    const leaf = f.memories[0];
    f.memories = [{secondaryCompressed:true, turnStart:490, turnEnd:510, embeddingQ:'keep',
        sourceMemories:[{secondaryCompressed:true, turnStart:500, turnEnd:505, sourceMemories:[leaf]}]}];
    const before = JSON.stringify(f);
    const [result] = scan(f);
    assert.deepEqual(result.parents, ['第 490–510 轮','第 500–505 轮']);
    assert.equal(result.original, marker);
    assert.match(result.proposed, /user.*还在害怕/);
    assert.match(result.proposed, /assistant.*别怕/);
    assert.equal(JSON.stringify(f),before);
    assert.deepEqual(scan({...f, branch:'side'}), []);
    assert.deepEqual(scan({...f, scope:'different'}), []);
    f.history[1].characterId = 'another';
    assert.ok(scan(f)[0].problem);
});
test('缺失、重复、跨轮、错序、修改过的来源和跨角色记录均阻止生成草案', () => {
    for (const invalidate of [
        f => { f.memories[0].sourceAssistantIds = []; },
        f => { f.history.pop(); },
        f => { f.history.push({...f.history[0]}); },
        f => { f.memories.push({...f.memories[0],id:'second'}); },
        f => { f.turns[0].assistant._sourceIndexes = [2]; },
        f => { f.memories[0].sourceAssistantText = '旧正文'; },
        f => { f.memories[0].sourceUserText = marker + '\n用户在主线说：主线中我出了门'; },
        f => { f.memories[0].characterId = 'another'; }
    ]) {
        const f = fixture();
        invalidate(f);
        const row = scan(f)[0];
        assert.ok(row.problem);
        assert.equal(row.proposed,undefined);
    }
});
test('优先列出503–505，排除普通及新版摘要，破损二压仅报告', () => {
    const f = fixture(505);
    f.memories.unshift({turn:3, summary:marker}, {turn:4, summary:'普通'}, {turn:5, worldDiscussion:true, dialogueMemoryVersion:1});
    f.memories.push({secondaryCompressed:true, turn:8, summary:marker});
    const out = scan(f);
    assert.deepEqual(out.map(row => row.turn),[505,3,8]);
    assert.match(out[2].problem,/二次压缩/);
});
