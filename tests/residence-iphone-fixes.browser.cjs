/* Real Vue application, iPhone touch emulation, 2,040 synthetic messages. No private profile or paid API. */
const {launch,appEval}=require('./residence-harness.cjs');
const makeFixture=require('./residence-long-fixture.cjs');
const {devices}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto');
const out=path.resolve(__dirname,'../../../outputs/an-ui2-iphone-fixes-candidate');
const counts={main:640,side:520,'long-side':880};
const contentDigest=records=>createHash('sha256').update(JSON.stringify(records.filter(r=>r.key.startsWith('rp_hub_chat_')&&Array.isArray(r.value)).map(r=>({key:r.key,messages:r.value.map(m=>({id:m.id,role:m.role,content:m.content}))})))).digest('hex');
async function records(page){return page.evaluate(async()=>{const r=indexedDB.open('RPHubDB');await new Promise(ok=>r.onsuccess=ok);const rows=await new Promise(ok=>{const tx=r.result.transaction('store'),s=tx.objectStore('store'),k=s.getAllKeys(),v=s.getAll();tx.oncomplete=()=>ok(k.result.map((key,i)=>({key,value:v.result[i]})));});r.result.close();return rows;});}
async function touch(page,locator,point){await locator.waitFor({state:'visible'});if(!await locator.isDisabled())await locator.click({trial:true});const b=await locator.boundingBox();assert.ok(b&&b.width>0&&b.height>0);const p=point?point(b):{x:b.x+b.width/2,y:b.y+b.height/2};assert.ok(p.x>0&&p.x<page.viewportSize().width&&p.y>0&&p.y<page.viewportSize().height);await page.evaluate(p=>{window.__lastTouch={point:p,target:document.elementFromPoint(p.x,p.y)?.outerHTML,scale:visualViewport.scale};},p);await page.touchscreen.tap(p.x,p.y);}
async function barGeometry(page){return page.locator('.an-branch-scope').evaluate(e=>{const box=x=>x.getBoundingClientRect().toJSON(),buttons=[...e.querySelectorAll('button')];return{bar:box(e),scroll:box(document.querySelector('.cottage-message-scroll')),outsideScroller:!e.closest('.cottage-message-scroll'),buttons:buttons.map(b=>{const r=b.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return{rect:box(b),hit:b===hit||b.contains(hit)};}),overflow:e.scrollWidth>e.clientWidth};});}
(async()=>{
 await fs.mkdir(path.join(out,'screenshots'),{recursive:true});const fixture=makeFixture();
 const {browser,context,page,errors,warnings,blocked}=await launch({fixture,media:await fs.readFile(path.resolve(__dirname,'../../../work/an-ui2-release-synthetic.mp4')),context:{...devices['iPhone 13'],viewport:{width:390,height:844}}});
 const cases=[],layouts=[],hits=[];
 const view=async v=>{await appEval(page,(a,v)=>{a.currentView=v;},v);await page.waitForFunction(v=>document.querySelector('.app-main').dataset.anView===v,v);};
 const shot=async name=>{if(name!=='failure')await page.waitForFunction(()=>!document.querySelector('.toast-item'));return page.screenshot({scale:'css',animations:'disabled',path:path.join(out,'screenshots',name+'.png')});};
 const branch=async id=>{
  await appEval(page,a=>{a.userInput='';});await view('worlds');
  await touch(page,id==='main'?page.locator('.an-main-world-open'):page.locator('.branch-card').filter({hasText:id==='side'?'如果那天没有下雨':'如果我们在另一片月光海岸'}).locator('.world-open'));
  await page.waitForFunction(id=>{const a=document.querySelector('#app').__vue_app__._container._vnode.component.proxy;return a.currentView==='chat'&&a.activeStoryBranchId===id&&!a.storyBranchSwitching;},id);
 };
 const history=()=>appEval(page,a=>({branch:a.activeStoryBranchId,draft:a.userInput,messages:a.chatHistory.map(m=>({id:m.id,role:m.role,content:m.content}))}));
 try{
  await page.waitForFunction(()=>document.querySelector('#local-opening').hidden);const boot=await page.locator('#local-opening').getAttribute('data-started-at');
  const diagnosis=await page.evaluate(()=>RPHubLocalOpening.diagnostics());assert.match(diagnosis,/诊断 v4/);assert.match(diagnosis,/本次开场 · 已播放/);
  assert.equal(await appEval(page,a=>a.chatHistory.length),880);assert.ok(await page.locator('.cottage-message-scroll').evaluate(e=>e.scrollTop>1000));
  let g=await barGeometry(page);assert.ok(g.outsideScroller&&g.bar.top>=52&&g.bar.bottom<=g.scroll.top+.1&&g.buttons.every(b=>b.hit));
  await shot('saved-long-branch-390');cases.push('cold restoration of an 880-message branch starts at a nonzero scroll position with both purple-bar actions visible; synthetic video plays and v4 remains intact');
  const canonicalBefore=contentDigest(await records(page));
  for(const [width,height]of [[320,568],[390,844],[430,932]]){
   await page.setViewportSize({width,height});await page.waitForFunction(()=>parseInt(getComputedStyle(document.documentElement).getPropertyValue('--app-visual-height'))===innerHeight);await branch('long-side');
   for(const theme of ['light','dark']){
    await page.evaluate(t=>RPHubTheme.set(t),theme);await view('characters');await page.getByRole('button',{name:'当前档案详情',exact:true}).waitFor();
    const geometry=await page.locator('.character-management-header').evaluate(e=>{const h=e.querySelector('h2'),b=e.querySelector('.an-character-details-link'),r=h.getBoundingClientRect(),a=b.getBoundingClientRect(),s=getComputedStyle(b);return{title:r.toJSON(),link:a.toJSON(),background:s.backgroundColor,border:s.borderWidth,inHeading:!!b.closest('.management-page-heading'),overflow:document.documentElement.scrollWidth>innerWidth};});
    assert.ok(Math.abs(geometry.title.x+geometry.title.width/2-width/2)<.6,JSON.stringify(geometry));assert.ok(geometry.link.top>=geometry.title.bottom);assert.equal(geometry.inHeading,false);assert.equal(geometry.background,'rgba(0, 0, 0, 0)');assert.equal(geometry.border,'0px');assert.ok(geometry.link.height>=44);assert.equal(geometry.overflow,false);
    assert.equal(await page.getByRole('button',{name:'批量删除',exact:true}).filter({visible:true}).count(),0);assert.equal(await page.getByRole('button',{name:'添加角色卡',exact:true}).filter({visible:true}).count(),0);assert.equal(await page.getByPlaceholder('检索角色卡名称或描述...').isVisible(),false);assert.equal(await page.locator('.character-deck__arrow').filter({visible:true}).count(),0);
    await shot('profile-'+width+'-'+theme);layouts.push({width,height,theme,profile:geometry});
    await touch(page,page.getByRole('button',{name:'当前档案详情',exact:true}));await page.locator('.desc-panel').waitFor({state:'visible'});
    assert.equal(await appEval(page,a=>a.activeStoryBranchId),'long-side');assert.equal(await appEval(page,a=>a.currentCharacter.uuid),'char-a');assert.ok((await page.locator('.desc-panel-stats').innerText()).includes('880'));
    await touch(page,page.locator('.desc-panel').getByRole('button',{name:'关闭',exact:true}));await page.locator('.desc-panel').waitFor({state:'hidden'});
   }
   cases.push(width+'px profile: centered heading, discreet action below it, original detail/statistics action works and approved secondary controls stay hidden in both themes');
   await page.evaluate(()=>RPHubTheme.set('light'));await branch('long-side');
   const initialY=(await barGeometry(page)).bar.y;
   for(const fraction of [1,.5,.15]){
    await page.locator('.cottage-message-scroll').evaluate((e,f)=>{e.scrollTop=(e.scrollHeight-e.clientHeight)*f;},fraction);await page.waitForTimeout(80);
    g=await barGeometry(page);assert.ok(g.outsideScroller&&Math.abs(g.bar.y-initialY)<.5&&g.bar.bottom<=g.scroll.top+.1);assert.equal(g.overflow,false);assert.ok(g.buttons.every(b=>b.hit));
   }
   const cdp=await context.newCDPSession(page),beforeSwipe=await page.locator('.cottage-message-scroll').evaluate(e=>e.scrollTop);
   const s=await page.locator('.cottage-message-scroll').boundingBox(),start=Math.min(s.y+280,height-230);
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:13,y:start}]});
   for(let i=1;i<=5;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:13,y:start+i*20}]});await page.waitForTimeout(25);}
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(180);await cdp.detach();
   assert.ok(Math.abs((await page.locator('.cottage-message-scroll').evaluate(e=>e.scrollTop))-beforeSwipe)>20);g=await barGeometry(page);assert.ok(g.buttons.every(b=>b.hit)&&Math.abs(g.bar.y-initialY)<.5);
   const initialRendered=await appEval(page,a=>a.displayedChatMessages.length);await page.locator('.cottage-message-scroll').evaluate(e=>{e.scrollTop=0;});await page.waitForFunction(n=>document.querySelector('#app').__vue_app__._container._vnode.component.proxy.displayedChatMessages.length>n,initialRendered);await page.waitForTimeout(450);
   assert.equal(await appEval(page,a=>a.chatHistory.length),880);g=await barGeometry(page);assert.ok(g.buttons.every(b=>b.hit)&&g.bar.bottom<=g.scroll.top+.1);
   await page.locator('.cottage-message-scroll').evaluate(e=>{e.scrollTop=(e.scrollHeight-e.clientHeight)*.5;});await page.locator('.island-input').fill('这是一份尚未发送的支线草稿，回到列表再进入时应保留。');await page.locator('.island-input').blur();await page.waitForTimeout(450);
   const snapshot=await history(),scroll=await page.locator('.cottage-message-scroll').evaluate(e=>e.scrollTop),saved=await records(page);assert.ok(scroll>1000);
   for(let round=0;round<3;round++){
    await touch(page,page.getByRole('button',{name:'返回平行世界列表',exact:true}));await page.waitForFunction(()=>document.querySelector('.app-main').dataset.anView==='worlds');assert.deepEqual(await history(),snapshot);
    await touch(page,page.locator('.branch-card').filter({hasText:'如果我们在另一片月光海岸'}).locator('.world-open'));await page.waitForFunction(()=>document.querySelector('.app-main').dataset.anView==='chat');await page.waitForTimeout(100);
    assert.deepEqual(await history(),snapshot);assert.ok(Math.abs((await page.locator('.cottage-message-scroll').evaluate(e=>e.scrollTop))-scroll)<2);assert.equal(await page.locator('#local-opening').getAttribute('data-started-at'),boot);
   }
   assert.deepEqual(await records(page),saved);await shot('long-branch-middle-'+width);g=await barGeometry(page);layouts.push({width,height,branch:g,returnedScroll:scroll,renderedMessages:await appEval(page,a=>a.displayedChatMessages.length)});
   await page.locator('.cottage-message-scroll').evaluate(e=>{e.scrollTop=e.scrollHeight;});await shot('long-branch-bottom-'+width);
   assert.ok(await page.locator('iframe.executable-html-frame').count()>0);assert.equal(await page.locator('iframe.executable-html-frame').last().evaluate(e=>getComputedStyle(e.contentDocument.querySelector('section')).color),'rgb(41, 62, 82)');
   await touch(page,page.getByRole('button',{name:'回到主线',exact:true}));await page.waitForFunction(()=>document.querySelector('#app').__vue_app__._container._vnode.component.proxy.activeStoryBranchId==='main');assert.equal(await appEval(page,a=>a.chatHistory.length),640);assert.equal(await page.locator('.an-branch-scope').count(),0);
   const targets=['badge','title','icon','left-padding','bottom-padding'];
   for(const target of targets){
    await branch('long-side');await view('worlds');const card=page.locator('.an-main-world-open');assert.equal(await card.locator('button').count(),0);
    if(width===390&&target==='badge'){await shot('worlds-390');const rect=await card.boundingBox();assert.equal(rect.height,88);}
    if(target==='badge')await touch(page,card.locator('.world-current'));
    else if(target==='title')await touch(page,card.locator('h3'));
    else if(target==='icon')await touch(page,card.locator('.world-mark'));
    else await touch(page,card,b=>target==='left-padding'?{x:b.x+4,y:b.y+b.height/2}:{x:b.x+b.width/2,y:b.y+b.height-4});
    await page.waitForFunction(()=>{const a=document.querySelector('#app').__vue_app__._container._vnode.component.proxy;return a.activeStoryBranchId==='main'&&a.currentView==='chat'&&!a.storyBranchSwitching;});assert.equal(await appEval(page,a=>a.chatHistory.length),640);hits.push({width,target,enteredMain:true});if(width===390&&target==='badge')await shot('main-chat-390');
   }
   cases.push(width+'px: persistent purple bar survives bottom/middle/earlier-history rendering and native touch swipes, 3 real-touch list round trips preserve draft/scroll/all records; every main-card region and return-main action work');
  }
  await page.setViewportSize({width:390,height:844});await branch('long-side');await page.locator('.island-input').fill('键盘避让时仍保留的合成草稿');await page.setViewportSize({width:390,height:480});await page.waitForTimeout(150);await page.waitForFunction(()=>!document.querySelector('.toast-item'));g=await barGeometry(page);assert.ok(g.buttons.every(b=>b.hit)&&g.bar.bottom<=g.scroll.top+.1&&g.scroll.height>100);await shot('branch-keyboard-height-390');await page.setViewportSize({width:390,height:844});await page.locator('.island-input').blur();
  await view('worlds');await appEval(page,a=>{a.isGenerating=true;});assert.equal(await page.locator('.an-main-world-open').isDisabled(),true);await touch(page,page.locator('.an-main-world-open').locator('.world-current'));assert.equal(await appEval(page,a=>a.activeStoryBranchId),'long-side');assert.equal(await appEval(page,a=>a.currentView),'worlds');await appEval(page,a=>{a.isGenerating=false;a.userInput='';});
  await branch('main');await page.locator('.cottage-message-scroll').evaluate(e=>{e.scrollTop=500;});await page.locator('.island-input').fill('主线列表重进时的合成草稿');await page.locator('.island-input').blur();await page.waitForTimeout(100);const mainState=await history(),mainScroll=await page.locator('.cottage-message-scroll').evaluate(e=>e.scrollTop);await view('worlds');await touch(page,page.locator('.an-main-world-open').locator('.world-current'));await page.waitForFunction(()=>document.querySelector('.app-main').dataset.anView==='chat');await page.waitForTimeout(100);assert.deepEqual(await history(),mainState);assert.ok(Math.abs((await page.locator('.cottage-message-scroll').evaluate(e=>e.scrollTop))-mainScroll)<2);
  await view('worlds');await page.locator('.an-main-world-open').focus();await page.keyboard.press('Enter');await page.waitForFunction(()=>document.querySelector('.app-main').dataset.anView==='chat');assert.equal(await page.locator('.an-floating-navigation').isVisible(),false);assert.equal(await page.getByRole('button',{name:'打开导航',exact:true}).count(),1);
  cases.push('keyboard-height viewport keeps the bar outside the body; busy-state disabling, same-main draft/scroll resumption, keyboard activation and locked main header remain intact');
  assert.equal(contentDigest(await records(page)),canonicalBefore);assert.deepEqual(errors,[]);assert.deepEqual(warnings,[]);
  const result={baseline:'50164a4',passed:cases.length,cases,mainCardTouchChecks:hits,layouts,recordCounts:counts,totalMessages:2040,rawChatDigestUnchanged:true,iphoneTouchEmulation:true,physicalIphone:false,openingDiagnostic:diagnosis,errors,warnings,blockedOutboundAttempts:blocked,privateDataAccessed:false,deployed:false};
  await fs.writeFile(path.join(out,'iphone-fixes-regression.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({passed:cases.length,mainCardTouchChecks:hits.length,totalMessages:2040,errors,warnings},null,2));
 }catch(e){await shot('failure');await fs.writeFile(path.join(out,'failure.json'),JSON.stringify({error:e.stack,errors,warnings,cases,layouts,hits,lastTouch:await page.evaluate(()=>window.__lastTouch),state:await appEval(page,a=>({view:a.currentView,branch:a.activeStoryBranchId,chat:a.chatHistory.length}))},null,2));throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
