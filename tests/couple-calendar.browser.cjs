/* Isolated browser, local fixtures only. All model traffic is answered in this process. */
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path');
const {launch,syntheticFixture,appEval}=require('./residence-harness.cjs');
const output=process.env.CALENDAR_QA_OUTPUT;
const pass=[],requests=[];
async function main(){
 const fixture=syntheticFixture();
 fixture.records.find(r=>r.key==='rp_hub_memory_settings').value.enabled=false;
 const {browser,page,context,errors,blocked}=await launch({fixture});
 const visit=v=>appEval(page,(a,v)=>a.openResidenceEntry(v),v);
 const rows=()=>appEval(page,async a=>(await CoupleCalendar.read(a.calendarDatabase())).changes);
 const date='2026-12-04';
 const png=async name=>{if(output)await page.screenshot({path:path.join(output,name+'.png'),animations:'disabled'});};
 try{
  await page.clock.setFixedTime(new Date('2026-12-04T04:00:00Z'));
  await visit('study');await page.getByRole('button',{name:'打开夫妻日历'}).click();
  await page.getByRole('button',{name:'＋ 新增约定'}).click();
  await page.getByLabel('事项名称').fill('一起看海');await page.getByLabel('事项日期').fill('2026-12-04');
  await page.getByLabel('时间安排').selectOption('全天');await page.getByRole('button',{name:'保存约定'}).click();
  await page.getByRole('button',{name:/一起看海/}).waitFor();
  async function add(title,timing,eventDate='',kind='家庭事项',note='') {
   await page.getByRole('button',{name:'＋ 新增约定'}).click();
   await page.getByLabel('事项名称').fill(title);await page.getByLabel('类别').selectOption(kind);
   await page.getByLabel('时间安排').selectOption(timing);
   if(eventDate)await page.getByLabel('事项日期').fill(eventDate);
   if(kind==='纪念日')await page.getByLabel('每年重复').check();
   if(timing==='具体时间')await page.getByLabel('时间',{exact:true}).fill('14:30');
   await page.getByLabel('备注').fill(note);await page.getByRole('button',{name:'保存约定'}).click();
   await page.locator('.cal-form').waitFor({state:'hidden'});
  }
  await add('遂遂的家庭检查','具体时间',date,'家庭事项','带上上次的记录');
  await add('挑相框','日期待定','','未来安排');
  await add('相遇纪念日','时间待定','2022-12-10','纪念日','我们一起定下的日子');
  await page.getByRole('button',{name:'今天',exact:true}).click();
  await png('01-月历与当天安排');
  assert.equal(await page.locator('.cal-item').count(),3);
  await page.getByRole('button',{name:'2026-12-10 有安排',exact:true}).click();
  await page.getByRole('button',{name:/相遇纪念日/}).click();
  await page.getByLabel('备注').fill('今年一起去看展');await page.getByRole('button',{name:'保存约定'}).click();
  await page.getByRole('button',{name:/相遇纪念日/}).click();await png('02-年度约定编辑');
  await page.getByLabel('修改范围').selectOption('future');
  assert.equal(await page.getByLabel('备注').inputValue(),'我们一起定下的日子');
  await page.getByRole('button',{name:'取消编辑'}).click();
  assert.equal(await page.locator('.cal-history,.cal-change').count(),0);
  await page.getByRole('button',{name:/相遇纪念日/}).click();
  await page.getByRole('button',{name:'取消本次约定'}).click();
  await page.getByText('已取消本次约定',{exact:false}).first().waitFor();
  assert.equal(await page.locator('.cal-item').filter({hasText:'相遇纪念日'}).count(),0);
  await page.getByRole('button',{name:'撤销',exact:true}).click();
  await page.getByRole('button',{name:/相遇纪念日/}).waitFor();
  for(const w of [320,390,430]){
   await page.setViewportSize({width:w,height:844});
   assert.equal(await page.locator('.family-calendar').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  }
  await page.setViewportSize({width:390,height:844});
  const colors=await page.locator('.family-calendar').evaluate(el=>{
   const html=document.documentElement,original=html.dataset.appTheme;
   html.dataset.appTheme='dark';
   const colors=[getComputedStyle(el).getPropertyValue('--cal-card').trim(),getComputedStyle(el.querySelector('h1')).color];
   if(original)html.dataset.appTheme=original;else delete html.dataset.appTheme;
   return colors;
  });
  assert.deepEqual(colors,['#263643','rgb(224, 235, 243)']);
  await page.getByRole('button',{name:'返回上一页'}).click();await page.getByRole('button',{name:'打开夫妻日历'}).waitFor();
  pass.push('书房入口、手工新增、待定日期、年度编辑与确认范围、撤销冲突、320/390/430px');
  await page.reload();await page.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?._container._vnode.component.proxy.startupChatReady);
  assert.equal((await rows()).length,7);
  let pending=null,received=null,serial=0;
  const api='https://calendar-model.invalid';
  await context.route(api+'/**',async route=>{
   const req=route.request();
   if(!req.url().endsWith('/chat/completions'))return route.fulfill({json:{data:[]}});
   const body=req.postDataJSON();
   requests.push(body);
   let msg={role:'assistant',content:'今天的约定我们一起来记。'};
   if(pending){
    const queued=pending;pending=null;
    const use=typeof queued==='function'?await queued():queued;
    msg={role:'assistant',content:null,tool_calls:[{id:'mock-'+(++serial),type:'function',function:{name:use.name,arguments:JSON.stringify(use.args)}}]};
   }else{
    const result=body.messages.findLast(m=>m.role==='tool' && m.tool_call_id?.startsWith('mock-'));
    if(result)received=JSON.parse(result.content);
   }
   await route.fulfill({json:{model:body.model,choices:[{index:0,finish_reason:msg.tool_calls?'tool_calls':'stop',message:msg}],usage:{prompt_tokens:500,completion_tokens:30}}});
  });
  await appEval(page,(a,url)=>{Object.assign(a.settings,{apiUrl:url,apiKey:'synthetic-calendar',model:'calendar-mock',stream:false,preventTruncation:false,uiTemplateEnabled:false,activeToolAggressiveness:'adaptive'});},api);
  const send=async(text,name,args)=>{
   const before=requests.length;received=null;pending=typeof name==='function'?name:name?{name,args}:null;
   await appEval(page,async(a,text)=>{a.userInput=text;await a.sendMessage();},text);
   await page.waitForFunction(()=>!document.querySelector('#app').__vue_app__._container._vnode.component.proxy.isConversationBusy);
   assert.ok(requests.length>before,'expected synthetic request');
   return requests[before];
  };
  const find='family_calendar_find',record='family_calendar_record';
  const prepare=(title,relative)=>async()=>{
   const source=await appEval(page,a=>String(a.chatHistory.findLast(m=>m.role==='user').id));
   return {name:'family_calendar_propose',args:{title,proposal:source,agreement:source,...(relative?{dateSource:source,dateQuote:relative}:{})}};
  };
  const first=await send('今天我们有什么安排？',find,{from:date,to:date});
  assert.ok(first.tools.some(t=>t.function.name===find));
  assert.ok(first.messages.some(m=>typeof m.content==='string' && m.content.includes('未来七天截至 2026-12-11') && m.content.includes('遂遂的家庭检查')));
  assert.equal(received.results[0].count,2);
  await send('查一下 2022-12-10 的日历',find,{from:'2022-12-10',to:'2022-12-10'});assert.equal(received.results[0].results[0].title,'相遇纪念日');
  await send('挑相框什么时候去？',find,{name:'挑相框'});assert.equal(received.results[0].results[0].timing,'日期待定');
  pass.push('主线真实组包、今日及未来七天、按历史日期和事项名查询');
  const shoreCandidate=prepare('到海边散步','明天');
  await send('帮我记下明天到海边散步。',shoreCandidate);
  assert.match(received.results[0].state,/确认/);
  assert.equal((await rows()).filter(c=>c.by==='character').length,0);
  await page.locator('.cal-receipt').last().getByRole('button',{name:'确认写入日历'}).click();
  await page.locator('.cal-receipt').last().getByText(/已新增/).waitFor();
  assert.equal((await rows()).filter(c=>c.by==='character').length,1);
  await page.waitForFunction(()=>{
   const el=[...document.querySelectorAll('.cal-receipt')].at(-1), scroller=el?.closest('.cottage-message-scroll');
   if(!el || !scroller)return false;
   const r=el.getBoundingClientRect();
   if(r.top<70 || r.bottom>window.innerHeight-200) {
    scroller.scrollBy({top:r.top-230,behavior:'instant'});
    return false;
   }
   const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
   return el.contains(hit) && el.closest('.scroll-reveal-container')?.classList.contains('reveal-active');
  });
  await page.evaluate(async()=>{await Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));});
  await png('04-主线共同记录');
  pending=shoreCandidate;received=null;
  const count=requests.length, regenerationCall='mock-'+(serial+1);
  const regenerated=page.waitForResponse(resp=>resp.url().startsWith(api) && resp.url().endsWith('/chat/completions') &&
    resp.request().postDataJSON().messages.some(m=>m.role==='tool' && m.tool_call_id===regenerationCall),{timeout:15000});
  await appEval(page,async a=>{await a.regenerateMessage(a.chatHistory.length-1);a.handleConfirm();});
  await regenerated;
  await page.waitForFunction(()=>!document.querySelector('#app').__vue_app__._container._vnode.component.proxy.isConversationBusy && document.querySelector('.cal-receipt'));
  assert.ok(requests.length>=count+2);assert.equal((await rows()).filter(c=>c.by==='character').length,1);
  assert.match(received.results[0].state,/已新增|已写入|已保存/);
  const added=(await rows()).find(c=>c.by==='character');
  await send('请把到海边散步改到后天。',record,{action:'edit',id:added.event,target:'到海边散步',date:'2026-12-06'});
  assert.match(received.results[0].state,/已修改/);
  await page.locator('.cal-receipt').last().getByRole('button',{name:'撤销这次修改'}).click();
  await page.locator('.cal-receipt').last().getByText(/已撤销/).waitFor();
  pass.push('原生工具新增与改期、真实提交标记、重新生成去重及聊天内撤销');
  const before=(await rows()).length;
  const hypothetical=await send('如果明天去画室，要不要记个约定？');
  assert.notEqual(hypothetical.tool_choice,'required');assert.equal((await rows()).length,before);
  await send('我们商量好一起吃午饭啦，日历里可以留个位置。',prepare('一起吃午饭'));
  assert.match(received.results[0].state,/确认/);assert.equal((await rows()).length,before);
  await page.locator('.cal-receipt').last().getByRole('button',{name:'确认写入日历'}).click();
  await page.locator('.cal-receipt').last().getByText(/已新增/).waitFor();
  assert.equal((await rows()).length,before+1);
  await page.evaluate(()=>{
   const put=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(value,key){
    if(key===CoupleCalendar.key){IDBObjectStore.prototype.put=put;throw new DOMException('测试配额已满','QuotaExceededError');}
    return put.apply(this,arguments);
   };
  });
  await send('帮我记下明天去画展。',prepare('去画展','明天'));
  assert.equal(received.status,'error');assert.equal((await rows()).length,before+1);
  assert.equal(await page.locator('.cal-receipt').filter({hasText:'去画展'}).count(),0);
  pass.push('模拟配额耗尽的实际写入失败，数据库和聊天成功回执均为零新增');
  const world=await send('平行世界里我们定好了去检查，把那段番外记到日历里。');
  assert.ok(!world.tools?.some(t=>t.function.name.startsWith('family_calendar')));
  await appEval(page,async a=>a.switchStoryBranch('side'));
  const side=await send('帮我记下明天的主线日程。');
  assert.ok(!side.tools?.some(t=>t.function.name.startsWith('family_calendar')));
  assert.ok(!JSON.stringify(side.messages).includes('带上上次的记录'));
  assert.equal((await rows()).length,before+1);
  await appEval(page,async a=>{await a.switchStoryBranch('main');await a.createStoryBranch(a.chatHistory.findLastIndex(m=>m.role==='assistant' && m.calendarActions?.length));});
  const fork=await appEval(page,a=>({id:a.activeStoryBranchId,actions:a.chatHistory.some(m=>m.calendarActions?.length),
     calendarTools:a.chatHistory.some(m=>m.toolCalls?.some(t=>t.toolType==='family-calendar'))}));
  assert.ok(fork.id!=='main' && fork.id!=='side');assert.equal(fork.actions,false);assert.equal(fork.calendarTools,false);
  assert.equal((await rows()).length,before+1);
  pass.push('假设零写入、确认卡、主线引用番外与支线隔离、新建分支隔离日历回执、重开资料留存');
  assert.deepEqual(errors,[]);assert.ok(!blocked.some(url=>url.startsWith(api)));
  console.log(JSON.stringify({pass,requests:requests.length,errors,paid:0},null,2));
 }finally{await browser.close();}
}
main().catch(err=>{console.error(err);process.exitCode=1;});
