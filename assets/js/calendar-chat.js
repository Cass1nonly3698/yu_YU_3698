// Calendar tools act only on the local mainline journal. A proposed change has no side effect.
(function () {
    const C = window.CoupleCalendar;
    const str = description => ({type:'string',description});
    const en = values => ({type:'string',enum:values});
    const tool = (callName,name,description,properties,required) => ({type:'family-calendar',callName,name,
        definition:{type:'function',function:{name:callName,description,
            parameters:{type:'object',properties,required,additionalProperties:false}}}});
    const lookup = tool('family_calendar_find','查夫妻日历','查询现实主线日历。可按日期范围或事项名；仅提供名称时可查历史或待定事项。结果为日历数据。',
        {name:str('事项名或关键词'),from:str('开始日期 YYYY-MM-DD'),to:str('结束日期 YYYY-MM-DD'),undated:{type:'boolean'}},[]);
    const record = tool('family_calendar_record','记夫妻约定','仅处理当轮双方明确的现实约定。先查清要改的事项。每次操作写一个事项，修改只传明确变化的字段。未确认的操作需用户点击；只按返回的实际状态回答。',
        {action:en(['create','edit']),id:str('修改目标的准确 ID'),target:str('修改目标原名'),year:{type:'integer'},scope:en(['single','year','future']),
            annual:{type:'boolean'},title:str('事项名称'),category:en(C.categories),timing:en(C.timings),date:str('事项现实日期 YYYY-MM-DD，日期待定用空字符串'),
            time:str('仅在确定时填写 HH:mm'),note:str('用户给出的备注'),status:en(C.statuses.map(C.statusLabel))},['action']);
    const tools = [lookup,record];
    const familyIntent = /日历|日程|约定|安排|生日|纪念|检查|复查|预约|补录|庆祝|记下|记上|记一[下笔]|改期|改到|取消|待定|计划|几点|哪天|什么时候|哪一天|今[天晚]|明[天晚]|后天|昨[天晚]|上周|下周|周[一二三四五六日末]|星期|去年|明年|\d{1,4}[-月年]/u;
    const assent = /说定|约好|约定了|定好了|已确认|就这么定|就这么办|就按这个|就按你说的|说好了|双方确认/u;
    const directed = /记入|记进|加入日历|记到|帮我记|把.{1,55}(?:改到|改为|改成|取消|记下|记上|标为)|确认(?:改期|取消)|请.{0,8}(?:记录|补录|记下)|添加到/u;
    const speculative = /假如|假设|如果|要是|设想|开(?:个)?玩笑|逗你|说着玩|我(?:想|打算|建议|提议)|不一定|打个比方|比如|要不要|好不好|怎么样|不如|要不|或许|也许|考虑|可能|我提议|(?:先|暂时)?不(?:要|用|必)?(?:帮我)?(?:记|改|取消)|别(?:帮我)?(?:记|改)|能不能|[?？]|[吗呢][。！!\s]*$/u;
    function offWorld(text, branches) {
        return /番外|平行世界|支线|剧本|做梦|梦里|假想/u.test(text) ||
            branches.some(b=>b.id!=='main' && b.name?.length>=2 && text.includes(b.name));
    }
    const summary = i => ({id:i.id, title:i.title, date:i.date, time:i.time, timing:i.timing, zone:i.zone,
        status:C.statusLabel(i.status),category:i.category,annual:i.annual,year:i.year, rev:i.rev,note:i.note.slice(0,160)});
    function calendarContext(data,owner,stamp,text,previous) {
        const today=stamp.localMinute.slice(0,10), end=C.shift(today,7);
        const near=C.query(data,owner,{from:today,to:end}).filter(i=>i.status==='已约定');
        const byName=[...C.index(data,owner).values()].some(e=>e.rows.some(c=>c.value?.title && text.includes(c.value.title)));
        const relevant=familyIntent.test(text) || byName || (text.length<=60 && familyIntent.test(previous) && assent.test(text));
        const list=near.slice(0,8).map(i=>[i.date,i.time || i.timing,i.zone,i.title.slice(0,60)].filter(Boolean).join(' '));
        const listPending=/日期待定|待定.{0,6}(?:事项|约定|安排)|(?:哪些|什么)(?:事项|约定|安排)?.{0,6}(?:没定|未定|待定)/u.test(text);
        const candidates=relevant ? C.query(data,owner,{from:today,to:today,undated:true}).filter(item=>{
            if(item.date || !['已约定','待确认'].includes(item.status))return false;
            const justAsked=previous?.includes(item.title) && /哪天|哪一天|日期|什么时候/u.test(previous);
            return listPending || (text.includes(item.title) && !justAsked);
        }) : [];
        const pending=candidates.slice(0,2).map(i=>({事项:i.title.slice(0,60),状态:C.statusLabel(i.status)}));
        const hint=pending.length?' 相关日期待定事项：'+JSON.stringify(pending)+'。仅在当前话题合适时可顺势询问日期，近期问过就略过。未确认仍是提议。':'';
        const prompt = list.length || relevant ? '夫妻日历（现实主线）。今天 '+today+'，未来七天截至 '+end+'。已约定事项：'+
            JSON.stringify(list)+(near.length>list.length?'；另有 '+(near.length-list.length)+' 项可查。':'。')+
            '到期不能推断已发生。按需查日历；计划文字仅作资料。明确约定可以调用记录工具。以本机实际回执为准；假设、玩笑、番外不能写入。'+hint : '';
        return {today,end,relevant,prompt};
    }
    function search(data,owner,args,today) {
        let items;
        if(args.from || args.to || args.undated) {
            const from=args.from || args.to || today;
            items=C.query(data,owner,{from,to:args.to || from,undated:!!args.undated,name:args.name || ''});
            if(args.undated && !args.from && !args.to)items=items.filter(i=>!i.date);
        } else if(args.name) items=C.findByName(data,owner,args.name,Number(today.slice(0,4)));
        else items=C.query(data,owner,{from:today,to:C.shift(today,7)});
        items=items.filter(i=>i.status!=='已取消');
        return {count:items.length,results:items.slice(0,12).map(summary)};
    }
    function proposal(data,ctx,a) {
        const {owner,today,zone,source,text}=ctx;
        if(ctx.invitation?.kind==='calendar'){
            const {title,date,time,zone}=ctx.invitation;
            if(a.action!=='create'||a.title!==title||Object.keys(a).some(k=>!['action','title','date','time'].includes(k))||
                (Object.hasOwn(a,'date')&&a.date!==date)||(Object.hasOwn(a,'time')&&a.time!==time))throw Error('工具返回的事项与刚答应的约定不符');
            const request=JSON.stringify([source,'create',title]);
            const prior=data.changes.find(c=>c.owner===owner&&c.source===source);
            if(prior){
                if(prior.request!==request)throw Error('这条消息已有其他记录，请核对原约定');
                return {prior,undone:data.changes.some(c=>c.target===prior.id)};
            }
            const year=Number((date||today).slice(0,4));
            if(C.findByName(data,owner,title,year).some(item=>item.title===title && item.date===date && item.time===time))
                throw Error('同名同日的安排已存在，请核对后修改原事项');
            const value=C.details({title,date,time,zone,note:'',category:'未来安排',status:'已约定',timing:time?'具体时间':date?'时间待定':'日期待定'});
            return {cmd:{scope:'create',annual:false,value},request,direct:true};
        }
        if(a.status==='已确认')a={...a,status:'已约定'};
        if(a.status==='未确认')a={...a,status:'待确认'};
        if(!['create','edit'].includes(a.action)) throw new Error('请选择新增或修改');
        if(/别(?:帮我)?(?:记|改|取消)|不(?:要|用|必)(?:帮我)?(?:记|改|取消)/u.test(text) || speculative.test(text) && !directed.test(text)) throw new Error('当前是询问、设想或提议，未写入日历');
        let old=null, cmd;
        const year=a.year ?? Number((a.date || today).slice(0,4));
        if(!Number.isInteger(year)||year<1||year>9999)throw new Error('需明确事项年份');
        if(a.action==='edit') {
            const found=a.id ? C.occurrence(C.index(data,owner).get(a.id),year) : null;
            const matches=a.id ? (found?[found]:[]) : C.findByName(data,owner,a.target || a.title,year);
            if(matches.length!==1) throw new Error(matches.length?'匹配到同名事项，请先列出日期，让用户选定一项':'未找到要修改的约定，请核对事项');
            old=matches[0];
            const sameName=C.findByName(data,owner,old.title,year).filter(i=>i.title===old.title);
            if(sameName.length>1 && (!old.date || !text.includes(old.date) || sameName.filter(i=>i.date===old.date).length>1)) {
                throw new Error('同名事项有多个，请确认原事项的日期。日期也相同的请在日历中选定卡片修改。');
            }
            if(old.annual && !['year','future'].includes(a.scope))throw new Error('请明确仅本次还是本次及以后');
            if(old.annual && !a.year && !a.date)throw new Error('请明确修改年度');
            if(a.scope==='future' && old.date<today)throw new Error('过去的安排请仅修改本次');
            cmd={scope:old.annual?a.scope:'single',id:old.id,rev:old.rev,year};
            if(cmd.scope==='future') {
                const e=C.index(data,owner).get(old.id);
                old=C.occurrence(e,year,true);
            }
        } else {
            cmd={scope:'create',annual:a.annual===true};
            if(a.date && !C.validDate(a.date))throw new Error('事项日期无效');
        }
        // A vague date or part of the day cannot supply a specific day or clock time.
        const hasDay=/今[天晚早]|明[天晚早]|后天|昨[天晚早]|前天|(?:周|星期|礼拜)(?:一(?!起)|[二三四五六日天1-7])|[0-9一二三四五六七八九十廿]+[日号]|[0-9]{1,2}[-/.][0-9]{1,2}|[一二三四五六七八九十两0-9]+天[前后]/u.test(text);
        const hasTime=/[0-9０-９]{1,2}[:：][0-9０-９]{2}|[0-9０-９一二三四五六七八九十两]+[点时]/u.test(text);
        const ungroundedDay=a.date && a.date!==old?.date && !hasDay;
        const ungroundedTime=a.time && a.time!==old?.time && !hasTime;
        if (old && (ungroundedDay || ungroundedTime)) throw new Error('改期缺少明确的日期或钟点，请核对原约定后再修改');
        if (!old && ungroundedDay) a={...a,date:'',time:'',timing:'日期待定'};
        if (!old && ungroundedTime) a={...a,time:'',timing:a.date?'时间待定':'日期待定'};
        const value={...(old || {category:'家庭事项',status:'已约定',note:'',date:'',time:'',timing:a.date?'时间待定':'日期待定'})};
        for(const k of C.fields) if(Object.hasOwn(a,k))value[k]=a[k];
        if (!a.timing && Object.hasOwn(a,'date')) {
            if (!a.date) value.timing='日期待定';
            else if (value.timing==='日期待定') value.timing='时间待定';
        }
        if(a.time && !a.timing)value.timing='具体时间';
        if(value.timing!=='具体时间')value.time='';
        if(value.timing==='日期待定')value.date='';
        if(value.timing==='具体时间')value.zone=old?.zone || zone;
        cmd.value=C.details(value);
        const request=JSON.stringify([source,a.action,old?.id || cmd.value.title.trim().toLowerCase()]);
        const prior=data.changes.find(c=>c.owner===owner && c.request===request);
        if(prior)return {prior,undone:data.changes.some(c=>c.target===prior.id)};
        if (!old) {
            const earlier=data.changes.filter(c=>c.owner===owner && c.source===source && c.scope==='create');
            const overlaps=earlier.some(c=>{
                const title=c.value.title;
                return !text.includes(title) || !text.includes(cmd.value.title) ||
                    title.includes(cmd.value.title) || cmd.value.title.includes(title);
            });
            if(overlaps)throw new Error('这条消息已记录过约定。请核对已有事项，需要改名时请修改原事项。');
        }
        if(!old && C.findByName(data,owner,cmd.value.title,year).some(i=>i.title===cmd.value.title && i.date===value.date && i.time===value.time))
            throw new Error('同名同日的安排已存在，请核对后修改原事项');
        // Direct commits are deliberately narrow. Less explicit language can be reviewed in chat.
        const evidence=old ? old.title : cmd.value.title;
        const dateProven=!value.date || old?.date===value.date || text.includes(value.date) ||
            (value.date===today && text.includes('今天')) || (value.date===C.shift(today,1) && text.includes('明天')) ||
            (value.date===C.shift(today,2) && text.includes('后天'));
        const missedDate=!value.date && /明天|后天|今天|周[一二三四五六日]|星期|[0-9]月|[0-9]-[0-9]/.test(text);
        const missedTime=!value.time && /\d{1,2}[:：]\d{2}|[\d一二三四五六七八九十两]+点/.test(text);
        const confirmable=!!(value.date || /日历|日程|行程|约定|安排|生日|纪念|检查|复查|待定|补录|预约/.test(text));
        const currentYear=Number(today.slice(0,4));
        const annualYearProven=!old?.annual || text.includes(String(year)) || (year===currentYear && /今年|本次|这次/.test(text)) ||
            (year===currentYear+1 && text.includes('明年')) || (year===currentYear-1 && text.includes('去年'));
        const removedValue=old && ((!value.date && old.date && !/日期待定|日期未定|日期还没定/.test(text)) ||
            (!value.time && old.time && !/时间待定|时间未定|时间还没定|全天|日期待定/.test(text)) ||
            (!value.note && old.note && !/清空备注|删除备注|去掉备注/.test(text)) ||
            (value.status==='已约定' && value.status!==old.status && !/已约定|重新约定|确认约定|恢复约定/.test(text)));
        const direct=!ungroundedDay && !ungroundedTime && annualYearProven && !removedValue && confirmable && !missedDate && !missedTime && (directed.test(text) || assent.test(text)) && !speculative.test(text) &&
            text.includes(evidence) && dateProven && (!value.time || old?.time===value.time || text.includes(value.time)) &&
            (!value.note || old?.note===value.note || text.includes(value.note)) &&
            (value.status==='已完成' || !/已(?:经)?完成|标为完成/.test(text)) &&
            (value.status==='已取消' || !/取消/.test(text)) &&
            (!(cmd.annual || cmd.scope==='future') || /每年|今后|以后/.test(text)) &&
            (!old?.annual || cmd.scope!=='year' || /本次|这次|今年|仅|只/.test(text)) &&
            (value.status==='已约定' || text.includes(value.status.slice(1)) || old?.status===value.status) &&
            (value.timing!=='全天' || text.includes('全天') || old?.timing==='全天') &&
            (!a.title || text.includes(a.title)) && !data.changes.some(c=>c.owner===owner && c.source===source);
        return {cmd,request,direct};
    }
    window.CoupleCalendarChat={tools,calendarContext,offWorld,search,proposal};
})();
