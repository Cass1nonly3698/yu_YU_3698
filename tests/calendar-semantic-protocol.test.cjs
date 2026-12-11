const {test}=require('node:test'), assert=require('node:assert/strict');
global.window=globalThis;
global.CoupleCalendar=require('../assets/js/couple-calendar.js');
require('../assets/js/built-in-content.js');
require('../assets/js/core-utils.js');
require('../assets/js/calendar-chat.js');
const C=CoupleCalendarChat;
const message=(role,id,content,localMinute,zone='Asia/Shanghai')=>({role,id,content,shellSentAt:{localMinute,zone}});
const original=message('assistant','offer','要不要明天一起看展，走东门？','2026-12-09T23:53');
const accepted=message('user','yes','那就东门见。','2026-12-10T00:03');
const later=message('user','details','我们下午三点半碰头。','2026-12-10T00:08');
const rows=[original,message('user','size','我担心排队。','2026-12-09T23:56'),
    message('assistant','entrance','东门人少。','2026-12-10T00:01'),accepted,
    message('assistant','ask','大概几点到？','2026-12-10T00:06'),later];
const sources=(rows,wires=rows.map(({role,content},i)=>({role,content,_sourceIndexes:[i]})))=>
    C.semanticSources(rows,rows.length-1,wires,row=>!!row.worldDiscussion || C.offWorld(RPHubUtils.parseCot(row.content).main,[]));
const args={title:'看展',proposal:'offer',agreement:'yes',dateSource:'offer',dateQuote:'明天',
    placeSource:'entrance',place:'东门',timeSource:'details',timeQuote:'下午三点半'};
const undated={title:'看展',proposal:'offer',agreement:'yes'};

test('日历工具开放与自然措辞无关，高权限与单次候选分开',()=>{
    for (const text of ['好呀','那就东门见','谁说我不想去啦','抱我一下','一起看看成长手札','展览最近改期了']) {
        assert.deepEqual(C.toolsFor(text).map(t=>t.callName),['family_calendar_find','family_calendar_propose']);
    }
    for (const text of ['请把看展改到后天','请补录昨天去展馆的约定','帮我记下每年的生日']) {
        assert.ok(C.toolsFor(text).includes(C.record));
    }
    const ctx={owner:'c',source:'yes',text:'请把看展改到后天',today:'2026-12-10',zone:'Asia/Shanghai'};
    assert.throws(()=>C.maintenanceProposal(CoupleCalendar.empty(),ctx,{action:'create',title:'看展',date:'2026-12-12'}),/确认卡/);
    assert.throws(()=>C.maintenanceProposal(CoupleCalendar.empty(),{...ctx,text:'普通闲聊'},{action:'edit',target:'看展'}),/明确/);
});

test('候选依据原提议而非生成时钟，多轮达成约定并继续补时间和地点',()=>{
    const result=C.semanticProposal(sources(rows),args);
    assert.equal(result.proposal,'offer');assert.equal(result.agreement,'yes');assert.equal(result.dateSource,'offer');
    assert.deepEqual(result.sourceIds,['offer','entrance','yes','details']);
    assert.deepEqual(result.cmd,{scope:'create',annual:false,value:{
        title:'看展',category:'未来安排',timing:'具体时间',date:'2026-12-10',time:'15:30',zone:'Asia/Shanghai',status:'已约定',note:'东门'}});
    const revised=sources(rows.map((r,i)=>i===0?{...r,shellSentAt:{zone:'Pacific/Honolulu',localMinute:'2026-12-08T23:59'}}:r));
    assert.throws(()=>C.semanticProposal(revised,args),/时区/);
    assert.equal(C.semanticProposal(revised,{...undated,dateSource:'offer',dateQuote:'明天'}).cmd.value.date,'2026-12-09');
    assert.equal(C.semanticProposal(sources(rows),undated).cmd.value.timing,'日期待定');
    const dateOnly=C.semanticProposal(sources(rows),{...undated,dateSource:'offer',dateQuote:'明天'});
    assert.deepEqual([dateOnly.cmd.value.timing,dateOnly.cmd.value.time],['时间待定','']);
});

test('来源表只取实际送模的主线原话，剔除思考、摘要、卡片、越界引用及重复 ID',()=>{
    const sample=[
        {...original,worldDiscussion:true},message('assistant','thought','<think>改期到七点</think>我们看展吧。','2026-12-09T20:03'),
        message('assistant','card','<article><span hidden>不能见</span></article>','2026-12-09T20:04'),
        message('assistant','compressed','要确认吗','2026-12-10T00:01'),accepted
    ];
    const wire=sample.map((r,i)=>({role:r.role,content:r.content,_sourceIndexes:[i],_classicMemory:i===3}));
    wire[1].content='我们看展吧。';
    const refs=sources(sample,wire);
    assert.deepEqual(refs.map(r=>r.id),['thought','yes']);
    assert.doesNotMatch(C.semanticPrompt(refs),/改期到七点|不能见|要确认吗/);
    assert.throws(()=>C.semanticProposal(refs,args),/可见/);
    assert.equal(sources([original,{...accepted,id:'offer'}]).length,0);
    assert.equal(sources([original,accepted],[wire[0]]).length,0);
    assert.notEqual(C.sourceSignature(original),C.sourceSignature({...original,shellSentAt:{...original.shellSentAt,zone:'UTC'}}));
});

test('日期、钟点、地点必须与原消息相符，拒绝权限升级、混用来源及截短时段',()=>{
    const refs=sources(rows);
    for (const bad of [
        {...args,title:'看电影'}, {...args,dateQuote:'后天'}, {...args,timeQuote:'三点'}, {...args,timeQuote:'下午三点'},
        {...args,timeQuote:'15:30'}, {...args,place:'西门'}, {...args,proposal:'size',titleSource:'offer'},
        {...args,action:'edit'}, {...args,annual:true}, {...args,status:'已完成'}, {...args,agreement:'unknown'},
        {...args,agreement:'offer'}, {...args,timeSource:undefined}, {...args,proposal:'details',agreement:'yes'}
    ]) assert.throws(()=>C.semanticProposal(refs,bad));
    assert.throws(()=>C.semanticProposal(sources(rows.map(r=>r===original?{...r,shellSentAt:{}}:r)),args),/本地日期/);
    assert.throws(()=>C.semanticProposal(sources(rows.map(r=>r===original?{...r,shellSentAt:{...r.shellSentAt,zone:''}}:r)),args),/时区/);
    const s=sources([message('user','self','找一天陪我去纹身吧，我们约好了。','2026-12-09T22:00')]);
    const plan=C.semanticProposal(s,{title:'纹身',proposal:'self',agreement:'self'});
    assert.deepEqual([plan.cmd.value.date,plan.cmd.value.time,plan.cmd.value.note],['','','']);
});

test('完整日期片段、真实时区、时段与跨年处理，无依据的几号、周次和钟点不能猜',()=>{
    function candidate(dayPart,timePart,stamp='2026-12-09T23:50') {
        const row=message('user','self','约在'+dayPart+' '+timePart+'看展',stamp);
        return C.semanticProposal(sources([row]),{title:'看展',proposal:'self',agreement:'self',dateSource:'self',dateQuote:dayPart,
            ...(timePart?{timeSource:'self',timeQuote:timePart}:{})}).cmd.value;
    }
    assert.equal(candidate('明天','23:58','2026-12-31T23:58').date,'2027-01-01');
    assert.equal(candidate('下周五','全天').date,'2026-12-18');
    assert.equal(candidate('2027年1月1日','上午九点').time,'09:00');
    assert.equal(candidate('12月11号','中午十二点').time,'12:00');
    assert.throws(()=>candidate('周一','11:00'),/哪一周/);
    assert.throws(()=>candidate('2026-02-31',''),/完整日期/);
    assert.throws(()=>candidate('明天','三点'),/上午或下午/);
    assert.throws(()=>candidate('1月1日','','2026-12-31T23:58'),/年份/);
    const src=sources([message('user','self','我们下周五吃饭。','2026-12-09T23:58')]);
    assert.throws(()=>C.semanticProposal(src,{title:'吃饭',proposal:'self',agreement:'self',dateSource:'self',dateQuote:'周五'}),/完整/);
});

test('模糊时间、时段范围或未决定的选项不能从局部截取后变成确切钟点，保留已知日期',()=>{
    function plan(text,dateQuote,timeQuote) {
        const src=sources([message('user','u',text,'2026-12-09T21:30')]);
        return C.semanticProposal(src,{title:'看展',proposal:'u',agreement:'u',dateSource:'u',dateQuote,
            ...(timeQuote?{timeSource:'u',timeQuote}:{})}).cmd.value;
    }
    for(const [text,time] of [
        ['明天下午三点左右看展','下午三点'],['明天下午三点多看展','下午三点'],
        ['明天下午三点到四点看展','下午三点'],['明天大约15:30看展','15:30'],
        ['明天15:30或16:30看展','16:30'],['明天最迟四点看展','四点']
    ]) {
        assert.throws(()=>plan(text,'明天',time),/澄清/);
        assert.equal(plan(text,'明天').timing,'时间待定');
    }
    for(const [text,quote] of [['明天或后天去看展','明天'],['周五到周六看展','周六'],['可能后天看展','后天']]) {
        assert.throws(()=>plan(text,quote),/澄清/);
    }
    assert.equal(plan('确定明天下午三点到东门看展','明天','下午三点').time,'15:00');
    assert.equal(plan('今天商量好了，明天15:30看展','明天','15:30').date,'2026-12-10');
});

test('维护工具的相对日亦从原指令锚定，缺少原始本地日期和时区不能拿重生成当天代替',()=>{
    const db=CoupleCalendar.empty(),owner='owner';
    const event=CoupleCalendar.append(db,owner,{scope:'create',annual:false,value:{
        title:'看展',date:'2026-12-16',timing:'时间待定',time:'',zone:'',category:'未来安排',status:'已约定',note:''}},{by:'user'}).change.event;
    function context(text) {
        const row=message('user','original-user',text,'2026-12-09T23:59','Asia/Tokyo');
        return {owner,text,source:row.id,today:'2026-12-09',zone:'Asia/Tokyo',anchor:C.sourceEvidence(row)};
    }
    const ctx=context('请把看展改到明天');
    const action={action:'edit',id:event,date:'2026-12-10'};
    assert.equal(C.maintenanceProposal(db,ctx,action).cmd.value.date,'2026-12-10');
    assert.throws(()=>C.maintenanceProposal(db,ctx,{...action,date:'2026-12-11'}),/原指令/);
    for(const anchor of [null,{...ctx.anchor,zone:''},{...ctx.anchor,day:''}]) {
        assert.throws(()=>C.maintenanceProposal(db,{...ctx,anchor},action),/本地日期或时区/);
    }
    const history=context('请补录昨天去码头的约定');
    const backfill={action:'create',date:'2026-12-08',title:'去码头'};
    assert.equal(C.maintenanceProposal(db,history,backfill).cmd.value.date,'2026-12-08');
    assert.throws(()=>C.maintenanceProposal(db,history,{...backfill,date:'2026-12-07'}),/原指令/);
    const absolute={...context('请补录2026-12-08去码头的约定'),anchor:null};
    assert.equal(C.maintenanceProposal(db,absolute,backfill).cmd.value.date,'2026-12-08');
    const rebook=context('请把明天的看展改到后天');
    assert.equal(C.maintenanceProposal(db,rebook,{...action,date:'2026-12-11'}).cmd.value.date,'2026-12-11');
    const parts=context('请把看展改到明天或后天');
    assert.throws(()=>C.maintenanceProposal(db,parts,action),/澄清|明确/);
});

test('同一待确认原案只补地点、日期或钟点时沿用已核对字段，新案及未定钟点不继承推断',()=>{
    const src=sources(rows);
    const dated={...undated,dateSource:'offer',dateQuote:'明天',place:'东门',placeSource:'entrance'};
    const dateZone='Asia/Shanghai';
    const pending={...C.semanticProposal(src,dated).cmd.value,dateZone};
    const addTime={...undated,timeQuote:'下午三点半',timeSource:'details'};
    const updated=C.semanticProposal(src,addTime,pending).cmd.value;
    assert.deepEqual([updated.date,updated.time,updated.zone,updated.note],['2026-12-10','15:30','Asia/Shanghai','东门']);
    const onlyPlace=C.semanticProposal(src,{...undated,place:'东门',placeSource:'entrance'},{...updated,dateZone}).cmd.value;
    assert.deepEqual(onlyPlace,updated);
    const differentZone=sources(rows.map(r=>r.id==='details'?{...r,shellSentAt:{...r.shellSentAt,zone:'America/New_York'}}:r));
    assert.throws(()=>C.semanticProposal(differentZone,addTime,pending),/时区不同/);
    const undatedTime=C.semanticProposal(src,addTime).cmd.value;
    assert.deepEqual([undatedTime.date,undatedTime.time,undatedTime.timing],['','','日期待定']);
    assert.match(undatedTime.note,/下午三点半/);
    const addedDate=C.semanticProposal(src,dated,undatedTime).cmd.value;
    assert.deepEqual([addedDate.date,addedDate.time,addedDate.timing],['2026-12-10','','时间待定']);
    assert.match(addedDate.note,/东门/);assert.match(addedDate.note,/下午三点半/);
    const confirmedClock=C.semanticProposal(src,addTime,{...addedDate,dateZone}).cmd.value;
    assert.deepEqual([confirmedClock.time,confirmedClock.note],['15:30','东门']);
    const newPlan=C.semanticProposal(src,undated).cmd.value;
    assert.deepEqual([newPlan.date,newPlan.time,newPlan.note],['','','']);
});

test('跨轮补定时刻使用原日期来源的时区，新引用日期优先且须与沿用的钟点时区一致',()=>{
    const tokyo='Asia/Tokyo',newYork='America/New_York';
    const src=sources([
        message('assistant','offer','我们去看展吧。','2026-12-09T13:00',tokyo),
        message('user','yes','好呀。','2026-12-09T13:01',tokyo),
        message('user','ny-date','明天去吧。','2026-12-09T19:50',newYork),
        message('user','ny-clock','下午三点到。','2026-12-09T19:51',newYork),
        message('user','tokyo-date','改到2026-12-12。','2026-12-11T15:00',tokyo),
        message('user','no-zone','改到2026-12-12。','2026-12-11T15:01',''),
        message('user','tokyo-clock','上午九点见。','2026-12-11T15:02',tokyo)
    ]);
    const dateOnly=C.semanticProposal(src,{...undated,dateSource:'ny-date',dateQuote:'明天'});
    assert.equal(dateOnly.dateSource,'ny-date');
    const pending={...dateOnly.cmd.value,dateZone:newYork};
    const nyClock={...undated,timeSource:'ny-clock',timeQuote:'下午三点'};
    const tokyoClock={...undated,timeSource:'tokyo-clock',timeQuote:'上午九点'};
    const setClock=C.semanticProposal(src,nyClock,pending);
    assert.deepEqual([setClock.cmd.value.date,setClock.cmd.value.time,setClock.cmd.value.zone,setClock.dateSource],
        ['2026-12-10','15:00',newYork,'']);
    assert.throws(()=>C.semanticProposal(src,tokyoClock,pending),/时区不同/);
    for (const dateZone of ['',undefined,'Unknown/Zone']) {
        assert.throws(()=>C.semanticProposal(src,tokyoClock,{...pending,dateZone}),/核对的时区/);
    }
    const previousClock={...setClock.cmd.value,dateZone:newYork};
    const changeDate={...undated,dateSource:'tokyo-date',dateQuote:'2026-12-12'};
    assert.throws(()=>C.semanticProposal(src,changeDate,previousClock),/时区不同/);
    const replacement=C.semanticProposal(src,{...tokyoClock,...changeDate},previousClock);
    assert.deepEqual([replacement.cmd.value.date,replacement.cmd.value.time,replacement.cmd.value.zone,replacement.dateSource],
        ['2026-12-12','09:00',tokyo,'tokyo-date']);
    const unstamped={...changeDate,dateSource:'no-zone'};
    assert.throws(()=>C.semanticProposal(src,unstamped,previousClock),/核对的时区/);
    assert.throws(()=>C.semanticProposal(src,{...nyClock,...unstamped},previousClock),/核对的时区/);
    assert.equal(C.semanticProposal(src,unstamped).cmd.value.timing,'时间待定');
});
