const C = window.CoupleCalendar;
const {ref,computed,watch,onMounted,onBeforeUnmount} = Vue;
export default {
    props:{shellItems:{type:Array,default:()=>[]},initialDay:String,owner:String, clock:{type:Function,required:true}, database:{type:Function,required:true}},
    emits:['back','shells'],
    setup(props) {
        const stamp = () => props.clock().display;
        const today = ref(stamp().localMinute.slice(0,10));
        const selected = ref(props.initialDay || today.value), month = ref(selected.value.slice(0,7));
        const data = ref(C.empty()), error = ref(''), form = ref(null), revision = ref(null);
        const scope = ref('single'), undoError = ref(''), historyOpen = ref(false), saving = ref(false);
        const label = by => by === 'character' ? '祁煜' : '我';
        const iso = dt => dt.toISOString().slice(0,10);
        const prettyTime = item => item.timing === '具体时间' ? item.time + ' · ' + item.zone : item.timing;
        async function refresh() {
            const owner = props.owner;
            try { const next = await C.read(props.database()); if (owner === props.owner) data.value = next; }
            catch(err) { error.value = err.message; }
        }
        watch(()=>props.owner,()=>{form.value=null; data.value=C.empty(); refresh();},{immediate:true});
        function visibility() {
            if(document.visibilityState === 'visible') { today.value=stamp().localMinute.slice(0,10); refresh(); }
        }
        onMounted(()=>{window.addEventListener('focus',visibility); document.addEventListener('visibilitychange',visibility);});
        onBeforeUnmount(()=>{window.removeEventListener('focus',visibility); document.removeEventListener('visibilitychange',visibility);});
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
        const visible = computed(()=> C.query(data.value,props.owner,{from:cells.value[0],to:cells.value.at(-1),undated:true}));
        const counts=computed(()=>{const days=new Map();for(const item of props.shellItems){
            if(item.world==='main' && item.owner===props.owner && item.reply.day)days.set(item.reply.day,(days.get(item.reply.day)||0)+1);
        }return days;});
        const marked = computed(()=> new Set(visible.value.map(item=>item.date)));
        const dated = computed(()=>visible.value.filter(item=>item.date===selected.value));
        const undated = computed(()=>visible.value.filter(item=>!item.date));
        const changes = computed(()=>data.value.changes.filter(c=>c.owner===props.owner).slice().reverse());
        function pick(day) { selected.value=day; month.value=day.slice(0,7); }
        function create() {
            revision.value=null; undoError.value=''; scope.value='create'; error.value='';
            form.value={title:'',category:'家庭事项',timing:'时间待定',date:selected.value,time:'',zone:stamp().zone,status:'已约定',note:'',annual:false};
        }
        function edit(item) {
            revision.value={...item}; undoError.value=''; error.value=''; scope.value=item.annual?'year':'single';
            form.value={...item};
        }
        function switchScope(newScope) {
            const item=revision.value;
            if (newScope==='future') {
                const event=C.index(data.value,props.owner).get(item.id);
                const base=C.occurrence(event,item.year,true);
                form.value={...base};
            } else form.value={...item};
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
                if (scope.value==='future' && item.date < today.value) throw new Error('补录过去的安排请选择「仅本次」。今后的规则请从生效年份修改。');
                await C.write(props.database(),owner,{scope:scope.value,id:item?.id,rev:item?.rev,year:item?.year,annual:value.annual,value},
                    {by:'user'},()=>props.owner===owner);
                form.value=null; if(value.date)pick(value.date); await refresh();
            } catch(err) {error.value=err.message; await refresh();} finally {saving.value=false;}
        }
        async function undo(c) {
            if(saving.value) return;
            const owner=props.owner; undoError.value='';
            try {saving.value=true; error.value='';
                await C.write(props.database(),owner,{scope:'undo',id:c.event,rev:c.id,target:c.id},{by:'user'},()=>props.owner===owner);
                await refresh();
            } catch(err){undoError.value=c.id; error.value=err.message; await refresh();} finally{saving.value=false;}
        }
        function changeTitle(c) {
            return c.value?.title || data.value.changes.find(r=>r.event===c.event && r.scope==='create')?.value.title;
        }
        function changeFields(c) {
            if(c.scope==='undo') return '撤销上次操作';
            if(c.scope==='create')return [c.value.date,c.value.time,C.statusLabel(c.initial?.status || c.value.status),c.initial?.note || c.value.note].filter(Boolean).join(' · ');
            const names={title:'名称',category:'类别',timing:'时间类型',date:'日期',time:'时间',zone:'时区',status:'状态',note:'备注'};
            const before={...data.value,changes:data.value.changes.slice(0,data.value.changes.findIndex(row=>row.id===c.id))};
            const event=C.index(before,props.owner).get(c.event);
            const was=C.occurrence(event,c.year,c.scope==='future');
            const value=(k,v)=>(k==='status'?C.statusLabel(v):v) || '空';
            return Object.keys(c.value).filter(k=>c.value[k]!==was?.[k]).map(k=>names[k]+'：'+value(k,was?.[k])+' → '+value(k,c.value[k])).join(' · ');
        }
        return {C,today,selected,month,form,scope,revision,error,undoError,saving,historyOpen,cells,dated,undated,marked,changes,
            counts,statusLabel:C.statusLabel,label,prettyTime,pick,goMonth,moveMonth,create,edit,switchScope,save,undo,changeTitle,changeFields,
            scopeLabels:{create:'新增',single:'修改',year:'仅本次',future:'本次及以后',undo:'撤销'},
            stampLabel:t=>new Date(t).toLocaleString('zh-CN',{timeZone:stamp().zone,hour12:false})};
    },
    template:`<section class="an-residence-page study family-calendar">
      <header class="app-topbar"><button class="icon-button an-back" aria-label="返回上一页" @click="form ? form=null : $emit('back')" > </button><h1>夫妻日历</h1><span></span></header>
      <main class="page-scroll"><p v-if="error && !undoError" role="alert" class="cal-alert">{{error}}</p>
        <template v-if="!form">
          <div class="cal-month"><button aria-label="上个月" @click="moveMonth(-1)">‹</button><label class="cal-month-picker"><strong>{{Number(month.slice(0,4))}} 年 {{Number(month.slice(5))}} 月</strong><input aria-label="选择月份" type="month" :value="month" @change="goMonth($event.target.value)"></label><button aria-label="下个月" @click="moveMonth(1)">›</button><button @click="pick(today)">今天</button></div>
          <div class="cal-grid"><span v-for="w in ['一','二','三','四','五','六','日']" :key="w">{{w}}</span>
            <button v-for="d in cells" :key="d" :aria-label="d+(marked.has(d)?' 有安排':'')+(counts.has(d)?' 有拾贝':'')" :aria-pressed="d===selected" :class="{outside:!d.startsWith(month),today:d===today}" @click="pick(d)">{{Number(d.slice(-2))}}<i v-if="marked.has(d)||counts.has(d)"></i></button></div>
          <div class="cal-line"><h2>{{selected}} 的安排</h2><button class="cal-action" :disabled="!owner" @click="create">＋ 新增约定</button></div>
          <button v-if="counts.get(selected)" class="cal-action" @click="$emit('shells',selected)">当日拾贝 · {{counts.get(selected)}} 条</button>
          <p v-if="!owner">请先选择主线角色。</p>
          <template v-for="(items,i) in [dated,undated]" :key="i"><h2 v-if="i">日期待定</h2>
            <p v-if="!items.length" class="cal-empty">{{i?'暂无待定日期的约定':'当天暂无安排'}}</p>
            <button class="cal-item" v-for="item in items" :key="item.id" @click="edit(item)"><strong>{{item.title}}</strong><span>{{statusLabel(item.status)}}</span><small>{{prettyTime(item)}} · {{item.category}}{{item.annual?' · 每年':''}}</small><small v-if="item.note">{{item.note}}</small></button>
          </template>
          <button class="cal-action cal-history" @click="historyOpen=!historyOpen" :aria-expanded="historyOpen">修改记录（{{changes.length}}）</button>
          <template v-if="historyOpen"><article v-for="c in changes" :key="c.id" class="cal-change"><b>{{scopeLabels[c.scope]}} · {{changeTitle(c)}}</b><small>{{label(c.by)}} · {{stampLabel(c.at)}} {{c.year ? ' · '+c.year+' 年' : ''}}</small><p>{{changeFields(c)}}</p><p v-if="undoError===c.id" role="alert" class="cal-alert">{{error}}</p><button v-if="c.scope!=='undo'" :disabled="saving" @click="undo(c)">撤销这次修改</button></article></template>
        </template>
        <form v-else class="cal-form" @submit.prevent="save">
          <h2>{{revision?'编辑约定':'新增约定'}}</h2>
          <label v-if="revision?.annual">修改范围<select :value="scope" @change="switchScope($event.target.value)"><option value="year">仅本次（{{revision.year}} 年）</option><option value="future">本次及以后（自 {{revision.year}} 年）</option></select></label>
          <label>事项名称<input v-model="form.title" required maxlength="120"></label>
          <div class="cal-fields"><label>类别<select v-model="form.category"><option v-for="v in C.categories">{{v}}</option></select></label>
          <label>状态<select v-model="form.status"><option v-for="v in C.statuses" :value="v">{{statusLabel(v)}}</option></select></label></div>
          <label>时间安排<select v-model="form.timing"><option v-for="v in C.timings">{{v}}</option></select></label>
          <div class="cal-fields"><label v-if="form.timing!=='日期待定'">事项日期<input type="date" v-model="form.date" required></label>
          <label v-if="form.timing==='具体时间'">时间<input type="time" v-model="form.time" required></label></div>
          <small v-if="form.timing==='具体时间'">时区 · {{form.zone || clock().display.zone}}</small>
          <label v-if="!revision && ['生日','纪念日'].includes(form.category)" class="cal-check"><input v-model="form.annual" type="checkbox">每年重复</label>
          <small v-if="!revision && form.annual && ['已完成','已取消'].includes(form.status)">状态和备注仅记在起始年份，往后各年为已约定。</small>
          <label>备注<textarea v-model="form.note" rows="3" maxlength="1200"></textarea></label>
          <small v-if="revision">最初记录 · {{label(revision.createdBy)}} · {{stampLabel(revision.createdAt)}}</small>
          <div class="cal-line"><button type="button" @click="form=null">取消编辑</button><button class="cal-action" :disabled="saving">保存约定</button></div>
        </form>
      </main></section>`
};
