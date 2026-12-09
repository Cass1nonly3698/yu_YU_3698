const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const context = vm.createContext({window:{}, crypto:globalThis.crypto,TextDecoder,TextEncoder});
for (const name of ['built-in-content','core-utils','dialogue-memory']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../assets/js',name+'.js'),'utf8'),context);
}
const summarize = (user,assistant) => context.window.RPHubDialogueMemory.turnSummary([
    {role:'user',content:user},{role:'assistant',content:assistant}
]);

test('醒后感受和角色的动作、对白保留，梦内事件只作转述',()=>{
    const result=summarize('我做了一个梦，梦里有黑帆，醒来还有点害怕。','*他握住你的手。*\n“别怕，我在这里陪你。”');
    for(const phrase of ['梦境','害怕','握住你的手','陪你']) assert.ok(result.includes(phrase));
    assert.ok(!result.includes('黑帆'));
});
test('小说、假设、嵌套引语和内部标记不得冒充双方经历',()=>{
    const novel=summarize('小说里写道：“我握住玉石印章。”','<think>隐藏碎片</think>我在这里，陪你坐一会儿。');
    assert.ok(novel.includes('小说') && !novel.includes('梦境') && !novel.includes('玉石印章') && !novel.includes('隐藏碎片'));
    const hypothetical=summarize('如果我们拿到了蓝冠，我会开心。','如果你害怕，我就送你那顶蓝冠。');
    assert.ok(hypothetical.includes('假设') && !hypothetical.includes('蓝冠'));
    const ordinary=summarize('今晚煮面吧。','好，我来煮。');
    assert.ok(ordinary.includes('今晚煮面吧') && ordinary.includes('好，我来煮') && !ordinary.includes('梦境'));
    const negative=summarize('我没有害怕。','我并没有抱住你。');
    assert.ok(negative.includes('没有害怕') && negative.includes('没有抱住你'));
});
