// Mainline family calendar. The journal is the source of truth, including undo and annual exceptions.
(function (root, factory) {
    const calendar = factory();
    if (typeof module === 'object' && module.exports) module.exports = calendar;
    else root.CoupleCalendar = calendar;
})(typeof window === 'undefined' ? globalThis : window, function () {
    'use strict';
    const key = 'rp_hub_couple_calendar_v1';
    const statuses = ['待确认', '已约定', '已完成', '已取消'];
    const categories = ['家庭事项', '生日', '纪念日', '未来安排'];
    const timings = ['全天', '具体时间', '时间待定', '日期待定'];
    const fields = ['title', 'category', 'timing', 'date', 'time', 'zone', 'status', 'note'];
    const empty = () => ({version: 1, changes: []});
    function requireValue(test, message) { if (!test) throw new Error(message); }
    function validDate(s) {
        if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s) || s < '0001-01-01') return false;
        const d = new Date(s + 'T12:00:00Z');
        return Number.isFinite(+d) && d.toISOString().slice(0, 10) === s;
    }
    function shift(date, days) {
        const d = new Date(date + 'T12:00:00Z');
        d.setUTCDate(d.getUTCDate() + days);
        return d.toISOString().slice(0, 10);
    }
    function details(input) {
        const v = Object.fromEntries(fields.map(k => [k, String(input[k] ?? '').trim()]));
        requireValue(v.title && v.title.length <= 120, '请填写 1 至 120 字的事项名称');
        requireValue(v.note.length <= 1200, '备注最多 1200 字');
        requireValue(categories.includes(v.category) && timings.includes(v.timing) && statuses.includes(v.status), '请选择有效的类型、时间和状态');
        requireValue(v.timing === '日期待定' ? !v.date : validDate(v.date), '请核对事项日期');
        requireValue(v.timing === '具体时间' ? /^([01]\d|2[0-3]):[0-5]\d$/.test(v.time) : !v.time, '请核对具体时间');
        if (v.timing === '具体时间') {
            requireValue(v.zone && v.zone.length < 129, '具体时间需要时区');
            new Intl.DateTimeFormat('zh-CN', {timeZone: v.zone});
        } else v.zone = '';
        return v;
    }
    // Changes refer to one event. An undo appends a tombstone for one journal entry.
    function index(data, owner) {
        const events = new Map();
        for (const c of data.changes) {
            if (c.owner !== owner) continue;
            let e = events.get(c.event);
            if (!e) { e = {rows: [], undone: new Set()}; events.set(c.event, e); }
            e.rows.push(c);
            if (c.scope === 'undo') e.undone.add(c.target);
            e.rev = c.id;
        }
        return events;
    }
    const frequencies={daily:'每天',weekly:'每周',monthly:'每月',yearly:'每年'};
    const series = e => !!e?.rows.some(c=>!e.undone.has(c.id) && (c.repeat || c.scope==='all'));
    function rule(input,value) {
        requireValue(input && Object.hasOwn(frequencies,input.frequency) && typeof input.frequency==='string' &&
            Object.keys(input).every(k=>k==='frequency'||k==='until') && validDate(value.date) &&
            (!('until' in input) || input.until==='' || validDate(input.until) && input.until>=value.date),
            '请核对重复频率、开始日期和结束日期');
        return {frequency:input.frequency,until:input.until||''};
    }
    const repeatLabel=r=>r ? frequencies[r.frequency]+(r.until?' · 至 '+r.until:' · 永不结束') : '';
    const sameRule=(a,b)=>a?.frequency===b?.frequency && (a?.until||'')===(b?.until||'');
    function matches(seg,day) {
        if(!seg || day<seg.value.date || seg.repeat?.until && day>seg.repeat.until)return false;
        const start=seg.value.date;
        switch(seg.repeat?.frequency){
            case 'daily':return true;
            case 'weekly':return (Date.parse(day)-Date.parse(start))%604800000===0;
            case 'monthly':return day.slice(8)===start.slice(8);
            case 'yearly':return day.slice(5)===start.slice(5);
            default:return start===day;
        }
    }
    // Segment boundaries and overrides use the scheduled day, never the rescheduled day.
    // An edit replaces only the selected suffix. Stable single-day overrides survive rule edits.
    function schedule(e) {
        let parts=[];
        const singles=new Map();
        // A legacy birthday can adopt the new rules without losing earlier yearly exceptions.
        if(e.rows[0]?.annual){
            const prior={...e,rows:e.rows.slice(0,e.rows.findIndex(r=>r.scope==='all'&&!e.undone.has(r.id)))};
            const years=new Set(prior.rows.filter(r=>r.initial||r.scope==='year').map(r=>r.year));
            for(const year of years){
                const old=occurrence(prior,year), base=occurrence(prior,year,true);
                if(!old||!base)continue;
                const patch=Object.fromEntries(fields.filter(k=>old[k]!==base[k]).map(k=>[k,old[k]]));
                if(['timing','time','zone'].some(k=>Object.hasOwn(patch,k)))for(const k of ['timing','time','zone'])patch[k]=old[k];
                singles.set(base.date,patch);
            }
        }
        for(const row of e.rows) {
            if(e.undone.has(row.id)||row.scope==='undo')continue;
            if(row.scope==='once') {
                singles.set(row.anchor,{...singles.get(row.anchor),...row.value});
            } else if(row.scope==='all' || row.scope==='create' && row.repeat || row.scope==='future' && row.anchor) {
                const cut=row.scope==='future'?row.anchor:'';
                parts=parts.filter(p=>p.cut<cut);
                parts.push({cut,value:row.value,repeat:row.repeat});
                for(const [day,patch] of singles)if(day>=cut && (!matches(row,day)||row.value.status==='已取消' && patch.status!=='已完成'))singles.delete(day);
            }
        }
        return {parts,singles};
    }
    function instance(e,state,day,rulesOnly=false) {
        if(!validDate(day))return null;
        const seg=state.parts.findLast(p=>day>=p.cut);
        if(!matches(seg,day))return null;
        const first=e.rows[0];
        return {...seg.value,date:day,...(!rulesOnly&&state.singles.get(day)),anchor:day,series:true,
            seriesStart:state.parts[0].value.date,repeat:seg.repeat,id:first.event,annual:false,year:0,
            rev:e.rev,createdAt:first.at,createdBy:first.by};
    }
    function between(e,from,to) {
        const st=schedule(e), days=new Set(st.singles.keys()), items=[];
        for(let day=from;day<=to;day=shift(day,1)){
            days.add(day);
            if(day===to)break;
        }
        for(const day of days){
            const item=instance(e,st,day);
            if(item && item.date>=from && item.date<=to)items.push(item);
        }
        return items;
    }
    function seriesChange(e,c,cmd) {
        const isSeries=series(e), once=c.scope==='once', all=c.scope==='all';
        requireValue(typeof cmd.anchor==='string' && c.by==='user' && (all || isSeries && (once || c.scope==='future')), '请在日历选择修改范围');
        const anchor=cmd.anchor;
        const old=isSeries?instance(e,schedule(e),anchor,!once):occurrence(e,Number(anchor.slice(0,4)));
        requireValue(old && (isSeries || old.date===anchor) && (!once || !cmd.repeat),'该次约定已变化，请重新选择');
        const updated=details({...old,...cmd.value});
        requireValue(validDate(updated.date) && (all || once || updated.date>=anchor),'请核对开始日期');
        c.anchor=anchor;
        if(once) {
            c.value=Object.fromEntries(fields.filter(k=>updated[k]!==old[k]).map(k=>[k,updated[k]]));
            if(['timing','time','zone'].some(k=>Object.hasOwn(c.value,k)))for(const k of ['timing','time','zone'])c.value[k]=updated[k];
            requireValue(Object.keys(c.value).length,'内容没有变化');
        }else{
            requireValue(updated.status!=='已完成','完成仅适用于本次');
            c.value=updated;
            if(cmd.repeat)c.repeat=rule(cmd.repeat,updated);
            requireValue(isSeries || e.rows[0].annual || c.repeat,'请选择重复频率');
        }
    }


    function occurrence(e, year, rulesOnly = false) {
        if(series(e))return instance(e,schedule(e),year,rulesOnly);
        if (!e) return null;
        const rows = e.rows.filter(c => c.scope !== 'undo' && !e.undone.has(c.id));
        const first = rows[0];
        if (!first || first.scope !== 'create') return null;
        let value = first.value;
        if (first.annual) {
            if (year < first.year) return null;
            for (const c of rows) if (c.scope === 'future' && c.year <= year) value = {...value, ...c.value};
            value = {...value, date: String(year).padStart(4,'0') + value.date.slice(4)};
            if (!rulesOnly && year===first.year && first.initial) value={...value,...first.initial};
            for (const c of rows) if (!rulesOnly && c.scope === 'year' && c.year === year) value = {...value, ...c.value};
            if (!validDate(value.date)) return null; // Gregorian February 29 falls only in leap years.
        } else {
            for (const c of rows) if (c.scope === 'single') value = c.value;
        }
        return {...value, id:first.event, annual:first.annual, year:first.annual ? year : 0,
            rev:e.rev, createdAt:first.at, createdBy:first.by};
    }
    function query(data, owner, {from, to, name = '', undated = false}) {
        requireValue(validDate(from) && validDate(to) && from <= to && +to.slice(0,4) - +from.slice(0,4) <= 2, '请指定有效的日期范围（最多跨三个年份）');
        const needle = name.trim().toLocaleLowerCase();
        const results = [];
        for (const e of index(data,owner).values()) {
            if(series(e)){
                results.push(...between(e,from,to).filter(i=>i.title.toLocaleLowerCase().includes(needle)));
                continue;
            }
            for (let year = +from.slice(0,4); year <= +to.slice(0,4); year++) {
                const item = occurrence(e,year);
                if (item && (!needle || item.title.toLocaleLowerCase().includes(needle)) &&
                    (item.date ? item.date >= from && item.date <= to : undated)) results.push(item);
                if (!e.rows[0].annual) break;
            }
        }
        return results.sort((a,b) => (a.date || '9999').localeCompare(b.date || '9999') || a.time.localeCompare(b.time) || a.title.localeCompare(b.title));
    }
    function findByName(data, owner, name, year) {
        const needle = String(name || '').trim().toLocaleLowerCase();
        requireValue(needle, '请提供事项名');
        const matches=[];
        for (const e of index(data,owner).values()) {
            if(series(e)){
                const st=schedule(e);
                for(const seg of st.parts.slice().reverse()){
                    const item=instance(e,st,seg.value.date);
                    if(item && item.title.toLocaleLowerCase().includes(needle)){matches.push(item);break;}
                }
                continue;
            }
            const start=Math.max(year,e.rows[0].year || 0);
            const years=e.rows[0].annual ? new Set([start,...e.rows.slice().reverse().map(c=>c.year).filter(Boolean)]) : [0];
            for(const y of years) {
                const item=occurrence(e,y);
                if(item && item.title.toLocaleLowerCase().includes(needle)) { matches.push(item); break; }
            }
        }
        return matches;
    }
    const yearOf = date => Number(date.slice(0,4));
    function append(data, owner, cmd, meta = {}) {
        if (meta.by === 'character' && cmd.scope === 'create' && meta.source) {
            requireValue(!wasSkipped(data,owner,[meta.source]), '这段约定已略过，不能重复新增');
            const decision = data.decisions?.find(d => d.owner === owner && d.keys.includes(meta.source));
            requireValue(!decision, '这段对话已有确认卡或处理记录，请核对原卡');
            // Older versions recorded undo as a change, before a separate decision existed.
            const earlier = data.changes.filter(c=>c.owner===owner && c.by==='character' && c.scope==='create' &&
                c.source===meta.source && c.request!==meta.request);
            requireValue(!earlier.some(c=>data.changes.some(u=>u.scope==='undo' && u.target===c.id)),
                '这段约定已撤销，不能重新新增');
        }
        return appendChange(data,owner,cmd,meta);
    }
    function appendChange(data, owner, cmd, meta) {
        requireValue(typeof owner === 'string' && owner.length && !owner.includes('__branch__'), '请选择主线角色');
        const {by = 'user', source = '', request = '', at = Date.now()} = meta;
        const events = index(data, owner);
        if (request) {
            const prior = data.changes.find(c => c.owner === owner && c.request === request);
            if (prior) return {change:prior, duplicate:true, undone:events.get(prior.event).undone.has(prior.id)};
        }
        const c = {id:crypto.randomUUID(), event:cmd.id || crypto.randomUUID(), owner, by, source, request, at, scope:cmd.scope};
        if(meta.confirmedBy === 'user') c.confirmedBy='user';
        const e = events.get(c.event);
        if (cmd.scope === 'create') {
            requireValue(!e, '该事项已经存在');
            // Optional outward links are owned by the event, independent of annual occurrences.
            c.links=[];
            c.value = details(cmd.value);
            if (by==='character') {
                const yr=yearOf(c.value.date) || new Date(at).getUTCFullYear();
                const exists=[...events.values()].some(event=>{
                    const item=series(event) && c.value.date ? between(event,c.value.date,c.value.date).find(v=>v.title===c.value.title && v.time===c.value.time) : occurrence(event,yr);
                    return item && item.title===c.value.title && item.date===c.value.date && item.time===c.value.time;
                });
                requireValue(!exists, '同名同日的安排已经存在，请核对原事项');
            }
            c.annual = cmd.annual === true;
            if(cmd.repeat){
                requireValue(!c.annual && (by==='user'||c.confirmedBy==='user') && ['已约定','待确认'].includes(c.value.status),'重复约定须先确认，完成请单独标记本次');
                c.repeat=rule(cmd.repeat,c.value);
            }
            c.year = c.annual ? yearOf(c.value.date) : 0;
            requireValue(!c.annual || (c.year && ['生日','纪念日'].includes(c.value.category)), '每年重复需要生日或纪念日及确定日期');
            if (c.annual && ['已完成','已取消'].includes(c.value.status)) {
                c.initial={status:c.value.status,note:c.value.note};
                c.value={...c.value,status:'已约定',note:''};
            }
        } else {
            requireValue(e && e.rev === cmd.rev, '该事项已有后续修改，请重新查看后操作');
            if (cmd.scope === 'undo') {
                requireValue(c.event === e.rows.at(-1).event && cmd.target === e.rev && !e.undone.has(cmd.target) && e.rows.at(-1).scope !== 'undo', '这次修改已有后续记录，无法直接撤销');
                c.target = cmd.target;
            } else if(series(e)||cmd.scope==='all'){
                seriesChange(e,c,cmd);
            } else {
                const annual = e.rows[0].annual;
                requireValue(annual ? ['future','year'].includes(cmd.scope) : cmd.scope === 'single', '请选择正确的修改范围');
                c.year = annual ? cmd.year : 0;
                requireValue(!annual || (Number.isInteger(c.year) && c.year >= e.rows[0].year && c.year <= 9999), '重复事项年份无效');
                const ruleOnly = cmd.scope === 'future';
                const old = occurrence(e,c.year,ruleOnly);
                requireValue(old, '该次事项不存在');
                const updated = details({...old,...cmd.value});
                if (annual) {
                    requireValue(validDate(updated.date) && yearOf(updated.date) === c.year && ['生日','纪念日'].includes(updated.category), '年度安排需保留该年日期及类型');
                    requireValue(!ruleOnly || updated.status !== '已完成', '完成仅适用于本次');
                }
                c.value = fields.reduce((v,k) => {
                    if (!annual || updated[k] !== old[k]) v[k] = updated[k];
                    return v;
                }, {});
                requireValue(fields.some(k => updated[k] !== old[k]), '内容没有变化');
                if (annual && ['timing','time','zone'].some(k=>updated[k]!==old[k])) {
                    for (const k of ['timing','time','zone']) c.value[k]=updated[k];
                }
            }
        }
        data.changes.push(c);
        return {change:c,duplicate:false};
    }
    function validate(data) {
        requireValue(data?.version === 1 && Array.isArray(data.changes), '日历资料版本或结构无效');
        const ids = new Set(), groups = new Map();
        for (const c of data.changes) {
            requireValue(c && (!Object.hasOwn(c,'confirmedBy') || c.confirmedBy==='user') && typeof c.id === 'string' && c.id && !ids.has(c.id) && typeof c.event === 'string' && c.event &&
                typeof c.owner === 'string' && c.owner && !c.owner.includes('__branch__') && ['user','character'].includes(c.by) &&
                Number.isSafeInteger(c.at) && typeof c.source === 'string' && typeof c.request === 'string', '日历变更记录无效');
            ids.add(c.id);
            const key = JSON.stringify([c.owner,c.event]);
            let e = groups.get(key);
            if (!e) { e = {rows:[],undone:new Set()}; groups.set(key,e); }
            if (c.scope === 'undo') {
                requireValue(!c.repeat && !c.anchor && e.rev === c.target && e.rows.at(-1)?.scope !== 'undo', '日历撤销关联无效');
                e.undone.add(c.target);
            } else {
                requireValue(c.value && typeof c.value === 'object' && !Array.isArray(c.value) &&
                    Object.keys(c.value).every(k => fields.includes(k) && typeof c.value[k] === 'string'), '日历事项字段无效');
                if (c.scope === 'create') {
                    requireValue(c.links===undefined || Array.isArray(c.links) && c.links.every(link=>link &&
                        ['shell','growth','letter'].includes(link.kind) && typeof link.id==='string' && link.id), '日历关联无效');
                    requireValue(!e.rows.length && typeof c.annual === 'boolean', '日历创建记录重复');
                    const v = details(c.value);
                    if(c.repeat){
                        rule(c.repeat,v);
                        requireValue(!c.annual && (c.by==='user'||c.confirmedBy==='user') && ['已约定','待确认'].includes(v.status),'重复约定无效');
                    }
                    if(c.initial) requireValue(c.annual && ['已完成','已取消'].includes(c.initial.status) && typeof c.initial.note==='string' &&
                        c.initial.note.length<=1200 && Object.keys(c.initial).every(k=>['note','status'].includes(k)), '起始年度单次安排无效');
                    requireValue(c.annual ? (validDate(v.date) && c.year === yearOf(v.date) && ['生日','纪念日'].includes(v.category) && ['已约定','待确认'].includes(v.status)) : c.year===0, '日历年度规则无效');
                } else if(series(e)||c.scope==='all'){
                    const replay={scope:c.scope,by:c.by};
                    seriesChange(e,replay,c);
                    requireValue(sameRule(replay.repeat,c.repeat) && fields.every(k=>replay.value[k]===c.value[k]),'重复约定记录不一致');
                } else {
                    requireValue(!c.repeat && !c.anchor && e.rows.length && !e.undone.has(e.rows[0].id) && (e.rows[0].annual ?
                        ['future','year'].includes(c.scope) && Number.isInteger(c.year) && c.year >= e.rows[0].year && c.year <= 9999 : c.scope === 'single'), '日历修改缺少有效事项');
                    const prev = occurrence(e,c.year,c.scope==='future');
                    requireValue(prev, '日历原记录无效');
                    const updated=details({...prev,...c.value});
                    if(e.rows[0].annual) requireValue(validDate(updated.date) && yearOf(updated.date)===c.year &&
                        ['生日','纪念日'].includes(updated.category) && (c.scope!=='future' || updated.status!=='已完成'), '日历年度修改无效');
                }
            }
            e.rows.push(c); e.rev = c.id;
        }
        validateDecisions(data);
        return data;
    }
    const messageId = id => typeof id === 'string' && id.length > 0 && id.length <= 512;
    const mainOwner = owner => messageId(owner) && !owner.includes('__branch__');
    const requestFor = id => JSON.stringify(['calendar-proposal',id]);
    function wasSkipped(data,owner,keys) {
        return data.legacySkips?.some(row => row.owner === owner && keys.includes(row.source));
    }
    function checkOffer(offer) {
        const {source,proposal,agreement,cmd,evidence} = offer;
        requireValue([source,proposal,agreement].every(messageId) && Array.isArray(evidence) &&
            evidence.length > 0 && evidence.length <= 32, '候选缺少可核对的主线来源');
        const sources = new Map();
        for (const row of evidence) {
            requireValue(row && messageId(row.id) && !sources.has(row.id) && ['user','assistant'].includes(row.role) &&
                typeof row.fingerprint === 'string' && /^[0-9a-f]{64}$/.test(row.fingerprint) &&
                Object.keys(row).every(k => ['id','role','fingerprint'].includes(k)), '候选的原消息标识无效或重复');
            sources.set(row.id,row.role);
        }
        requireValue(sources.get(source) === 'user' && sources.has(proposal) && sources.has(agreement), '无法核对提议、同意和当前主线消息');
        requireValue(cmd?.scope === 'create' && cmd.annual === false && Object.keys(cmd).every(k=>['scope','annual','value','repeat'].includes(k)) &&
            cmd.value && Object.keys(cmd.value).every(k=>fields.includes(k)) && cmd.value.status === '已约定', '确认卡仅支持新增约定');
        if (offer.dateSource !== undefined && offer.dateSource !== '') {
            requireValue(validDate(cmd.value.date) && sources.has(offer.dateSource), '日期来源必须对应本候选已核对的原消息');
        }
        return {scope:'create',annual:false,value:details(cmd.value),...(cmd.repeat?{repeat:rule(cmd.repeat,details(cmd.value))}:{})};
    }
    function validateDecisions(data) {
        if (data.legacySkips !== undefined) {
            requireValue(Array.isArray(data.legacySkips), '日历略过记录无效');
            const keys = new Set();
            for (const row of data.legacySkips) {
                const key = JSON.stringify([row?.owner,row?.source]);
                requireValue(mainOwner(row?.owner) && messageId(row.source) && !keys.has(key), '日历略过来源无效或重复');
                keys.add(key);
            }
        }
        if (data.decisions === undefined) return;
        requireValue(Array.isArray(data.decisions), '日历确认卡记录无效');
        const ids = new Set(), occupied = new Set();
        const changes = new Map(data.changes.map(c=>[c.id,c]));
        for (const d of data.decisions) {
            requireValue(d && messageId(d.id) && !ids.has(d.id) && mainOwner(d.owner) &&
                Number.isSafeInteger(d.rev) && d.rev > 0 && ['pending','skipped','written'].includes(d.state),
                '日历确认卡身份或版本无效');
            checkOffer(d);
            ids.add(d.id);
            requireValue(Array.isArray(d.keys) && [d.source,d.proposal,d.agreement].every(k=>d.keys.includes(k)), '日历确认卡缺少来源');
            for (const id of d.keys) {
                const key = JSON.stringify([d.owner,id]);
                requireValue(messageId(id) && !occupied.has(key), '日历确认卡来源被重复占用');
                occupied.add(key);
            }
            if (d.state === 'written') {
                const change = changes.get(d.changeId);
                requireValue(change?.owner === d.owner && change.scope === 'create' && change.source === d.source &&
                    change.by === 'character' && change.confirmedBy === 'user' && change.request === requestFor(d.id) &&
                    !change.annual && sameRule(change.repeat,d.cmd.repeat) && fields.every(k=>change.value[k]===d.cmd.value[k]), '日历确认卡与实际写入回执不一致');
            } else requireValue(d.changeId === undefined, '未写入的日历候选不能带有成功回执');
        }
    }
    function decisionResult(data,decision,duplicate,lookup) {
        const change = decision.changeId && (lookup ? lookup.byId.get(decision.changeId) :
            data.changes.find(c=>c.owner===decision.owner && c.id===decision.changeId));
        requireValue(decision.state !== 'written' || change, '日历确认卡缺少原写入记录');
        const undone = change && (lookup ? lookup.undone.has(change.id) :
            data.changes.some(c=>c.owner===decision.owner && c.scope==='undo' && c.target===change.id));
        return {decision,state:undone?'undone':decision.state,change,duplicate};
    }
    function decisionStates(data,owner) {
        const decisions = data.decisions?.filter(d=>d.owner===owner) || [];
        if (!decisions.length) return [];
        const lookup = {byId:new Map(),undone:new Set()};
        for (const c of data.changes) if (c.owner===owner) {
            lookup.byId.set(c.id,c);
            if (c.scope==='undo') lookup.undone.add(c.target);
        }
        return decisions.map(d=>decisionResult(data,d,false,lookup));
    }
    function decisionState(data,owner,id) {
        const decision = data.decisions?.find(d=>d.owner===owner && d.id===id);
        return decision ? decisionResult(data,decision,false) : null;
    }
    function offer(db,owner,input,guard) {
        requireValue(mainOwner(owner), '只能在主线生成约定候选');
        const cmd = checkOffer(input);
        const {source,proposal,agreement,evidence,expectedRev} = input;
        requireValue(expectedRev === undefined || (Number.isSafeInteger(expectedRev) && expectedRev >= 0), '候选版本无效');
        const keys = [...new Set([source,proposal,agreement])];
        return transact(db,owner,data=>{
            requireValue(!wasSkipped(data,owner,keys), '这段约定已略过，不能重复新增');
            const matches = (data.decisions || []).filter(d=>d.owner===owner && keys.some(k=>d.keys.includes(k)));
            requireValue(matches.length<=1, '所选来源关联了不同约定，请分别核对原确认卡');
            let d = matches[0];
            const old = data.changes.find(c=>c.owner===owner && c.scope==='create' && c.by==='character' &&
                keys.includes(c.source) && c.id!==d?.changeId);
            if (old) {
                const undone = data.changes.some(c=>c.scope==='undo' && c.target===old.id);
                throw new Error(undone ? '这段约定已撤销，不能重新新增' : '这段约定已有写入回执，请查看原安排');
            }
            if (!d) {
                requireValue(expectedRev === undefined || expectedRev === 0, '原候选已变化，请核对最新确认卡');
                d = {id:crypto.randomUUID(),rev:1,owner,source,proposal,agreement,keys,cmd,evidence,state:'pending'};
                if (input.dateSource) d.dateSource=input.dateSource;
                (data.decisions ||= []).push(d);
                return decisionResult(data,d,false);
            }
            // Regenerating the same turn never replaces the reviewed card. A later detail turn may
            // revise a pending card, while each earlier originating turn remains reserved.
            const newTurn = !d.keys.includes(source);
            if (d.state === 'pending' && newTurn) {
                requireValue(expectedRev === undefined || expectedRev === d.rev, '候选已有后续修改，请核对最新确认卡');
                const prev = d.cmd.value, next = cmd.value;
                requireValue((!prev.date || next.date) && (!prev.time || next.time) && (!prev.note || next.note),
                    '原候选已有日期、时间或备注，请带上仍有效的原消息依据再更新');
                if (d.dateSource && next.date===prev.date) {
                    const old=d.evidence.find(e=>e.id===d.dateSource);
                    requireValue(old && evidence.some(e=>e.id===old.id && e.role===old.role && e.fingerprint===old.fingerprint),
                        '请保留此前确定日期的原消息依据');
                } else if (input.dateSource) d.dateSource=input.dateSource;
                else requireValue(!d.dateSource, '改期请提供新的日期来源');
                Object.assign(d,{source,proposal,agreement,cmd,evidence,rev:d.rev+1});
            }
            const additional = !newTurn ? [] : (d.state==='pending'?keys:[source]).filter(k=>!d.keys.includes(k));
            d.keys.push(...additional);
            // Terminal decisions also remember a later trigger that referred back to this proposal.
            // That turn cannot generate a second candidate by changing its title or source anchors.
            return {...decisionResult(data,d,!newTurn || d.state!=='pending'),updated:additional.length>0};
        },true,guard);
    }
    function decide(db,owner,id,rev,action,guard = () => true) {
        requireValue(['confirm','skip'].includes(action), '无效的确认卡操作');
        return transact(db,owner,data=>{
            const d = data.decisions?.find(row=>row.owner===owner && row.id===id);
            requireValue(d && mainOwner(owner), '未找到这张主线确认卡');
            requireValue(guard(d), '原约定或会话已变化，请重新核对来源');
            if (d.state !== 'pending') return decisionResult(data,d,true);
            requireValue(d.rev===rev, '候选已有后续修改，请核对最新确认卡');
            if (action==='confirm') {
                const written = appendChange(data,owner,checkOffer(d),{
                    by:'character',confirmedBy:'user',source:d.source,request:requestFor(d.id)
                });
                d.state='written';
                d.changeId=written.change.id;
            } else d.state='skipped';
            d.rev++;
            return decisionResult(data,d,false);
        },true);
    }
    function skipLegacy(db,owner,source,guard) {
        requireValue(mainOwner(owner) && messageId(source), '无法核对旧确认卡的主线来源');
        return transact(db,owner,data=>{
            requireValue(!data.changes.some(c=>c.owner===owner && c.by==='character' && c.scope==='create' &&
                c.source===source), '这条原消息已有写入记录，请核对原回执');
            if (wasSkipped(data,owner,[source])) return {duplicate:true};
            const decision=data.decisions?.find(d=>d.owner===owner && d.keys.includes(source));
            if (decision?.state==='pending') {
                decision.state='skipped';
                decision.rev++;
            }
            (data.legacySkips ||= []).push({owner,source});
            return {duplicate:false};
        },true,guard);
    }
    function transact(db, owner, action, mutate, guard = () => true) {
        return new Promise((resolve,reject) => {
            const tx = db.transaction('store', mutate ? 'readwrite' : 'readonly');
            const store = tx.objectStore('store');
            const req = store.get(key);
            let result, failure;
            req.onsuccess = () => {
                try {
                    const data = req.result === undefined ? empty() : req.result;
                    requireValue(data?.version === 1 && Array.isArray(data.changes), '日历资料无法识别');
                    requireValue(guard(), '页面或会话已变化，请重新打开日历');
                    if (mutate) requireValue(!globalThis.RPHubStorage?.writesArePaused?.() && !globalThis.localStorage?.getItem('rp_hub_full_backup_pending_v1'), '恢复期间无法修改日历');
                    result = action(data);
                    if (mutate && (!result.duplicate || result.updated)) store.put(data,key);
                } catch (err) { failure = err; tx.abort(); }
            };
            tx.oncomplete = () => resolve(result);
            tx.onabort = tx.onerror = () => reject(failure || tx.error || new Error('日历读写失败'));
        });
    }
    const read = db => transact(db,null,data => data,false);
    const write = (db,owner,cmd,meta={},guard) => transact(db,owner,data => append(data,owner,cmd,meta),true,guard);
    return {key, frequencies,repeatLabel,series,rule, statusLabel:s=>s==='待确认'?'未确认':s==='已约定'?'已确认':s, statuses, categories, timings, fields, empty, validDate, shift, details, index, occurrence, query, findByName, append, validate, read, write,
        offer,decide,decisionState,decisionStates,skipLegacy};
});
