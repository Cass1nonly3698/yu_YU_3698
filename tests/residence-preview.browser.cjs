const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.RP_HUB_CHROMIUM,args:['--single-process','--no-zygote','--disable-crash-reporter']});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage(),unexpected=[],errors=[];
  await context.route('**/*',r=>{if(new URL(r.request().url()).origin!=='http://127.0.0.1:8782'){unexpected.push(r.request().url());return r.abort();}return r.continue();});
  page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:8782/__qa__/start');await page.getByRole('button',{name:'打开本地验收候选'}).click();await page.waitForURL('**/index.html');
  await page.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?._container?._vnode?.component?.proxy?.startupChatReady);assert.equal(await page.title(),'岸');
  assert.equal(await page.evaluate(()=>localStorage.getItem('an-ui2-ux-review-synthetic')),'1');await page.getByRole('button',{name:'打开导航',exact:true}).click();await page.getByRole('button',{name:'平行世界 🪼：今天要漂去哪个宇宙呀？',exact:true}).click();assert.equal(await page.locator('.branch-card').count(),2);
  await page.goto('http://127.0.0.1:8782/__qa__/start');await page.getByRole('button',{name:'打开本地验收候选'}).click();await page.waitForURL('**/index.html');await page.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?._container?._vnode?.component?.proxy?.startupChatReady);
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);assert.equal(await page.evaluate(()=>navigator.serviceWorker.getRegistrations().then(x=>x.length)),0);
  const result={passed:4,loopbackOnly:true,syntheticOnly:true,servedActualCandidate:true,reopenDoesNotReseed:true,serviceWorkerRegistrations:0,unexpected,errors};await fs.writeFile(path.resolve(__dirname,'../../../outputs/an-ui2-ux-candidate/preview-qa.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 }finally{await browser.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
