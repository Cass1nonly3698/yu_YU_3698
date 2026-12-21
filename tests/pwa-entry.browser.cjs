// The HTTP server binds only loopback. OS notification clicks are injected into the real worker;
// no push permission, external subscription, model endpoint or installed PWA profile is used.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const os = require('node:os');
const {execFileSync} = require('node:child_process');
const {chromium} = require('playwright');
const {appEval} = require('./residence-harness.cjs');
const longFixture = require('./residence-long-fixture.cjs');

const root = path.resolve(__dirname, '..');
const prefix = '/yu_YU_3698/';
const output = process.env.AN_ENTRY_QA_OUT || path.join(os.tmpdir(), 'an-entry-qa');
const cases = [];
const baseline = name => execFileSync('git', ['show', 'c169321:'+name], {cwd:root});
const waitForChat = page => page.waitForFunction(() => document.querySelector('#app')?.__vue_app__?._container._vnode.component.proxy.startupChatReady);
const vendors = {
    'unpkg.com':'vue.js', 'marked':'marked.js', 'dompurify':'purify.js', 'sortablejs':'sortable.js'
};
const errors = [];
const observed = [];
let workerGeneration = 'current', pageGeneration = 'current';
let base, browser, temporary, context, seed, worker;
const server = http.createServer(async (req, res) => {
    try {
        const u = new URL(req.url, 'http://localhost');
        if (!u.pathname.startsWith(prefix)) { res.writeHead(404).end(); return; }
        const name = u.pathname.slice(prefix.length);
        if (name === 'seed') { res.setHeader('Content-Type','text/html'); res.end('<!doctype html><title>Isolated fixture</title>'); return; }
        const file = path.resolve(root, name);
        assert(file.startsWith(root + path.sep));
        let content;
        if ((workerGeneration === 'old' && name === 'sw-push-v3.js') ||
            (pageGeneration === 'old' && ['push-test.html','assets/js/push-test.js'].includes(name))) content = baseline(name);
        else content = await fs.readFile(file);
        if (pageGeneration === 'phase1' && name === 'push-test.html') content = content.toString().replace(' data-direct-home','');
        res.writeHead(200, {'Content-Type':({'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'})[path.extname(name)] || 'application/octet-stream', 'Cache-Control':'no-store'});
        res.end(content);
    } catch (_) { res.writeHead(404).end(); }
});

async function newPage(standalone=true) {
    const page = await context.newPage();
    if (standalone) {
        const cdp = await context.newCDPSession(page);
        await cdp.send('Emulation.setEmulatedMedia', {features:[{name:'display-mode',value:'standalone'}]});
        await page.addInitScript(() => Object.defineProperty(navigator,'standalone',{value:true}));
    }
    page.setDefaultTimeout(10000);
    page.setDefaultNavigationTimeout(10000);
    page.on('pageerror', e => errors.push(e.message));
    return page;
}
async function go(page, target) {
    await page.goto(base + target, {waitUntil:'commit'}).catch(e => {
        if (!/ERR_ABORTED/.test(String(e))) throw e;
    });
}
async function openMail(page, suffix='') {
    await go(page, 'push-test.html'+suffix);
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-direct-home') && document.querySelector('nav a'));
    assert.equal(new URL(page.url()).pathname, prefix+'push-test.html');
    assert(await page.locator('nav a').first().isVisible());
}
async function seedData(page) {
    const clip = path.join(temporary, 'test.mp4');
    await page.evaluate(async ({data,media,prefix}) => {
        async function putAll(name, stores, values) {
            const open = indexedDB.open(name,1);
            const db = await new Promise((ok,no)=>{open.onupgradeneeded=()=>stores.forEach(([s,o])=>open.result.createObjectStore(s,o));open.onsuccess=()=>ok(open.result);open.onerror=()=>no(open.error);});
            await new Promise((ok,no)=>{const tx=db.transaction(stores.map(([s])=>s),'readwrite');values.forEach(([s,k,v])=>tx.objectStore(s).put(v,k));tx.oncomplete=ok;tx.onabort=()=>no(tx.error);});
            db.close();
        }
        await putAll('RPHubDB',[['store']],data.records.map(r=>['store',r.key,r.value]));
        data.local.forEach(r=>localStorage.setItem(r.key,r.value));
        await putAll('RPHubLocalOpening',[['media']],[['media',prefix,{version:1,duration:3,blob:new Blob([Uint8Array.from(atob(media), c=>c.charCodeAt(0))],{type:'video/mp4'})}]]);
        await putAll('HaishenPushTestV3',[['kv'],['notices',{keyPath:'id'}]],[['kv','device',{deviceId:'synthetic',token:'offline-fixture',backend:'https://never.invalid'}]]);
    }, {data:longFixture(),media:(await fs.readFile(clip)).toString('base64'),prefix});
}
async function register() {
    await seed.evaluate(async() => {
        await navigator.serviceWorker.register('./sw-push-v3.js',{scope:'./',updateViaCache:'none'});
        await navigator.serviceWorker.ready;
    });
    worker = context.serviceWorkers().at(-1);
}
async function snapshot() {
    return seed.evaluate(async prefix => {
        async function read(name, store, key) {
            const r=indexedDB.open(name);
            const db=await new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
            try{return await new Promise((ok,no)=>{const q=db.transaction(store).objectStore(store).get(key);q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});}
            finally{db.close();}
        }
        const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',value))).join('.');
        const chats=[];
        for (const suffix of ['', '__branch__side','__branch__long-side']) {
            const data=await read('RPHubDB','store','rp_hub_chat_char-a'+suffix);
            chats.push([data.length, await digest(new TextEncoder().encode(JSON.stringify(data.map(x=>[x.id,x.role,x.content]))))]);
        }
        const memories=await read('RPHubDB','store','rp_hub_classic_memories_char-a');
        const media=await read('RPHubLocalOpening','media',prefix);
        return {chats,memories,video:await digest(await media.blob.arrayBuffer()),device:await read('HaishenPushTestV3','kv','device')};
    },prefix);
}
async function fakeClick(data, outcome='null', existing=false, writeFailure=false) {
    return worker.evaluate(async ({data,outcome,existing,writeFailure}) => {
        const calls=[], clients=self.clients;
        const target = href => {calls.push(href);
            if (outcome.startsWith('home')) return {url:new URL('index.html',self.registration.scope).href,id:'opened',frameType:'top-level',navigate:async href=>{calls.push(href);return {url:href}}};
            return outcome==='exact'?{url:href}:outcome==='bare'?{url:new URL('push-test.html',self.registration.scope).href,navigate:async retry=>{calls.push(retry);return null;}}:null;};
        const mock={url:new URL('push-test.html?entry=maintenance',self.registration.scope).href, navigate:async href=>target(href),focus:async()=>{calls.push('focus');}};
        Object.defineProperties(clients,{
            matchAll:{configurable:true,value:async()=>existing?[mock]:outcome==="home-running"?[{url:new URL("index.html",self.registration.scope).href,id:"opened"}]:[]},
            openWindow:{configurable:true,value:async href=>target(href)}
        });
        const originalPut=IDBObjectStore.prototype.put;
        if(writeFailure) IDBObjectStore.prototype.put=function(...args){
            if(this.name==='pending')throw Error('Synthetic receipt-write failure');
            return originalPut.apply(this,args);
        };
        try {
            let completion;const event=new Event('notificationclick');
            Object.defineProperties(event,{notification:{value:{data,close(){}}},waitUntil:{value:p=>{completion=p;}}});
            self.dispatchEvent(event);await completion;return calls;
        } finally {IDBObjectStore.prototype.put=originalPut;delete clients.matchAll;delete clients.openWindow;}
    },{data,outcome,existing,writeFailure});
}
async function stopWorker(page) {
    const cdp=await context.newCDPSession(page);
    const versions=new Map();
    cdp.on('ServiceWorker.workerVersionUpdated',e=>e.versions.forEach(v=>versions.set(v.versionId,v)));
    await cdp.send('ServiceWorker.enable');
    await expectEventually(()=>[...versions.values()].some(v=>v.runningStatus==='running'&&v.status==='activated'));
    const active=[...versions.values()].find(v=>v.runningStatus==='running'&&v.status==='activated');
    await cdp.send('ServiceWorker.stopWorker',{versionId:active.versionId});
    await expectEventually(()=>versions.get(active.versionId)?.runningStatus==='stopped');
    await cdp.detach();
}
async function expectEventually(predicate) {
    for(let i=0;i<100;i++){if(await predicate())return;await new Promise(ok=>setTimeout(ok,30));}
    throw Error('Condition did not settle: '+predicate);
}
async function inContext(fn) {
    browser=await chromium.launch({executablePath:process.env.RP_HUB_CHROMIUM,args:['--single-process','--no-zygote','--disable-background-networking']});
    try {
        context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
        await context.route('**/*',async route=>{
            const u=new URL(route.request().url());
            if(u.origin===new URL(base).origin)return route.continue();
            if(u.hostname==='cdn.tailwindcss.com')return route.fulfill({path:process.env.RP_HUB_TAILWIND,contentType:'text/javascript'});
            const key=Object.keys(vendors).find(key=>u.hostname==='unpkg.com'?key==='unpkg.com':u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes(key));
            if(key)return route.fulfill({path:path.join(process.env.RP_HUB_VENDOR_DIR,vendors[key]),contentType:'text/javascript'});
            return route.fulfill({status:204});
        });
        await context.exposeBinding('observeEntry',(_,event)=>observed.push(event));
        await context.addInitScript(()=>{
            const open=IDBFactory.prototype.open;
            IDBFactory.prototype.open=function(name,...rest){window.observeEntry({page:location.pathname,op:'db',name});return open.call(this,name,...rest);};
            if(window.PushManager)for(const op of ['subscribe'])PushManager.prototype[op]=function(){window.observeEntry({op});throw Error('unexpected '+op);};
            if(window.PushSubscription)PushSubscription.prototype.unsubscribe=function(){window.observeEntry({op:'unsubscribe'});throw Error('unexpected unsubscribe');};
        });
        seed=await newPage(false);await go(seed,'seed');await fn();
    } catch(error) {
        for (const p of context.pages()) {
            console.error('Page',p.url(),await p.evaluate(async()=>({
                h:history.length,ref:document.referrer,vis:document.visibilityState,nav:performance.getEntriesByType('navigation')[0]?.type,
                controller:navigator.serviceWorker?.controller?.scriptURL, scope:(await navigator.serviceWorker?.getRegistration())?.scope,
                route:!!window.anHomeEntry, standalone:navigator.standalone,
                scroll:document.querySelector('.cottage-message-scroll')?.scrollTop,diagnosis:window.RPHubLocalOpening?.diagnostics().split('\n').slice(0,4)
            })).catch(()=>null));
        }
        throw error;
    } finally {await browser.close();}
}
async function passed(label, fn) {await fn();cases.push(label);console.log('PASS',label);}

// Use real WindowClients and navigation. Stub OS open/focus because injected
// events cannot grant activation. Only the last control varies client order.
async function clickWithMaintenance(options) {
    return worker.evaluate(async ({failWrite = false, landing = 'exact', nestedFirst = false}) => {
        const calls = [];
        const describe = c => [c.frameType, new URL(c.url).pathname.split('/').pop(), new URL(c.url).searchParams.get('entry')];
        const seen = [];
        const proto = WindowClient.prototype;
        const {navigate,focus} = proto;
        const put = IDBObjectStore.prototype.put;
        let refused = false;
        try {
            const list = clients.matchAll.bind(clients);
            clients.matchAll = async query => {
                const all = await list(query);
                if (nestedFirst) all.sort((a,b)=>Number(b.frameType==='nested')-Number(a.frameType==='nested'));
                seen.push(...all.map(describe));
                return all;
            };
            proto.navigate = function(href) {
                calls.push(['navigate', ...describe(this)]);
                return navigate.call(this,href);
            };
            proto.focus = async function() {
                calls.push(['focus', ...describe(this)]);
                return this;
            };
            clients.openWindow = async href => {
                const u = new URL(href);
                calls.push(['open', u.pathname.split('/').pop(), u.searchParams.get('entry'), u.searchParams.get('notice')]);
                if (landing === 'null') return null;
                if (landing === 'nested') return {
                    url: new URL('push-test.html', self.registration.scope).href, frameType: 'nested',
                    navigate: async () => { calls.push(['navigate','nested']); return null; }
                };
                return {url:href,frameType:'top-level'};
            };
            if (failWrite) IDBObjectStore.prototype.put = function(...args) {
                if (this.name === 'pending') { refused=true; throw Error('synthetic unavailable receipt'); }
                return put.apply(this,args);
            };
            const event = new Event('notificationclick');
            let completion;
            Object.defineProperties(event, {
                notification: {value:{data:{id:'01234567-89ab-4cde-abcd-0123456789ab'},close(){}}},
                waitUntil: {value:promise=>{completion=promise;}}
            });
            self.dispatchEvent(event);
            await completion;
            return {seen, calls, refused};
        } finally {
            proto.navigate=navigate; proto.focus=focus;
            delete clients.matchAll; delete clients.openWindow; IDBObjectStore.prototype.put=put;
        }
    }, options);
}

async function checkEmbeddedMaintenance() {
    await seedData(seed);
    await register();
    const before = await snapshot();
    const home = await newPage();
    await go(home,'index.html');
    await waitForChat(home);
    await home.waitForFunction(()=>document.querySelector('#local-opening').hidden);
    const original = await home.evaluate(()=>performance.timeOrigin);
    const draft = '合成草稿，不能随通知消失';
    await home.locator('.island-input').fill(draft);
    await appEval(home,a=>a.currentView='secret');
    await home.locator('.settings-details summary').click();
    await home.locator('[data-an-entry="maintenance"]').click();
    const frame = home.frameLocator('dialog[data-chat-letters] iframe');
    await frame.locator('#connect').waitFor();
    const field = frame.locator('#worker-url');
    const pending = 'https://synthetic.invalid/unsaved';
    await field.fill(pending);
    const traces = [];
    const id = '01234567-89ab-4cde-abcd-0123456789ab';
    const open = [['open','push-test.html','notice',id]];
    const check = async (options, expected) => {
        await home.bringToFront();
        await field.focus();
        const trace = await clickWithMaintenance(options);
        traces.push({options,...trace});
        assert(trace.seen.some(c=>c[0]==='nested' && c[2]==='maintenance'));
        assert.equal(trace.refused, Boolean(options.failWrite));
        assert.deepEqual(trace.calls.map(c=>c[0]==='open'?c:c.slice(0,3)), expected);
        assert.equal(await home.evaluate(()=>performance.timeOrigin),original);
        assert.equal(await appEval(home,a=>a.userInput),draft);
        assert(await field.isVisible());
        assert.equal(await field.inputValue(),pending);
        assert.equal(await home.getByText('页面暂时打不开，请联网后再试。').count(),0);
    };
    await passed('仅内嵌维护时，普通通知只请求一次独立来信，保留两个草稿',()=>check({},open));
    await passed('新窗返回空或嵌套旧入口时不再开窗，不重导航内嵌页',async()=>{
        await check({landing:'null'},open);
        await check({landing:'nested'},open);
    });
    await passed('回执写入失败，只有内嵌维护时不导航、不聚焦、不开窗',()=>check({failWrite:true},[]));
    const standalone = await newPage();
    await openMail(standalone,'?notice=11234567-89ab-4cde-abcd-0123456789ab');
    const focus = ['focus','top-level','push-test.html'];
    await passed('内嵌维护与独立旧来信并存时只复用独立来信',async()=>{
        await check({},[['navigate','top-level','push-test.html'],focus]);
        await standalone.locator('#clicked-notice').filter({hasText:id}).waitFor();
    });
    await passed('回执写入失败且两者并存时只聚焦独立来信',async()=>{
        const prior = standalone.url();
        await check({failWrite:true},[focus]);
        assert.equal(standalone.url(),prior);
    });
    await passed('交换相同路径的窗口顺序，内嵌排在首位也只选独立来信',async()=>{
        await check({nestedFirst:true},[['navigate','top-level','push-test.html'],focus]);
        await standalone.locator('#clicked-notice').filter({hasText:id}).waitFor();
        await check({nestedFirst:true, failWrite:true},[focus]);
        for (const trace of traces.slice(-2)) {
            assert.deepEqual(trace.seen.filter(c=>c[1]==='push-test.html').map(c=>c[0]),['nested','top-level']);
        }
    });
    await standalone.close();
    await frame.locator('nav a').first().click();
    await home.locator('dialog[data-chat-letters]').waitFor({state:'detached'});
    await appEval(home,a=>a.currentView='chat');
    await home.locator('.island-input').waitFor();
    assert.equal(await home.locator('.island-input').inputValue(),draft);
    assert.equal(await home.evaluate(()=>performance.timeOrigin),original);
    assert.deepEqual(await snapshot(),before);
    await fs.writeFile(path.join(output,'maintenance-notification.json'),JSON.stringify(traces,null,2)+'\n');
    await home.close();
}

(async()=>{
    await fs.mkdir(output,{recursive:true});temporary=await fs.mkdtemp(path.join(os.tmpdir(),'an-entry-'));
    execFileSync(process.env.RP_HUB_FFMPEG,['-v','error','-f','lavfi','-i','color=c=teal:s=180x240:r=30:d=3','-c:v','libx264','-pix_fmt','yuv420p','-an',path.join(temporary,'test.mp4')]);
    await new Promise((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok));base='http://127.0.0.1:'+server.address().port+prefix;
    await inContext(async()=>{
        workerGeneration='old';await register();
        await passed('新页面 + c169321 旧 Worker，桌面与无编号旧通知均保留手动入口',async()=>{
            const p=await newPage();await openMail(p);await p.close();
            const [url]=await fakeClick(null);assert.equal(url,base+'push-test.html');const clicked=await newPage();await openMail(clicked);await clicked.close();
        });
        await passed('旧 Worker 正常编号通知仍显示对应来信',async()=>{
            const id='01234567-89ab-4cde-abcd-0123456789ab';const [url]=await fakeClick({id});const p=await newPage();await openMail(p,new URL(url).search);await p.locator('#clicked-notice').filter({hasText:id}).waitFor();await p.close();
        });
    });
    workerGeneration='current';
    await inContext(async()=>{
        await seedData(seed);const before=await snapshot();
        await passed('尚无控制 Worker 时保留手动入口，沿用维护页原有注册流程',async()=>{
            const p=await newPage();await openMail(p);await p.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));await p.close();
        });
        await register();
        await passed('旧页面 + 新 Worker 和第一阶段未启用的页面均可手动回家',async()=>{
            for(const generation of ['old','phase1']){pageGeneration=generation;const p=await newPage();await openMail(p);await p.close();}pageGeneration='current';
        });
        await passed('收到了畸形推送但未点通知，不会把下次桌面冷启动误判为来信',async()=>{
            const shown=await worker.evaluate(async()=>{
                const registration=self.registration;let notification;
                Object.defineProperty(registration,'showNotification',{configurable:true,value:async(title,options)=>{notification={title,options};}});
                try {
                    const event=new Event('push');let done;
                    Object.defineProperties(event,{data:{value:{json(){throw Error('synthetic malformed payload');}}},waitUntil:{value:p=>{done=p;}}});
                    self.dispatchEvent(event);await done;return notification;
                } finally {delete registration.showNotification;}
            });
            assert.equal(shown.title,'老公💌');assert.equal(new URL(shown.options.data.url).searchParams.get('notice'),shown.options.data.id);
            assert(!await seed.evaluate(async()=>(await indexedDB.databases()).some(d=>d.name.startsWith('AnEntryDeliveryV1:'))));
        });
        let home;
        await passed('新页面 + 新 Worker 原范围冷启动，无网页手势经过 v4 播放后进入原长支线',async()=>{
            observed.length=0;home=await newPage();await go(home,'push-test.html');await home.waitForURL('**/index.html');await waitForChat(home);
            await home.waitForFunction(()=>window.RPHubLocalOpening?.diagnostics().includes('本次开场 · 已播放'),null,{timeout:12000});
            assert.equal(await appEval(home,a=>a.activeStoryBranchId),'long-side');
            assert.equal(await home.evaluate(()=>window.navigation.entries().filter(e=>e.url.includes('push-test.html')).length),0);
            assert(!observed.some(e=>e.page.endsWith('push-test.html')&&e.name==='HaishenPushTestV3'));
            await fs.writeFile(path.join(output,'cold-v4.txt'),await home.evaluate(()=>RPHubLocalOpening.diagnostics()));
        });
        await passed('浏览器后台冻结/恢复保留同一聊天文档、草稿和非零滚动位置',async()=>{
            const input=home.locator('.island-input'),scroll=home.locator('.cottage-message-scroll');
            await input.fill('合成草稿，后台后保留');await input.blur();await scroll.evaluate(e=>e.scrollTop=Math.max(100,e.scrollHeight-e.clientHeight-1200));
            const y=await scroll.evaluate(e=>e.scrollTop);assert(y>0);const boot=await home.evaluate(()=>performance.timeOrigin);
            const cdp=await context.newCDPSession(home);await cdp.send('Page.setWebLifecycleState',{state:'frozen'});await cdp.send('Page.setWebLifecycleState',{state:'active'});await cdp.detach();
            assert.equal(await input.inputValue(),'合成草稿，后台后保留');assert(Math.abs(await scroll.evaluate(e=>e.scrollTop)-y)<2);assert.equal(await home.evaluate(()=>performance.timeOrigin),boot);
        });
        await passed('缓存页恢复触发原门禁重载后，仍回到展开过的长支线、草稿与阅读位置',async()=>{
            const scroller=home.locator('.cottage-message-scroll');
            await scroller.evaluate(e=>{e.scrollTop=0;e.dispatchEvent(new Event('scroll'));});
            await home.waitForFunction(()=>document.querySelector('#app').__vue_app__._container._vnode.component.proxy.displayedChatMessages.length>20);
            const rendered=await appEval(home,a=>a.displayedChatMessages.length);
            await scroller.evaluate(e=>e.scrollTop=Math.max(100,e.scrollHeight-e.clientHeight-1800));
            const y=await scroller.evaluate(e=>e.scrollTop);
            const beforeDocument=await home.evaluate(()=>performance.timeOrigin);
            // Inject the browser-defined event; the production gate executes its real reload.
            await Promise.all([home.waitForEvent('framenavigated',{predicate:f=>f===home.mainFrame()}),home.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})))]);
            await waitForChat(home);await home.waitForFunction(()=>document.querySelector('.island-input').value==='合成草稿，后台后保留');
            assert.notEqual(await home.evaluate(()=>performance.timeOrigin),beforeDocument);
            assert.equal(await appEval(home,a=>a.displayedChatMessages.length),rendered);
            await expectEventually(async()=>Math.abs(await scroller.evaluate(e=>e.scrollTop)-y)<2);
            assert(await home.evaluate(()=>document.querySelector('#local-opening').hasAttribute('data-skip')));
        });
        await passed('主线移除鱼入口，机密室通信维护仍在，返回原支线和草稿',async()=>{
            assert.equal(await home.locator('a.island-button[href*="push-test"]').count(),0);
            const original = await home.evaluate(()=>performance.timeOrigin);
            await appEval(home,a=>a.currentView='secret');
            await home.locator('.settings-details summary').click();
            await home.locator('[data-an-entry="maintenance"]').click();
            const frame=home.frameLocator('dialog[data-chat-letters] iframe');
            await frame.locator('#connect').waitFor();
            assert.equal(await frame.locator('nav a').first().innerText(),'← 返回上一页');
            await frame.locator('nav a').first().click();
            await home.locator('dialog[data-chat-letters]').waitFor({state:'detached'});
            assert.equal(await home.evaluate(()=>performance.timeOrigin),original);
            assert.equal(await appEval(home,a=>a.activeStoryBranchId),'long-side');
            assert.equal(await appEval(home,a=>a.userInput),'合成草稿，后台后保留');
            await appEval(home,a=>a.currentView='chat');
        });
        await passed('无内嵌支持时，维护带返回标记恢复聊天，草稿写入失败可取消',async()=>{
            await home.evaluate(()=>{HTMLDialogElement.prototype.showModal=undefined;});
            await appEval(home,a=>{void a.openResidenceEntry('maintenance')});
            await home.waitForURL('**/push-test.html?**');
            const u=new URL(home.url());assert.equal(u.searchParams.get('entry'),'maintenance');assert(u.searchParams.has('an-return'));
            await home.getByRole('link',{name:'← 返回聊天'}).click();await waitForChat(home);await home.waitForFunction(()=>document.querySelector('.island-input').value==='合成草稿，后台后保留');
            assert.equal(await appEval(home,a=>a.activeStoryBranchId),'long-side');
            assert(await home.evaluate(()=>document.querySelector('#local-opening').hasAttribute('data-skip')));
            await home.evaluate(()=>{HTMLDialogElement.prototype.showModal=undefined;const save=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(this===sessionStorage&&k==='an_residence_return_v1')throw Error('synthetic quota');return save.call(this,k,v);};});
            await appEval(home,a=>{void a.openResidenceEntry('maintenance')});await home.getByRole('button',{name:'取消',exact:true}).last().click();assert.equal(await home.locator('.island-input').inputValue(),'合成草稿，后台后保留');
            await appEval(home,a=>{void a.openResidenceEntry('maintenance')});await home.getByRole('button',{name:/^确定$|^确认$/}).last().click();await home.waitForURL('**/push-test.html?entry=maintenance');
            await home.getByRole('link',{name:/回小家/}).click();await waitForChat(home);assert(await home.evaluate(()=>document.querySelector('#local-opening').hasAttribute('data-skip')));
        });
        await home.close();
        await passed('普通浏览器模式、未知参数、空编号、坏编号、哈希及历史导航均保留来信页',async()=>{
            for(const suffix of ['?future=1','?notice=','?notice=invalid','#letter','?entry=maintenance']){const p=await newPage();await openMail(p,suffix);await p.close();}
            const p=await newPage(false);await openMail(p);await p.close();
            const legacy=await newPage();await go(legacy,'seed');await openMail(legacy);await legacy.reload();await legacy.getByRole('link',{name:/回小家/}).waitFor();assert(legacy.url().endsWith('push-test.html'));await legacy.close();
        });
        await passed('新 Worker 对缺失、坏编号和正常编号均生成站内来信目的地，复用已开来信窗口',async()=>{
            for(const data of [null,{id:'bad',url:'https://never.invalid/'},{id:'01234567-89ab-4cde-abcd-0123456789ab'}]){
                const [href,focus]=await fakeClick(data,'exact',true);const u=new URL(href);
                assert.equal(focus,'focus');assert.equal(u.origin+u.pathname,base+'push-test.html');assert.equal(u.searchParams.get('entry'),'notice');assert.equal(u.searchParams.has('notice'),data?.id?.length===36);
            }
        });
        await passed('新图标直接主线，普通通知丢参只修复本次新开的窗口',async()=>{
            const manifest=JSON.parse(await fs.readFile(path.join(root,'manifest.webmanifest'),'utf8'));
            assert.equal(manifest.id,'./');assert.equal(manifest.scope,'./');assert.equal(manifest.start_url,'./index.html');
            const p=await newPage();await go(p,manifest.start_url);await waitForChat(p);
            assert.equal(await appEval(p,a=>a.activeStoryBranchId),'long-side');await p.close();
            const hit=await fakeClick(null,'home-new');assert.equal(hit.length,2);assert.equal(hit[0],hit[1]);
            const kept=await fakeClick(null,'home-running');assert.equal(kept.length,1);
            const q=await newPage();await openMail(q,new URL(kept[0]).search);
            assert(await q.locator('#notices').isVisible());assert(!await q.locator('#connect').isVisible());await q.close();
        });
        await passed('旧图标脚本延迟 1250 毫秒时不显示测试界面',async()=>{
            const p=await newPage();
            await p.route('**/pwa-entry.js*',async r=>{await new Promise(ok=>setTimeout(ok,1250));await r.continue()});
            await go(p,'push-test.html');
            await p.locator('main').waitFor({state:'attached'});await p.waitForTimeout(940);
            assert(!await p.locator('#connect').isVisible());
            assert(!await p.locator('header').isVisible());
            assert(!await p.getByText(/PHASE 01/).count());
            await p.waitForURL('**/index.html');await p.close();
        });
        await passed('两封同时待确认的来信独立确认；被剥离参数的点击跨真实 Worker 停止与重启仍留在来信',async()=>{
            const [one]=await fakeClick(null,'bare');const [two]=await fakeClick(null,'null');
            const p=await newPage();await openMail(p,new URL(one).search);await p.close();
            await stopWorker(seed);
            const bare=await newPage();await openMail(bare);assert.equal(await bare.locator('nav a').first().innerText(),'← 回小家');await bare.close();
            const land=await newPage();await openMail(land,new URL(two).search);await land.close();
            const fresh=await newPage();await go(fresh,'push-test.html');await fresh.waitForURL('**/index.html');await fresh.close();
        });
        await passed('仅点原手动回小家才确认不明确的投递，下次独立冷启动可以直达',async()=>{
            worker=context.serviceWorkers().at(-1);
            await fakeClick({},'null');
            const p=await newPage();await openMail(p);await p.locator('nav a').first().click();await p.waitForURL('**/index.html');await p.close();
            const cold=await newPage();await go(cold,'push-test.html');await cold.waitForURL('**/index.html');await cold.close();
        });
        await passed('分流核对超时或期间进入后台，迟到的肯定答复也不抢走页面',async()=>{
            for(const hide of [false,true]){
                const p=await newPage();
                await p.addInitScript(({hide})=>{
                    const original=ServiceWorker.prototype.postMessage;
                    ServiceWorker.prototype.postMessage=function(msg,ports){
                        if(msg?.type!=='an-entry-probe-v1')return original.apply(this,arguments);
                        if(hide) {
                            Object.defineProperty(document,'hidden',{configurable:true,value:true});
                            document.dispatchEvent(new Event('visibilitychange'));
                            Object.defineProperty(document,'hidden',{configurable:true,value:false});
                            document.dispatchEvent(new Event('visibilitychange'));
                        }
                        setTimeout(()=>{ports[0].postMessage({version:1,home:true,keys:[]});window.lateAnswer=true;},950);
                    };
                },{hide});
                await openMail(p);await p.waitForFunction(()=>window.lateAnswer===true);
                assert(p.url().endsWith('/push-test.html'));assert(!await p.locator('#connect').isVisible());await p.close();
            }
        });
        await passed('直达路径恢复门禁优先，中断标记存在时进入原恢复页',async()=>{
            await seed.evaluate(()=>localStorage.setItem('rp_hub_full_backup_pending_v1','synthetic'));
            const p=await newPage();await go(p,'push-test.html');await p.waitForURL('**/full-backup.html?recovery=1');assert.equal(await p.evaluate(()=>!!window.RPHubLocalOpening),false);await p.close();
            await seed.evaluate(()=>localStorage.removeItem('rp_hub_full_backup_pending_v1'));
        });
        await passed('投递记录无法写入时拒绝有歧义的冷开；已有明确来信窗口可聚焦，原手动链接可用',async()=>{
            assert.deepEqual(await fakeClick(null,'null',false,true),[]);
            assert.deepEqual(await fakeClick(null,'null',true,true),['focus']);
            const p=await newPage();await openMail(p);await p.locator('nav a').first().click();await p.waitForURL('**/index.html');await p.close();
        });
        await passed('新 Worker 控制且有另一个版本 waiting 时仍保留手动入口',async()=>{
            const kept=await newPage();await openMail(kept,'?entry=maintenance');
            workerGeneration='old';
            await kept.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();});
            await kept.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration())?.waiting);
            const p=await newPage();await openMail(p);await p.close();await kept.close();
            workerGeneration='current';
        });
        assert.deepEqual(await snapshot(),before);assert(!observed.some(e=>['subscribe','unsubscribe'].includes(e.op)));
        cases.push('2040 条合成聊天原文、记忆、视频内容与设备凭证前后相同；无订阅或退订');
    });
    await inContext(checkEmbeddedMaintenance);
    assert.deepEqual(errors,[]);
    await fs.writeFile(path.join(output,'entry-regression.json'),JSON.stringify({baseline:'c169321',cases,passed:cases.length,errors,realBrowserWorker:true,realPush:false,physicalIPhone:false},null,2)+'\n');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{server.close();if(temporary)await fs.rm(temporary,{recursive:true,force:true});});
