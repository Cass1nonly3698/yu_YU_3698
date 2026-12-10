// Recover a native write through the real app, IndexedDB and UI without another model turn.
const assert = require('node:assert/strict');
const {expect} = require('playwright/test');
const {launch,syntheticFixture,appEval} = require('./residence-harness.cjs');
(async () => {
    const fixture = syntheticFixture();
    fixture.records.find(r=>r.key==='rp_hub_memory_settings').value.enabled=false;
    const {browser,context,page} = await launch({fixture,context:{isMobile:true}});
    const route = 'https://journal-recovery.invalid', body='亲爱的小鱼：\n\n这是留给你的第二行。';
    let action=null, count=0;
    const apiRequests=[];
    try {
        await context.route(route+'/**',async r=>{
            apiRequests.push(r.request().method()+' '+new URL(r.request().url()).pathname);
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
        // A fresh document finishes the model-driven scenarios and clears their deferred token
        // accounting timers. Every mock-provider request after this point belongs to this UI session.
        await page.reload();
        await page.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?._container?._vnode?.component?.proxy?.startupChatReady);
        await appEval(page,a=>a.currentView='chat');
        await configure();
        // App startup finishes its own provider list and connection checks after chat is ready.
        await page.waitForFunction(()=>['connected','error'].includes(document.querySelector('#app')
            .__vue_app__._container._vnode.component.proxy.apiStatus));

        // Each card is a synthetic pair in the main chat, rendered by the app's normal message template.
        async function addCard(id, html, {userText='讲到这里就好。', dated=true, reset=false}={}) {
            const userIndex=await appEval(page,(a,{id,html,userText,dated,reset})=>{
                if(reset)a.chatHistory.splice(0);
                const stamp=dated ? {shellSentAt:{localMinute:'2026-12-09T18:35'}} : {};
                const i=a.chatHistory.length;
                a.chatHistory.push({role:'user',id,content:userText,...stamp},
                    {role:'assistant',id:id+'-reply',content:html,...stamp});
                return i;
            },{id,html,userText,dated,reset});
            const user=page.locator('[data-chat-index="'+userIndex+'"]');
            const reply=page.locator('[data-chat-index="'+(userIndex+1)+'"]');
            const open=reply.getByRole('button',{name:'从卡片选段补存手札'});
            await expect(open).toBeVisible();
            return {user,reply,open,source:reply.getByRole('textbox',{name:'卡片原文（可选取）'}),
                excerpt:reply.getByRole('textbox',{name:'待补存原文'}),save:reply.getByRole('button',{name:'补存选中留言'}),
                status:reply.locator('[role="status"],[role="alert"]')};
        }

        const card='周末的小鱼🐟，\n  爹地抱你支起小风帆。';
        const html='他打开一张卡片。<article><h3>写给你</h3><p>'+card.replace('\n','<br>')+
            '</p><p>这一段不选。</p><script>window.__recoveryExecuted=true;</script><img src="https://card-media.invalid/photo"></article>';
        let mediaRequests=0;
        await context.route('https://card-media.invalid/**',r=>{mediaRequests++;return r.fulfill({status:204});});
        const oldCount=(await read()).entries.length, budget=apiRequests.length;
        const touch=await addCard('card-source',html,{userText:'也聊到了12月8日的小事。'});
        const mediaBeforeSelection=mediaRequests;
        await touch.open.tap();
        await expect(touch.source).toHaveAttribute('readonly','');
        const val=await touch.source.inputValue();
        assert.ok(val.includes(card));
        assert.doesNotMatch(val,/recoveryExecuted|media\.invalid|他打开一张卡片|<[^>]+>/);
        await expect(touch.save).toBeEnabled();
        await touch.save.tap();
        await expect(touch.status).toContainText(/选择|选取|粘贴/);
        assert.equal((await read()).entries.length,oldCount);

        // Model an iPhone handle adjustment with no useful select event. The visible range is lost
        // when the user moves to the date control; only an earlier snapshot can retain the text.
        await touch.source.evaluate((el,card)=>{
            el.addEventListener('select',e=>e.stopImmediatePropagation(),true);
            el.focus();
            const start=el.value.indexOf(card);
            el.setSelectionRange(start,start+card.length);
            el.dispatchEvent(new Event('touchend',{bubbles:true}));
        },card);
        await expect(touch.excerpt).toHaveValue(card);
        const correction='爹地抱你支起小风帆。';
        await touch.excerpt.fill(correction);
        await touch.source.evaluate(el=>{
            el.setSelectionRange(0,1);
            el.dispatchEvent(new Event('selectionchange',{bubbles:true}));
        });
        await expect(touch.excerpt).toHaveValue(correction);
        // Refocusing and explicitly selecting the same interval restores it after a manual edit.
        await touch.source.evaluate((el,card)=>{
            el.focus();
            const start=el.value.indexOf(card);
            el.setSelectionRange(start,start+card.length);
            el.dispatchEvent(new Event('pointerup',{bubbles:true}));
        },card);
        await expect(touch.excerpt).toHaveValue(card);
        const dateSelect=touch.reply.getByLabel('剧情日期');
        await dateSelect.focus();
        await touch.source.evaluate(el=>{
            el.setSelectionRange(0,0);
            document.dispatchEvent(new Event('selectionchange'));
        });
        await expect(touch.excerpt).toHaveValue(card);
        await expect(dateSelect).toHaveValue('');
        await touch.save.tap();
        await expect(touch.status).toContainText(/日期|哪一天/);
        assert.equal((await read()).entries.length,oldCount);
        await dateSelect.selectOption('2026-12-08');
        await touch.save.tap();
        await expect(touch.reply.getByText('已补存到成长手札',{exact:true})).toBeVisible();
        await expect(touch.user.getByText('已补存到成长手札',{exact:true})).toBeVisible();
        state=await read();
        assert.equal(state.entries.length,oldCount+1);
        assert.equal(state.entries.at(-1).notes[0].text,card);
        assert.equal(state.entries.at(-1).notes[0].by,'dad');
        assert.equal(state.entries.at(-1).day,'2026-12-08');
        assert.equal(val.slice(state.drafts.at(-1).cardSource.start,state.drafts.at(-1).cardSource.end),card);
        assert.equal(mediaRequests,mediaBeforeSelection,'selecting text must not refetch card media');
        assert.equal(await page.evaluate(()=>window.__recoveryExecuted),undefined);

        const checks=await appEval(page,a=>{
            const assistant=a.chatHistory.find(m=>m.id==='card-source-reply'),index=a.chatHistory.indexOf(assistant);
            assistant.proactive=true;const proactive=a.cardPair(assistant,index);delete assistant.proactive;
            a.chatHistory[index-1].worldDiscussion=true;const foreign=a.cardPair(assistant,index);
            delete a.chatHistory[index-1].worldDiscussion;
            return {proactive:!!proactive,foreign:!!foreign};
        });
        assert.deepEqual(checks,{proactive:false,foreign:false});

        // The browser delivers only plain text to the editable field. The synthetic clipboard
        // keeps the host clipboard untouched; insertText performs the default text insertion.
        const paste=await addCard('manual-day','<article>前言。<p>取回原稿。<br>今天也陪着你。</p></article>',
            {dated:false,reset:true});
        await paste.open.tap();
        const manualDate=paste.reply.locator('input[type=date]');
        await expect(manualDate).toHaveValue('');
        await paste.excerpt.fill('<b>取回原稿。</b>');
        await manualDate.fill('2026-12-01');
        await paste.save.tap();
        await expect(paste.status).toContainText(/原文|原卡|连续|纯文字/);
        assert.equal((await read()).drafts.length,0);
        // Stitching across the line break would change the source interval.
        await paste.excerpt.fill('取回原稿。今天也陪着你。');
        await paste.save.tap();
        await expect(paste.status).toContainText(/原文|原卡|连续/);
        assert.equal((await read()).drafts.length,0);
        const pastedText='取回原稿。\n今天也陪着你。';
        const clipboardText=await paste.source.evaluate((el,expected)=>{
            const start=el.value.indexOf(expected);
            if(start<0)throw Error('Missing multiline fixture in rendered card');
            el.focus();
            el.setSelectionRange(start,start+expected.length);
            const transfer=new DataTransfer();
            transfer.setData('text/plain',el.value.slice(el.selectionStart,el.selectionEnd));
            el.dispatchEvent(new ClipboardEvent('copy',{clipboardData:transfer,bubbles:true,cancelable:true}));
            return transfer.getData('text/plain');
        },pastedText);
        assert.equal(clipboardText,pastedText);
        await paste.excerpt.fill('');
        await paste.excerpt.focus();
        const useDefault=await paste.excerpt.evaluate((el,text)=>{
            const transfer=new DataTransfer();
            transfer.setData('text/plain',text);
            return el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));
        },clipboardText);
        if(useDefault)await page.keyboard.insertText(clipboardText);
        await expect(paste.excerpt).toHaveValue(pastedText);
        await manualDate.fill('');
        await paste.save.tap();
        await expect(paste.status).toContainText(/日期|哪一天/);
        await manualDate.fill('2099-01-01');
        await paste.save.tap();
        await expect(paste.status).toContainText(/未来|之后|日期/);
        assert.equal((await read()).entries.length,oldCount+1);
        await manualDate.fill('2026-12-01');
        const trimmed='今天也陪着你。';
        await paste.excerpt.evaluate((el,text)=>{el.focus();el.setSelectionRange(0,el.value.indexOf(text));},trimmed);
        await paste.excerpt.press('Backspace');
        await expect(paste.excerpt).toHaveValue(trimmed);
        await failNextWrite();
        await paste.save.tap();
        await expect(paste.user.getByText(/合成事务故障/)).toBeVisible();
        await expect(paste.reply.getByText(/合成事务故障/)).toBeVisible();
        state=await read();
        assert.equal(state.entries.length,oldCount+1);
        assert.equal(state.drafts.length,1);
        assert.equal(state.drafts[0].args.text,trimmed);
        assert.equal(state.drafts[0].status,undefined);
        await expect(paste.user.getByRole('button',{name:'补存这段留言'})).toBeVisible();
        await paste.reply.getByRole('button',{name:'继续补存原稿'}).tap();
        await expect(paste.reply.getByText('已补存到成长手札',{exact:true})).toBeVisible();
        await expect(paste.user.getByText('已补存到成长手札',{exact:true})).toBeVisible();
        state=await read();
        assert.equal(state.entries.at(-1).notes[0].text,trimmed);
        assert.equal(state.entries.at(-1).day,'2026-12-01');
        assert.equal(state.entries.length,oldCount+2);

        // A receipt committed elsewhere while the reader was choosing an excerpt takes precedence.
        const duplicate=await addCard('card-duplicate','<article>这段来自卡片。</article>');
        await duplicate.open.tap();
        await duplicate.excerpt.fill('这段来自卡片。');
        const afterOtherWrite=await appEval(page,async a=>{
            await FryChat.execute(a.calendarDatabase(),{world:'main',owner:a.currentCharacter.uuid,source:'card-duplicate',
                text:'讲到这里就好。',today:'2026-12-09',current:()=>true},'fry_journal_write',
                {action:'create',day:'2026-12-09',text:'这轮已保存的原稿。'},new AbortController().signal);
            return FryJournal.bookFor(await FryJournal.read(a.calendarDatabase()),a.currentCharacter.uuid).entries;
        });
        await duplicate.save.tap();
        await expect(duplicate.reply.getByText('本轮已有记录，未重复写入',{exact:true})).toBeVisible();
        await expect(duplicate.user.getByText('本轮已有记录，未重复写入',{exact:true})).toBeVisible();
        assert.deepEqual((await read()).entries,afterOtherWrite);
        const stale=await addCard('changed-card','<article>我手写给你的原话。</article>');
        await stale.open.tap();
        await stale.excerpt.fill('手写给你');
        await appEval(page,a=>{a.chatHistory.at(-1).content='<article>另一段后改的原话。</article>';});
        await stale.save.tap();
        await expect(stale.status).toContainText(/变化|重新选|改变|更新/);
        await expect(stale.excerpt).toHaveValue('手写给你');
        state=await read();
        assert.equal(state.drafts.some(d=>d.source==='changed-card'),false);
        assert.deepEqual(state.entries,afterOtherWrite);
        const append=await addCard('card-append','<article>补写进手选的这一篇。</article>');
        await append.open.tap();
        await append.excerpt.fill('补写进手选的这一篇。');
        await append.reply.getByLabel('写入方式').selectOption('append');
        await append.save.tap();
        const entryChoice=append.reply.getByRole('combobox',{name:'请选择要补写的篇目'});
        await expect(entryChoice).toBeVisible();
        await expect(append.reply.getByText('已补存到成长手札',{exact:true})).toHaveCount(0);
        assert.deepEqual((await read()).entries,afterOtherWrite);
        await entryChoice.selectOption(second);
        await append.reply.getByRole('button',{name:'继续补存原稿'}).tap();
        await expect(append.reply.getByText('已补存到成长手札',{exact:true})).toBeVisible();
        const afterAppend=(await read()).entries;
        assert.equal(afterAppend.length,afterOtherWrite.length);
        assert.equal(afterAppend.find(e=>e.id===second).notes.at(-1).text,'补写进手选的这一篇。');
        assert.deepEqual(afterAppend.filter(e=>e.id!==second),afterOtherWrite.filter(e=>e.id!==second));
        assert.deepEqual(apiRequests.slice(budget),[],'all card actions, including actual write and retry, must be local');
        console.log('PASS native draft recovery, date and target conflicts, touch selection after blur, paste and exact-source validation, manual date, real retry and duplicate receipts, zero recovery API requests');
    } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
