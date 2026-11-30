// Isolated storage and performance tests. Only the fixture helpers can mutate either test DB.
const {launch,origin}=require('./residence-harness.cjs');
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs/promises');
const out=process.env.CABINET_OUTPUT || require('node:os').tmpdir();
async function run(){
    const {browser,context,page}=await launch();
    try{
        // A fresh document runs the real storage libraries without the application's startup saves.
        await page.goto(origin+'/seed');
        await page.addScriptTag({url:'/assets/js/built-in-content.js'});
        await page.addScriptTag({url:'/assets/js/core-utils.js'});
        await page.addScriptTag({url:'/assets/js/data-services.js'});
        await page.addScriptTag({url:'/assets/js/real-time.js'});
        await page.addScriptTag({url:'https://cdn.jsdelivr.net/npm/marked/marked.min.js'});
        await page.evaluate(async()=>{
            const open=indexedDB.open('SillyTavernDB',1);
            await new Promise((ok,no)=>{open.onupgradeneeded=()=>open.result.createObjectStore('store');open.onsuccess=ok;open.onerror=no;});
            open.result.close();
            await RPHubStorage.initDB();
            const main=RPHubStorage.getMainDb(),old=RPHubStorage.getLegacyDb();
            if (!old) throw Error('Missing synthetic legacy database');
            window.putFixture=(key,value,legacy=false)=>new Promise((ok,no)=>{
                const db=legacy?old:main,prefix=legacy?'silly_tavern_':'rp_hub_';
                window.preparingFixture=true;
                const tx=db.transaction('store','readwrite');window.preparingFixture=false;
                const store=tx.objectStore('store');
                if(value===undefined)store.delete(prefix+key);else store.put(value,prefix+key);
                tx.oncomplete=ok;tx.onerror=tx.onabort=no;
            });
            window.archiveApi=await import('/assets/js/archive-search.js');
            window.audit={writes:0,opened:0,reads:new Set()};
            const tx=IDBDatabase.prototype.transaction,openDB=IDBFactory.prototype.open,get=IDBObjectStore.prototype.get;
            IDBDatabase.prototype.transaction=function(stores,mode){if(mode && mode!=='readonly' && !window.preparingFixture)audit.writes++;return tx.apply(this,arguments);};
            IDBObjectStore.prototype.get=function(key){audit.reads.add(key);return get.apply(this,arguments);};
            IDBFactory.prototype.open=function(){audit.opened++;return openDB.apply(this,arguments);};
        });
        const web=[];page.on('request',r=>web.push(r.url()));
        const cases=await page.evaluate(async()=>{
            const checks=[];
            function verify(name,ok){if(!ok)throw Error(name);checks.push(name);}
            const msg=(content,id)=>({role:'user',content,id});
            const owner='fixture-owner', key='chat_'+owner,oldBranch=key+'__branch__s';
            const ask=(scope,query,extra={})=>archiveApi.search({owner,scope,query,...extra});
            const failed=async(fn,pattern)=>{try{await fn();return false;}catch(e){return pattern.test(e.message);}};
            const emptyFork=(owner,world)=>({version:1,owner,world,from:'main',method:'fork',offset:0,anchor:null});
            const branchInfo=name=>({branches:[{id:'main'},{id:'s',name,storyBoundary:emptyFork(owner,'s')}]});
            await putFixture('characters',[{uuid:owner,worldInfo:[{comment:'同名条目',content:'角色独有',keys:['星图']}]},{uuid:'probe-empty'}]);
            await putFixture('branches_'+owner,branchInfo('合成支线'));
            await putFixture(key,[msg('古旧对话')],true);await putFixture(key,[]);
            verify('新空数组优先于旧库数据',(await ask('main','古旧')).results.length===0);
            await putFixture(key,undefined);
            verify('旧库只读主线回退',(await ask('main','古旧')).results.length===1);
            await putFixture(oldBranch,[msg('古旧支线','same')],true);
            verify('已登记支线可只读回退',(await ask('worlds','古旧')).results[0].source.branch==='s');
            const hidden=msg('无主条目');
            await putFixture('chat_0',[hidden]);await putFixture('chat_missing',[hidden]);await putFixture(key+'__branch__missing',[hidden]);
            verify('拒绝未登记角色和支线',await failed(()=>ask('main','无主',{owner:'missing'}),/来源/) && await failed(()=>ask('branch/missing','无主'),/来源/));
            verify('未选角色及陌生范围安全退出',await failed(()=>ask('main','任意',{owner:undefined}),/角色/) && await failed(()=>ask('other!!s','任意'),/来源/));
            verify('无目录只读主线和空支线列表',(await archiveApi.catalogue('probe-empty')).map(x=>x.id).join()==='main' && !(await ask('worlds','任意',{owner:'probe-empty'})).results.length);
            await putFixture(key,{invalid:true});
            verify('损坏数据明确提示',await failed(()=>ask('main','古旧'),/不可读取/));
            await putFixture(key,[msg('前一条'),msg('锚定正文'),msg('后一条')]);
            const [hit]=(await ask('main','锚定')).results;
            await putFixture(key,[msg('新插入'),msg('前一条'),msg('锚定正文'),msg('后一条')]);
            verify('缺 ID 的原文移动后由相邻来源定位',(await archiveApi.locate(hit,'锚定')).lines.find(x=>x.focus).index===2);
            await putFixture(key,[msg('新插入'),msg('锚定正文已编辑'),msg('后一条')]);
            verify('编辑或覆盖后拒绝旧锚点',await failed(()=>archiveApi.locate(hit,'锚定'),/来源/));
            await putFixture(key,[]);verify('撤回后拒绝旧锚点',await failed(()=>archiveApi.locate(hit,'锚定'),/来源/));
            await putFixture(key,[msg('第一段。\r\n\n第二段。第一段。\n\n第二段。')]);
            const repeated=(await ask('main','第一段。 第二段。')).results[0];
            const repeatedParts=(await archiveApi.locate(repeated,'第一段。 第二段。')).lines[0].parts;
            verify('跨换行匹配和重复关键词原文高亮',repeatedParts.hit.includes('\n') && repeatedParts.tail.filter(p=>p.hit).length===1);
            const triplet=[msg('相邻左'),msg('歧义样本','dup'),msg('相邻右')];await putFixture(key,[...triplet,...triplet]);
            const [duplicate]=(await ask('main','歧义')).results;
            verify('相同 ID、正文与邻居存在歧义时拒绝定位',await failed(()=>archiveApi.locate(duplicate,'歧义'),/来源/));
            const [side]=(await ask('branch/s','古旧')).results;
            await putFixture('branches_'+owner,branchInfo('新支线名'));
            verify('支线重命名后以当前名称显示',(await archiveApi.locate(side,'古旧')).label==='新支线名');
            await putFixture('branches_'+owner,{branches:[]});
            verify('支线移除后拒绝过期来源',await failed(()=>archiveApi.locate(side,'古旧'),/来源/));
            await putFixture('global_worldinfo',undefined);
            await putFixture('worldinfo',[{comment:'同名条目',content:'全局独有',scope:'global'},{comment:'归属不明',content:'不应混入'}]);
            const [g]=(await ask('global','同名')).results,[c]=(await ask('character','同名')).results;
            verify('同名世界书按来源区分，混合表归属不明条目不混入',(await archiveApi.locate(g,'同名')).lines[0].parts.after.includes('全局独有') && (await archiveApi.locate(c,'同名')).lines[0].parts.after.includes('角色独有') && !(await ask('global','不应混入')).results.length);
            await putFixture('global_worldinfo',[]);
            verify('空全局书不复活旧条目，已移除条目拒绝定位',!(await ask('global','同名')).results.length && await failed(()=>archiveApi.locate(g,'同名'),/来源/));
            await putFixture(key,Array.from({length:27},(_,i)=>msg('分页测试'+i,i)));
            const page1=await ask('main','分页');await putFixture(key,[msg('新首页'),...Array.from({length:27},(_,i)=>msg('分页测试'+i,i))]);
            verify('快照变化时拒绝沿用过期分页位置',await failed(()=>ask('main','分页',{cursor:page1.next}),/来源/));
            localStorage.setItem('rp_hub_full_backup_pending_v1','synthetic');
            verify('恢复门禁拦截检索及定位',await failed(()=>ask('main','分页'),/不可读取/) && await failed(()=>archiveApi.locate(g,'同名'),/不可读取/));
            localStorage.removeItem('rp_hub_full_backup_pending_v1');
            verify('查询未曾读取孤立或数字聊天键',!['rp_hub_chat_0','rp_hub_chat_missing','rp_hub_chat_fixture-owner__branch__missing'].some(k=>audit.reads.has(k)));
            return checks;
        });
        const fixture=await page.evaluate(async()=>{
            const para='清晨，海边的小路还没有行人。我们把昨天的计划分成几行记在纸上，从车站走到画室，再去取那束约好的花。';
            const owner='perf', totals=[];
            await putFixture('characters',[{uuid:owner}]);
            await putFixture('branches_perf',{branches:[{id:'main'},...['a','b'].map(id=>({id,name:id,
                storyBoundary:{version:1,owner,world:id,from:'main',method:'fork',offset:0,anchor:null}}))]});
            for(const [key,n] of [['chat_perf',10000],['chat_perf__branch__a',4000],['chat_perf__branch__b',6000]]){
                const rows=Array.from({length:n},(_,i)=>{
                    const raw=para.repeat(25)+(i%100===0?'共同标记':'')+i;
                    const content=(i%50===0?'**'+raw+'**':i%79===0?'<section><p>'+raw+'</p></section>':raw)+(i===n-1?'最末唯一词':'');
                    const row={id:key+i,role:i%2?'assistant':'user',content};
                    if(!i)row.images=['data:image/png;base64,'+'A'.repeat(512*1024)];
                    return row;
                });
                totals.push({messages:n,characters:rows.reduce((sum,r)=>sum+r.content.length,0),attachmentChars:rows[0].images[0].length});
                await putFixture(key,rows);
            }
            return totals;
        });
        let cdp,peak=0,before=0,samples=0,last=0,pending;
        if((process.env.QA_ENGINE||'chromium')==='chromium'){
            cdp=await context.newCDPSession(page);
            before=(await cdp.send('Runtime.getHeapUsage')).usedSize;
        }
        const tick=()=>{if(!cdp||pending)return;pending=cdp.send('Runtime.getHeapUsage').then(x=>{last=x.usedSize;peak=Math.max(peak,last);samples++;}).finally(()=>pending=null);};
        const sampler=setInterval(tick,30);
        let measured;
        try{measured=await page.evaluate(async()=>{
            const owner='perf',action=(scope,query,extra={})=>archiveApi.search({owner,scope,query,...extra});
            const durations={firstPage:[],lastMatch:[],allWorlds:[],locate:[]};
            let last=performance.now(),gap=0;
            const heartbeat=setInterval(()=>{const t=performance.now();gap=Math.max(gap,t-last);last=t;},12);
            async function timed(key,fn){const start=performance.now(),value=await fn();durations[key].push(Math.round(performance.now()-start));return value;}
            try{
                for(let round=0;round<3;round++){
                    const first=await timed('firstPage',()=>action('main','共同标记'));
                    if(first.results.length!==24||!first.next)throw Error('分页错误');
                    const tail=await timed('lastMatch',()=>action('main','最末唯一词'));
                    if(tail.results.length!==1||tail.results[0].anchor.index!==9999)throw Error('末尾错误');
                    const all=await timed('allWorlds',()=>action('worlds','最末唯一词'));
                    if(all.results.map(x=>x.source.branch).join()!=='a,b')throw Error('支线错误');
                    const context=await timed('locate',()=>archiveApi.locate(tail.results[0],'最末唯一词'));
                    if(context.lines.length!==3||!context.lines[2].focus)throw Error('上下文错误');
                }
                const controller=new AbortController(),start=performance.now();let issued,handled;
                setTimeout(()=>{issued=performance.now();controller.abort();},12);
                try{await action('main','无匹配完整扫描',{signal:controller.signal});}catch(e){if(e.name!=='AbortError')throw e;handled=performance.now();}
                if(!handled)throw Error('取消未生效');
                const next=await action('main','最末唯一词');if(next.results.length!==1)throw Error('新查询错误');
                return {durations,heartbeatMaxGapMs:Math.round(gap),cancelIssuedMs:Math.round(issued-start),cancelSettledAfterIssueMs:Math.round(handled-issued)};
            }finally{clearInterval(heartbeat);}
        });}finally{clearInterval(sampler);if(pending)await pending;}
        const counters=await page.evaluate(()=>({writeTransactions:audit.writes,opens:audit.opened}));
        assert.deepEqual(counters,{writeTransactions:0,opens:0});assert.deepEqual(web,[]);
        const result={engine:browser.browserType().name(),version:browser.version(),cases,fixture,measured,
            jsHeapSampleBytes:cdp?{before,peak,last,samples}:null,counters,networkRequests:web};
        await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'data-'+result.engine+'.json'),JSON.stringify(result,null,2));
        console.log(JSON.stringify({checks:cases.length,...measured,counters,heap:result.jsHeapSampleBytes}));
    }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
