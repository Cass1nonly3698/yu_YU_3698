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
    function occurrence(e, year, rulesOnly = false) {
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
    function append(data, owner, cmd, meta) {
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
                    const item=occurrence(event,yr);
                    return item && item.title===c.value.title && item.date===c.value.date && item.time===c.value.time;
                });
                requireValue(!exists, '同名同日的安排已经存在，请核对原事项');
            }
            c.annual = cmd.annual === true;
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
                requireValue(e.rev === c.target && e.rows.at(-1)?.scope !== 'undo', '日历撤销关联无效');
                e.undone.add(c.target);
            } else {
                requireValue(c.value && typeof c.value === 'object' && !Array.isArray(c.value) &&
                    Object.keys(c.value).every(k => fields.includes(k) && typeof c.value[k] === 'string'), '日历事项字段无效');
                if (c.scope === 'create') {
                    requireValue(c.links===undefined || Array.isArray(c.links) && c.links.every(link=>link &&
                        ['shell','growth','letter'].includes(link.kind) && typeof link.id==='string' && link.id), '日历关联无效');
                    requireValue(!e.rows.length && typeof c.annual === 'boolean', '日历创建记录重复');
                    const v = details(c.value);
                    if(c.initial) requireValue(c.annual && ['已完成','已取消'].includes(c.initial.status) && typeof c.initial.note==='string' &&
                        c.initial.note.length<=1200 && Object.keys(c.initial).every(k=>['note','status'].includes(k)), '起始年度单次安排无效');
                    requireValue(c.annual ? (validDate(v.date) && c.year === yearOf(v.date) && ['生日','纪念日'].includes(v.category) && ['已约定','待确认'].includes(v.status)) : c.year===0, '日历年度规则无效');
                } else {
                    requireValue(e.rows.length && !e.undone.has(e.rows[0].id) && (e.rows[0].annual ?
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
        return data;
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
                    if (mutate && !result.duplicate) store.put(data,key);
                } catch (err) { failure = err; tx.abort(); }
            };
            tx.oncomplete = () => resolve(result);
            tx.onabort = tx.onerror = () => reject(failure || tx.error || new Error('日历读写失败'));
        });
    }
    const read = db => transact(db,null,data => data,false);
    const write = (db,owner,cmd,meta={},guard) => transact(db,owner,data => append(data,owner,cmd,meta),true,guard);
    return {key, statusLabel:s=>s==='待确认'?'未确认':s==='已约定'?'已确认':s, statuses, categories, timings, fields, empty, validDate, shift, details, index, occurrence, query, findByName, append, validate, read, write};
});
