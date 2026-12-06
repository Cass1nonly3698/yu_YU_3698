const {test}=require('node:test');
const assert=require('node:assert/strict');
const {IDBFactory}=require('fake-indexeddb');
const C=require('../assets/js/couple-calendar.js');
const fixture=require('./fixtures/full-backup-fixture.js');
const vault=require('../assets/js/full-backup.js');
global.window={CoupleCalendar:C};
require('../assets/js/calendar-chat.js');
const Chat=window.CoupleCalendarChat;
const owner='char-a';
const base={title:'家庭纪念日',category:'纪念日',date:'2022-12-10',time:'',zone:'',timing:'时间待定',status:'已约定',note:'年度约定'};
function put(data,cmd,meta={}) {return C.append(data,owner,cmd,meta).change;}
function add(data,over={},annual=false) {return put(data,{scope:'create',annual,value:{...base,...over}});}
function view(data,id,year=2026){return C.occurrence(C.index(data,owner).get(id),year);}
function change(data,event,scope,year,value){return put(data,{id:event,scope,year,value,rev:view(data,event,year).rev});}
test('补录、无日期与仅知日期分别保存；发生日与录入时间独立',()=>{
 const d=C.empty(),e=add(d);assert.ok(new Date(e.at).getUTCFullYear()>2022);
 add(d,{title:'去海边',date:'',timing:'日期待定'});
 assert.equal(Chat.search(d,owner,{undated:true},'2026-12-01').results[0].date,'');
 assert.equal(Chat.search(d,owner,{name:'纪念日'},'2026-12-01').results[0].date,'2022-12-10');
 assert.equal(C.validate(d),d);
});
test('年度规则、某年改期/备注/完成及未来变更分别保存；到期不视为发生',()=>{
 const d=C.empty(),id=add(d,{},true).event;
 change(d,id,'year',2025,{date:'2025-12-11',status:'已完成',note:'一起看展'});
 change(d,id,'year',2027,{note:'已约在海边'});
 change(d,id,'future',2026,{date:'2026-12-12',note:'提前一天订座'});
 change(d,id,'year',2028,{status:'已取消'});
 assert.deepEqual([2024,2025,2026,2027,2028,2029].map(y=>{const i=view(d,id,y);return [i.date,i.status,i.note]}),[
 ['2024-12-10','已约定','年度约定'],['2025-12-11','已完成','一起看展'],['2026-12-12','已约定','提前一天订座'],
 ['2027-12-12','已约定','已约在海边'],['2028-12-12','已取消','提前一天订座'],['2029-12-12','已约定','提前一天订座']]);
 assert.equal(C.validate(d),d);
});
test('闰日规则不编造周年日期',()=>{
 const d=C.empty(),e=add(d,{date:'2024-02-29'},true);
 assert.equal(view(d,e.event,2025),null);assert.equal(view(d,e.event,2028).date,'2028-02-29');
});
test('不同事项独立撤销，同事项后续修改阻止覆盖，日志可追查',()=>{
 const d=C.empty(),a=add(d),b=add(d,{title:'其他安排'});
 const after=change(d,a.event,'single',0,{status:'已取消'});
 assert.throws(()=>put(d,{scope:'undo',id:a.event,rev:a.id,target:a.id}),/后续/);
 put(d,{scope:'undo',id:b.event,rev:b.id,target:b.id});assert.equal(view(d,b.event),null);
 put(d,{scope:'undo',id:a.event,rev:after.id,target:after.id});assert.equal(view(d,a.event).status,'已约定');
 assert.equal(C.validate(d),d);
});
test('只读清单包括今天至第七天，排除待确认、已完成和其他角色',()=>{
 const d=C.empty(); for(const [date,title,status] of [['2026-11-30','昨天','已约定'],['2026-12-01','今天','已约定'],['2026-12-08','边界','已约定'],['2026-12-09','超出','已约定'],['2026-12-02','待确认事项','待确认'],['2026-12-02','完成事项','已完成']])add(d,{date,title,status});
 C.append(d,'char-b',{scope:'create',value:{...base,date:'2026-12-01',title:'其他角色私事'}},{});
 const {prompt}=Chat.calendarContext(d,owner,{localMinute:'2026-12-01T23:59'},'吃饭','');
 assert.match(prompt,/边界/); assert.doesNotMatch(prompt,/昨天|超出|待确认事项|完成事项|其他角色私事/);
});
test('不确定/假设不能直接写入，同名异日需澄清，重复发送不再添加',()=>{
 const d=C.empty(),ctx={owner,today:'2026-12-04',zone:'Asia/Shanghai',source:'u1',text:'请帮我记下明天的遂遂检查'};
 const args={action:'create',title:'遂遂检查',date:'2026-12-05'};
 const p=Chat.proposal(d,ctx,args);assert.equal(p.direct,true);
 C.append(d,owner,p.cmd,{by:'character',source:'u1',request:p.request});
 assert.ok(Chat.proposal(d,ctx,args).prior);
 assert.throws(()=>Chat.proposal(d,{...ctx,text:'要不我们明天去检查？'},args),/询问/);
 assert.equal(Chat.proposal(d,{...ctx,source:'u2',text:'如果成行，帮我记下明天的午餐'},{...args,title:'午餐'}).direct,false);
 add(d,{title:'遂遂检查',date:'2026-12-08'});
 assert.throws(()=>Chat.proposal(d,ctx,{action:'edit',target:'遂遂检查',status:'已完成'}),/同名/);
 assert.equal(Chat.offWorld('还记得夜船里的约定吗',[{id:'side',name:'夜船'}]),true);
});
async function env(implementation=vault){
 const idb=new IDBFactory(),settings=new Map(),storage={getItem:k=>settings.get(k)??null,setItem:(k,v)=>settings.set(k,v),removeItem:k=>settings.delete(k)};
 const db=await new Promise((res,rej)=>{const r=idb.open('RPHubDB',1);r.onupgradeneeded=()=>r.result.createObjectStore('store');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});
 const state={}; const api=implementation.create({indexedDB:idb,crypto,localStorage:storage,locks:{request:async(k,o,fn)=>fn({})},estimate:async()=>null,
 failpoint:async step=>{if(step===state.stop)throw Object.assign(new Error('synthetic interruption'),{code:'SIMULATED_CRASH'});}});
 return {db,api,idb,state};
}
test('IndexedDB 原子提交、并发去重、恢复门禁、提交失败零成功',async()=>{
 const {db}=await env(),cmd={scope:'create',value:base},settings={by:'character',source:'u1',request:'u1/create/event'};
 const pair=await Promise.all([C.write(db,owner,cmd,settings),C.write(db,owner,cmd,settings)]);
 assert.equal(pair.filter(i=>i.duplicate).length,1);
 await assert.rejects(C.write(db,owner,cmd,{...settings,request:'u2/create/event'}),/已经存在/);
 await assert.rejects(C.write(db,owner,cmd,{},()=>false),/变化/);
 global.localStorage={getItem:()=>true};try{await assert.rejects(C.write(db,owner,cmd),/恢复/);}finally{delete global.localStorage;}
 assert.equal((await C.read(db)).changes.length,1);db.close();
});
test('加密、解密、非破坏预检、旧包与完整恢复覆盖年度例外和审计记录',async()=>{
 const source=await env(),target=await env(),pass='calendar-synthetic-secret';
 const old=await source.api.backup(pass);
 const create=await C.write(source.db,owner,{scope:'create',annual:true,value:base});
 const id=create.change.event;
 await C.write(source.db,owner,{scope:'year',id,rev:create.change.id,year:2027,value:{note:'SYNTHETIC-PRIVATE-NOTE',status:'已取消'}});
 const saved=await source.api.backup(pass);assert.equal(saved.counts.calendarItems,1);assert.equal(saved.counts.calendarChanges,2);assert.ok(!saved.text.includes('PRIVATE-NOTE'));
 const archive=await target.api.decrypt(saved.text,pass),plan=await target.api.preflight(archive);
 assert.equal((await C.read(target.db)).changes.length,0);
 await target.api.restore(plan,pass,{planDigest:plan.planDigest});
 assert.deepEqual(await C.read(source.db),await C.read(target.db));
 const oldPlan=await target.api.preflight(await target.api.decrypt(old.text,pass));assert.equal(oldPlan.changes.length,0);
 const bad=structuredClone(archive.data);bad.records[0].value.changes[1].event='not-found';assert.throws(()=>vault.validate(bad));
 const unknown=fixture();unknown.records.push({key:'rp_hub_unrelated',value:{}});assert.throws(()=>vault.validate(unknown));
 source.db.close();target.db.close();
});

test('补录已发生的周年只完成该年，往后的规则和已有单年安排分别生效',()=>{
 const d=C.empty(),id=add(d,{status:'已完成',note:'当年带了花'},true).event;
 assert.equal(view(d,id,2022).status,'已完成');assert.equal(view(d,id,2023).status,'已约定');assert.equal(view(d,id,2023).note,'');
 change(d,id,'future',2028,{note:'原先的计划'});change(d,id,'year',2029,{note:'该年单独安排'});
 change(d,id,'future',2027,{note:'新的共同计划'});
 assert.deepEqual([2022,2026,2027,2028,2029].map(y=>view(d,id,y).note),['当年带了花','','新的共同计划','新的共同计划','该年单独安排']);
 assert.equal(C.validate(d),d);
});
test('日期待定事项补日期不编造钟点，否定指令不能写入',()=>{
 const d=C.empty(),id=add(d,{title:'看海',date:'',timing:'日期待定'}).event;
 const ctx={owner,today:'2026-12-04',zone:'Asia/Shanghai',source:'u1',text:'请把看海改到明天'};
 const plan=Chat.proposal(d,ctx,{action:'edit',id,date:'2026-12-05'});
 assert.equal(plan.direct,true);assert.equal(plan.cmd.value.timing,'时间待定');assert.equal(plan.cmd.value.date,'2026-12-05');assert.equal(plan.cmd.value.time,'');
 assert.throws(()=>Chat.proposal(d,{...ctx,text:'不要帮我记明天的看海'},{action:'create',title:'看海',date:'2026-12-05'}));
});
test('日历恢复写入后中断，两条恢复路径均能核对完整日志',async()=>{
 const pass='synthetic-backup-calendar',source=await env();
 await C.write(source.db,owner,{scope:'create',annual:true,value:base});
 const backup=await source.api.backup(pass);
 for(const mode of ['rollback','resume']){
  const target=await env();await C.write(target.db,owner,{scope:'create',value:{...base,title:'恢复前的约定'}});
  const before=await C.read(target.db);
  const plan=await target.api.preflight(await target.api.decrypt(backup.text,pass));
  target.state.stop='after-main';
  await assert.rejects(target.api.restore(plan,pass,{planDigest:plan.planDigest,replaceConflicts:true}),{code:'SIMULATED_CRASH'});
  assert.ok(target.api.pending());target.state.stop='';
  const recovery=await target.api.recover(pass,mode==='rollback'?'rollback':undefined);
  assert.equal(recovery.status,mode==='rollback'?'rolled-back':'verified');
  assert.deepEqual(await C.read(target.db),mode==='rollback'?before:await C.read(source.db));
  assert.equal(target.api.pending(),null);target.db.close();
 }
 source.db.close();
});
test('正式旧版生成的备份与独立兼容回退版均可实测往返',{skip:!process.env.CALENDAR_COMPAT_DIR},async()=>{
 const path=require('node:path'),dir=process.env.CALENDAR_COMPAT_DIR,pass='synthetic-calendar-password';
 const old=await env(require(path.join(dir,'old/full-backup.js')));
 const compat=await env(require(path.join(dir,'compat/full-backup.js'))),source=await env();
 const oldBackup=await old.api.backup(pass);
 await C.write(source.db,owner,{scope:'create',annual:true,value:base});
 const snapshot=await C.read(source.db),archive=await source.api.backup(pass);
 const oldPlan=await source.api.preflight(await source.api.decrypt(oldBackup.text,pass));
 await source.api.restore(oldPlan,pass,{planDigest:oldPlan.planDigest});
 assert.deepEqual(await C.read(source.db),snapshot);
 const plan=await compat.api.preflight(await compat.api.decrypt(archive.text,pass));
 await compat.api.restore(plan,pass,{planDigest:plan.planDigest});
 assert.deepEqual(await C.read(compat.db),snapshot);
 const exported=await compat.api.backup(pass);
 assert.equal((await source.api.preflight(await source.api.decrypt(exported.text,pass))).changes.length,0);
 for(const e of [old,compat,source])e.db.close();
});
test('重新生成换名不能二次创建，错误年份及未授权清空备注必须确认',()=>{
 const d=C.empty(),ctx={owner,today:'2026-12-04',zone:'Asia/Shanghai',source:'u1',text:'帮我记下明天到海边散步'};
 const first=Chat.proposal(d,ctx,{action:'create',title:'到海边散步',date:'2026-12-05'});
 C.append(d,owner,first.cmd,{by:'character',source:'u1',request:first.request});
 assert.throws(()=>Chat.proposal(d,ctx,{action:'create',title:'海边散步',date:'2026-12-05'}),/已记录/);
 const annual=add(d,{},true);
 const edit={action:'edit',year:2027,scope:'year',id:annual.event,note:'订蛋糕'};
 const modify={...ctx,source:'u2',text:'请帮我记下今年家庭纪念日的备注：订蛋糕'};
 assert.equal(Chat.proposal(d,modify,edit).direct,false);
 assert.equal(Chat.proposal(d,modify,{...edit,year:2026}).direct,true);
 assert.equal(Chat.proposal(d,modify,{...edit,year:2026,note:''}).direct,false);
});
test('含糊周次、夜晚及单方面提议均不能被模型补成确定约定',()=>{
 const d=C.empty(),ctx={owner,today:'2026-12-04',zone:'Asia/Shanghai',source:'u3',text:'帮我记下下周一起散步'};
 let p=Chat.proposal(d,ctx,{action:'create',title:'一起散步',date:'2026-12-10',time:'19:00'});
 assert.deepEqual([p.cmd.value.date,p.cmd.value.time,p.direct],['','',false]);
 p=Chat.proposal(d,{...ctx,text:'帮我记下明天晚上一起散步'},{action:'create',title:'一起散步',date:'2026-12-05',time:'21:30'});
 assert.deepEqual([p.cmd.value.date,p.cmd.value.time,p.cmd.value.timing,p.direct],['2026-12-05','','时间待定',false]);
 p=Chat.proposal(d,{...ctx,text:'我建议明天一起散步，帮我记下这个想法'},{action:'create',title:'一起散步',date:'2026-12-05'});
 assert.equal(p.direct,false);assert.equal(d.changes.length,0);
});

test('日期待定提示只在相关话题出现，取消后查询与提示同步排除，撤销后可读',()=>{
 const data=C.empty(),day='2026-12-03',stamp={localMinute:day+'T16:20'};
 const first=add(data,{title:'挑相框',date:'',timing:'日期待定'});
 const prompt=text=>Chat.calendarContext(data,owner,stamp,text,'').prompt;
 assert.ok(prompt('挑相框哪天去').includes('挑相框'));
 assert.ok(!prompt('晚上吃豆腐').includes('挑相框'));
 assert.ok(!prompt('理发预约是哪天？').includes('挑相框'));
 assert.ok(!Chat.calendarContext(data,owner,stamp,'挑相框先放一放','挑相框定在哪天？').prompt.includes('挑相框'));
 const changed=change(data,first.event,'single',0,{...first.value,status:'已取消'});
 assert.equal(Chat.search(data,owner,{undated:true},day).count,0);
 assert.equal(Chat.search(data,owner,{name:'相框'},day).count,0);
 assert.ok(!prompt('挑相框哪天去').includes('挑相框'));
 put(data,{scope:'undo',id:first.event,target:changed.id,rev:changed.id});
 assert.equal(Chat.search(data,owner,{undated:true},day).count,1);
});
