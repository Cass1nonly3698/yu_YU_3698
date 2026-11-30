// Real application entries, disposable browser, synthetic worlds and offline vendor resources.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs/promises');
const {launch,appEval}=require('./residence-harness.cjs');
const fixture=require('./fixtures/archive-cabinet.cjs')();
const record=key=>fixture.records.find(r=>r.key===key).value;
const directory=record('rp_hub_branches_char-a');
directory.activeBranchId='side';
const side=directory.branches.find(b=>b.id==='side'); delete side.storyBoundary;
const msg=(role,content,id)=>({role,content,id,isSelf:role==='user'});
const rows=[msg('system','系统','sys'),msg('user','共同一','1'),msg('assistant','共同一回复','2'),
    msg('user','共同二','3'),msg('user','共同二补充','4'),msg('assistant','共同二回复','5'),
    msg('user','共同三','6'),msg('assistant','共同三回复','7'),msg('assistant','共同三续写','8'),
    msg('user','本世界首条指令','start'),msg('assistant','本世界新剧情','end')];
fixture.records.find(r=>r.key==='rp_hub_chat_char-a__branch__side').value=rows;
const output=process.env.CABINET_OUTPUT || require('node:os').tmpdir();
async function run(){
    const {page,browser,errors,warnings}=await launch({fixture});
    const pass=label=>console.log('PASS',label);
    const shot=label=>page.screenshot({path:path.join(output,label+'.png')});
    const markButton=i=>page.locator('[data-chat-index="'+i+'"]').getByRole('button',{name:'设为本世界剧情起点'});
    const state=fn=>appEval(page,fn);
    const back=()=>page.getByRole('button',{name:'返回上一页',exact:true}).filter({visible:true}).click();
    const db=()=>page.evaluate(async()=>{
        const store=RPHubStorage.getMainDb().transaction('store').objectStore('store');
        const keys=store.getAllKeys(),vals=store.getAll();
        await new Promise((ok,no)=>{store.transaction.oncomplete=ok;store.transaction.onerror=no;});
        return Object.fromEntries(keys.result.map((k,i)=>[k,vals.result[i]]));
    });
    const cabinet=async()=>{
        await state(a=>a.openResidenceEntry('study'));await page.getByRole('button',{name:'档案柜',exact:true}).click();
        await page.locator('#cabinet-scope').selectOption('branch/side');
    };
    const query=async(text,expected)=>{
        await page.getByRole('searchbox',{name:'搜索原文'}).fill(text);
        await page.waitForFunction(n=>document.querySelector('.archive-status') && !document.querySelector('.archive-status').textContent.includes('正在查找') && document.querySelectorAll('.archive-card').length===n,expected);
    };
    try{
        await fs.mkdir(output,{recursive:true});
        await page.waitForTimeout(1700);
        await cabinet();await query('共同',0);
        assert.match(await page.locator('.archive-list').innerText(),/起点待确认/);
        await page.locator('#cabinet-region').selectOption('all');await query('共同',8);
        await page.getByRole('button',{name:'查看全部历史原文'}).click();
        await page.locator('.archive-document').first().waitFor();assert.equal(await page.locator('.archive-document').count(),10);
        await back();await back();await back();
        pass('旧线无标记时独有范围不猜测，仍可直接浏览及搜索完整历史');
        for (const width of [320,390,430]) {
            await page.setViewportSize({width,height:844});
            for (const i of [9,10]) {
                const button=markButton(i);
                await button.scrollIntoViewIfNeeded();
                const box=await button.boundingBox();
                assert(box && box.x>=0 && box.x+box.width<=width,'起点操作需在屏幕内');
            }
        }
        await page.setViewportSize({width:390,height:844});
        const baseline=await db();
        await markButton(9).click();await page.getByRole('button',{name:'取消',exact:true}).filter({visible:true}).click();
        assert.deepEqual(await db(),baseline);
        await markButton(9).click();await shot('07-confirm-start');
        await page.getByRole('button',{name:'确认',exact:true}).filter({visible:true}).click();
        const waitMark=async index=>page.waitForFunction(i=>document.querySelector('#app').__vue_app__._container._vnode.component.proxy.currentStoryBranch.storyBoundary?.offset===i,index);
        await waitMark(9);
        const after=await db(),dirKey='rp_hub_branches_char-a';
        const saved=after[dirKey].branches.find(b=>b.id==='side');
        assert.equal(saved.storyBoundary.anchor.id,'start');
        delete saved.storyBoundary;assert.deepEqual(after,baseline);
        pass('实际用户消息操作：取消零写，确认后数据库仅增加选定分支的边界字段');
        await cabinet();await page.locator('#cabinet-region').selectOption('unique');await query('本世界',2);
        await page.getByText('已设置本世界剧情起点',{exact:true}).waitFor({state:'hidden'});await shot('08-unique-search');
        await page.locator('.archive-card').first().click();
        await page.getByRole('button',{name:'向前展开两轮共同历史'}).click();
        await page.waitForFunction(()=>document.querySelectorAll('.archive-document').length===8);
        const texts=await page.locator('.archive-document p').allInnerTexts();
        assert.deepEqual(texts,rows.slice(3).map(r=>r.content));await shot('09-shared-turns');
        await back();await page.locator('#cabinet-region').selectOption('inherited');await query('共同',8);
        await page.getByRole('button',{name:'查看完整继承历史'}).click();
        await page.locator('.archive-document').first().waitFor();assert.equal(await page.locator('.archive-document').count(),8);
        await back();await back();await back();
        pass('默认仅独有；两轮含连续角色发言六条原文；完整继承历史单独浏览、单独搜索');
        await page.evaluate(async()=>{
            const api=await import('/assets/js/archive-search.js');
            window.originalStoryHit=(await api.search({owner:'char-a',scope:'branch/side',query:'本世界首条'})).results[0];
        });
        await markButton(10).click();await page.getByRole('button',{name:'确认',exact:true}).filter({visible:true}).click();await waitMark(10);
        const safe=await page.evaluate(async()=>{
            let stale=false,conflict=false,blocked=false;
            const api=await import('/assets/js/archive-search.js'),previous=window.originalStoryHit.source.boundary;
            try{await api.locate(window.originalStoryHit,'本世界首条');}catch(e){stale=e.message.includes('来源');}
            try{await RPHubStorage.saveStoryBoundary(previous,previous);}catch(e){conflict=e.message.includes('变动');}
            RPHubStorage.setWritesPaused(true);
            try{await RPHubStorage.saveStoryBoundary(previous,previous);}catch(e){blocked=e.message.includes('不可写');}
            finally{RPHubStorage.setWritesPaused(false);}
            return {stale,conflict,blocked};
        });
        assert.deepEqual(safe,{stale:true,conflict:true,blocked:true});
        pass('重设后拒绝过期结果，冲突确认与恢复期间的写入均被阻止');
        // A regular save from a stale window must not restore the preceding marker.
        await page.evaluate(async()=>{
            const dir=await RPHubStorage.getScopedStoredValue('branches','char-a');
            dir.branches.find(b=>b.id==='side').storyBoundary=window.originalStoryHit.source.boundary;
            await RPHubStorage.saveBranchDirectory('char-a',dir);
        });
        await page.reload();await page.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?._container?._vnode?.component?.proxy?.startupChatReady);
        assert.equal(await state(a=>a.currentStoryBranch.storyBoundary.anchor.id),'end');
        pass('角色消息也能重设，重新打开后保留');
        await state(a=>a.createStoryBranch(8));const child=await state(a=>a.currentStoryBranch.id);
        assert.notEqual(child,'side');assert.deepEqual(await state(a=>[a.currentStoryBranch.storyBoundary.from,a.currentStoryBranch.storyBoundary.offset,a.chatHistory.length]),['side',9,9]);
        const probe=(world,query='共同',selection='unique')=>page.evaluate(async({world,query,selection})=>{
            const api=await import('/assets/js/archive-search.js'),result=await api.search({owner:'char-a',scope:'branch/'+world,query,selection});
            return result.results.map(r=>[r.anchor.index,r.region]);
        },{world,query,selection});
        assert.deepEqual(await probe(child),[]);
        await state(a=>{a.chatHistory.push({id:'first-input',role:'user',isSelf:true,content:'子线新篇首条指令'});});
        await state(a=>a.switchStoryBranch('main'));assert.equal(await markButton(0).count(),0);
        assert.deepEqual(await probe(child,'新篇'),[[9,'unique']]);
        assert.equal((await probe(child,'共同','inherited')).length,8);
        await state(a=>{a.selectedStoryBranchId='main';return a.createStoryBranch();});
        const auto=await state(a=>a.currentStoryBranch.storyBoundary);
        assert.equal(auto.from,'main'); assert.equal(auto.method,'fork');assert.equal(auto.offset,await state(a=>a.chatHistory.length));
        pass('任意角色回复分叉、嵌套父线、主线末尾完整创建立即记界；首次独有输入独立可查；主线无设起点入口');
        const details=await page.evaluate(async()=>{
            const owner='o',world='w',{makeStoryBoundary:make,resolveStoryBoundary:resolve}=RPHubStoryBranches;
            const row=(id,content,role='user')=>({id,role,content});
            const at=(rows,offset,method='manual')=>make({owner,world,from:'main',method,offset},rows);
            const get=(mark,rows)=>resolve(owner,world,mark,rows);
            const base=[row('a','A'),row('b','B')],manual=await at(base,1);
            const ambiguous=[row(null,'重复'),row(null,'重复')],old=await at(ambiguous,1);
            const uniqueMissing=[row(null,'没有编号')],missing=await at(uniqueMissing,1,'fork');
            const empty=await at([],0,'fork');
            return [await get(manual,[row('n','新增'),...base]),await get(manual,[base[0],row('b','修改')]),
                await get(manual,[base[0]]),await get(manual,[...base,base[1]]),await resolve('other',world,manual,base),
                await get(old,ambiguous),await get(old,[...ambiguous,ambiguous[1]]),await get(missing,[...uniqueMissing,row('n','新增')]),
                await get(missing,[row(null,'已替换')]),await get(empty,[row('n','首条')]),
                await get(missing,[row('later-id','没有编号')]),await get(old,[row('a','重复'),row('b','重复')])];
        });
        assert.deepEqual(details,[2,1,null,null,null,1,null,1,null,0,1,1]);
        pass('原始下标移动、同 ID 正文编辑、锚点删除、错角色、重复/缺 ID、空前缀均按证据解析');
        await state(a=>{
            const first=a.chatHistory.length;
            a.chatHistory.push({id:'duplicate-id',role:'assistant',content:'重复编号的第一条'},
                {id:'duplicate-id',role:'assistant',content:'重复编号的第二条'});
            return a.createStoryBranch(first+1);
        });
        assert.equal(await state(a=>a.chatHistory.at(-1).content),'重复编号的第二条');
        const duplicateFork=await state(a=>a.currentStoryBranch);
        assert.equal(duplicateFork.storyBoundary.anchor.type,'content');
        assert.deepEqual(await probe(duplicateFork.id,'重复编号','inherited'),[
            [duplicateFork.storyBoundary.offset-2,'inherited'],[duplicateFork.storyBoundary.offset-1,'inherited']]);
        pass('同一条父线内重复 ID 仍从实际点选的第二条回复分叉');
        assert.deepEqual(errors,[]);assert.deepEqual(warnings,[]);
    }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
