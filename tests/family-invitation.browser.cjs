// Use the shipped UI, database transactions and request assembly with a synthetic API.
const assert=require('node:assert/strict');
const {launch,syntheticFixture,appEval}=require('./residence-harness.cjs');
(async()=>{
    const fixture=syntheticFixture(),route='https://family-qa.invalid';
    fixture.records.find(r=>r.key==='rp_hub_memory_settings').value.enabled=false;
    const {browser,page,context}=await launch({fixture});
    const packets=[];
    let replies=[],onRequest;
    const resultFor=packet=>{
        const tool=packet.messages.findLast(m=>m.role==='tool'&&m.tool_call_id?.startsWith('sample-'));
        return tool && JSON.parse(tool.content);
    };
    try{
        await context.route(route+'/**',async r=>{
            if(!r.request().url().endsWith('/chat/completions'))return r.fulfill({json:{data:[]}});
            const packet=r.request().postDataJSON();packets.push(packet);await onRequest?.();
            const result=resultFor(packet);
            const queued=replies.shift(),next=typeof queued==='function'?await queued(result):queued;
            const receipt=result?.results?.[0]?.repeated?'未重复写入':'合成应答';
            const message=next?.name?{role:'assistant',content:null,tool_calls:[{id:'sample-'+packets.length,type:'function',
                function:{name:next.name,arguments:JSON.stringify(next.args)}}]}:{role:'assistant',content:next?.text||receipt};
            return r.fulfill({json:{choices:[{finish_reason:message.tool_calls?'tool_calls':'stop',message}]}});
        });
        await appEval(page,(a,url)=>Object.assign(a.settings,{apiUrl:url,apiKey:'synthetic',model:'ordinary-4a-synthetic',stream:false,preventTruncation:false,uiTemplateEnabled:false}),route);
        await page.clock.setFixedTime(new Date('2026-12-09T16:05:00Z'));
        const read=()=>appEval(page,async a=>({book:FryJournal.bookFor(await FryJournal.read(a.calendarDatabase()),a.currentCharacter.uuid),
            changes:(await CoupleCalendar.read(a.calendarDatabase())).changes,last:a.chatHistory.at(-1),
            lastUser:a.chatHistory.findLast(m=>m.role==='user')}));
        const setPrev=async(lines)=>appEval(page,(a,lines)=>{
            const clock=a.calendarClock().display;
            a.chatHistory.push(...lines.map(([role,content,localMinute,extra])=>({id:crypto.randomUUID(),role,content,
                shellSentAt:localMinute?{zone:clock.zone,localMinute}:clock,...extra})));
        },lines);
        const send=async(text,...responses)=>{
            replies=responses;const before=packets.length;await appEval(page,async(a,t)=>{a.userInput=t;await a.sendMessage()},text);
            assert.ok(packets.length-before>=1);return packets[before];
        };
        const regenerate=async response=>{
            replies=[response];
            const callId='sample-'+(packets.length+1);
            const continuation=page.waitForResponse(r=>r.url().endsWith('/chat/completions')&&
                r.request().postDataJSON().messages.some(m=>m.role==='tool'&&m.tool_call_id===callId));
            await appEval(page,async a=>{await a.regenerateMessage(a.chatHistory.length-1);a.handleConfirm()});
            await continuation;
            await page.waitForFunction(()=>!document.querySelector('#app').__vue_app__._container._vnode.component.proxy.isConversationBusy);
            return resultFor(packets.at(-1));
        };
        const journal=(action,text,day)=>({name:'fry_journal_write',args:{action,text,...(day?{day}:{})}});
        const record=async()=>({name:'family_calendar_propose',args:{title:'看展',proposal:'offer-exhibit',
            agreement:await appEval(page,a=>String(a.chatHistory.findLast(m=>m.role==='user').id)),
            dateSource:'offer-exhibit',dateQuote:'明天'}});
        const offer=content=>setPrev([['assistant',content]]);
        await appEval(page,a=>a.openResidenceEntry('chat'));
        await setPrev([['assistant','明天一起看展','2026-12-09T23:55',{id:'offer-exhibit'}]]);
        let packet=await send('好呀',record);
        const offered=packet.tools.map(t=>t.function.name);
        assert.notEqual(packet.tool_choice,'required');
        assert.ok(offered.includes('family_calendar_find') && offered.includes('family_calendar_propose') && offered.includes('fry_journal_find'));
        assert.ok(!offered.includes('family_calendar_record'));
        assert.equal((await read()).changes.filter(c=>c.value?.title==='看展').length,0);
        await page.getByRole('button',{name:'确认写入日历'}).click();
        await page.getByText(/夫妻日历 · 已新增/).first().waitFor();
        let state=await read();const event=state.changes.find(c=>c.value?.title==='看展');
        assert.equal(event.value.date,'2026-12-10');
        await regenerate(record);
        assert.equal((await read()).changes.filter(c=>c.value?.title==='看展').length,1);
        await page.getByRole('button',{name:'撤销这次修改'}).first().click();
        await page.getByText(/夫妻日历 · 已撤销/).first().waitFor();
        assert.ok((await read()).changes.some(c=>c.target===event.id));
        const question='祁煜把手札摊开，蘸了蘸墨，让顺顺看看要把哪个瞬间留给宝宝。';
        const scene=[
            ['assistant','我想把我们今天的故事写给宝宝。'],['user','好，写给她。'],
            ['assistant',question],['user','还记得是哪段海堤吗？'],
            ['assistant','记得。那约会是怎么开始的，也放进去吗？']
        ];
        const storyDay='2026-12-10', decisionDay='2026-12-11';
        await page.clock.setFixedTime(new Date('2026-12-10T15:58:00Z'));
        await setPrev(scene.map(([role,text],i)=>[role,text,storyDay+'T23:'+String(54+i)]));
        await page.clock.setFixedTime(new Date('2026-12-10T16:01:00Z'));
        const before=packets.length;
        packet=await send('开头那段别写，就留昨晚小手张开的样子。',journal('create','窗边的小手张开了。',storyDay));
        const contents=packet.messages.map(m=>typeof m.content==='string'?m.content:JSON.stringify(m.content));
        let previous=-1;
        for(const [,line] of scene){
            const i=contents.findIndex((c,n)=>n>previous && c.includes(line));
            assert.ok(i>previous,'实际发包应按顺序保留此前意愿和逐轮内容讨论');previous=i;
        }
        const tool=packet.tools.find(t=>t.function.name==='fry_journal_write');
        assert.deepEqual(tool.function.parameters.properties.action.enum,['create','append']);
        assert.notEqual(packet.tool_choice,'required');assert.ok(tool.function.description.includes('HTML'));
        assert.ok(packet.messages.some(m=>JSON.stringify(m.content).includes('蘸了蘸墨')));
        assert.equal(packets.length-before,2,'聊天请求及已有的工具结果续答');
        assert.ok(tool.function.description.includes(storyDay)&&tool.function.description.includes(decisionDay));
        state=await read();
        assert.ok(state.lastUser.shellSentAt.localMinute.startsWith(decisionDay));
        assert.equal(state.book?.entries.length,1,'跨午夜后应写入昨晚的篇目');
        const entry=state.book.entries[0];
        assert.equal(entry.day,storyDay);
        assert.equal(entry.notes[0].by,'dad');
        assert.equal(entry.notes[0].text,'窗边的小手张开了。');
        const original=JSON.stringify(state.book);
        for(const action of ['append','create']){
            const result=await regenerate(journal(action,'重生成时省略日期'));
            assert.equal(result.status,'ok',JSON.stringify(result));
            assert.ok(result.results[0].repeated);
            state=await read();assert.equal(JSON.stringify(state.book),original);
            assert.equal(state.lastUser.journalDrafts?.length||0,0);
        }
        await offer('我们之前说好，给刚刚写的昨晚那页再添一行。');
        const lookupStart=packets.length;
        await send('（我把墨水放到他手边）',{name:'fry_journal_find',args:{day:storyDay}},result=>{
            const target=result?.results?.[0]?.entries?.[0];
            return target && {name:'fry_journal_write',args:{action:'append',entry:target.id,rev:target.rev,text:'爹地补的一行。'}};
        });
        assert.equal(packets.length-lookupStart,3,'查原篇、再补写、最后根据回执续答');
        const afterLookup=packets[lookupStart+1];
        assert.equal(resultFor(afterLookup).results[0].entries[0].id,entry.id);
        assert.ok(afterLookup.tools.some(t=>t.function.name==='fry_journal_write'));
        assert.ok(!afterLookup.messages.some(m=>m.role==='system'&&m.content.includes('不再调用工具')),
            '工具返回查询结果时，系统消息应允许继续补写');
        assert.equal(resultFor(packets.at(-1)).status,'ok');
        assert.ok(!packets.at(-1).tools?.some(t=>t.function.name==='fry_journal_write'),'写入成功的续答应关闭本轮写工具');
        state=await read();assert.equal(state.book.entries.at(-1).notes.at(-1).text,'爹地补的一行。');
        const prompt='祁煜拿起笔，问：“能不能把昨晚在码头的小插曲也添到这篇里？”';
        await offer(prompt);
        packet=await send('写啊，干嘛不写。',journal('append','码头边的小脚印。',storyDay));
        assert.notEqual(packet.tool_choice,'required');
        assert.ok(packet.messages.some(m=>m.role==='assistant' && m.content.includes(prompt)));
        state=await read();assert.equal(state.book.entries.length,1);
        assert.equal(state.book.entries[0].notes.at(-1).text,'码头边的小脚印。');
        const beforeUndo=packets.length;
        await appEval(page,a=>a.openResidenceEntry('fry'));
        await page.getByRole('button',{name:/翻开手札/}).click();
        await page.getByText('码头边的小脚印。',{exact:true}).waitFor();
        await page.getByText('整理本篇',{exact:true}).click();
        await page.getByRole('button',{name:'撤销这次爹地留言'}).click();
        await page.getByText('已撤销这次爹地留言',{exact:true}).waitFor();
        state=await read();assert.equal(state.book.entries[0].id,entry.id);
        assert.deepEqual(state.book.entries[0].notes.map(n=>n.text),['窗边的小手张开了。','爹地补的一行。']);
        assert.equal(packets.length,beforeUndo);
        await appEval(page,a=>a.openResidenceEntry('chat'));
        const snapshot=JSON.stringify(state.book);
        await offer('昨晚和今天的小插曲，你想另外写一篇吗？');
        await send('昨晚和今天的事，就写吧。',journal('create','待核对日期的一页。'));
        state=await read();assert.equal(JSON.stringify(state.book),snapshot);
        const draft=state.lastUser.journalDrafts[0];
        assert.equal(draft.args.text,'待核对日期的一页。');
        assert.match(draft.error,/哪一天/);
        await offer(prompt);
        const htmlStart=packets.length;
        await send('写啊，干嘛不写。',{text:'<article>显示在聊天里的手札卡片</article>'});
        assert.equal(packets.length-htmlStart,1);
        assert.equal(JSON.stringify((await read()).book),snapshot);
        for(const reply of ['今晚先不写了。','改天吧。','晚饭吃什么？','先看看卡片。',
            '如果以后给宝宝写手札，会用哪种墨水？','她昨天说：“给宝宝记一篇手札吧。”我只是在转述她的话。']){
            await setPrev(scene);
            const count=packets.length;
            packet=await send(reply,{text:'<article>合成展示</article>'});
            assert.equal(packets.length-count,1);assert.notEqual(packet.tool_choice,'required');
            assert.equal(JSON.stringify((await read()).book),snapshot);
        }
        await setPrev([
            ['user','<think>2020-01-05</think>午饭想吃什么？'],
            ['assistant','<think>番外里的菜单。</think>你想试试番茄面吗？']
        ]);
        packet=await send('好啊，我来洗番茄。');
        const ordinaryWrite=packet.tools?.find(t=>t.function.name==='fry_journal_write');
        assert.ok(ordinaryWrite,'只有隐藏思考提到番外时，可见主线应保有普通工具');
        assert.ok(!ordinaryWrite.function.description.includes('2020-01-05'),'隐藏日期不能成为可选剧情日期');
        assert.notEqual(packet.tool_choice,'required');
        assert.equal(JSON.stringify((await read()).book),snapshot);
        await offer('只在梦里发生的事。');packet=await send('就刚才说的。');
        assert.ok(!packet.tools?.some(t=>t.function.name==='fry_journal_write'));
        onRequest=async()=>{onRequest=null;await appEval(page,a=>{a.chatHistory.findLast(m=>m.role==='user').content='已更改原消息'});};
        packet=await send('就在这一页。',journal('create','来源已变',decisionDay));
        assert.ok(packet.tools.some(t=>t.function.name==='fry_journal_write'));
        assert.match(resultFor(packets.at(-1)).error,/变化/);
        assert.equal(JSON.stringify((await read()).book),snapshot);
        await setPrev([['assistant','我来给遂遂写篇日记',null,{worldDiscussion:true}]]);packet=await send('好呀');
        assert.ok(!packet.tools?.some(t=>t.function.name==='fry_journal_write'));
        await appEval(page,a=>a.switchStoryBranch('side'));await offer('明天一起看展');packet=await send('好呀');
        assert.ok(!packet.tools?.some(t=>/^(family_calendar|fry_journal)/.test(t.function.name)));
        console.log('PASS cross-midnight calendar and journal, grounded day and undated draft, contextual and playful consent, read then append, calendar and journal undo UI, regenerate, HTML-only response, changed source, ordinary and hypothetical chat, retelling, hidden thought and world isolation');
    }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
