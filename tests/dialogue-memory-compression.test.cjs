const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const assets = path.resolve(__dirname, '../assets/js');
const app = fs.readFileSync(path.join(assets, 'app.js'), 'utf8');
const secret = '翠石钟楼';
const summarizerOutput = '两人在主线商量晚饭。';

function fixture() {
    const source = [
        {role:'user', id:'u1', content:'我梦见了翠石钟楼，醒来还有点害怕。', worldDiscussion:true},
        {role:'assistant', id:'a1', content:'别怕，我在这里陪你。翠石钟楼在我们梦里。', worldDiscussion:true},
        {role:'user', id:'u2', content:'我们晚饭吃什么？'},
        {role:'assistant', id:'a2', content:'一起煮点粥吧。'}
    ];
    const turns = [0, 1].map(i => ({
        turn:i + 1,
        user:{role:'user', _sourceIndexes:[i * 2]},
        assistant:{role:'assistant', _sourceIndexes:[i * 2 + 1]}
    }));
    const summaryRequests = [], vectorRequests = [], notices = [];
    const identity = x => x;
    const context = vm.createContext({
        window:{RPHubUtils:{parseCot:x => ({main:x})}}, chatHistory:{value:source}, classicMemories:{value:[]}, turns,
        currentCharacter:{value:{uuid:'synthetic', name:'家人'}}, user:{name:'家人'},
        getCurrentStoryBranchScopeId:() => 'synthetic', memorySettings:{classicModel:'mock', enabled:true, mode:'enhanced', embeddingModel:'mock-vec'},
        STORY_BRANCH_MAIN_ID:'main', activeStoryBranchId:{value:'main'},
        retryingClassicMemoryId:{value:''}, isClassicBatchExtracting:{value:false}, showToast:message => notices.push(message),
        isSecondaryClassicMemory:memory => !!memory.secondaryCompressed, ensureConversationMessageIds:async () => ({turns}),
        settings:{apiUrl:'mock://local'}, getSummarySources:values => values, getSummaryEmbedding:() => [],
        getNextClassicMemoryNo:values => values.length + 1, getClassicMemoryKey:ids => ids.join(','),
        generateUUID:() => 'synthetic-mem', markRuntimeRaw:identity, appendMessageImageDescriptions:(_, t) => t,
        parseCot:x => ({main:x}), stripMemoryCitations:identity, stripNextResponsePrompt:identity, stripUiTemplateContextInjection:identity,
        BUILTIN_PROMPTS:{
            buildClassicSummarySystemPrompt:() => '', buildClassicSummaryFinalInstruction:() => '', buildClassicSecondarySummaryPrompt:() => ''
        },
        requestClassicMemoryCompletion:async messages => {summaryRequests.push(messages); return summarizerOutput;},
        requestMemoryEmbeddings:async inputs => {vectorRequests.push([...inputs]); return inputs.map(() => [1,0]);},
        buildSummaryEmbeddingText:memory => memory.sourceUserText + memory.summary,
        MEMORY_MODE_ENHANCED:'enhanced', SUMMARY_EMBEDDING_BATCH_SIZE:16, quantizeEmbeddingForStorage:() => ({embeddingQ:'AQ'}),
        saveClassicMemoriesNow:async () => {}, _classicExtractionEpoch:0, _classicSummaryInFlightKeys:new Set(),
        worldDiscussionNote:'主线对话曾提及独立平行世界，剧情细节须按需核验原世界。'
    });
    vm.runInContext(fs.readFileSync(path.join(assets, 'dialogue-memory.js'), 'utf8'), context);
    function definitions(first, afterLast) {
        const start = app.indexOf('const '+first+' =');
        const end = app.indexOf('const '+afterLast+' =', start + 1);
        assert.ok(start >= 0 && end > start, '找不到待测函数 '+first);
        return app.slice(start, end);
    }
    vm.runInContext([
        definitions('getMemoryEmbeddingModel','ensureConversationMessageIds'),
        definitions('hasClassicMemoryForJob','requestClassicMemoryCompletion'),
        definitions('requestClassicMemorySummary','getSecondaryClassicSourceMemories'),
        definitions('retryClassicMemory','requestMemoryEmbeddings'),
        definitions('hasCurrentSummaryEmbedding','selectEnhancedMemories'),
        'globalThis.api = {buildClassicSummaryJob, generateAndStoreClassicMemory, requestClassicSecondarySummary, indexSummaryMemories, getSummaryEmbeddingJobs, retryClassicMemory};'
    ].join('\n'), context);
    return {source, turns, branch:context.activeStoryBranchId, notices, api:context.api, memories:context.classicMemories, summaryRequests, vectorRequests};
}

test('讲梦与安慰生成归属明确的逐轮记忆，后续普通轮正常总结，来源原文逐字保留', async () => {
    const {source, turns, api, memories, summaryRequests} = fixture();
    const original = JSON.stringify(source);
    for (let i = 0; i < turns.length; i++) {
        const job = api.buildClassicSummaryJob({turns}, i);
        assert.ok(await api.generateAndStoreClassicMemory(job));
    }
    const [dream, dinner] = memories.value;
    assert.equal(dream.worldDiscussion, true);
    assert.equal(dream.dialogueMemoryVersion, 1);
    assert.match(dream.summary, /梦/);
    assert.match(dream.summary, /陪|安慰|安抚/);
    for (const text of [dream.summary, dream.sourceUserText, dream.sourceAssistantText]) assert.ok(!text.includes(secret));
    assert.deepEqual([...dream.sourceUserIds, ...dream.sourceAssistantIds], ['u1','a1']);
    assert.equal(summaryRequests.length, 1);
    assert.ok(!JSON.stringify(summaryRequests).includes(secret));
    assert.equal(dinner.summary, summarizerOutput);
    assert.equal(JSON.stringify(source), original);
});

test('同轮只有一方带标记亦保护整轮；二压可保留主线互动，向量不回读原文', async () => {
    const {source, turns, api, memories, summaryRequests, vectorRequests} = fixture();
    delete source[0].worldDiscussion;
    const job = api.buildClassicSummaryJob({turns}, 0);
    await api.generateAndStoreClassicMemory(job);
    const memory = memories.value[0];
    const legacy = {...memory, dialogueMemoryVersion:undefined, id:'legacy', summary:'旧占位'};
    memories.value.push(legacy);
    const grouped = await api.requestClassicSecondarySummary([memory, legacy]);
    assert.ok(grouped.includes(memory.summary) && !grouped.includes(secret));
    assert.equal(summaryRequests.length, 0);
    const mixed = await api.requestClassicSecondarySummary([memory, {turn:2, summary:'两人商量晚餐'}]);
    assert.ok(mixed.includes(memory.summary));
    assert.equal(summaryRequests.length, 1);
    assert.ok(!JSON.stringify(summaryRequests).includes(secret));
    await api.indexSummaryMemories({turns});
    assert.equal(vectorRequests.length, 1);
    assert.deepEqual(vectorRequests[0], [memory.summary]);
    assert.equal(legacy.embeddingQ, undefined);
    assert.ok(!memory.sourceUserText.includes(secret));
});

test('番外分支继承的归属标记维持隔离，不能新建或索引主线互动向量', async () => {
    const {source, turns, branch, api, memories, vectorRequests} = fixture();
    await api.generateAndStoreClassicMemory(api.buildClassicSummaryJob({turns}, 0));
    branch.value = 'side';
    const inherited = api.buildClassicSummaryJob({turns}, 0);
    assert.equal(inherited.dialogueMemoryVersion, undefined);
    assert.ok(!inherited.localSummary.includes(secret));
    await api.indexSummaryMemories({turns}, memories.value);
    assert.equal(vectorRequests.length, 0);
    assert.ok(source[0].worldDiscussion);
});

test('旧摘要与含旧叶的二压只引导预览；新版重做须完整匹配双方来源；普通轮可重做', async () => {
    const {turns, api, memories, summaryRequests, vectorRequests, notices} = fixture();
    const before = JSON.stringify(turns);
    const legacy = {id:'old', worldDiscussion:true, summary:'占位', sourceUserIds:['u1'], sourceAssistantIds:['a1']};
    const parent = {id:'group', secondaryCompressed:true, summary:'二压', sourceMemories:[legacy]};
    memories.value.push(legacy, parent);
    for (const memory of [legacy, parent]) await api.retryClassicMemory(memory);
    assert.equal(notices.filter(message => message.includes('预览')).length, 2);
    assert.equal(summaryRequests.length + vectorRequests.length, 0);
    memories.value = [];
    await api.generateAndStoreClassicMemory(api.buildClassicSummaryJob({turns}, 0));
    const marked = memories.value[0];
    marked.sourceUserIds = ['wrong-id'];
    await api.retryClassicMemory(marked);
    assert.equal(notices.at(-1).includes('保留原总结'), true);
    assert.equal(memories.value[0], marked);
    memories.value = [];
    await api.generateAndStoreClassicMemory(api.buildClassicSummaryJob({turns}, 1));
    await api.retryClassicMemory(memories.value[0]);
    assert.equal(summaryRequests.length, 2);
    assert.match(notices.at(-1), /重新生成/);
    assert.equal(JSON.stringify(turns), before);
});
