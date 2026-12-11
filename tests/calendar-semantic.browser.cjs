// Use only in-process model responses and a fresh synthetic database.
const assert = require('node:assert/strict');
const {launch, syntheticFixture, appEval} = require('./residence-harness.cjs');
const endpoint = 'https://calendar-semantic.invalid';
const candidateTool = 'family_calendar_propose';
const lookupTool = 'family_calendar_find';
const maintenanceTool = 'family_calendar_record';

function streamed(message) {
    let deltas;
    if (message.tool_calls) {
        const call = message.tool_calls[0];
        const chunks = call.function.arguments.match(/[\s\S]{1,9}/gu);
        deltas = chunks.map((part, i) => ({tool_calls:[{
            index:0, ...(i ? {} : {type:'function', id:call.id}),
            function:{...(i ? {} : {name:call.function.name}), arguments:part}
        }]}));
    } else deltas = [{content:message.content}];
    const frames = deltas.map(delta => ({index:0, delta}));
    frames.push({index:0, delta:{}, finish_reason:message.tool_calls?'tool_calls':'stop'});
    return {contentType:'text/event-stream', body:frames.map(f => 'data: '+JSON.stringify({choices:[f]})+'\n\n').join('')+'data: [DONE]\n\n'};
}

async function main() {
    const f = syntheticFixture();
    f.records.find(r => r.key==='rp_hub_memory_settings').value.enabled=false;
    const {browser,page,context,errors} = await launch({fixture:f});
    const requests=[];
    let responses=[];
    const resultIn = (packet, id) => {
        const message=packet.messages.findLast(m=>m.role==='tool' && (id ? m.tool_call_id===id : m.tool_call_id?.startsWith('fixture.')));
        return message && JSON.parse(message.content);
    };
    const currentUser=()=>appEval(page,a=>String(a.chatHistory.findLast(m=>m.role==='user').id));
    const events=()=>appEval(page,async a=>(await CoupleCalendar.read(a.calendarDatabase())).changes);
    const decisions=()=>appEval(page,async a=>(await CoupleCalendar.read(a.calendarDatabase())).decisions || []);
    const toolNames=packet=>(packet.tools||[]).map(t=>t.function.name);
    function ordinary(packet) {
        const names=toolNames(packet);
        for(const name of [lookupTool,candidateTool,'fry_journal_find'])assert.ok(names.includes(name),name);
        assert.ok(!names.includes(maintenanceTool));
        assert.notEqual(packet.tool_choice,'required');
    }
    function expectDecisionOnWire(firstPacket,proposal,agreement,label) {
        const key='本机确认卡状态';
        assert.ok(firstPacket.messages.filter(m=>m.role==='system' && typeof m.content==='string' && m.content.includes(key))
            .some(m=>(m.content.split(key).at(-1).match(/\{[^{}]*\}/gu)||[]).some(
                record=>[proposal,agreement,label].every(value=>record.includes(JSON.stringify(value))))),
            '同一条系统状态需带有 '+[proposal,agreement,label].join('、'));
    }
    const call=(name,args)=>({name,args});
    async function prepareArgs(title,proposal,extra={}) {
        return {title,proposal,agreement:await currentUser(),...extra};
    }
    const card=title=>page.locator('.cal-receipt').filter({hasText:title});
    async function expectStatus(c,re) {
        await c.getByText(re).first().waitFor({timeout:8000});
    }
    async function previous(lines) {
        await appEval(page,(a,lines)=>{
            a.chatHistory.push(...lines.map(([id,role,content,localMinute])=>({
                id, role, isSelf:role==='user',content,shellSentAt:{zone:'Asia/Shanghai',localMinute}
            })));
        },lines);
    }
    async function send(text,...answers) {
        const start=requests.length; responses=answers;
        await appEval(page,async(a,text)=>{a.userInput=text;await a.sendMessage();},text);
        assert.ok(requests.length>start,'本地主线应发出一次模拟聊天请求');
        assert.equal(responses.length,0,'预期的正常工具续答必须发生');
        return requests.slice(start);
    }
    async function regenerate(...answers) {
        const start=requests.length;responses=answers;
        const firstResponse=page.waitForResponse(r=>r.url().startsWith(endpoint+'/') && r.url().endsWith('/chat/completions'));
        await appEval(page,async a=>{await a.regenerateMessage(a.chatHistory.length-1);a.handleConfirm();});
        await firstResponse;
        await page.waitForFunction(()=>!document.querySelector('#app').__vue_app__._container._vnode.component.proxy.isConversationBusy);
        assert.equal(responses.length,0);
        return requests.slice(start);
    }
    async function reopen() {
        await page.reload();
        await page.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?._container?._vnode?.component?.proxy?.startupChatReady);
        await appEval(page,(a,endpoint)=>{
            a.openResidenceEntry('chat');
            Object.assign(a.settings,{apiUrl:endpoint,apiKey:'synthetic',model:'calendar-mock-reopen',stream:false,
                preventTruncation:false,uiTemplateEnabled:false,activeToolAggressiveness:'adaptive'});
        },endpoint);
    }
    try {
        await context.route(endpoint+'/**',async route=>{
            if(!route.request().url().endsWith('/chat/completions'))return route.fulfill({json:{data:[]}});
            const packet=route.request().postDataJSON();
            requests.push(packet);
            const step=responses.shift();
            const answer=typeof step==='function'?await step(packet):step;
            const message=answer?.name?{role:'assistant',content:null,tool_calls:[{
                type:'function',id:'fixture.'+requests.length,function:{name:answer.name,arguments:JSON.stringify(answer.args)}
            }]}:{role:'assistant',content:answer?.text||'合成对话结束。'};
            return route.fulfill(packet.stream?streamed(message):{json:{choices:[{index:0,message,finish_reason:message.tool_calls?'tool_calls':'stop'}]}});
        });
        await appEval(page,(a,endpoint)=>{
            a.openResidenceEntry('chat');
            Object.assign(a.settings,{apiUrl:endpoint,apiKey:'synthetic',model:'calendar-mock-A',stream:false,preventTruncation:false,uiTemplateEnabled:false,activeToolAggressiveness:'adaptive'});
        },endpoint);
        await page.clock.setFixedTime(new Date('2026-12-10T00:03:00+08:00'));
        // The person agrees after the clock and calendar day change; neither the current text nor the
        // intervening turns repeats the subject. Dates must originate at the original proposal.
        await previous([
            ['exhibit','assistant','明天一起看展，怎么样？','2026-12-09T23:53'],
            ['size','user','周末人多，我想避开排队。','2026-12-09T23:55'],
            ['entrance','assistant','东门更安静，进去以后我们慢慢逛。','2026-12-10T00:01']
        ]);
        const exhibit=async()=>call(candidateTool,await prepareArgs('看展','exhibit',{dateSource:'exhibit',dateQuote:'明天',placeSource:'entrance',place:'东门'}));
        const packets=await send('那就东门见',call(lookupTool,{name:'看展'}),exhibit);
        assert.equal(packets.length,3,'查询、生成候选及携回回执的最终回复');
        ordinary(packets[0]);
        for (const id of ['exhibit','entrance',await currentUser()])assert.ok(JSON.stringify(packets[0].messages).includes(id),'本次请求应呈现来源 '+id);
        assert.equal(resultIn(packets[1]).status,'ok');
        assert.ok(toolNames(packets[1]).includes(candidateTool),'查询完可在同轮提出候选');
        assert.equal(resultIn(packets[2]).status,'ok',JSON.stringify(resultIn(packets[2])));
        assert.match(resultIn(packets[2]).results[0].state,/确认/);
        assert.equal(resultIn(packets[2]).results[0].saved,false);
        assert.ok(!toolNames(packets[2]).includes(candidateTool),'等待确认后无需继续调用候选工具');
        assert.equal((await events()).length,0);
        await expectStatus(card('看展'),/确认/);
        assert.match(await card('看展').innerText(),/2026-12-10/);
        assert.match(await card('看展').innerText(),/东门/);
        const agreement=await currentUser();
        const addedTime=async()=>call(candidateTool,{title:'看展',proposal:'exhibit',agreement,timeSource:await currentUser(),timeQuote:'下午三点'});
        const originalCard=(await decisions())[0];
        const entranceText=await appEval(page,a=>{
            const row=a.chatHistory.find(m=>m.id==='entrance'),old=row.content;
            row.content='西门更安静，进去以后我们慢慢逛。';
            return old;
        });
        const stale=await send('下午三点可以。',addedTime);
        assert.equal(resultIn(stale.at(-1)).status,'error','继承原地点前仍须核对地点原话');
        assert.deepEqual((await decisions())[0],originalCard);
        assert.equal((await events()).length,0);
        await appEval(page,(a,text)=>{a.chatHistory.find(m=>m.id==='entrance').content=text;},entranceText);
        const more=await send('下午三点，我们早点去。',addedTime);
        expectDecisionOnWire(more[0],'exhibit',agreement,'等你确认');
        assert.equal(resultIn(more.at(-1)).status,'ok',JSON.stringify(resultIn(more.at(-1))));
        assert.equal(await card('看展').getByRole('button',{name:'确认写入日历'}).count(),1);
        const updatedCard=(await decisions())[0];
        assert.equal(updatedCard.id,originalCard.id);
        const displayed=await card('看展').innerText();
        assert.match(displayed,/15:00/);assert.match(displayed,/2026-12-10/);assert.match(displayed,/东门/);
        await reopen();
        await expectStatus(card('看展'),/等你确认/);
        const beforeClick=requests.length;
        await card('看展').getByRole('button',{name:'确认写入日历'}).click();
        await expectStatus(card('看展'),/已新增/);
        let changes=await events();
        assert.equal(changes.length,1);
        assert.deepEqual([changes[0].value.date,changes[0].value.time,changes[0].value.zone],['2026-12-10','15:00','Asia/Shanghai']);
        assert.match(changes[0].value.note,/东门/);
        assert.equal(requests.length,beforeClick);
        await reopen();
        await expectStatus(card('看展'),/已新增/);
        await card('看展').getByRole('button',{name:'撤销这次修改'}).click();
        await expectStatus(card('看展'),/已撤销/);
        await page.clock.setFixedTime(new Date('2026-12-13T12:00:00+08:00'));
        await appEval(page,a=>{a.settings.model='calendar-mock-B';a.settings.stream=true;});
        const retitle=async()=>call(candidateTool,{...(await addedTime()).args,title:'一起看展'});
        const redo=await regenerate(retitle);
        assert.equal(redo[0].model,'calendar-mock-B');
        assert.equal(redo[0].stream,true);
        ordinary(redo[0]);
        const undoneResult=resultIn(redo.at(-1));
        assert.equal(undoneResult.status,'ok',JSON.stringify(undoneResult));
        assert.match(undoneResult.results[0].state,/已撤销/);
        assert.equal(undoneResult.results[0].saved,false);
        assert.equal((await events()).length,2);
        assert.equal(await page.getByRole('button',{name:'确认写入日历'}).count(),0);
        await expectStatus(card('看展'),/已撤销/);

        await previous([['tattoo','assistant','找一天陪我去纹身，等你有空就一起。','2026-12-13T12:01']]);
        const tattoo=async()=>call(candidateTool,await prepareArgs('去纹身','tattoo'));
        const undated=await send('好呀',tattoo);
        assert.equal(resultIn(undated.at(-1)).status,'ok',JSON.stringify(resultIn(undated.at(-1))));
        assert.match(await card('去纹身').innerText(),/日期待定/);
        await card('去纹身').getByRole('button',{name:'略过'}).click();
        await expectStatus(card('去纹身'),/已略过/);
        await reopen();
        await expectStatus(card('去纹身'),/已略过/);
        await appEval(page,a=>{a.settings.model='calendar-mock-C';});
        const afterSkip=await regenerate(async()=>call(candidateTool,{...(await tattoo()).args,title:'纹身'}));
        expectDecisionOnWire(afterSkip[0],'tattoo',await currentUser(),'已略过');
        const skipReceipt=resultIn(afterSkip.at(-1));
        assert.equal(skipReceipt.status,'ok',JSON.stringify(skipReceipt));
        assert.match(skipReceipt.results[0].state,/已略过/);
        assert.equal(skipReceipt.results[0].saved,false);
        assert.equal(await page.getByRole('button',{name:'确认写入日历'}).count(),0);
        assert.equal((await events()).length,2);

        // A changed proposal invalidates the visible card at the actual confirmation boundary.
        await previous([['letter','assistant','下周一起挑信纸吧。','2026-12-13T12:02']]);
        const stationery=async()=>call(candidateTool,await prepareArgs('挑信纸','letter'));
        await send('就这么定',stationery);
        const pendingCard=card('挑信纸');
        await expectStatus(pendingCard,/确认/);
        await appEval(page,a=>{a.chatHistory.find(m=>m.id==='letter').content='我把信纸放回桌上了。';});
        await pendingCard.getByRole('button',{name:'确认写入日历'}).click();
        assert.equal((await events()).length,2,'点击到写入的最后一步仍须核验原提议');
        // A separate request with unsupported privileged fields cannot write or prepare another card.
        const wrong=await send('约好了去听音乐。',async()=>{
            const id=await currentUser();
            return call(candidateTool,{title:'听音乐',proposal:id,agreement:id,annual:true,status:'已完成'});
        });
        assert.equal(resultIn(wrong.at(-1)).status,'error');
        assert.equal(await card('听音乐').count(),0);
        await previous([['boats','assistant','明天去看帆船。','2026-12-13T13:00']]);
        const inFlight=await send('说定啦',async()=>{
            const args=await prepareArgs('看帆船','boats',{dateSource:'boats',dateQuote:'明天'});
            // Edit the exact original offer *after* the model received its input. Substring
            // matching still succeeds here, but the previously sent source is no longer valid.
            await appEval(page,a=>{a.chatHistory.find(m=>m.id==='boats').content+='我收回刚才的提议。';});
            return call(candidateTool,args);
        });
        assert.equal(resultIn(inFlight.at(-1)).status,'error','请求发出后追加反转也必须使旧依据失效');
        assert.equal(await card('看帆船').count(),0);
        assert.equal((await events()).length,2);
        const beforeNegatives=await decisions();

        // Verify that the program permits direct dialogue and never starts a second classifier request.
        // A synthetic model choosing a direct reply cannot measure a real model's semantic accuracy.
        for(const [i,line] of ['看看成长手札吧','抱我一下','要东门还是西门？','他昨天说“就这么定”','开玩笑啦','我不去啦','明天再说，今天先吃饭'].entries()) {
            const before=requests.length;
            const p=await send(line,{text:'合成自然回复 '+i});
            assert.equal(requests.length,before+1);
            ordinary(p[0]);
            assert.deepEqual(await decisions(),beforeNegatives);
            assert.equal((await events()).length,2);
        }
        // Older releases kept a skipped card only on the disposable reply. Regenerating must
        // preserve that decision before replacing the assistant and must survive a second replay.
        const oldText='今天说好找一天去划船。';
        await previous([
            ['old-proposal','assistant','找一天一起去划船吧。','2026-12-13T13:03'],
            ['old-agreement','user',oldText,'2026-12-13T13:04'],
            ['old-assistant','assistant','我们说好了。','2026-12-13T13:05']
        ]);
        await appEval(page,async(a,oldText)=>{
            const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(oldText));
            a.chatHistory.at(-1).calendarActions=[{owner:a.currentCharacter.uuid,source:'old-agreement',
                fingerprint:Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join(''),
                request:JSON.stringify(['old-agreement','create','去划船']),pending:false,title:'去划船',label:'夫妻日历 · 已略过'}];
        },oldText);
        await expectStatus(card('去划船'),/已略过/);
        for(const proposal of ['old-proposal','old-agreement']) {
            const rerun=await regenerate(call(candidateTool,{title:'划船',proposal,agreement:'old-agreement'}));
            const receipt=resultIn(rerun.at(-1));
            assert.equal(receipt.status,'error',JSON.stringify(receipt));
            assert.match(receipt.error,/略过/);
            assert.equal(await card('划船').getByRole('button',{name:'确认写入日历'}).count(),0);
            assert.equal((await events()).length,2);
            await reopen();
        }
        const dream=await send('梦里在东门见面的事还真有趣。');
        assert.ok(!toolNames(dream[0]).some(n=>n.startsWith('family_calendar')));
        await appEval(page,a=>a.switchStoryBranch('side'));
        const side=await send('明天看展，就这么定。');
        assert.ok(!toolNames(side[0]).some(n=>n.startsWith('family_calendar')));
        assert.equal(await page.locator('.cal-receipt').count(),0);
        assert.equal((await events()).length,2);
        assert.deepEqual(errors,[]);
        console.log('PASS 实际请求、可选常驻工具、查后生成、跨午夜、多轮补地点时间、候选与事务回执、撤销及略过后流式换模重生成、待定、即时互动、梦境/番外隔离；合成模型 '+requests.length+' 次，真实调用 0');
    } finally {await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
