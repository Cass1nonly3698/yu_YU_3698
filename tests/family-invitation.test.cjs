const {test}=require('node:test'),assert=require('node:assert/strict');
global.window=globalThis;global.CoupleCalendar=require('../assets/js/couple-calendar.js');
require('../assets/js/built-in-content.js');require('../assets/js/core-utils.js');require('../assets/js/family-invitation.js');
const resolve=(lines,mode)=>{const history=lines.map(([role,content],i)=>({id:'test'+i,role,content,
    shellSentAt:{zone:'Asia/Shanghai',localMinute:'2026-12-'+(i===0?'09':'10')+'T00:01'}}));mode?.(history);
    return [ShoreFamilyInvitation.resolve(history,history.length-1,r=>!!r.worldDiscussion),history]};
const exchange=(offer,answer)=>[['assistant',offer],['user',answer]];
test('明确同意只承接唯一提议；日期按提议当日，未定日期留空',()=>{
    const [yes,h]=resolve(exchange('明天一起看展','好呀'));assert.equal(yes.date,'2026-12-10');assert.equal(yes.title,'看展');
    const [timed]=resolve(exchange('明天15:30我们一起去看展，好吗？','好呀'));
    assert.equal(timed.time,'15:30');assert.equal(timed.zone,'Asia/Shanghai');
    assert.ok(yes.current());h[0].content='明天一起看海';assert.ok(!yes.current());
    assert.equal(resolve(exchange('我们找一天一起去看海吧？','好的'))[0].date,'');
    assert.equal(resolve(exchange('明天一起看展','好呀'),h=>delete h[0].shellSentAt)[0],null);
    for(const a of ['好像可以','好呀，我们先聊别的。','不去','随便','嗯','以后再说'])assert.equal(resolve(exchange('明天一起看展',a))[0],null);
    for(const p of ['明天一起看展还是看电影？','明天一起看展，再去看海。','假如明天一起看展','<div>明天一起看展</div>','她说：“明天一起看展。”'])assert.equal(resolve(exchange(p,'好呀'))[0],null);
});
