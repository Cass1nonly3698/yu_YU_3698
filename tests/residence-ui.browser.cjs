const {launch,appEval}=require('./residence-harness.cjs');
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const out=path.resolve(__dirname,'../../../outputs/an-ui2-ux-candidate');
(async()=>{
 const {browser,page,errors,warnings,blocked}=await launch();
 try{
  await fs.mkdir(path.join(out,'screenshots'),{recursive:true});
  await page.screenshot({animations:'disabled',path:path.join(out,'screenshots','01-home.png')});
  await page.getByRole('button',{name:'打开导航',exact:true}).filter({visible:true}).click();
  await page.getByRole('dialog',{name:'岸的一级导航'}).waitFor();await page.screenshot({animations:'disabled',path:path.join(out,'screenshots','02-navigation.png')});
  await page.getByRole('button',{name:'书房 🐙：八只手都在帮你整理回忆！',exact:true}).click();
  await page.getByRole('heading',{name:'夫妻日历',exact:true}).waitFor();await page.screenshot({animations:'disabled',path:path.join(out,'screenshots','03-study.png')});
  await appEval(page,app=>app.currentView='worlds');await page.getByRole('button',{name:'开启新的世界',exact:true}).waitFor();await page.screenshot({animations:'disabled',path:path.join(out,'screenshots','04-worlds.png')});
  await appEval(page,app=>app.currentView='secret');await page.getByRole('button',{name:'保险柜 完整加密备份与恢复'}).waitFor();await page.screenshot({animations:'disabled',path:path.join(out,'screenshots','05-secret.png')});
  await appEval(page,app=>app.currentView='chat');await page.locator('.cottage-controls summary').click();await page.screenshot({animations:'disabled',path:path.join(out,'screenshots','06-scenes.png')});await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'快捷面板',exact:true}).click();await page.locator('.an-quick-panel').waitFor({state:'visible'});await page.waitForFunction(()=>getComputedStyle(document.querySelector('.an-quick-anchor')).opacity==='1');await page.screenshot({animations:'disabled',path:path.join(out,'screenshots','07-quick.png')});
  console.log(JSON.stringify({ancestors:await page.locator('.an-quick-panel').evaluate(e=>{const r=[];while(e){const s=getComputedStyle(e);r.push({cls:e.className,opacity:s.opacity,z:s.zIndex,overflow:s.overflow,transform:s.transform,filter:s.filter,backdrop:s.backdropFilter});e=e.parentElement;}return r;}),metrics:await page.evaluate(()=>[...document.querySelectorAll('.msg-bubble-glass,.input-island,.an-quick-panel')].map(e=>({cls:e.className,bg:getComputedStyle(e).background,opacity:getComputedStyle(e).opacity,rect:e.getBoundingClientRect().toJSON()}))),errors,warnings,blocked,app:await appEval(page,app=>({view:app.currentView,character:app.currentCharacter.name,branches:app.storyBranches.length,model:app.settings.model}))},null,2));assert.deepEqual(errors,[]);assert.deepEqual(warnings,[]);
 }finally{await browser.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
