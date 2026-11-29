/* Fresh contexts, synthetic IndexedDB records, local vendor fixtures; no private browser profile. */
const {chromium,webkit}=require('playwright');
const fs=require('node:fs/promises'),path=require('node:path');
const root=path.resolve(__dirname,'..'),origin='https://an-residence-test.invalid';
const vendors={'https://unpkg.com/vue@3/dist/vue.global.prod.js':'vue.js','https://cdn.jsdelivr.net/npm/marked/marked.min.js':'marked.js','https://cdn.jsdelivr.net/npm/dompurify@3.0.6/dist/purify.min.js':'purify.js','https://cdn.jsdelivr.net/npm/sortablejs@latest/Sortable.min.js':'sortable.js'};
const avatar=(bg,fg)=>'data:image/svg+xml;base64,'+Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="48" fill="${bg}"/><circle cx="48" cy="35" r="16" fill="${fg}"/><path d="M18 91c0-39 60-39 60 0" fill="${fg}"/></svg>`).toString('base64');
function syntheticFixture(){
 const data=require('./fixtures/full-backup-fixture.js')(),row=k=>data.records.find(r=>r.key===k).value;
 Object.assign(row('rp_hub_settings'),{apiKey:'',apiProviderKeys:{},imageGenKey:'',model:'gemini-3-pro-preview',qualityModel:'gemini-3-pro-preview',balancedModel:'claude-sonnet-4-5-20250929',fastModel:'deepseek-ai/DeepSeek-V3.1-Terminus',stream:true,immersiveMode:false,fontSize:17});
 Object.assign(row('rp_hub_chat_preferences_v2'),{selectedModelSlot:'quality',model:'gemini-3-pro-preview',qualityModel:'gemini-3-pro-preview',balancedModel:'claude-sonnet-4-5-20250929',fastModel:'deepseek-ai/DeepSeek-V3.1-Terminus',stream:true,immersiveMode:false,showMemoryCitations:false});
 row('rp_hub_characters')[0].avatar=avatar('#E7F0F7','#54778D');row('rp_hub_characters')[0].name='合成角色 A';row('rp_hub_characters')[1].avatar=avatar('#F0EBF6','#79658E');
 row('rp_hub_user').avatar=avatar('#FAEEF4','#B27996');row('rp_hub_user_profiles')[0].avatar=row('rp_hub_user').avatar;
 const userText='今天回来得早，想把晚饭做得慢一点。路过花店的时候，看到一束浅粉色的小花，就想着放在我们常坐的那张桌子上。你要是还在画画，不用着急收尾，我先去洗菜，等你一起吃饭。';
 const roleText='*他把画笔放进水杯，擦干手上的颜料，接过你怀里的花。窗外的海面还亮着，玻璃上映着两个人靠在一起的影子。*\n\n“花我来放，你先坐一会儿。今天不用赶时间，晚饭也不用做得特别丰盛，冰箱里有的就好。”\n\n他挽起袖口，把你留在门边的袋子提进厨房，又回过头来。桌上的花还没找好花瓶，他已经把最喜欢的那只玻璃杯洗净，稳稳地放在你手边。**“我想和你一起洗菜，一起等汤慢慢煮开。等吃完了，我们再把窗边那把椅子挪过来。”**[M3]';
 const chat=row('rp_hub_chat_char-a');chat[0]={id:'u-a',role:'user',isSelf:true,content:userText};chat[1]={id:'a-a',role:'assistant',isSelf:false,content:roleText,realTimeDisplay:{version:1,instant:Date.UTC(2026,10,29,10,24),zone:'Asia/Shanghai',offsetMinutes:480,localMinute:'2026-11-29T18:24'}};
 const branch=row('rp_hub_branches_char-a');branch.activeBranchId='main';branch.branches[0].name='我们的日常（合成主线）';branch.branches[1].name='如果那天没有下雨（合成）';branch.branches[1].parentId='main';branch.branches.push({id:'long-side',parentId:'main',name:'如果我们在另一片月光海岸相遇并决定一起慢慢长大的平行世界'});
 data.records.find(r=>r.key==='rp_hub_chat_char-a__branch__side').value=structuredClone(chat);
 data.records.push({key:'rp_hub_chat_char-a__branch__long-side',value:structuredClone(chat)},{key:'rp_hub_classic_memories_char-a__branch__long-side',value:[]});
 data.local=[{key:'rphub-appearance',value:'light'},{key:'rp_hub_visual_cottage_v1',value:JSON.stringify({version:1,scene:'studio',mode:'day'})},{key:'rp_hub_proactive_config_v1',value:JSON.stringify({enabled:false,intervalHours:2,dailyLimit:3})},{key:'roleplay_hub_update_id',value:'10226'}];
 return data;
}
async function launch(options={}){
 let siteRoot=options.sourceRoot?path.resolve(options.sourceRoot):options.baseline?path.resolve(root,options.baseline==='integrated'?'../RP-Hub-an-ui2':'../RP-Hub-opening-inline'):root;
 const engine=process.env.QA_ENGINE==='webkit'?webkit:chromium;
 const browser=await engine.launch(engine===chromium?{executablePath:process.env.RP_HUB_CHROMIUM,args:['--single-process','--no-zygote','--disable-crash-reporter']}:{});
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block',timezoneId:'Asia/Shanghai',...options.context}),blocked=[],errors=[],warnings=[];
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());if(vendors[url.href])return route.fulfill({contentType:'application/javascript',body:await fs.readFile(path.join(process.env.RP_HUB_VENDOR_DIR,vendors[url.href]))});
  if(url.origin==='https://cdn.tailwindcss.com')return route.fulfill({contentType:'application/javascript',body:await fs.readFile(process.env.RP_HUB_TAILWIND)});
  if(url.origin!==origin){blocked.push(url.origin+url.pathname);return route.fulfill({status:204});}
  if(url.pathname==='/seed')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Isolated synthetic fixture</title>'});
  const file=path.resolve(siteRoot,'.'+(url.pathname==='/'?'/index.html':url.pathname));if(!file.startsWith(siteRoot+path.sep))return route.abort();
  try{return route.fulfill({contentType:({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'})[path.extname(file)]||'application/octet-stream',body:await fs.readFile(file)});}catch{return route.fulfill({status:404});}
 });
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='warning'&&m.text().includes('[Vue warn]'))warnings.push(m.text());});
 await page.goto(origin+'/seed');await page.evaluate(async data=>{
  const r=indexedDB.open('RPHubDB',1);await new Promise((resolve,reject)=>{r.onupgradeneeded=()=>r.result.createObjectStore('store');r.onsuccess=resolve;r.onerror=reject;});await new Promise((resolve,reject)=>{const tx=r.result.transaction('store','readwrite');data.records.forEach(x=>tx.objectStore('store').put(x.value,x.key));tx.oncomplete=resolve;tx.onerror=reject;});r.result.close();data.local.forEach(x=>localStorage.setItem(x.key,x.value));
 },options.fixture||syntheticFixture());
 if(options.media){await page.evaluate(async base64=>{const r=indexedDB.open('RPHubLocalOpening',1);await new Promise((ok,no)=>{r.onupgradeneeded=()=>r.result.createObjectStore('media');r.onsuccess=ok;r.onerror=no;});await new Promise((ok,no)=>{const tx=r.result.transaction('media','readwrite');tx.objectStore('media').put({version:1,blob:new Blob([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],{type:'video/mp4'}),duration:3.03},'/');tx.oncomplete=ok;tx.onerror=no;});r.result.close();},options.media.toString('base64'));}
 await page.goto(origin+'/index.html');await page.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?._container?._vnode?.component?.proxy?.startupChatReady,{},{timeout:20000});
 return {browser,context,page,errors,warnings,blocked,useCandidate:()=>{siteRoot=root;}};
}
const appEval=(page,fn,arg)=>page.evaluate(({code,arg})=>{const app=document.querySelector('#app').__vue_app__._container._vnode.component.proxy;return Function('app','arg','return ('+code+')(app,arg)')(app,arg);},{code:fn.toString(),arg});
module.exports={launch,syntheticFixture,appEval,origin,root};
