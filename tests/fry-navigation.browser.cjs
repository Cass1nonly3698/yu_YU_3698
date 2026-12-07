const {launch,syntheticFixture,appEval}=require('./residence-harness.cjs');
const assert=require('node:assert/strict');
(async()=>{
 const {browser,context,page,errors}=await launch({fixture:syntheticFixture()});
 const go=v=>appEval(page,(a,v)=>a.openResidenceEntry(v),v);
 const click=name=>page.getByRole('button',{name,exact:true}).click();
 const back=()=>page.locator('.fry-nav button').first().click();
 const entry=()=>page.locator('.fry-writing time').innerText();
 try{
  await go('study');await click('鱼苗成长手札');await click('翻开手札');
  for(const date of ['2026-12-05','2026-12-06']){
   await click('＋ 新写一篇');await page.getByLabel('日记日期').fill(date);
   await page.getByLabel('妈咪的留言').fill('合成 '+date);await click('保存');await page.locator('.fry-writing').waitFor();
  }
  assert.match(await entry(),/05$/);
  await click('最新一篇');assert.match(await entry(),/06$/);await back();await click('翻开手札');
  await click('‹ 上一页');await page.getByLabel('跳至日期').selectOption({index:1});await click('成长设置');await back();assert.match(await entry(),/06$/);
  await click('补写留言');await page.getByLabel('妈咪的留言').fill('已保存的补记');await click('保存');await page.getByText('已保存的补记',{exact:true}).waitFor();
  await page.reload();await page.locator('.fry-writing').waitFor();assert.match(await entry(),/06$/);
  await back();await page.locator('.fry-dedication').waitFor();await back();await click('打开夫妻日历');
  await page.getByRole('button',{name:/2026-12-05/}).click();await page.getByRole('button',{name:/当日手札/}).click();assert.match(await entry(),/05$/);
  await page.reload();await page.locator('.fry-writing').waitFor();await back();await page.locator('.cal-day-heading').first().getByText('12月5日的记录').waitFor();
  await go('chat');await page.locator('[data-chat-index="1"] .shell-bookmark').click();
  await page.getByText('这一刻已拾起',{exact:true}).waitFor();await go('fry');await click('翻开手札');
  await page.getByText('整理本篇').click();await click('关联拾贝');await page.locator('.fry-check input').check();await click('保存');await page.locator('.fry-writing').waitFor();
  await go('shells');await page.locator('.shell-open').first().click();await page.getByRole('button',{name:/查看关联手札/}).click();assert.match(await entry(),/05$/);
  await page.reload();await page.locator('.fry-writing').waitFor();await back();await page.locator('.shell-expanded').waitFor();await go('study');await click('鱼苗成长手札');await click('翻开手札');await click('成长设置');
  if(process.env.FRY_MOM_FONT && process.env.FRY_DAD_FONT){
   await page.getByText('本机手写字体',{exact:true}).click();
   for(const [label,file] of [['爹地',process.env.FRY_DAD_FONT],['妈咪',process.env.FRY_MOM_FONT]]){
    const input=page.locator('.fry-form label').filter({hasText:label+' ·'});await input.locator('input').setInputFiles(file);await input.getByText(/已载入/).waitFor();
   }
   await page.reload();await page.locator('.fry-writing').waitFor();
   await page.waitForFunction(()=>['FryMomLocal','FryDadLocal'].every(f=>[...document.fonts].some(x=>x.family===f&&x.status==='loaded')));
   await page.evaluate(async()=>{window.freshFonts=await import('/assets/js/fry-local-fonts.js?offline-proof');});
   await context.setOffline(true);
   assert.deepEqual(await page.evaluate(async()=>Promise.all(freshFonts.fonts.map(freshFonts.restoreFont))),[true,true]);
   await context.setOffline(false);
   console.log('PASS 导入两份选定原文件、刷新重新载入、断网从 IndexedDB 加载字体');
  }
  assert.deepEqual(errors,[]);console.log('PASS 最新、日期跳转、表单及保存、连续返回、刷新、日历与拾贝回到来源');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
