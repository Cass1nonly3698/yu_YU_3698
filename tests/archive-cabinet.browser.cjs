// Run with the existing residence harness. All data mutations below are isolated QA fixtures.
const {launch,appEval,origin}=require('./residence-harness.cjs');
const fixture=require('./fixtures/archive-cabinet.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const output=process.env.CABINET_OUTPUT || path.join(os.tmpdir(),'an-cabinet-qa');
const engine=process.env.QA_ENGINE || 'chromium';
const cases=[];
const passed=name=>{cases.push(name);console.log('PASS',name);};
const visible=(p,sel)=>p.locator(sel).filter({visible:true});
async function snapshot(page) {
    return page.evaluate(async()=>{
        const db=RPHubStorage.getMainDb();
        const tx=db.transaction('store'),q=tx.objectStore('store').getAll(),k=tx.objectStore('store').getAllKeys();
        await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onerror=no;});
        const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([k.result,q.result])));
        return [Array.from(new Uint8Array(bytes)).join('.'),JSON.stringify(Object.entries(localStorage).sort())];
    });
}
async function instrument(page) {
    await page.evaluate(()=>{
        window.archiveAudit={writes:[],opens:[],reads:[],web:[]};
        const hook=(proto,name,trace)=>{
            const original=proto[name];if(!original)return;
            proto[name]=function(...args){trace.call(this,...args);return original.apply(this,args);};
        };
        hook(IDBDatabase.prototype,'transaction',function(store,mode){if(mode && mode!=='readonly')archiveAudit.writes.push(this.name+' '+mode);});
        for(const name of ['open','deleteDatabase'])hook(IDBFactory.prototype,name,function(db){archiveAudit.opens.push(name+' '+db);});
        for(const name of ['setItem','removeItem','clear'])hook(Storage.prototype,name,function(key){archiveAudit.writes.push(name+' '+key);});
        hook(IDBObjectStore.prototype,'get',function(key){archiveAudit.reads.push(String(key));});
        hook(window,'fetch',url=>archiveAudit.web.push('fetch '+String(url)));
        hook(XMLHttpRequest.prototype,'open',(_,url)=>archiveAudit.web.push('xhr '+url));
        hook(Navigator.prototype,'sendBeacon',url=>archiveAudit.web.push('beacon '+url));
    });
}
async function verify() {
    await fs.mkdir(output,{recursive:true});
    const {browser,page,errors,warnings}=await launch({fixture:fixture()});
    const screen=async name=>page.screenshot({path:path.join(output,name+'.png')});
    const getState=()=>appEval(page,a=>[a.activeStoryBranchId,a.userInput]);
    const back=()=>page.getByRole('button',{name:'返回上一页',exact:true}).filter({visible:true}).click();
    const input=page.getByRole('searchbox',{name:'搜索原文'});
    const choose=async (query,scope,expected)=>{
        await page.locator('#cabinet-scope').selectOption(scope);await input.fill(query);
        await page.waitForFunction(([query,scope,count])=>{
            const q=document.querySelector('.archive-search input'),f=document.querySelector('#cabinet-scope');
            return q?.value===query && f?.value===scope && !document.querySelector('.archive-status')?.textContent.includes('正在')
                && document.querySelectorAll('.archive-card').length===count;
        },[query,scope,expected]);
    };
    try {
        await page.locator('.island-input').fill('合成草稿，留在原支线。');await page.locator('.island-input').blur();
        const scroller=page.locator('.cottage-message-scroll');
        await scroller.evaluate(e=>e.scrollTop=e.scrollHeight-e.clientHeight-870);
        const y=await scroller.evaluate(e=>e.scrollTop);assert(y>0);
        await page.getByRole('button',{name:'打开导航',exact:true}).click();
        await page.getByRole('button',{name:/^书房 /}).click();
        assert.equal(await page.locator('.planned-item .unavailable').count(),3);
        await screen('01-study');
        // Allow the original app to finish its startup saves before taking the comparison.
        await page.waitForTimeout(1800);
        const before=await snapshot(page), state=await getState();
        await instrument(page);
        const requests=[];page.on('request',r=>requests.push(r.url()));
        await page.getByRole('button',{name:'档案柜',exact:true}).click();
        await input.waitFor();
        assert.equal(await page.locator('#cabinet-scope').inputValue(),'main');
        await page.waitForFunction(()=>document.querySelectorAll('#cabinet-scope option').length===6);
        await choose('速写簿','main',6);passed('活动长支线进入书房，默认主线匹配六条');
        for(const width of [320,390,430]){
            await page.setViewportSize({width,height:width===320?693:width===430?932:844});
            assert(await page.evaluate(()=>document.querySelector('.archive-list').scrollWidth<=document.querySelector('.archive-list').clientWidth+1));
            await screen('02-results-'+width);
        }
        await page.setViewportSize({width:390,height:844});
        passed('320、390、430px 横向边界与真实界面截图');
        await page.locator('.archive-card').nth(1).click();
        await visible(page,'.archive-document[data-target]').waitFor();
        assert.equal(await page.locator('[data-target] mark').innerText(),'速写簿');
        assert.match(await page.locator('[data-target] small').innerText(),/11月25日/);
        assert(await page.locator('.archive-document').count()>=3);
        await screen('03-context');
        // Cover the original twenty-second version timer as well as foreground restoration.
        await page.waitForTimeout(20250);
        await page.getByRole('button',{name:'展开更多上下文'}).click();await page.waitForFunction(()=>document.querySelectorAll('.archive-document').length>5);
        await back();await input.waitFor();passed('只读定位、现实时间、相邻消息和展开上下文');
        await input.fill('晚饭');await input.fill('速写');await choose('灯塔','main',2);
        await page.waitForTimeout(220);
        assert.equal(await page.locator('.archive-card').count(),2);passed('连续改词后只展示最后一次查询');

        await page.locator('.archive-card').filter({hasText:'藏在页尾的灯塔'}).click();
        assert.equal(await visible(page,'[data-target] mark').innerText(),'灯塔');
        assert((await page.locator('[data-target] p').innerText()).length>8000);
        const savedTop=await page.locator('.archive-source').evaluate(e=>{e.scrollTop=560;return e.scrollTop;});
        assert(savedTop>0);
        await page.evaluate(()=>{
            Object.defineProperty(document,'hidden',{configurable:true,value:true});
            document.dispatchEvent(new Event('visibilitychange'));
            delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));
        });
        await page.waitForTimeout(120);
        assert.equal(await page.locator('.archive-source').evaluate(e=>e.scrollTop),savedTop);
        passed('模拟后台恢复后长原文阅读位置保留');
        await back();await input.waitFor();
        for(const word of ['合成推理密词','M314','archiveForbidden','机密隐藏字样'])await choose(word,'main',0);
        await choose('abc','main',1);assert.equal(await page.locator('.archive-card mark').innerText(),'ＡＢＣ');
        await choose('é','main',1);assert.equal(await page.locator('.archive-card mark').innerText(),'e\u0301');
        await choose('🐚','main',1);
        await choose('海玻璃','main',1);await page.locator('.archive-card').click();
        const target=await visible(page,'[data-target] p').innerText();
        assert(target.includes('海玻璃') && !target.includes('archiveForbidden'));
        assert.equal(await page.evaluate(()=>window.archiveForbidden),undefined);
        await back();await input.waitFor();passed('超长正文尾部、HTML 卡片、技术标记过滤、组合字符和全半角高亮');
        await choose('速写簿','worlds',2);
        assert(!(await page.locator('.archive-origin').allInnerTexts()).includes('主线'));
        await screen('04-worlds');
        await choose('速写簿','branch/side',1);await page.locator('.archive-card').click();
        assert.match(await visible(page,'[data-target] p').innerText(),/月光紫/);
        assert.deepEqual(await getState(),state);
        await back();await input.waitFor();await choose('速写簿','branch/long-side',1);
        await page.locator('.archive-card').click();assert.match(await visible(page,'[data-target] p').innerText(),/另一片海岸/);
        await back();await input.waitFor();passed('全部及指定支线准确分流、同 ID 跨线、缺 ID 原文定位');
        await choose('画室','character',1);assert.match(await page.locator('.archive-card').innerText(),/已停用/);
        await choose('速写簿','global',1);await page.locator('.archive-card').click();await visible(page,'[data-target]').waitFor();
        assert.match(await page.locator('[data-target]').innerText(),/潮汐手札/);await screen('05-worldbook');
        await back();await input.waitFor();passed('角色及全局世界书的标题、关键词、正文及停用状态');
        await choose('晚饭','main',24);await page.getByRole('button',{name:'下一页'}).click();
        await page.waitForFunction(()=>document.querySelector('.archive-status')?.textContent.startsWith('第 2 页'));
        const cards=page.locator('.archive-card');await cards.nth(9).scrollIntoViewIfNeeded();
        const list=page.locator('.archive-list'), top=await list.evaluate(e=>e.scrollTop), names=await cards.allTextContents();
        assert(top>0);await cards.nth(9).click();await visible(page,'[data-target]').waitFor();
        await back();await input.waitFor();await page.waitForTimeout(150);
        assert.equal(await input.inputValue(),'晚饭');assert.equal(await page.locator('#cabinet-scope').inputValue(),'main');
        assert.deepEqual(await cards.allTextContents(),names);assert(Math.abs((await list.evaluate(e=>e.scrollTop))-top)<3);
        await back();await page.getByRole('button',{name:'档案柜',exact:true}).waitFor();
        await back();await scroller.waitFor({state:'visible'});await page.waitForTimeout(150);
        assert.deepEqual(await getState(),state);assert(Math.abs(await scroller.evaluate(e=>e.scrollTop)-y)<3);
        passed('返回保留查询、范围、第二页结果及非零位置，再返回原支线草稿和阅读位置');
        const after=await snapshot(page);assert.deepEqual(after,before);
        const audit=await page.evaluate(()=>window.archiveAudit);
        assert.deepEqual(audit.writes,[]);assert.deepEqual(audit.opens,[]);assert.deepEqual(audit.web,[]);
        const resources=requests.filter(u=>u.startsWith(origin+'/assets/js/archive-'));
        assert.deepEqual(requests.filter(u=>!resources.includes(u)),[]);
        assert(!audit.reads.some(k=>k==='rp_hub_settings'||k.includes('classic_memories')||k.includes('mailbox')));
        passed('业务库与本地设置摘要一致，零写事务、零开库、零外发；仅首次载入本站模块');
        await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
        assert(await page.evaluate(()=>archiveAudit.web.some(x=>x.startsWith('fetch ')&&x.includes('/v1/version?'))));
        passed('回到聊天后原版本检查按原触发条件恢复');
        // Deliberate preference change after the zero-write observation has ended.
        await page.evaluate(()=>RPHubTheme.set('dark'));
        await page.getByRole('button',{name:'打开导航',exact:true}).click();
        await page.getByRole('button',{name:/^书房 /}).click();
        await page.getByRole('button',{name:'档案柜',exact:true}).click();
        await choose('速写簿','main',6);
        assert.equal(await page.locator('.archive-card').first().evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(41, 58, 71)');
        await screen('06-dark');passed('原应用深色主题下的书房结果与高亮');
        assert.deepEqual(errors,[]);assert.deepEqual(warnings,[]);
        await fs.writeFile(path.join(output,'ui-'+engine+'.json'),JSON.stringify({engine,cases,statePreserved:true,
            baseline:'b4d1215',staticResources:resources.map(u=>new URL(u).pathname),writes:audit.writes,
            opens:audit.opens,outbound:audit.web,readKeys:[...new Set(audit.reads)],errors,warnings},null,2));
    } finally {await browser.close();}
}
verify().catch(e=>{console.error(e);process.exitCode=1;});
