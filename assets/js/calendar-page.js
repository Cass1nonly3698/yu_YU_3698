const C = window.CoupleCalendar;
const {ref,computed,watch,onMounted,onBeforeUnmount} = Vue;
export default {
    props:{journalMain:Boolean,shellItems:{type:Array,default:()=>[]},initialDay:String,owner:String, clock:{type:Function,required:true}, database:{type:Function,required:true}},
    emits:['back','shells','journal'],
    setup(props) {
        const stamp = () => props.clock().display;
        const today = ref(stamp().localMinute.slice(0,10));
        const selected = ref(props.initialDay || today.value), month = ref(selected.value.slice(0,7));
        const data = ref(C.empty()), error = ref(''), form = ref(null), revision = ref(null);
        const scope = ref('single'), undoError = ref(''), saving = ref(false);
        const journalEntries=ref([]), recent=ref(null);let undoTimer;
        const label = by => by === 'character' ? '祁煜' : '我';
        const iso = dt => dt.toISOString().slice(0,10);
        const prettyTime = item => item.timing === '具体时间' ? item.time + ' · ' + item.zone : item.timing;
        async function refresh() {
            const owner = props.owner;
            try { const next = await C.read(props.database()); if (owner === props.owner) data.value = next;
                const journal=props.journalMain && await FryJournal.read(props.database());
                if(owner===props.owner)journalEntries.value=props.journalMain&&journal ? FryJournal.bookFor(journal,owner)?.entries??[] : []; }
            catch(err) { error.value = err.message; }
        }
        watch(()=>[props.owner,props.journalMain],()=>{journalEntries.value=[];form.value=null; recent.value=null;data.value=C.empty(); refresh();},{immediate:true});
        function visibility() {
            if(document.visibilityState === 'visible') { today.value=stamp().localMinute.slice(0,10); refresh(); }
        }
        onMounted(()=>{window.addEventListener('focus',visibility); document.addEventListener('visibilitychange',visibility);});
        onBeforeUnmount(()=>{clearTimeout(undoTimer);window.removeEventListener('focus',visibility); document.removeEventListener('visibilitychange',visibility);});
        function goMonth(value) {
            if (!value || !C.validDate(value+'-01')) return;
            month.value=value;
            if (!selected.value.startsWith(value)) selected.value=value+'-01';
        }
        function moveMonth(step) {
            const date = new Date(month.value+'-15T12:00:00Z');
            date.setUTCMonth(date.getUTCMonth()+step);
            goMonth(iso(date).slice(0,7));
        }
        const cells = computed(()=>{
            const first=month.value+'-01', start=C.shift(first,-((new Date(first+'T12:00:00Z').getUTCDay()+6)%7));
            return Array.from({length:42},(_,i)=>C.shift(start,i));
        });
        const visible = computed(()=> C.query(data.value,props.owner,{from:cells.value[0],to:cells.value.at(-1),undated:true}).filter(i=>i.status!=='已取消'));
        const counts=computed(()=>{const days=new Map();for(const item of props.shellItems){
            if(item.world==='main' && item.owner===props.owner && item.reply.day)days.set(item.reply.day,(days.get(item.reply.day)||0)+1);
        }return days;});
        const marked = computed(()=> new Set(visible.value.map(item=>item.date)));
        const dated = computed(()=>visible.value.filter(item=>item.date===selected.value));
        const undated = computed(()=>visible.value.filter(item=>!item.date));
        function pick(day) { selected.value=day; month.value=day.slice(0,7); }
        function create() {
            revision.value=null; undoError.value=''; scope.value='create'; error.value='';
            form.value={title:'',category:'家庭事项',timing:'时间待定',date:selected.value,time:'',zone:stamp().zone,status:'已约定',note:'',annual:false,frequency:'',until:''};
        }
        function edit(item) {
            revision.value={...item}; undoError.value=''; error.value=''; scope.value=item.series?'once':item.annual?'year':'single';
            form.value={frequency:'',until:'',...item};
        }
        function switchScope(newScope) {
            const item=revision.value;
            if(newScope==='future'||newScope==='all'){
                const event=C.index(data.value,props.owner).get(item.id);
                const base=C.occurrence(event,item.series?(newScope==='all'?item.seriesStart:item.anchor):
                    newScope==='all'?event.rows[0].year:item.year,true);
                form.value={...base,frequency:base.repeat?.frequency||(base.annual?'yearly':''),until:base.repeat?.until||''};
            } else form.value={frequency:'',until:'',...item};
            scope.value=newScope; error.value='';
        }
        async function save() {
            if (saving.value || !props.owner) return;
            const owner=props.owner, item=revision.value, value={...form.value};
            if(value.timing==='日期待定') value.date='';
            if(value.timing!=='具体时间') value.time='';
            if(value.timing==='具体时间' && !value.zone) value.zone=stamp().zone;
            try {
                saving.value=true; error.value='';
                if (scope.value==='future' && item.annual && item.date < today.value && value.status!=='已取消') throw new Error('补录过去的安排请选择「仅本次」。今后的规则请从生效年份修改。');
                const repeat=value.frequency ? {frequency:value.frequency,until:value.until||''} : undefined;
                const range=scope.value==='single' && repeat?'all':scope.value;
                const result=await C.write(props.database(),owner,{scope:range,id:item?.id,rev:item?.rev,year:item?.year,
                    anchor:item?.anchor || item?.date,annual:false,repeat,value},
                    {by:'user'},()=>props.owner===owner);
                clearTimeout(undoTimer); recent.value=result.change;undoTimer=setTimeout(()=>recent.value=null,10000);
                form.value=null; if(value.date)pick(value.date); await refresh();
            } catch(err) {error.value=err.message; await refresh();} finally {saving.value=false;}
        }
        async function undo(c) {
            if(saving.value) return;
            const owner=props.owner; undoError.value='';
            try {saving.value=true; error.value='';
                await C.write(props.database(),owner,{scope:'undo',id:c.event,rev:c.id,target:c.id},{by:'user'},()=>props.owner===owner);
                recent.value=null; await refresh();
            } catch(err){undoError.value=c.id; error.value=err.message; await refresh();} finally{saving.value=false;}
        }
        function cancelOccurrence(){
            if(!revision.value)return;
            switchScope(scope.value);
            form.value.status='已取消';
            save();
        }
        return {journalCount:computed(()=>journalEntries.value.filter(e=>e.day===selected.value).length),recent,cancelOccurrence,C,today,selected,month,form,scope,revision,error,undoError,saving,cells,dated,undated,marked,
            counts,statusLabel:C.statusLabel,label,prettyTime,pick,goMonth,moveMonth,create,edit,switchScope,save,undo,
            stampLabel:t=>new Date(t).toLocaleString('zh-CN',{timeZone:stamp().zone,hour12:false})};
    },
    template:`<section class="an-residence-page study family-calendar">
      <header class="app-topbar"><button class="icon-button an-back" aria-label="返回上一页" @click="form ? form=null : $emit('back')" > </button><h1>夫妻日历</h1><span></span></header>
      <main class="page-scroll"><p v-if="error" role="alert" class="cal-alert">{{error}}</p>
        <template v-if="!form">
          <div class="cal-month"><button aria-label="上个月" @click="moveMonth(-1)">‹</button><label class="cal-month-picker"><strong>{{Number(month.slice(0,4))}} 年 {{Number(month.slice(5))}} 月</strong><input aria-label="选择月份" type="month" :value="month" @change="goMonth($event.target.value)"></label><button aria-label="下个月" @click="moveMonth(1)">›</button><button @click="pick(today)">今天</button></div>
          <div class="cal-grid"><span v-for="w in ['一','二','三','四','五','六','日']" :key="w">{{w}}</span>
            <button v-for="d in cells" :key="d" :aria-label="d+(marked.has(d)?' 有安排':'')+(counts.has(d)?' 有拾贝':'')" :aria-pressed="d===selected" :class="{outside:!d.startsWith(month),today:d===today}" @click="pick(d)">{{Number(d.slice(-2))}}<i v-if="marked.has(d)||counts.has(d)"></i></button></div>
          <div class="cal-line"><h2 class="cal-day-heading">{{Number(selected.slice(5,7))}}月{{Number(selected.slice(-2))}}日的记录</h2><button class="cal-action" :disabled="!owner" @click="create">＋ 新增约定</button></div>
          <button v-if="counts.get(selected)" class="cal-record-link" @click="$emit('shells',selected)">当日拾贝 · {{counts.get(selected)}} 条</button>
          <p v-else class="cal-empty">当日拾贝 · 0 条</p>
          <button v-if="journalMain && journalCount" class="cal-record-link" @click="$emit('journal',selected)">当日手札 · {{journalCount}} 篇</button>
          <p v-if="!owner">请先选择主线角色。</p>
          <template v-for="(items,i) in [dated,undated]" :key="i"><h2 v-if="i" class="cal-day-heading">日期待定</h2>
            <p v-if="!items.length" class="cal-empty">{{i?'暂无待定日期的约定':'当日暂无安排'}}</p>
            <button class="cal-item" v-for="item in items" :key="item.id+(item.anchor||'')" @click="edit(item)"><strong>{{item.title}}</strong><span>{{statusLabel(item.status)}}</span><small>{{prettyTime(item)}} · {{item.category}}{{item.repeat?' · '+C.repeatLabel(item.repeat):item.annual?' · 每年':''}}</small><small v-if="item.note">{{item.note}}</small></button>
          </template>
          <p v-if="recent" role="status" class="cal-recent">{{recent.value?.status==='已取消'?(recent.scope==='future'?'已取消本次及以后':recent.scope==='all'?'已取消全部重复约定':'已取消本次约定'):'约定已保存'}} <button type="button" @click="undo(recent)" :disabled="saving">撤销</button></p>
        </template>
        <form v-else class="cal-form" @submit.prevent="save">
          <h2>{{revision?'编辑约定':'新增约定'}}</h2>
          <label v-if="revision?.annual">修改范围<select :value="scope" @change="switchScope($event.target.value)"><option value="year">仅本次（{{revision.year}} 年）</option><option value="future">本次及以后（自 {{revision.year}} 年）</option><option value="all">全部重复约定</option></select></label>
          <label v-if="revision?.series">修改范围<select :value="scope" @change="switchScope($event.target.value)"><option value="once">仅本次</option><option value="future">本次及以后</option><option value="all">全部重复约定</option></select></label>
          <label>事项名称<input v-model="form.title" required maxlength="120"></label>
          <div class="cal-fields"><label>类别<select v-model="form.category"><option v-for="v in C.categories">{{v}}</option></select></label>
          <label>状态<select v-model="form.status"><option v-for="v in C.statuses.filter(s=>s!=='已取消')" :value="v">{{statusLabel(v)}}</option></select></label></div>
          <label>时间安排<select v-model="form.timing"><option v-for="v in C.timings">{{v}}</option></select></label>
          <div class="cal-fields"><label v-if="form.timing!=='日期待定'">{{form.frequency?'开始日期':'事项日期'}}<input type="date" v-model="form.date" required></label>
          <label v-if="form.timing==='具体时间'">时间<input type="time" v-model="form.time" required></label></div>
          <small v-if="form.timing==='具体时间'">时区 · {{form.zone || clock().display.zone}}</small>
          <template v-if="scope==='create'||scope==='single'||scope==='all'||scope==='future' && revision?.series">
            <label>重复<select v-model="form.frequency"><option value="">不重复</option><option v-for="(text,id) in C.frequencies" :key="id" :value="id">{{text}}</option></select></label>
            <label v-if="form.frequency">结束日期<input type="date" v-model="form.until" :min="form.date"><small>留空则永不结束。没有对应日期的月份会跳过。</small></label>
          </template>
          <label>备注<textarea v-model="form.note" rows="3" maxlength="1200"></textarea></label>
          <small v-if="revision">最初记录 · {{label(revision.createdBy)}} · {{stampLabel(revision.createdAt)}}</small>
          <button v-if="revision" type="button" class="cal-cancel" :disabled="saving" @click="cancelOccurrence">{{scope==='future'?'取消本次及以后':scope==='all'?'取消全部重复约定':'取消本次约定'}}</button>
          <div class="cal-line"><button type="button" @click="form=null">取消编辑</button><button class="cal-action" :disabled="saving">保存约定</button></div>
        </form>
      </main></section>`
};
