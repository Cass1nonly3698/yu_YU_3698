// Exercise a stored world-discussion turn after disabling recall and after a
// compatibility rollback. Mock HTTP consumes only the synthetic fixture.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {launch,syntheticFixture,appEval,root}=require('./residence-harness.cjs');
const question='还记得《雾港》里的信号吗？', secret='铜铃响过三声', ordinary='本次合成主线回复。';
function fixture(enabled){
    const data=syntheticFixture();
    const find=k=>data.records.find(r=>r.key==='rp_hub_'+k);
    const side=find('branches_char-a').value.branches.find(w=>w.id==='side');
    side.name='雾港';
    side.storyBoundary={version:1,owner:'char-a',world:'side',from:'main',method:'manual',offset:0,anchor:{type:'id',id:'request',role:'user'}};
    find('chat_char-a__branch__side').value=[{id:'request',role:'user',content:'请写番外。'},{id:'answer',role:'assistant',content:secret+'。'}];
    find('classic_memories_char-a__branch__side').value=[];
    find('classic_memories_char-a').value=[];
    find('chat_char-a').value=[{id:'main-q',role:'user',content:question,worldDiscussion:true},
        {id:'main-a',role:'assistant',content:secret,worldDiscussion:true}];
    Object.assign(find('memory_settings').value,{enabled:true,worldRecall:enabled,mode:'classic',classicModel:''});
    return data;
}
async function run(mode){
    const {browser,context,page,errors}=await launch({fixture:fixture(mode!=='off')});
    let target;
    try{
        if(mode==='rollback'){
            const source=fs.readFileSync(path.join(root,'assets/js/app.js'),'utf8');
            assert.ok(source.includes('const worldRecallAvailable = true;'));
            await context.route('**/assets/js/app.js*',r=>r.fulfill({contentType:'application/javascript',
                body:source.replace('const worldRecallAvailable = true;','const worldRecallAvailable = false;')}));
            await page.reload();await page.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?._container?._vnode?.component?.proxy?.startupChatReady);
        }
        const calls=[];
        let onDispatch;
        const next=new Promise(ok=>{onDispatch=ok;});
        await context.route('https://offline.invalid/**',async r=>{
            if(!r.request().url().endsWith('/chat/completions'))return r.fulfill({json:{data:[]}});
            const b=r.request().postDataJSON();
            assert.equal(b.model,'ordinary-synthetic');
            calls.push(b.messages.some(m=>typeof m.content==='string' && m.content.includes(secret)));
            onDispatch();
            if(mode==='inflight')await new Promise(ok=>{target=ok});
            await r.fulfill({json:{choices:[{message:{role:'assistant',content:ordinary},finish_reason:'stop'}]}}).catch(()=>{});
        });
        await appEval(page,async(a,m)=>{
            Object.assign(a.settings,{apiUrl:'https://offline.invalid',apiKey:'fixture',model:'ordinary-synthetic',stream:false,uiTemplateEnabled:false});
            if(m==='inflight'){a.userInput='还记得《雾港》里的信号吗？';void a.sendMessage();}
            else{await a.regenerateMessage(a.chatHistory.length-1);a.handleConfirm();}
        },mode);
        // For the in-flight path initiate a fresh turn; the sender itself awaits the network.
        if(mode==='inflight'){
            await next;
            await appEval(page,a=>{a.memorySettings.worldRecall=false});
            target();target=null;
        }else await next;
        await page.waitForFunction(()=>!document.querySelector('#app').__vue_app__._container._vnode.component.proxy.isConversationBusy);
        const result=await appEval(page,a=>({last:a.chatHistory.at(-1)?.content,refs:a.chatHistory.at(-1)?.worldRecallSources?.length || 0,
            status:a.worldRecallNotice?.status,available:a.worldRecallAvailable}));
        assert.deepEqual(calls,[mode==='inflight']);
        assert.equal(result.refs,0);
        if(mode==='inflight')assert.notEqual(result.last,ordinary);
        else {assert.equal(result.last,ordinary);assert.notEqual(result.status,'source_invalid');}
        if(mode==='rollback')assert.equal(result.available,false);
        assert.deepEqual(errors,[]);
        console.log('PASS',mode);
    }finally{target?.();await browser.close();}
}
(async()=>{for(const m of ['off','rollback','inflight'])await run(m)})().catch(e=>{console.error(e);process.exitCode=1});
