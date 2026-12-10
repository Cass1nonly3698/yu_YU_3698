// Use the shipped UI, database transactions and request assembly with a synthetic API.
const assert=require('node:assert/strict');
const {launch,syntheticFixture,appEval}=require('./residence-harness.cjs');
(async()=>{
    const fixture=syntheticFixture(),route='https://family-qa.invalid';
    fixture.records.find(r=>r.key==='rp_hub_memory_settings').value.enabled=false;
    const {browser,page,context}=await launch({fixture});
    let next,onRequest,packets=[];
    try{
        await context.route(route+'/**',async r=>{
            if(!r.request().url().endsWith('/chat/completions'))return r.fulfill({json:{data:[]}});
            packets.push(r.request().postDataJSON());await onRequest?.();
            const message=next?.name?{role:'assistant',content:null,tool_calls:[{id:'sample-'+packets.length,type:'function',
                function:{name:next.name,arguments:JSON.stringify(next.args)}}]}:{role:'assistant',content:next?.text||'普通合成应答'};
            return r.fulfill({json:{choices:[{finish_reason:next?.name?'tool_calls':'stop',message}]}});
        });
        await appEval(page,(a,url)=>Object.assign(a.settings,{apiUrl:url,apiKey:'synthetic',model:'ordinary-4a-synthetic',stream:false,preventTruncation:false,uiTemplateEnabled:false}),route);
        await page.clock.setFixedTime(new Date('2026-12-09T16:05:00Z'));
        const read=()=>appEval(page,async a=>({book:FryJournal.bookFor(await FryJournal.read(a.calendarDatabase()),a.currentCharacter.uuid),
            changes:(await CoupleCalendar.read(a.calendarDatabase())).changes,last:a.chatHistory.at(-1)}));
        const setPrev=async(lines)=>appEval(page,(a,lines)=>{
            a.chatHistory.push(...lines.map(([role,content,day,extra],i)=>({id:crypto.randomUUID(),role,content,
                shellSentAt:{localMinute:(day||'2026-12-10')+'T23:55'},...extra})));
        },lines);
        const send=async(text,reply)=>{
            next=reply;const before=packets.length;await appEval(page,async(a,t)=>{a.userInput=t;await a.sendMessage()},text);
            assert.equal(packets.length-before,1,'本场景只允许一次模拟聊天请求');return packets.at(-1);
        };
        const journal=(action,text)=>({name:'fry_journal_write',args:{action,text}});
        const record={name:'family_calendar_record',args:{action:'create',title:'看展',date:'2026-12-10'}};
        const offer=content=>setPrev([['assistant',content]]);
        await setPrev([['assistant','明天一起看展','2026-12-09']]);
        let packet=await send('好呀',record);assert.equal(packet.tool_choice,'required');assert.equal(packet.tools.length,1);
        let state=await read();const event=state.changes.find(c=>c.value?.title==='看展');assert.equal(event.value.date,'2026-12-10');
        assert.ok(state.last.calendarActions[0].change);
        await setPrev([['assistant','明天一起看展','2026-12-09']]);
        await send('好呀',record);assert.equal((await read()).changes.filter(c=>c.value?.title==='看展').length,1);
        await appEval(page,async a=>{const original=a.chatHistory.findLast(m=>m.calendarActions?.some(card=>card.change));
            await a.undoCalendarCard(original,original.calendarActions[0])});
        assert.ok((await read()).changes.some(c=>c.target===event.id));
        await offer('我来给遂遂写篇日记，好吗？');const note='小鱼碰了碰海螺，我把它放在你的小枕边。';
        await send('好呀',journal('create',note));state=await read();
        const n=state.book.entries.length;assert.equal(state.book.entries.at(-1).notes[0].by,'dad');
        assert.equal(state.book.entries.at(-1).notes[0].text,note);assert.equal(state.last.content,note);
        const before=packets.length;next=journal('create','重生成的第二稿');
        await appEval(page,async a=>{await a.regenerateMessage(a.chatHistory.length-1);a.handleConfirm()});
        await page.waitForFunction(()=>document.querySelector('#app').__vue_app__._container._vnode.component.proxy.chatHistory.at(-1)?.content?.includes('未重复'));
        assert.equal(packets.length,before+1);assert.equal((await read()).book.entries.length,n);
        await offer('我给今天这篇成长日记补写几句，好吗？');
        await send('好呀',journal('append','爹地补写的一句。'));assert.equal((await read()).book.entries.at(-1).notes.at(-1).text,'爹地补写的一句。');
        const scene=[['user','我们说好今晚一起给遂遂写手札。'],['assistant','我把笔准备好了。']];
        await setPrev(scene);await send('顺顺将手札推到祁煜面前，眼巴巴地等待他落笔。',journal('create','迎着光的小鱼。'));
        assert.equal((await read()).book.entries.length,n+1);
        await offer('我来给遂遂写篇日记，好吗？');
        await send('好呀',{text:'<article><h2>成长日记</h2><fry-dad-note>我记得你的小尾巴。\n明天见。</fry-dad-note></article>'});
        state=await read();assert.equal(state.last.content,'我记得你的小尾巴。\n明天见。');assert.equal(state.last.content,state.book.entries.at(-1).notes[0].text);
        const snapshot=JSON.stringify(state.book);
        await offer('我给今天这篇成长日记补写几句，好吗？');packet=await send('好呀');
        assert.ok(!packet.tools?.some(t=>t.function.name==='fry_journal_write')); // two entries today
        assert.equal(JSON.stringify((await read()).book),snapshot);
        await offer('我来给遂遂写篇日记，好吗？');
        await page.evaluate(()=>{const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(data,key){
            if(key===FryJournal.key){IDBObjectStore.prototype.put=put;throw Error('合成写入失败')}
            return put.apply(this,arguments);
        }});
        await send('好呀',journal('create','这条留言不能显示为写入成功'));
        assert.equal(JSON.stringify((await read()).book),snapshot);assert.ok(!(await read()).last.content.includes('已写入成长手札'));
        for(const action of ['state','correct','edit','remove']){
            await offer('我来给遂遂写篇日记，好吗？');await send('好呀',{name:'fry_journal_write',args:{action,weight:999}});
            assert.equal(JSON.stringify((await read()).book),snapshot);
        }
        await offer('我来给遂遂写篇日记，好吗？');await send('好呀',{text:'<article>我已经写好了</article>'});
        state=await read();assert.equal(JSON.stringify(state.book),snapshot);assert.ok(!state.last.content.includes('我已经写好了'));
        onRequest=async()=>appEval(page,a=>{a.chatHistory.findLast(m=>m.role==='assistant').content='取消刚才的提议'});
        await offer('我来给遂遂写篇日记，好吗？');await send('好呀',journal('create','测试来源变化'));onRequest=null;
        assert.equal(JSON.stringify((await read()).book),snapshot);
        for(const [proposal,reply] of [['明天一起看展还是看电影？','好呀'],['明天一起看展','不去'],['明天一起看展','嗯'],['明天一起看展','好呀，晚饭吃什么？'],['今晚给遂遂写日记，好吗？','好呀']]){
            await offer(proposal);packet=await send(reply);assert.notEqual(packet.tool_choice,'required');
        }
        await setPrev([['assistant','我来给遂遂写篇日记',null,{worldDiscussion:true}]]);packet=await send('好呀');
        assert.ok(!packet.tools?.some(t=>t.function.name==='fry_journal_write'));
        await appEval(page,a=>a.switchStoryBranch('side'));await offer('明天一起看展');packet=await send('好呀');
        assert.ok(!packet.tools?.some(t=>t.function.name.startsWith('family_calendar')));
        console.log('PASS cross-midnight calendar/undo; spoken & gesture journal, append, exact stored text, regeneration, guarded operations, HTML-only failure, edited source, negative cases, world isolation; one mock request per send');
    }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
