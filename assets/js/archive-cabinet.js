import {catalogue, search, locate, browseHistory} from './archive-search.js?v=1.1';

const {ref, shallowRef, computed, watch, nextTick, onMounted, onActivated, onDeactivated, onBeforeUnmount} = Vue;
const HitText = {
    props:['parts'],
    template:'<span>{{ parts.before }}<mark v-if="parts.hit">{{ parts.hit }}</mark><template v-if="parts.tail"><template v-for="(part,i) in parts.tail" :key="i"><mark v-if="part.hit">{{part.text}}</mark><template v-else>{{part.text}}</template></template></template><template v-else>{{ parts.after }}</template></span>'
};

export default {
    name:'ArchiveCabinet', components:{HitText},
    props:{owner:String, view:String}, emits:['back','source','locate-chat'],
    setup(props,{emit}) {
        const query=ref(''), scope=ref('main'), branches=shallowRef([]), results=shallowRef([]);
        const selection=ref('unique'), unknown=shallowRef([]), shared=ref(false), historyPage=ref(0);
        const worldScope=computed(()=>scope.value==='worlds' || scope.value.startsWith('branch/'));
        const chosenWorld=computed(()=>branches.value.find(b=>'branch/'+b.id===scope.value));
        const regionLabels={unique:'独有剧情',inherited:'共同历史',unknown:'起点待确认'};
        const busy=ref(false), notice=ref(''), next=shallowRef(null), previous=shallowRef([]), cursor=shallowRef(null);
        const selected=shallowRef(null), detail=shallowRef(null), detailError=ref('');
        const list=ref(null), sourceScroll=ref(null);
        const showingSource=computed(()=>props.view==='cabinet-source');
        const morePending=ref(false);
        let timer, request, locating, active=true, interrupted=false, radius=2;

        function cancel() {
            clearTimeout(timer); request?.abort(); locating?.abort();
        }
        function resetPage() {
            previous.value=[]; cursor.value=null; next.value=null;
            if (list.value) list.value.scrollTop=0;
        }
        async function lookup() {
            if (!query.value.trim()) {busy.value=false;return;}
            const controller=new AbortController();
            request=controller; busy.value=true; notice.value='';
            try {
                const page=await search({owner:props.owner,scope:scope.value,query:query.value,cursor:cursor.value,selection:worldScope.value?selection.value:'all',signal:controller.signal});
                if (!controller.signal.aborted) {
                    results.value=page.results; next.value=page.next; unknown.value=page.unknown;
                }
            } catch (err) {
                if (!controller.signal.aborted) notice.value=err.message;
            } finally {
                if (!controller.signal.aborted) busy.value=false;
            }
        }
        function schedule() {
            cancel(); resetPage(); results.value=[]; unknown.value=[]; notice.value=''; busy.value=!!query.value.trim();
            if (active && busy.value) {
                if (document.hidden) interrupted=true;
                else timer=setTimeout(lookup,180);
            }
        }
        watch([query,scope,selection],schedule,{flush:'sync'});
        function turnPage(forward) {
            if (busy.value) return;
            if (forward && next.value) {
                previous.value=[...previous.value,cursor.value]; cursor.value=next.value;
            } else if (!forward && previous.value.length) {
                cursor.value=previous.value.at(-1); previous.value=previous.value.slice(0,-1);
            } else return;
            results.value=[]; unknown.value=[]; next.value=null; list.value.scrollTop=0; lookup();
        }
        async function openSource(row) {
            selected.value=row; detail.value=null; detailError.value=''; radius=2; shared.value=false; historyPage.value=0;
            emit('source');
        }
        const creationSource=computed(()=>{
            const from=branches.value.find(b=>b.id===selected.value?.source.branch)?.boundary?.from;
            if (!from) return '';
            const parent=branches.value.find(b=>b.id===from);
            return parent?'创建自「'+parent.name+'」':'创建时的来源世界已移除';
        });
        function openHistory() {
            const world=chosenWorld.value;
            if (world) openSource({history:true,source:{kind:'chat',branch:world.id,label:world.name}});
        }
        function moveHistory(step) {
            historyPage.value+=step;
            readSource();
        }
        function expandShared() {
            shared.value=true;
            readSource(false,true);
        }
        async function readSource(extend=false,keepPosition=false) {
            locating?.abort();
            const controller=new AbortController();
            locating=controller;
            if (!selected.value) {detailError.value='请返回结果重新选择来源。';return;}
            const oldTop=(extend || keepPosition) ? sourceScroll.value?.querySelector('[data-target]')?.getBoundingClientRect().top : null;
            if (extend) radius+=4;
            morePending.value=true;
            try {
                const data=selected.value.history
                    ? await browseHistory(props.owner,selected.value.source.branch,historyPage.value,controller.signal)
                    : await locate(selected.value,query.value,controller.signal,radius,shared.value);
                if (controller.signal.aborted) return;
                detailError.value=''; detail.value=data;
                await nextTick();
                const container=sourceScroll.value, hit=container?.querySelector('[data-target] mark');
                if (selected.value.history && container) container.scrollTop=0;
                else if (oldTop!=null && container) {
                    const target=container.querySelector('[data-target]');
                    if (target) container.scrollTop+=target.getBoundingClientRect().top-oldTop;
                } else if (hit) {
                    container.scrollTop+=hit.getBoundingClientRect().top-container.getBoundingClientRect().top-container.clientHeight*.35;
                }
            } catch(err) {
                if (!controller.signal.aborted) {detail.value=null;detailError.value=err.message;}
            } finally {
                if (!controller.signal.aborted) morePending.value=false;
            }
        }
        watch(showingSource,open=>{if(open)readSource();else locating?.abort();},{flush:'post'});
        async function refreshBranches() {
            try {
                const updated=await catalogue(props.owner);
                const changed=branches.value.length && JSON.stringify(branches.value)!==JSON.stringify(updated);
                branches.value=updated;
                if (changed && worldScope.value && !showingSource.value) schedule();
            }
            catch(err){notice.value=err.message;}
        }
        function visibilityChanged() {
            if (!active) return;
            if (document.hidden) {
                interrupted=busy.value;
                cancel();
            } else if (showingSource.value) {
                if (!detail.value && !detailError.value) readSource();
                else morePending.value=false;
            } else if (interrupted) {
                interrupted=false;
                lookup();
            }
        }
        onMounted(()=>{
            document.addEventListener('visibilitychange',visibilityChanged);
        });
        onActivated(()=>{
            active=true;
            refreshBranches();
            if (interrupted) {interrupted=false;lookup();}
            if (showingSource.value && !detail.value && !detailError.value) readSource();
        });
        onDeactivated(()=>{active=false;interrupted=busy.value;cancel();});
        onBeforeUnmount(()=>{
            cancel();
            document.removeEventListener('visibilitychange',visibilityChanged);
        });
        return {query,scope,selection,worldScope,chosenWorld,unknown,shared,regionLabels,creationSource,openHistory,moveHistory,expandShared,branches,results,busy,notice,next,previous,list,sourceScroll,selected,detail,
            detailError,showingSource,morePending,schedule,turnPage,openSource,readSource,icon:window.RPHubResidence.icon};
    },
    template:`<section class="an-residence-page page study an-cabinet">
      <header class="app-topbar"><button type="button" class="icon-button an-back" @click="$emit('back')" aria-label="返回上一页" v-html="icon('right')"></button>
        <h1>{{ showingSource ? (selected?.history?'历史原文':selected?.source.kind==='chat'?'原始对话':'世界书原文') : '档案柜' }}</h1><span class="topbar-blank"></span></header>
      <div v-show="!showingSource" ref="list" class="page-scroll archive-list">
        <label class="archive-search"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>
          <input type="search" v-model="query" autocomplete="off" aria-label="搜索原文" placeholder="搜索聊天或世界书原文"></label>
        <div class="archive-scope"><label for="cabinet-scope">搜索范围</label><div class="archive-select"><select id="cabinet-scope" v-model="scope">
          <optgroup label="聊天"><option value="main">主线聊天</option><option value="worlds">全部平行世界</option></optgroup>
          <optgroup v-if="branches.some(b=>b.id!=='main')" label="指定支线"><option v-for="b in branches.filter(b=>b.id!=='main')" :key="b.id" :value="'branch/'+b.id">{{ b.name }}</option></optgroup>
          <optgroup label="世界书"><option value="character">角色世界书</option><option value="global">全局世界书</option></optgroup>
        </select><span aria-hidden="true" v-html="icon('down')"></span></div></div>
        <template v-if="worldScope">
          <div class="archive-scope"><label for="cabinet-region">剧情范围</label><div class="archive-select">
            <select id="cabinet-region" v-model="selection"><option value="unique">独有剧情</option><option value="inherited">共同历史</option><option value="all">完整原文（含共同历史）</option></select>
            <span aria-hidden="true" v-html="icon('down')"></span></div></div>
          <div v-if="chosenWorld" class="archive-pager"><button @click="openHistory">{{chosenWorld.boundary?'查看完整继承历史':'查看全部历史原文'}}</button></div>
          <p v-if="unknown.length || (chosenWorld && !chosenWorld.boundary)" class="archive-location" role="note">
            {{unknown.length?unknown.join('、')+'：':''}}剧情起点待确认。可搜索完整原文，或在支线消息操作中选择「设为本世界剧情起点」。
          </p>
        </template>
        <p v-if="!query.trim() && !notice" class="archive-empty">输入关键词，查找原文。</p>
        <p v-else class="archive-status" role="status">{{ notice || (busy?'正在查找…':results.length?'第 '+(previous.length+1)+' 页 · '+results.length+' 条结果':'没有找到匹配的原文') }}</p>
        <div v-if="notice && query.trim()" class="archive-pager"><button @click="schedule">重新查找</button></div>
        <ul class="archive-hits"><li v-for="row in results" :key="row.source.kind+':'+row.source.branch+':'+row.anchor.index">
          <button type="button" class="archive-card" @click="openSource(row)">
            <span class="archive-meta"><span class="archive-origin">{{row.source.label}}</span><span v-if="row.region">{{regionLabels[row.region]}}</span><span v-if="row.disabled">已停用</span><span class="archive-time">{{row.time||'时间未记录'}}</span></span>
            <strong>{{row.label}}</strong><span class="archive-excerpt"><hit-text :parts="row.excerpt"/></span>
          </button></li></ul>
        <div v-if="previous.length||next" class="archive-pager"><button v-if="previous.length" :disabled="busy" @click="turnPage(false)">上一页</button><button v-if="next" :disabled="busy" @click="turnPage(true)">下一页</button></div>
      </div>
      <div v-if="showingSource" ref="sourceScroll" class="page-scroll archive-source">
        <p v-if="detailError || !detail" class="archive-status" role="status">{{detailError||'正在定位原文…'}}</p>
        <template v-else><p class="archive-location">{{detail.label || selected.source.label}}<template v-if="creationSource"> · {{creationSource}}</template></p>
          <p v-if="selected.history && detail.unknown" class="archive-location">剧情起点待确认，以下为全部历史原文。</p>
          <p v-if="selected.history && !detail.lines.length" class="archive-empty">没有可显示的共同历史。</p>
          <div v-if="detail.canExpandShared && !shared" class="archive-pager"><button :disabled="morePending" @click="expandShared">向前展开两轮共同历史</button></div>
          <article v-for="line in detail.lines" :key="line.index" :data-target="line.focus||null" class="archive-document">
            <header><strong>{{line.label}}</strong><small v-if="line.region">{{regionLabels[line.region]}}</small><span v-if="line.focus" class="archive-focus">{{detail.label}} · 命中原文</span></header>
            <small>{{line.time||'时间未记录'}}</small><p><hit-text :parts="line.parts"/></p>
          </article>
          <div v-if="selected.history && detail.pages>1" class="archive-pager">
            <button v-if="detail.page>0" :disabled="morePending" @click="moveHistory(-1)">上一页</button>
            <span class="archive-location">{{detail.page+1}} / {{detail.pages}}</span>
            <button v-if="detail.page+1<detail.pages" :disabled="morePending" @click="moveHistory(1)">下一页</button>
          </div>
          <button v-if="selected.source.kind==='chat' && selected.anchor" class="cal-record-link" @click="$emit('locate-chat',{result:selected})">在{{selected.source.label}}中定位原文</button>
          <div v-if="detail.more" class="archive-pager"><button :disabled="morePending" @click="readSource(true)">展开更多上下文</button></div>
        </template>
      </div>
    </section>`
};
