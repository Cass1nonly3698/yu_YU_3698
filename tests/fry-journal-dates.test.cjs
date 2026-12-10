const { test } = require('node:test');
const assert = require('node:assert/strict');
const { IDBFactory } = require('fake-indexeddb');
global.window = global;
global.RPHubBuiltinContent = {};
global.CoupleCalendar = require('../assets/js/couple-calendar.js');
require('../assets/js/core-utils.js');
const journal = global.FryJournal = require('../assets/js/fry-journal.js');
require('../assets/js/fry-chat.js');
const chat = global.FryChat;

const before = '2026-12-10', after = '2026-12-11';
const row = (role, content, localMinute) => ({role, content, shellSentAt:{localMinute}});
const visible = history => history.map((r, i) => ({role:r.role, content:r.content, _sourceIndexes:[i]}));
const datesFor = (history, wire = visible(history)) => chat.dateContext(history, history.length - 1, r => !!r.foreign, wire);
const turn = journalDates => ({owner:'fixture', world:'main', current:()=>true, source:'synthetic-turn', today:after,
    text:'写啊，干嘛不写。', journalDates});
async function database() {
    return new Promise((resolve, reject) => {
        const req = new IDBFactory().open('RPHubDB', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('store');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

test('跨午夜写作区分原消息、内容讨论及落笔所对应的日子', () => {
    const history = [
        row('user','现在，趁今晚最后几分钟。',before+'T23:57'),
        row('assistant','提笔了，把看展那一段一起写进去吗？',before+'T23:59'),
        row('user','写啊，干嘛不写。',after+'T00:01')
    ];
    const ctx = turn(datesFor(history));
    assert.deepEqual(ctx.journalDates.days,[before,after]);
    assert.deepEqual(ctx.journalDates.dayRuns,[{day:after,count:1},{day:before,count:2}]);
    assert.equal(chat.groundedDay(ctx,{day:before}), before);
    assert.throws(()=>chat.groundedDay(ctx,{}),/哪一天/);
    assert.throws(()=>chat.groundedDay(ctx,{day:'2026-12-12'}),/之后/);
    assert.throws(()=>chat.groundedDay(ctx,{day:'2026-12-08'}),/依据/);
    const tools = chat.toolsFor(ctx.text,ctx.journalDates);
    assert.deepEqual(tools.map(t=>t.callName),['fry_journal_find','fry_journal_write']);
    assert.match(tools[1].definition.function.description,/2026-12-10 的 2 条/);
    assert.deepEqual(tools[1].definition.function.parameters.properties.action.enum,['create','append']);
});

test('日期证据只取本轮可见主线原话，排除思考、摘要、番外和未来', () => {
    const rows = [
        row('user','2026-12-02',before+'T16:01'),
        {...row('assistant','另一条世界线',before+'T16:02'),foreign:true},
        row('user','补上 2026-12-03 那页。',before+'T16:03'),
        row('assistant','好。',before+'T16:04'),
        row('user','2026-12-04',before+'T16:05'),
        row('assistant','2026-12-05',before+'T16:06'),
        row('user','<think>2026-12-06</think>记下 2026-12-07，那天的事情。',before+'T16:07')
    ];
    const wire = visible(rows);
    wire[4]._classicMemory = true;
    wire[6].content = '记下 2026-12-07，那天的事情。';
    const dates = datesFor(rows,wire);
    assert.deepEqual(dates.days,['2026-12-03','2026-12-05','2026-12-07',before]);
    assert.equal(dates.crossed,false);
    const ctx = turn(dates);
    assert.throws(()=>chat.groundedDay(ctx,{}),/哪一天/);
    assert.equal(chat.groundedDay(ctx,{day:'2026-12-03'}),'2026-12-03');
    assert.throws(()=>chat.groundedDay(turn(datesFor([row('user','无日期',null)])),{}),/哪一天/);
});

test('中文日历日期可来自父母任一方，补记内容讨论跨轮后仍可选中原日', () => {
    const rows = [
        row('assistant','我把12月8日看展那段写下来，你想用哪种开头？',after+'T20:00'),
        row('user','从门口说起吧。',after+'T20:01'),
        row('assistant','那我略过回程争执的几句。',after+'T20:02'),
        row('user','写啊，干嘛不写。',after+'T20:03')
    ];
    for (const literal of ['12月8日','2026年12月8日','二〇二六年十二月八号']) {
        rows[0].content = '把'+literal+'那一段写下来，你想用哪种开头？';
        const ctx = turn(datesFor(rows));
        assert.deepEqual(ctx.journalDates.days,['2026-12-08',after]);
        assert.equal(chat.groundedDay(ctx,{day:'2026-12-08'}),'2026-12-08');
        assert.throws(()=>chat.groundedDay(ctx,{}),/哪一天/);
    }
    rows[0].content = '<style>/* 12月7日 */</style><p data-day="12月6日">写什么？</p>';
    assert.deepEqual(datesFor(rows).days,[after]);
});

test('跨年口头日期按原话锚定；无效日期或明确的未来日期不能悄悄写成今天', () => {
    const ref='2027-01-02';
    const r=row('assistant','把12月31日的倒数写下来。',null);
    r.realTimeDisplay={localMinute:ref+'T08:00'};
    const rows=[r,row('user','先从选烟火说起。',ref+'T08:01')];
    const ctx = () => turn(datesFor(rows));
    assert.equal(chat.groundedDay(ctx(),{day:'2026-12-31'}),'2026-12-31');
    r.content='我们再把去年1月1号的事也写在旁边。';
    assert.equal(chat.groundedDay(ctx(),{day:'2026-01-01'}),'2026-01-01');
    for (const literal of ['今年12月31日','2026年2月30日']) {
        r.content='这页想写'+literal+'的事。';
        assert.deepEqual(ctx().journalDates.days,[ref]);
        assert.throws(()=>chat.groundedDay(ctx(),{}),/哪一天/);
    }
});

test('补写昨晚按用户发言的原本地日期计算，重生成或手动补存不能改变日期', () => {
    const stamped = localMinute => turn(datesFor([row('user','想把昨晚的小插曲也写一页。',localMinute)]));
    const current = stamped(after+'T00:10');
    assert.deepEqual(current.journalDates.days,[before,after]);
    assert.equal(chat.groundedDay({...current,today:'2027-01-01'},{day:before}),before);
    assert.throws(()=>chat.groundedDay(current,{}),/哪一天/);
    const sameDay = turn(datesFor([row('user','落笔。',before+'T23:59')]));
    assert.equal(chat.groundedDay({...sameDay,today:after},{}),before);
});

test('同日唯一补写目标可钉住；竞争修改不能被补存覆盖；重生成返回原回执', async() => {
    const db = await database();
    const ctx = turn(datesFor([row('user','那晚的事情也一起。',before+'T23:59')]));
    const mom = {world:'main',owner:ctx.owner,by:'mom',guard:()=>true};
    const entry = await journal.write(db,mom,{op:'create',day:before,text:'第一篇'});
    const args = {action:'append',text:'当晚的字。'};
    const pinned = await chat.pinTarget(db,ctx,args);
    assert.deepEqual(pinned,{...args,entry:entry.id,rev:1,day:before});
    await journal.write(db,mom,{op:'append',id:entry.id,rev:1,text:'补一句。'});
    const write = (c,a) => chat.execute(db,c,'fry_journal_write',a,new AbortController().signal);
    await assert.rejects(write(ctx,pinned),/新留言/);
    const reselected = await chat.pinTarget(db,ctx,args);
    const result = await write(ctx,reselected);
    await journal.write(db,mom,{op:'create',day:before,text:'不同的一篇。'});
    const replay = await chat.pinTarget(db,ctx,args);
    assert.equal(replay.entry,result.entry);
    assert.equal((await write(ctx,replay)).repeated,true);
    await assert.rejects(chat.pinTarget(db,{...ctx,source:'another-source'},args),/没有唯一/);
    await assert.rejects(write({...ctx,source:'wrong-day'},{...replay,day:after}),/日期与目标/);
    db.close();
});
