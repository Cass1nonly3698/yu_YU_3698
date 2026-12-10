// Recover a native write through the real app, IndexedDB and UI without another model turn.
const assert = require('node:assert/strict');
const {launch,syntheticFixture,appEval} = require('./residence-harness.cjs');
(async () => {
    const fixture = syntheticFixture();
    fixture.records.find(r=>r.key==='rp_hub_memory_settings').value.enabled=false;
    const {browser,context,page} = await launch({fixture});
    const route = 'https://journal-recovery.invalid', body='亲爱的小鱼：\n\n这是留给你的第二行。';
    let action=null, count=0;
    try {
        await context.route(route+'/**',async r=>{
            if (!r.request().url().endsWith('/chat/completions')) return r.fulfill({json:{data:[]}});
            count++;
            const message=action ? {role:'assistant',content:null,tool_calls:[{id:'call-'+count,type:'function',
                function:{name:'fry_journal_write',arguments:JSON.stringify(action)}}]} : {role:'assistant',content:'合成续答'};
            action=null;
            return r.fulfill({json:{choices:[{finish_reason:message.tool_calls?'tool_calls':'stop',message}]}});
        });
        const configure=()=>appEval(page,(a,url)=>Object.assign(a.settings,{apiUrl:url,apiKey:'mock',model:'ordinary-4a-synthetic',
            stream:false,preventTruncation:false,uiTemplateEnabled:false}),route);
        await configure();
        await page.clock.setFixedTime(new Date('2026-12-09T10:35:00Z'));
        const send = text => appEval(page,async(a,text)=>{a.currentView='chat';a.userInput=text;await a.sendMessage()},text);
        const read = ()=>appEval(page,async a=>({entries:FryJournal.bookFor(await FryJournal.read(a.calendarDatabase()),a.currentCharacter.uuid)?.entries||[],
            drafts:a.chatHistory.flatMap(m=>m.journalDrafts||[])}));
        const failNextWrite=()=>page.evaluate(()=>{
            const original=IDBObjectStore.prototype.put;
            IDBObjectStore.prototype.put=function(record,key){
                if (key===FryJournal.key) {IDBObjectStore.prototype.put=original;throw Error('合成事务故障');}
                return original.apply(this,arguments);
            };
        });
        await failNextWrite();
        action={action:'create',text:body,day:'2026-12-09'};
        await send('这一页写给今天的遂遂。');
        let state=await read();
        assert.equal(state.entries.length,0);
        assert.equal(state.drafts[0].args.text,body);
        assert.match(state.drafts[0].error,/合成事务故障/);
        assert.equal(state.drafts[0].status,undefined);
        await appEval(page,async a=>{await a.regenerateMessage(a.chatHistory.length-1);a.handleConfirm();});
        await page.waitForFunction(()=>!document.querySelector('#app').__vue_app__._container._vnode.component.proxy.isConversationBusy);
        await page.reload();
        await page.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?._container?._vnode?.component?.proxy?.startupChatReady);
        await appEval(page,a=>a.currentView='chat');
        state=await read();
        assert.equal(state.drafts.length,1);
        assert.equal(state.drafts[0].args.text,body);
        const before=count;
        await page.getByRole('button',{name:'补存这段留言'}).click();
        await page.getByText('已补存到成长手札',{exact:true}).waitFor();
        state=await read();
        assert.equal(state.entries.length,1);
        assert.equal(state.entries[0].notes[0].text,body);
        assert.equal(state.entries[0].day,'2026-12-09');
        assert.equal(count,before);
        await configure();
        const entry=state.entries[0];
        await failNextWrite();
        action={action:'append',text:'错开的一页',day:'2026-12-09'};
        await send('再添上小尾巴的事。');
        state=await read();
        const pinned=state.drafts.at(-1);
        assert.equal(pinned.args.entry,entry.id,'implicit unique append must capture the original target');
        assert.equal(pinned.args.rev,entry.rev);
        await appEval(page,async a=>{
            const book=FryJournal.bookFor(await FryJournal.read(a.calendarDatabase()),a.currentCharacter.uuid);
            const e=book.entries[0];
            await FryJournal.write(a.calendarDatabase(),{world:'main',by:'mom',owner:a.currentCharacter.uuid,guard:()=>true},
                {op:'append',id:e.id,rev:e.rev,day:e.day,text:'妈咪的稍后补充'});
        });
        // Force a retry with stale evidence. Neither that draft nor the intervening note may be lost.
        const calls=count;
        await page.getByRole('button',{name:'补存这段留言'}).click();
        const picker=page.getByRole('combobox',{name:'原篇已有后续修改，请核对最新留言后确认补写'});
        await picker.waitFor();
        state=await read();
        assert.equal(state.entries[0].notes.length,2);
        assert.equal(state.entries[0].notes.at(-1).by,'mom');
        assert.equal(state.drafts.at(-1).args.text,'错开的一页');
        assert.equal(state.drafts.at(-1).status,undefined);
        assert.equal(count,calls);
        await picker.selectOption(entry.id);
        await page.getByRole('button',{name:'补存这段留言'}).click();
        await page.waitForFunction(()=>document.querySelector('#app').__vue_app__._container._vnode.component.proxy.chatHistory
            .findLast(m=>m.journalDrafts)?.journalDrafts[0].status);
        state=await read();
        assert.equal(state.entries[0].notes.length,3);
        assert.equal(state.entries[0].notes.at(-1).text,'错开的一页');
        assert.equal(count,calls);
        // Two existing pages on the same date must never be picked by array order.
        const second=await appEval(page,async a=>{
            const result=await FryJournal.write(a.calendarDatabase(),{world:'main',by:'mom',owner:a.currentCharacter.uuid,guard:()=>true},
                {op:'create',day:'2026-12-09',text:'同日的另一页'});
            return result.id;
        });
        action={action:'append',text:'只补进手选的那一页',day:'2026-12-09'};
        await send('再加一行。');
        state=await read();
        assert.equal(state.drafts.at(-1).selectable,true);
        let marker=count;
        await page.getByRole('button',{name:'选择篇目补存'}).click();
        const targets=page.getByRole('combobox',{name:'请选择要补写的篇目'});
        await targets.waitFor();
        assert.equal(await targets.locator('option').count(),3);
        await targets.selectOption(second);
        await page.getByRole('button',{name:'补存这段留言'}).click();
        await page.waitForFunction(()=>document.querySelector('#app').__vue_app__._container._vnode.component.proxy.chatHistory
            .findLast(m=>m.journalDrafts)?.journalDrafts[0].status);
        state=await read();
        assert.equal(state.entries.find(e=>e.id===second).notes.at(-1).text,'只补进手选的那一页');
        assert.equal(count,marker);

        // A suspect future day requires a local decision. Never resolve it to the latest date automatically.
        action={action:'create',text:'日期待核对的原文',day:'2099-01-01'};
        await send('留着这个瞬间。');
        marker=count;
        await page.getByRole('button',{name:'补存这段留言'}).click();
        const dayChoice=page.getByRole('combobox',{name:'请核对这篇留言所属的剧情日期'});
        await dayChoice.waitFor();
        assert.equal(await dayChoice.locator('option[value="2099-01-01"]').count(),0);
        await dayChoice.selectOption('2026-12-09');
        await page.getByRole('button',{name:'补存这段留言'}).click();
        await page.waitForFunction(()=>document.querySelector('#app').__vue_app__._container._vnode.component.proxy.chatHistory
            .findLast(m=>m.journalDrafts)?.journalDrafts[0].status);
        state=await read();
        assert.equal(state.entries.at(-1).day,'2026-12-09');
        assert.equal(state.entries.at(-1).notes[0].text,'日期待核对的原文');
        assert.equal(count,marker);
        // An HTML-only response is an opt-in path. Only an exact interval in static card text is saved.
        const card='周末的小鱼，爹地抱你支起小风帆。';
        let mediaRequests=0;
        await context.route('https://card-media.invalid/**',r=>{mediaRequests++;return r.fulfill({status:204});});
        await appEval(page,(a,card)=>{
            const sent={localMinute:'2026-12-09T18:35'};
            a.chatHistory.push({role:'user',id:'card-source',content:'讲到这里就好。',shellSentAt:sent},
                {role:'assistant',id:'card-reply',content:'他打开一张卡片。<article><h3>写给你</h3><p>'+card+
                    '</p><p>这一段不选。</p><script>window.__recoveryExecuted=true;</script><img src="https://card-media.invalid/photo"></article>',shellSentAt:sent});
        },card);
        const closed=page.getByRole('button',{name:'从卡片选段补存手札'}).last();
        const oldCount=(await read()).entries.length;
        await closed.waitFor();
        const budget=count, initialMedia=mediaRequests;
        await closed.click();
        const field=page.getByRole('textbox',{name:'卡片原文（可选取）'});
        assert.equal(await field.getAttribute('readonly'),'');
        const val=await field.inputValue();
        assert.ok(!val.includes('recoveryExecuted')&&!val.includes('media.invalid')&&!val.includes('他打开一张卡片'));
        assert.equal((await read()).entries.length,oldCount);
        const save=page.getByRole('button',{name:'补存选中留言'});
        assert.equal(await save.isDisabled(),true);
        await field.evaluate((el,card)=>{el.focus();const start=el.value.indexOf(card);el.setSelectionRange(start,start+card.length);
            el.dispatchEvent(new Event('select'));},card);
        await page.getByLabel('剧情日期').selectOption('2026-12-09');
        await save.click();
        await page.waitForFunction(()=>document.querySelector('#app').__vue_app__._container._vnode.component.proxy.chatHistory
            .find(m=>m.id==='card-source')?.journalDrafts?.[0].status);
        state=await read();
        assert.equal(state.entries.length,oldCount+1);
        assert.equal(state.entries.at(-1).notes[0].text,card);
        assert.equal(state.entries.at(-1).notes[0].by,'dad');
        assert.equal(count,budget);
        assert.equal(mediaRequests,initialMedia,'the static-text picker must not refetch media');
        const checks=await appEval(page,a=>{
            const assistant=a.chatHistory.find(m=>m.id==='card-reply'),index=a.chatHistory.indexOf(assistant);
            assistant.proactive=true;const proactive=a.cardPair(assistant,index);delete assistant.proactive;
            a.chatHistory[index-1].worldDiscussion=true;const foreign=a.cardPair(assistant,index);
            return {proactive:!!proactive,foreign:!!foreign};
        });
        assert.deepEqual(checks,{proactive:false,foreign:false});
        const stale=await appEval(page,async a=>{
            const sent={localMinute:'2026-12-09T18:40'};
            a.chatHistory.push({role:'user',id:'last-user',content:'留这一段吧。',shellSentAt:sent},
                {role:'assistant',id:'last-reply',content:'<article>我手写给你的原话。</article>',shellSentAt:sent});
            const i=a.chatHistory.length-1, msg=a.chatHistory[i];
            await a.openJournalCard(msg,i);
            Object.assign(a.journalCardPicker,{start:0,end:3,day:'2026-12-09'});
            msg.content='<article>另一段后改的原话。</article>';
            await a.saveJournalSelection(msg,i);
            return {drafts:a.chatHistory[i-1].journalDrafts?.length || 0,
                entries:FryJournal.bookFor(await FryJournal.read(a.calendarDatabase()),a.currentCharacter.uuid).entries.length};
        });
        assert.equal(stale.drafts,0);
        assert.equal(stale.entries,state.entries.length);
        assert.equal(count,budget);
        console.log('PASS native draft through regeneration/reload; manual retry with revisions, date and target guards; opt-in HTML excerpt, source checks, zero recovery model/media requests');
    } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
