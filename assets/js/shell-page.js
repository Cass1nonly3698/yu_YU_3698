import {dataUrls,displayPart} from './shell-snapshot.js';
const {ref,computed,watch,onBeforeUnmount}=Vue;
export default {
    props:{resumeItem:String,journalMain:Boolean,items:Array,date:String,database:Function,fontSize:Number},
    emits:['back','rename','remove','locate','reset-date','journal','resumed'],
    setup(props,{emit}){
        const scope=ref(props.date?'main':'*'),opened=ref(''),title=ref(''),editing=ref(false),docs=ref([]),error=ref('');
        const scroller=ref(null);let scrollTop=0;
        Vue.onActivated(async()=>{await Vue.nextTick();if(scroller.value)scroller.value.scrollTop=scrollTop;});
        const worlds=computed(()=>[...new Map(props.items.filter(i=>i.world!=='main').map(i=>[i.world,i.worldName])).entries()]);
        const list=computed(()=>props.items.filter(i=>(!props.date || i.world==='main' && i.reply.day===props.date) &&
            (scope.value==='*'||i.world===scope.value)).slice().sort((a,b)=>b.savedAt-a.savedAt||b.id.localeCompare(a.id)));
        let serial=0;
        async function open(item){
            const n=++serial;editing.value=false;docs.value=[];error.value='';
            if(opened.value===item.id){opened.value='';return;}
            opened.value=item.id;title.value=item.title;
            try{
                const pool=item.refs.length?await ShoreShells.read(props.database(),ShoreShells.poolKey):{};
                if(n!==serial)return;
                const urls=dataUrls(Object.fromEntries(item.refs.map(id=>[id,pool[id]])));
                docs.value=[item.context,item.reply].filter(Boolean).map(p=>({name:p.name,when:p.when,doc:displayPart(p,urls,props.fontSize||16)}));
            }catch(_){if(n===serial)error.value='收藏原图暂时无法读取，请稍后再打开。';}
        }
        Vue.onActivated(async()=>{
            await Vue.nextTick();
            const item=props.items.find(i=>i.id===props.resumeItem && i.world==='main');
            if(item && opened.value!==item.id)await open(item);
            if(props.resumeItem)emit('resumed');
        });
        const journalLinks=ref([]);
        watch(()=>[opened.value,props.journalMain,props.items],async(_,previous,onCleanup)=>{
            let active=true;onCleanup(()=>{active=false;});journalLinks.value=[];
            const item=props.items.find(x=>x.id===opened.value);
            if(!item || item.world!=='main' || !props.journalMain)return;
            try{
                const book=FryJournal.bookFor(await FryJournal.read(props.database()),item.owner);
                if(active)journalLinks.value=book?.entries.filter(e=>e.links.includes(item.id)).map(e=>({id:e.id,day:e.day}))||[];
            }catch(_){ /* A journal read failure must not hide the original shell. */ }
        });
        const observers=new Set();
        function fit(event){
            const frame=event.target,doc=frame.contentDocument;
            if(!doc?.body)return;
            const size=()=>{if(frame.isConnected)frame.style.height=Math.ceil(doc.body.getBoundingClientRect().height+8)+'px';};
            size();
            const observer=new ResizeObserver(size);observer.observe(doc.body);observers.add(observer);
        }
        function clearObservers(){for(const r of observers)r.disconnect();observers.clear();}
        watch(opened,clearObservers,{flush:'sync'});
        watch(list,()=>{if(!list.value.some(i=>i.id===opened.value))opened.value='';});
        onBeforeUnmount(()=>{serial++;clearObservers();});
        return {journalLinks,scroller,rememberScroll:e=>{if(e.target.isConnected)scrollTop=e.target.scrollTop;},scope,opened,editing,title,docs,worlds,list,error,open,fit,
            label:i=>i.title||i.summary.slice(0,26)||'对话收藏',
            save:i=>{emit('rename',i,title.value);editing.value=false;}};
    },
    template:`<section class="an-residence-page study shell-page"><header class="app-topbar"><button class="icon-button" aria-label="返回上一页" @click="$emit('back')">‹</button><h1>拾贝集</h1><span></span></header>
    <main class="page-scroll" ref="scroller" @scroll="rememberScroll"><div class="shell-filter"><label>来源 <select v-model="scope" :disabled="!!date"><option value="*">全部世界</option><option value="main">主线</option><option v-for="[id,name] in worlds" :value="id" :key="id">{{name}}</option></select></label>
    <button v-if="date" @click="$emit('reset-date');scope='*'">{{date}} ×</button></div>
    <p v-if="!list.length" class="shell-empty">海浪会带走沙上的足迹，但总有一些瞬间，值得拾起。</p>
    <article v-for="item in list" :key="item.id" class="shell-card"><button class="shell-open" @click="open(item)" :aria-expanded="opened===item.id"><span>{{item.world==='main'?'主线':'平行世界 · '+item.worldName}}</span><small>{{item.reply.day||'原消息日期未记录'}}</small><strong>{{label(item)}}</strong><p>{{item.summary}}</p></button>
    <div v-if="opened===item.id" class="shell-expanded"><small>收藏于 {{new Date(item.savedAt).toLocaleString('zh-CN')}}</small>
    <div v-for="(d,k) in docs" :key="item.id+k" class="shell-part"><b>{{d.name}}</b><small v-if="d.when">{{d.when}}</small><iframe sandbox="allow-same-origin" :title="d.name+'的收藏正文'" :srcdoc="d.doc" @load="fit"></iframe></div>
    <p v-if="error" role="alert">{{error}}</p><form v-if="editing" @submit.prevent="save(item)"><label>自定义标题<input v-model="title" maxlength="120"></label><button>保存标题</button></form>
    <div class="shell-controls"><button v-for="e in journalLinks" :key="e.id" @click="$emit('journal',e.id,item.id)">查看关联手札 · {{e.day}}</button><button @click="editing=!editing; title=item.title">修改标题</button><button @click="$emit('locate',item)">定位原文</button><button @click="$emit('remove',item)">取消收藏</button></div>
    </div></article></main></section>`
};
