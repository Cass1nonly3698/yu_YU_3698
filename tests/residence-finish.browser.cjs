const {launch,syntheticFixture,appEval}=require('./residence-harness.cjs');
const {launch:launchPrevious}=require('../../RP-Hub-an-ui2-ux/tests/residence-harness.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const out=process.env.RP_HUB_FINISH_OUTPUT||path.resolve(__dirname,'../../../outputs/an-ui2-finish-candidate');
// Locate the actual absolute-position containing block, including its border edge.
function measureSwitches(){return [...document.querySelectorAll('.an-legacy-view>.management-view .settings-toggle')].filter(e=>e.getClientRects().length).map(track=>{
 const s=getComputedStyle(track),p=getComputedStyle(track,'::after'),r=track.getBoundingClientRect();let cb=track;
 while(cb.parentElement&&getComputedStyle(cb).position==='static')cb=cb.parentElement;
 const c=getComputedStyle(cb),b=cb.getBoundingClientRect(),num=v=>parseFloat(v)||0,w=num(p.width),h=num(p.height);
 const knob={left:b.left+num(c.borderLeftWidth)+num(p.left),top:b.top+num(c.borderTopWidth)+num(p.top),width:w,height:h};
 return {checked:track.previousElementSibling.checked,position:s.position,width:r.width,height:r.height,bg:s.backgroundColor,border:s.borderColor,knobBorder:p.borderColor,knobBg:p.backgroundColor,transform:p.transform,verticalError:knob.top+h/2-(r.top+r.height/2),inside:knob.top>=r.top&&knob.top+h<=r.bottom&&knob.left>=r.left&&knob.left+w<=r.right,inputHeight:track.previousElementSibling.getBoundingClientRect().height};
});}
async function records(page){return page.evaluate(async()=>{const r=indexedDB.open('RPHubDB');await new Promise(ok=>r.onsuccess=ok);const v=await new Promise(ok=>{const tx=r.result.transaction('store'),s=tx.objectStore('store'),k=s.getAllKeys(),v=s.getAll();tx.oncomplete=()=>ok(k.result.map((key,i)=>({key,value:v.result[i]})));});r.result.close();return v;});}
(async()=>{
 await fs.mkdir(path.join(out,'screenshots'),{recursive:true});const baseline=await launchPrevious(),baselineGeometry={};
 try{for(const view of ['reading','time']){await appEval(baseline.page,(a,v)=>a.currentView=v,view);baselineGeometry[view]=await baseline.page.evaluate(measureSwitches);}assert.ok(baselineGeometry.reading.some(s=>Math.abs(s.verticalError)>5));}finally{await baseline.browser.close();}
 const fixture=syntheticFixture();fixture.records.find(r=>r.key==='rp_hub_settings').value.uiTemplateEnabled=true;
 const longChat=fixture.records.find(r=>r.key==='rp_hub_chat_char-a__branch__long-side').value;
 for(let i=0;i<8;i++)longChat.push({id:'finish-u-'+i,role:'user',isSelf:true,content:'这是一段隔离测试的支线聊天，用来核对返回后原文、草稿与滚动位置。'.repeat(3)},{id:'finish-a-'+i,role:'assistant',isSelf:false,content:'我们慢慢说，把今天的事情一件一件记好。'.repeat(8)});
 let {browser,page,errors,warnings}=await launch({fixture});const cases=[],matrix=[],frames=[];
 const view=async v=>{await appEval(page,(a,v)=>a.currentView=v,v);await page.waitForFunction(v=>document.querySelector('.app-main').dataset.anView===v,v);};
 const shot=async name=>page.screenshot({animations:'disabled',path:path.join(out,'screenshots',name+'.png')});
 try{
  await page.waitForTimeout(1200);await page.locator('.cottage-controls summary').click();
  for(const phase of ['day','dusk','night']){
   await page.locator('button[data-cottage-mode="'+phase+'"]').click();await page.waitForFunction(()=>[...document.querySelectorAll('.scene-choice img')].every(i=>i.complete&&i.naturalHeight>0));
   const thumbnails=await page.locator('.scene-choice img').evaluateAll(imgs=>imgs.map(i=>({scene:i.dataset.cottageThumb,src:i.getAttribute('src'),rect:i.getBoundingClientRect().toJSON(),position:getComputedStyle(i).objectPosition,fit:getComputedStyle(i).objectFit,radius:getComputedStyle(i).borderRadius})));
   assert.ok(thumbnails.every(i=>i.position==='58% 90%'&&i.fit==='cover'&&i.rect.height===82&&i.radius==='11px'));frames.push({phase,thumbnails});await shot('scenes-'+phase);
  }await page.keyboard.press('Escape');cases.push('three light phases use the original six files; only thumbnail object-position moves down');
  await appEval(page,a=>{a.showMemorySettings=true;a.showActiveToolSettings=true;a.showUiTemplateSettings=true;});
  const before=await records(page);
  for(const [width,height]of [[320,740],[390,844],[430,932]]){
   await page.setViewportSize({width,height});await page.waitForFunction(()=>parseInt(getComputedStyle(document.documentElement).getPropertyValue('--app-visual-height'))===innerHeight);
   for(const theme of ['light','dark']){
    await page.evaluate(theme=>RPHubTheme.set(theme),theme);
    for(const v of ['reading','time','presets','regex','tools','memory','uitemplates','worldinfo']){
     await view(v);if(v==='memory')await page.locator('.management-view details').evaluateAll(ds=>ds.forEach(d=>d.open=true));const inputs=page.locator('.an-legacy-view>.management-view .settings-toggle-input');const original=await inputs.evaluateAll(nodes=>nodes.map(i=>i.checked));
     for(const enabled of [false,true]){
      // CSS-state inspection only: no input/change event, so reactive preferences and stored data remain untouched.
      await inputs.evaluateAll((nodes,on)=>nodes.forEach(i=>i.checked=on),enabled);await page.waitForTimeout(220);const values=await page.evaluate(measureSwitches);assert.ok(values.length>0,v);
      for(const s of values){assert.equal(s.position,'relative');assert.ok(Math.abs(s.width-36)<.01);assert.ok(Math.abs(s.height-22)<.01);assert.equal(s.inside,true);assert.ok(Math.abs(s.verticalError)<.1);assert.equal(s.knobBg,'rgb(255, 255, 255)');assert.equal(s.bg,enabled?'rgb(250, 238, 244)':'rgb(231, 240, 247)');assert.equal(s.border,enabled?'rgb(197, 139, 169)':'rgb(182, 205, 223)');assert.equal(s.knobBorder,enabled?'rgb(218, 181, 200)':'rgb(196, 217, 232)');assert.ok(s.inputHeight>=43.99,JSON.stringify({width,theme,v,enabled,s}));}
      matrix.push({width,theme,view:v,enabled,count:values.length,maxVerticalError:Math.max(...values.map(s=>Math.abs(s.verticalError)))});
     }
     await inputs.evaluateAll((nodes,states)=>nodes.forEach((i,n)=>i.checked=states[n]),original);
     if(width===390&&['reading','time'].includes(v))await shot(v+'-'+theme);
    }
   }
  }assert.deepEqual(await records(page),before);cases.push('all native switch families checked off/on in both themes at 320/390/430; centered 18px knob stays inside unchanged 36×22 track, colors and 44px hit area preserved');cases.push('visual checks dispatch no setting events and all stored records remain identical');
  assert.deepEqual(errors,[]);assert.deepEqual(warnings,[]);await browser.close();
  // The branch test uses its own fresh synthetic session, independent of CSS-only checkbox-state inspection.
  fixture.records.find(r=>r.key==='rp_hub_settings').value.uiTemplateEnabled=false;
  ({browser,page,errors,warnings}=await launch({fixture}));
  await page.evaluate(()=>RPHubTheme.set('light'));await page.setViewportSize({width:390,height:844});await view('worlds');await page.locator('.branch-card').filter({hasText:'如果我们在另一片月光海岸'}).locator('.world-open').click();await page.waitForFunction(()=>document.querySelector('.app-main').dataset.anView==='chat');await appEval(page,a=>{a.userInput='这份支线草稿应在返回列表后原样保留。';});
  await page.locator('.cottage-message-scroll').evaluate(e=>e.scrollTop=350);await page.waitForTimeout(1200);await page.getByRole('status').filter({hasText:'已进入'}).waitFor({state:'hidden'});
  const snapshot=await appEval(page,a=>({branch:a.activeStoryBranchId,draft:a.userInput,chat:a.chatHistory.map(m=>({id:m.id,role:m.role,content:m.content}))})),scroll=await page.locator('.cottage-message-scroll').evaluate(e=>e.scrollTop),saved=await records(page),boot=await page.locator('#local-opening').getAttribute('data-started-at');assert.ok(scroll>0);
  for(let n=0;n<3;n++){
   await page.locator('.cottage-message-scroll').evaluate(e=>e.scrollTop=0);if(!n)await shot('branch-bar-390');await page.locator('.cottage-message-scroll').evaluate((e,y)=>e.scrollTop=y,scroll);
   // Trigger the real button without driver auto-scroll, to measure nonzero scroll restoration independently.
   await page.getByRole('button',{name:'返回平行世界列表',exact:true}).evaluate(e=>e.click());await page.waitForFunction(()=>document.querySelector('.app-main').dataset.anView==='worlds');assert.deepEqual(await appEval(page,a=>({branch:a.activeStoryBranchId,draft:a.userInput,chat:a.chatHistory.map(m=>({id:m.id,role:m.role,content:m.content}))})),snapshot);if(!n)await shot('returned-world-list');
   await page.locator('.branch-card').filter({hasText:'如果我们在另一片月光海岸'}).locator('.world-open').click();await page.waitForFunction(()=>document.querySelector('.app-main').dataset.anView==='chat');await page.waitForTimeout(80);assert.deepEqual(await appEval(page,a=>({branch:a.activeStoryBranchId,draft:a.userInput,chat:a.chatHistory.map(m=>({id:m.id,role:m.role,content:m.content}))})),snapshot);assert.ok(Math.abs((await page.locator('.cottage-message-scroll').evaluate(e=>e.scrollTop))-scroll)<2);assert.equal(await page.locator('#local-opening').getAttribute('data-started-at'),boot);
  }assert.deepEqual(await records(page),saved);cases.push('three UI round trips via the new branch-bar entry and current branch row preserve branch, message text, draft, scroll, stored records and the same opening instance');
  for(const [width,height]of [[320,740],[390,844],[430,932]]){
   await page.setViewportSize({width,height});await page.locator('.cottage-message-scroll').evaluate(e=>e.scrollTop=0);const geometry=await page.locator('.an-branch-scope').evaluate(e=>{const controls=e.querySelectorAll('button'),name=e.querySelector('.an-branch-name');return{bar:e.getBoundingClientRect().toJSON(),left:controls[0].getBoundingClientRect().toJSON(),right:controls[1].getBoundingClientRect().toJSON(),name:name.getBoundingClientRect().toJSON(),overflow:e.scrollWidth>e.clientWidth};});assert.equal(geometry.overflow,false);assert.ok(geometry.left.right<geometry.right.left);assert.ok(Math.abs(geometry.left.top-geometry.right.top)<.1);const aligned=await page.locator('.an-branch-scope').evaluate(e=>{const textRect=n=>{const r=document.createRange();r.selectNodeContents(n);return r.getClientRects()[0].toJSON();};return {left:textRect(e.querySelector('.an-worlds-return')),name:textRect(e.querySelector('.an-branch-name')),right:textRect(e.querySelector('.an-branch-main'))};});assert.ok(Math.abs(aligned.left.left-aligned.name.left)<.1);assert.ok(Math.abs((aligned.left.top+aligned.left.height/2)-(aligned.right.top+aligned.right.height/2))<.1);assert.ok(geometry.name.top>=geometry.left.bottom-1);assert.ok(geometry.name.width>geometry.bar.width-30);await shot('branch-bar-'+width);
  }await page.getByRole('button',{name:'返回平行世界列表',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.app-main').dataset.anView==='worlds');await page.locator('.branch-card').filter({hasText:'如果我们在另一片月光海岸'}).locator('.world-open').click();await page.waitForFunction(()=>document.querySelector('.app-main').dataset.anView==='chat');await page.waitForTimeout(100);assert.ok(Math.abs(await page.locator('.cottage-message-scroll').evaluate(e=>e.scrollTop))<2);await page.getByRole('button',{name:'回到主线',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#app').__vue_app__._container._vnode.component.proxy.activeStoryBranchId==='main');assert.equal(await page.locator('.an-branch-scope').count(),0);assert.equal(await page.locator('.an-floating-navigation').isVisible(),false);assert.equal(await page.getByRole('button',{name:'打开导航',exact:true}).count(),1);cases.push('long branch name gets full-width natural wrapping and both actions remain distinct; original return-main action and locked chat top bar still work');
  assert.deepEqual(errors,[]);assert.deepEqual(warnings,[]);await fs.writeFile(path.join(out,'finish-regression.json'),JSON.stringify({passed:cases.length,cases,baselineGeometry,thumbnailFrames:frames,switchMatrix:matrix,errors,warnings,syntheticOnly:true,deployed:false},null,2));console.log(JSON.stringify({passed:cases.length,switchCases:matrix.length,errors,warnings},null,2));
 }catch(e){await fs.writeFile(path.join(out,'finish-failure.json'),JSON.stringify({error:e.stack,errors,warnings,state:await appEval(page,a=>({view:a.currentView,branch:a.activeStoryBranchId,busy:a.isConversationBusy,chat:a.chatHistory.length})),matrix},null,2));await shot('failure');throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
