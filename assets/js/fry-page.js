import {fonts,restoreFont,importFont} from './fry-local-fonts.js';
import {dataUrls,displayPart} from './shell-snapshot.js';
const {ref,computed,watch,nextTick,onBeforeUnmount}=Vue;
const J=window.FryJournal;
const fields=[
    ['weight','小胖鱼体重','g'],['length','小尾巴长度','cm'],['tint','尾鳍伴彩'],
    ['nest','小鱼窝'],['toy','阿贝贝'],['weightRate','每日体重增长','g'],['lengthRate','每日尾巴增长','cm']
];
export default {
 props:{owner:String,allowed:Boolean,clock:Function,database:Function,route:Object,shellItems:Array},emits:['back','position'],
 setup(p,{emit}){
    const book=ref(null),cover=ref(false),loaded=ref(false),edit=ref(null),err=ref(''),busy=ref(false),focus=ref(''),notice=ref(''),linked=ref([]),doc=ref([]),choices=ref([]);
    const scroller=ref(null), fontStatus=ref({}), fontPending=ref({});
    // Start the card font on the cover, before the first measurements are painted.
    document.fonts?.load('21px FryBoard', '0123456789. gcm').catch(()=>{});
    for(const font of fonts){
        fontPending.value[font.slot]=true;
        restoreFont(font).then(ok=>fontStatus.value[font.slot]=ok?'已载入':'待导入')
            .catch(()=>fontStatus.value[font.slot]='读取失败，可重新导入')
            .finally(()=>fontPending.value[font.slot]=false);
    }
    async function chooseFont(font,event){
        const input=event.target,file=input.files[0];
        if(!file || fontPending.value[font.slot])return;
        fontPending.value[font.slot]=true;
        try{await importFont(font,file);fontStatus.value[font.slot]='已载入';}
        catch(error){fontStatus.value[font.slot]=error.message;}
        finally{input.value='';fontPending.value[font.slot]=false;}
    }
    const entries=computed(()=>(book.value?.entries||[]).slice().sort((a,b)=>a.day.localeCompare(b.day)||a.at-b.at));
    const entry=computed(()=>entries.value.find(x=>x.id===focus.value));
    const dadReceipt=computed(()=>entry.value && book.value?.receipts.findLast(r=>r.entry===entry.value.id && r.note && !r.undone));
    async function undoDad(){
        const receipt=dadReceipt.value;
        if(receipt && await commit({op:'undo-dad',request:receipt.request,id:receipt.entry,rev:receipt.rev}))
            notice.value='已撤销这次爹地留言';
    }
    const pageIndex=computed(()=>entries.value.findIndex(x=>x.id===focus.value));
    const today=()=>p.clock().display.localMinute.slice(0,10);
    const library=computed(()=>book.value?.rules.filter(r=>r.day<=(edit.value?.day||today())&&r.patch.phrases).sort((a,b)=>a.day.localeCompare(b.day)).at(-1)?.patch.phrases||J.phrases);
    const state=computed(()=>entry.value?.snapshot||J.snapshot(book.value,today()));
    const finColor=computed(()=>{
        const tint=state.value.tint.trim();
        if(/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(tint))return tint;
        const hues={粉:'#eea5b8',红:'#bf525c',紫:'#b49ac5',蓝:'#8ab6cf',绿:'#a0bea0',金:'#d5b572',橙:'#e4ac82',银:'#babdc6'};
        const hue=tint.match(/[粉红紫蓝绿金橙银]/g)?.at(-1);
        return hues[hue]||'#d4cfc9';
    });
    const permitted=()=>!!(p.allowed&&p.owner);
    let generation=0,mediaRead=0,alive=true,startTouch=null;
    async function refresh(initial=false){
        const n=++generation,owner=p.owner;
        if(!permitted()){book.value=null;loaded.value=true;edit.value=null;linked.value=[];doc.value=[];return;}
        try{
            const d=await J.read(p.database());if(!alive||n!==generation||owner!==p.owner||!permitted())return;
            const b=J.bookFor(d,owner)||J.newBook(owner);book.value=b;
            if(initial){
                const dated=entries.value.find(x=>x.id===p.route.entry)||entries.value.find(x=>x.day===p.route.day);
                cover.value=p.route.cover!==false;
                select(dated?.id||entries.value[0]?.id||'');
            }
            else if(!entry.value)focus.value=entries.value[0]?.id||'';
        }catch(e){err.value=e.message;}finally{if(n===generation)loaded.value=true;}
    }
    watch(()=>[p.owner,p.allowed],()=>{loaded.value=false;refresh(true);},{immediate:true});
    watch([loaded,cover,focus],()=>{
        if(loaded.value && permitted())emit('position',{entry:focus.value,cover:cover.value});
    },{flush:'post'});
    const effective=computed(()=>{
        const day=edit.value?.day;
        if(!J.date(day))return {};
        const value=J.snapshot(book.value,day);
        for(const r of (book.value?.rules||[]).filter(r=>r.day<=day).sort((a,b)=>a.day.localeCompare(b.day)))
            for(const k of ['lengthRate','weightRate'])if(Object.hasOwn(r.patch,k))value[k]=r.patch[k];
        return value;
    });
    function scrollToTop(){nextTick(()=>{if(scroller.value)scroller.value.scrollTop=0;});}
    function select(id){focus.value=id;edit.value=null;doc.value=[];notice.value='';scrollToTop();}
    function openCover(){cover.value=true;doc.value=[];scrollToTop();}
    watch(()=>[entry.value?.id,entry.value?.rev,p.allowed],async()=>{
        const id=++mediaRead;linked.value=[];doc.value=[];
        if(!entry.value?.links.length||!permitted())return;
        const ids=entry.value.links;try{const m=await J.read(p.database(),J.mediaKey);
            if(alive&&id===mediaRead)linked.value=m.items.filter(x=>ids.includes(x.id));}catch(e){err.value=e.message;}
    },{immediate:true});
    async function showLink(item){
        const n=++mediaRead;try{const m=await J.read(p.database(),J.mediaKey);
            if(alive&&n===mediaRead&&permitted()){
                const urls=dataUrls(Object.fromEntries(item.refs.map(id=>[id,m.pool[id]])));
                doc.value=[item.context,item.reply].filter(Boolean).map(x=>displayPart(x,urls,17));
            }
        }catch(e){err.value=e.message;}
    }
    async function commit(action){
        if(busy.value||!permitted())return false;
        busy.value=true;err.value='';const owner=p.owner;
        try{const r=await J.write(p.database(),{owner,world:'main',by:'mom',guard:()=>alive&&p.allowed&&p.owner===owner},action);
            if(!alive||owner!==p.owner||!p.allowed)return false;
            if(r.id && (action.op!=='create'||!entry.value))focus.value=r.id; edit.value=null;await refresh();return true;
        }catch(e){err.value=e.message;await refresh();return false;}finally{busy.value=false;}
    }
    const spacingUndo=ref(null);
    watch(()=>[p.owner,p.allowed,focus.value],()=>{spacingUndo.value=null;});
    function openSpacing(){
        const e=entry.value, notes=e?.notes.filter(n=>n.by==='dad')||[];
        const rs=book.value.receipts.filter(r=>r.entry===e?.id&&r.note===notes[0]?.id&&!r.undone);
        if(notes.length!==1||notes[0].edited||rs.length!==1||!['create','append'].includes(rs[0].op)||
            entries.value.filter(x=>x.day===e.day||x.id===e.id).length!==1){
            notice.value='无法唯一核对这篇的爹地原稿，未改动。';return;
        }
        const parts=J.gapParts(notes[0].text);
        if(parts.length<3){notice.value='这段没有连续空行，原文未改动。';return;}
        form('spacing',notes[0]);
        const gaps=parts.filter((_,i)=>i%2).map(s=>s.match(/\r\n?|\n/g).length-1);
        Object.assign(edit.value,{day:e.day,original:notes[0].text,receipt:rs[0].request,parts,gaps,cuts:gaps.map(()=>0),preview:''});
    }
    async function applySpacing(undo=false){
        const f=undo?spacingUndo.value:edit.value;
        if(!f||busy.value||f.id!==entry.value?.id)return;
        if(!undo&&!f.preview){f.preview=J.formatGaps(f.original,f.cuts);scrollToTop();return;}
        const {id,day,note,receipt,rev,revision,original}=f;
        const a={op:'spacing',id,day,note,receipt,rev,revision,original,cuts:[...f.cuts],restore:undo};
        if(await commit(a)){
            spacingUndo.value=undo?null:{...a,rev:rev+1,revision:revision+1};
            notice.value=undo?'已恢复原排版。':'只整理了选中的空行。';
            scrollToTop();
        }else scrollToTop();
    }
    async function turnPage(){
        if(book.value.opened||await commit({op:'open'})){cover.value=false;scrollToTop();}
    }
    function form(op,note){
        notice.value='';err.value='';const e=entry.value;
        const f={op,id:e?.id,rev:e?.rev,revision:book.value.revision,day:today(),text:note?.text||'',note:note?.id,patch:{},links:e?.links.slice()||[]};
        if(op==='links')choices.value=[...new Map([...linked.value,...p.shellItems.filter(i=>i.owner===p.owner&&i.world==='main')].map(i=>[i.id,i])).values()];
        edit.value=f;scrollToTop();
        if(op==='rules')f.patch.phrases=library.value.join('\n');
    }
    watch(()=>edit.value?.day,()=>{
        if(edit.value?.op==='rules' && !edit.value.phrasesEdited)edit.value.patch.phrases=library.value.join('\n');
    });
    async function save(){
        const f=edit.value,a={...f,patch:{...f.patch},links:[...f.links]};
        if(f.op==='create'){delete a.id;delete a.rev;}
        if(f.op==='rules'){delete a.id;delete a.rev;}
        for(const [k,v] of Object.entries(a.patch)){
            if(v===''||v==null||k==='phrases'&&v===library.value.join('\n'))delete a.patch[k];
            else if(k==='phrases')a.patch[k]=v.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
            else if(J.metrics.includes(k)||k.endsWith('Rate'))a.patch[k]=Number(v);
        }
        if(await commit(a)){notice.value='已保存';scrollToTop();}
    }
    function turn(offset){
        const target=entries.value[pageIndex.value+offset];
        if(target)select(target.id);
    }
    function touchStart(event){
        const t=event.touches[0];
        startTouch=event.touches.length===1&&t.clientX>20&&t.clientX<innerWidth-20&&
            !event.target.closest('button,select,a,input,textarea,summary,iframe')&&!window.getSelection()?.toString()
            ? {x:t.clientX,y:t.clientY}:null;
    }
    function touchMove(event){
        if(!startTouch)return;
        const t=event.touches[0],dy=Math.abs(t.clientY-startTouch.y);
        if(event.touches.length!==1||dy>12&&dy>Math.abs(t.clientX-startTouch.x))startTouch=null;
    }
    function touchEnd(event){
        const start=startTouch;startTouch=null;
        if(!start||event.touches.length||window.getSelection()?.toString())return;
        const t=event.changedTouches[0],dx=t.clientX-start.x,dy=t.clientY-start.y;
        if(Math.abs(dx)>=52&&Math.abs(dx)>Math.abs(dy)*1.6)turn(dx<0?1:-1);
    }
    function back(emit){
        if(edit.value){edit.value=null;scrollToTop();}
        else if(doc.value.length)doc.value=[];
        else if(!cover.value && p.route.source==='study' && permitted())openCover();
        else emit('back');
    }
    onBeforeUnmount(()=>{alive=false;generation++;mediaRead++;});
    return {dadReceipt,undoDad,openSpacing,applySpacing,spacingUndo,fonts,fontStatus,fontPending,chooseFont,book,library,effective,cover,loaded,edit,err,busy,entry,state,entries,focus,pageIndex,finColor,scroller,notice,choices,linked,doc,fields,form,save,back,turnPage,openCover,showLink,turn,select,touchStart,touchMove,touchEnd,cancelSwipe:()=>{startTouch=null;},
      tearDate:s=>(s||today()).split('-').join(' · '),today,opTitle:{create:'新写一篇',append:'补写留言',edit:'修改我的留言',rules:'成长设置',correct:'更正本篇快照',links:'关联拾贝',remove:'移除这篇日记','remove-note':'移除这条留言'}};
 },
 template:`<section class="fry-page">
 <header class="fry-nav"><button aria-label="返回上一页" @click="back($emit)">‹</button><h1>鱼苗成长手札</h1><button v-if="allowed && !cover && !edit" aria-label="翻阅扉页" @click="openCover">扉页</button><span v-else></span></header>
 <main ref="scroller" class="fry-scroll page-scroll"><div class="fry-sheets"><p v-if="err" class="fry-alert" role="alert">{{err}}</p>
 <p v-if="!allowed || !owner" class="fry-paper fry-message">回到主线后，就能翻开家里的成长手札。</p>
 <template v-else-if="loaded && book">
 <article v-if="cover" class="fry-paper fry-dedication">
 <img class="fry-ribbon" src="assets/fry/crayon/bow.png" alt="">
 <div class="fry-letter"><p>致我们的宝贝小小鱼：</p><p>在你来到这个世界之前，<br>我们就已经很爱、很爱你了。</p>
 <p class="fry-sign"><span>爱你的</span><span class="dad-ink">爹地</span><span class="mom-ink">妈咪</span></p></div>
 <div class="fry-family" aria-hidden="true">
   <img class="fry-family-blue" src="assets/fry/crayon/blue-fish.png" alt=""><img class="fry-family-red" src="assets/fry/crayon/red-fish.png" alt="">
   <img class="fry-family-baby" src="assets/fry/crayon/fry.png" alt=""><img class="fry-family-bubbles" src="assets/fry/crayon/bubbles.png" alt="">
   <img class="fry-family-heart" src="assets/fry/crayon/heart.png" alt="">
   <img class="fry-family-left-cow" src="assets/fry/crayon/buffalo-left.png" alt=""><img class="fry-family-right-cow" src="assets/fry/crayon/buffalo-right.png" alt="">
   <img class="fry-family-octopus" src="assets/fry/crayon/octopus.png" alt=""><img class="fry-family-crab" src="assets/fry/crayon/crab.png" alt=""><img class="fry-family-jelly" src="assets/fry/crayon/jelly.png" alt="">
 </div>
 <button class="fry-turn" :disabled="busy" @click="turnPage">翻开手札 <span aria-hidden="true">›</span></button></article>
 <section v-else-if="edit?.op==='spacing'" class="fry-paper fry-writing">
   <h2>整理爹地留言的空行</h2><p>{{edit.day}} · 第 {{pageIndex+1}} 篇</p>
   <div v-if="edit.preview" class="fry-note dad-ink"><p>{{edit.preview}}</p></div>
   <template v-else>
     <p>轻点要去掉的空行。再点可以调整，没选的照旧。</p>
     <template v-for="(part,i) in edit.parts" :key="i">
       <div v-if="i%2===0" class="fry-note dad-ink"><p>{{part}}</p></div>
       <div v-else class="fry-actions"><button type="button" style="min-height:44px;color:#a65374" :aria-pressed="!!edit.cuts[(i-1)/2]"
         @click="edit.cuts[(i-1)/2]=(edit.cuts[(i-1)/2]+1)%(edit.gaps[(i-1)/2]+1)">
         {{edit.cuts[(i-1)/2]?'去掉 '+edit.cuts[(i-1)/2]+' 行':'保留 '+edit.gaps[(i-1)/2]+' 行空行'}}</button></div>
     </template>
   </template>
   <div class="fry-actions"><button :disabled="busy" @click="edit.preview ? edit.preview='' : edit=null">{{edit.preview?'再调整':'取消'}}</button>
     <button :disabled="busy||!edit.cuts.some(Boolean)" @click="applySpacing()">{{edit.preview?'确认整理空行':'查看排版'}}</button></div>
 </section>
 <form v-else-if="edit" class="fry-paper fry-form" @submit.prevent="save"><h2>{{opTitle[edit.op]}}</h2>
 <label v-if="['create','rules'].includes(edit.op)">{{edit.op==='rules'?'生效日期':'日记日期'}}<input type="date" v-model="edit.day" required></label>
 <label v-if="['create','edit','append'].includes(edit.op)">妈咪的留言<textarea class="fry-handwriting" rows="7" v-model="edit.text" required></textarea></label>
 <template v-if="['rules','correct'].includes(edit.op)"><small>{{edit.op==='rules'?'只填要更新的项目，从所选日期生效。':'只更正这篇日记的快照。'}}</small>
 <label v-for="[k,label,unit] in fields.filter(f=>edit.op==='rules'||!f[0].endsWith('Rate'))" :key="k">{{label}} {{unit||''}}<input v-model="edit.patch[k]" :placeholder="String((edit.op==='rules'?effective:state)[k]??'')" :type="unit?'number':'text'" :min="unit?0:null" step="any"></label>
 <label v-if="edit.op==='rules'">每日短句（每行一句）<textarea rows="3" v-model="edit.patch.phrases" @input="edit.phrasesEdited=true" :placeholder="library.join('\\n')"></textarea></label></template>
 <template v-if="edit.op==='links'"><p v-if="!choices.length">暂时没有可关联的主线拾贝。</p><label v-for="s in choices" :key="s.id" class="fry-check"><input type="checkbox" :value="s.id" v-model="edit.links">{{s.title||s.summary}} · {{s.reply.day}}</label></template>
 <details v-if="edit.op==='rules'"><summary>本机手写字体</summary><small>选择自己有权使用的原始字体文件，选好即生效。换设备或清除网站数据后请重新导入。字体文件由自己保管。</small>
 <label v-for="font in fonts" :key="font.slot">{{font.label}} · {{fontStatus[font.slot]}}<input type="file" accept=".ttf" :disabled="fontPending[font.slot]" @change="chooseFont(font,$event)"></label></details>
 <p v-if="edit.op.startsWith('remove')">确认移除？</p><div class="fry-actions"><button type="button" @click="edit=null">返回</button><button :disabled="busy">{{edit.op.startsWith('remove')?'确认移除':'保存'}}</button></div></form>
 <template v-else>
 <nav v-if="entry" class="fry-pager fry-paper" aria-label="翻阅日记">
   <button :disabled="pageIndex===0" @click="turn(-1)">‹ 上一页</button>
   <label class="fry-jump">跳至日期 <span aria-hidden="true">⌄</span><select aria-label="跳至日期" :value="focus" @change="select($event.target.value)"><option v-for="e in entries" :key="e.id" :value="e.id">{{e.day}} · {{e.notes[0]?.text.slice(0,15)}}</option></select></label>
   <button :disabled="pageIndex===entries.length-1" @click="select(entries[entries.length-1].id)">最新一篇</button>
   <button :disabled="pageIndex===entries.length-1" @click="turn(1)">下一页 ›</button>
 </nav>
 <div v-if="spacingUndo && spacingUndo.revision===book.revision && entry?.id===spacingUndo.id" class="fry-actions">
   <button :disabled="busy" @click="applySpacing(true)">撤销这次排版</button></div>
 <div class="fry-leaf" @touchstart.passive="touchStart" @touchmove.passive="touchMove" @touchend.passive="touchEnd" @touchcancel.passive="cancelSwipe">
 <article class="fry-paper fry-writing">
 <header class="fry-dateline"><div class="fry-weather" aria-hidden="true"><img src="assets/fry/crayon/sun.png" alt=""><img src="assets/fry/crayon/cloud.png" alt=""></div><time>{{tearDate(entry?.day)}}</time></header>
 <div class="fry-lines"><section v-for="n in entry?.notes" :key="n.id" :class="['fry-note',n.by==='dad'?'dad-ink':'mom-ink']"><div class="fry-author"><img :src="n.by==='dad'?'assets/fry/crayon/blue-fish.png':'assets/fry/crayon/red-fish.png'" alt="">{{n.by==='dad'?'爹地':'妈咪'}}</div><p :style="n.by==='mom' && n.annotation ? {color:'#c47791'} : null">{{n.text}}</p></section>
 <p v-if="!entry" class="fry-first">写下留给小小鱼的第一篇日记。</p></div>
 </article>
 <section class="fry-paper fry-dashboard"><p><img src="assets/fry/crayon/fry.png" alt="">{{state.phrase}}</p>
 <dl><div v-for="[k,label,unit] in fields.slice(0,5)" :key="k"><dt>{{label}}</dt><dd :class="{'fry-number':unit && state[k]!==null}"><i v-if="k==='tint'" class="fry-swatch" :style="{'--fin':finColor}" aria-hidden="true"></i>{{unit?(state[k]===null?'待记录':state[k].toFixed(k==='length'?2:1)+' '+unit):state[k]}}</dd></div></dl><div class="fry-tide" aria-hidden="true"><img src="assets/fry/crayon/wave.png" alt=""><img src="assets/fry/crayon/jelly.png" alt=""></div></section></div>
 <div class="fry-tools"><button @click="form('create')">＋ 新写一篇</button><button v-if="entry" @click="form('append')">补写留言</button><button @click="form('rules')">成长设置</button></div>
 <div v-if="entry" class="fry-index">
 <details :key="focus"><summary>整理本篇</summary><div class="fry-actions"><button @click="form('links')">关联拾贝</button><button @click="form('correct')">更正快照</button><button v-if="dadReceipt" :disabled="busy" @click="openSpacing">整理爹地留言的空行</button><button v-if="dadReceipt" @click="undoDad">撤销这次爹地留言</button><button @click="form('remove')">移除整篇</button></div>
 <template v-for="(n,i) in entry.notes" :key="n.id">
   <div v-if="n.by==='mom' || entry.notes.length>1" class="fry-manage" role="group" :aria-labelledby="'fry-note-tools-'+i">
     <span :id="'fry-note-tools-'+i">{{n.by==='mom'?'妈咪留言':'爹地留言'}}<template v-if="entry.notes.length>1"> · 第 {{i+1}} 条</template></span>
     <button v-if="n.by==='mom'" @click="form('edit',n)">修改留言</button><button v-if="entry.notes.length>1" @click="form('remove-note',n)">移除留言</button>
   </div>
 </template></details>
 <button v-for="s in linked" :key="s.id" @click="showLink(s)">拾贝 · {{s.title||s.summary}}</button><template v-if="doc.length"><button @click="doc=[]">收起拾贝</button><iframe v-for="d in doc" :srcdoc="d" title="关联拾贝图文" sandbox="allow-same-origin"></iframe></template></div>
 <p class="fry-status" role="status">{{notice}}</p></template></template></div></main></section>`
};
