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
    const record = tool('family_calendar_record','记夫妻约定','仅用于当轮明确的历史补录、年度规则或修改已有日历事项。先查清目标，修改只传明确变化的字段。双方达成的单次或重复未来安排用 family_calendar_propose。按实际执行回执说明待确认或已保存。',
        {action:en(['create','edit']),id:str('修改目标的准确 ID'),target:str('修改目标原名'),year:{type:'integer'},scope:en(['single','year','future']),
            annual:{type:'boolean'},title:str('事项名称'),category:en(C.categories),timing:en(C.timings),date:str('事项现实日期 YYYY-MM-DD，日期待定用空字符串'),
            time:str('仅在确定时填写 HH:mm'),note:str('用户给出的备注'),status:en(C.statuses.map(C.statusLabel))},['action']);
    const candidate = tool('family_calendar_propose','拟夫妻约定',
        '仅为双方已谈妥的现实主线未来安排准备一张确认卡。结合完整近期对话，提议、同意和后来敲定细节可以在不同轮。'+
        '当前互动、单方建议、多选未定、玩笑、拒绝、换题、梦境或转述时直接聊天或澄清。用户不必说功能名。'+
        '使用「约定来源」内的消息 ID。proposal 是原提议，agreement 是同意或明确交代记录的依据；讨论细节时沿用原提议。'+
        '同一句用户明确交代已约好的事项时两者可相同。title 摘取原话中的事项。补充原候选时沿用其提议和同意 ID，只需附发生变化的细节。'+
        '双方明确约好的重复安排须附 frequency、repeatSource 和 repeatQuote（完整周期原话），每周几从原提议当天或之后首个对应日开始，其他情况引用明确首日。约有结束日期时附 endSource 和 endQuote。日期、钟点和地点只摘录来源原句，不填推测。没有日期或钟点时省略相应字段。仅回执已保存才能说写入，待确认时请用户核对卡片。',
        {proposal:str('最初提出此安排的消息 ID'),agreement:str('同意此安排或明确交代已达成约定的消息 ID'),
            title:str('简短事项名，选原话中一段连续文字'),titleSource:str('事项名来源，省略时取 proposal'),
            frequency:en(Object.keys(C.frequencies)),repeatSource:str('明确约定周期的消息 ID'),repeatQuote:str('原文周期，如每周日'),
            endSource:str('结束日期的原消息 ID'),endQuote:str('结束日期原文，未约定结束日则省略'),
            dateSource:str('明确此次日期的原消息 ID'),dateQuote:str('原文日期，如明天、下周五、2026-12-20；不确定则省略'),
            timeSource:str('明确时间的原消息 ID'),timeQuote:str('原文具体钟点或全天，如下午三点、15:30、全天'),
            placeSource:str('明确地点的消息 ID'),place:str('原文地点，未商定则省略')},
        ['proposal','agreement','title']);
    const tools = [lookup,record,candidate];
    const familyIntent = /日历|日程|约定|安排|生日|纪念|检查|复查|预约|补录|庆祝|记下|记上|记一[下笔]|改期|改到|取消|待定|计划|几点|哪天|什么时候|哪一天|今[天晚]|明[天晚]|后天|昨[天晚]|上周|下周|周[一二三四五六日末]|星期|去年|明年|\d{1,4}[-月年]/u;
    const assent = /说定|约好|约定了|定好了|已确认|就这么定|就这么办|就按这个|就按你说的|说好了|双方确认/u;
    const directed = /记入|记进|加入日历|记到|帮我记|把.{1,55}(?:改到|改为|改成|取消|记下|记上|标为)|确认(?:改期|取消)|请.{0,8}(?:记录|补录|记下)|添加到/u;
    const speculative = /假如|假设|如果|要是|设想|开(?:个)?玩笑|逗你|说着玩|我(?:想|打算|建议|提议)|不一定|打个比方|比如|要不要|好不好|怎么样|不如|要不|或许|也许|考虑|可能|我提议|(?:先|暂时)?不(?:要|用|必)?(?:帮我)?(?:记|改|取消)|别(?:帮我)?(?:记|改)|能不能|[?？]|[吗呢][。！!\s]*$/u;
    function offWorld(text) {
        // Same boundary for journal, calendar and Chant. A branch name is
        // neither a source nor a reason to block an unrelated family action.
        const classify=window.RPHubDialogueMemory?.classify;
        return classify ? classify(text).reported : /番外|平行世界|支线|做梦|梦里|假想/u.test(text);
    }
    const summary = i => ({id:i.id, title:i.title, date:i.date, time:i.time, timing:i.timing, zone:i.zone,
        status:C.statusLabel(i.status),category:i.category,...(i.repeat?{repeat:i.repeat}:{}),annual:i.annual,year:i.year, rev:i.rev,note:i.note.slice(0,160)});
    function calendarContext(data,owner,stamp,text,previous) {
        const today=stamp.localMinute.slice(0,10), end=C.shift(today,7);
        const near=C.query(data,owner,{from:today,to:end}).filter(i=>i.status==='已约定');
        const byName=[...C.index(data,owner).values()].some(e=>e.rows.some(c=>c.value?.title && text.includes(c.value.title)));
        const relevant=familyIntent.test(text) || byName || (text.length<=60 && familyIntent.test(previous) && assent.test(text));
        const list=near.slice(0,8).map(i=>[i.date,i.time || i.timing,i.zone,i.title.slice(0,60),C.repeatLabel(i.repeat)].filter(Boolean).join(' '));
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
            '到期不能推断已发生。按需查日历；计划文字仅作资料。双方谈妥的单次或重复安排可拟确认卡，以本机实际回执为准。'+hint : '';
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
    // The current chat model decides intent. The program accepts only sources that were
    // actually visible to that model and verifies concrete fields against those sources.
    function sourceStamp(row) {
        return JSON.stringify([row.role,String(row.id),row.shellSentAt?.localMinute,
            row.shellSentAt?.zone,row.realTimeDisplay?.localMinute,row.realTimeDisplay?.zone]);
    }
    function sourceSignature(row) {
        return JSON.stringify([sourceStamp(row),row.content]);
    }
    function sourceEvidence(row) {
        if (!row?.id || !['user','assistant'].includes(row.role) || row.worldDiscussion ||
            row.proactive || row.responseError || typeof row.content!=='string') return null;
        let text=window.RPHubUtils.parseCot(row.content).main.replace(/```[\s\S]*?(?:```|$)/g,'\n').trim();
        if (/<[a-z!/][^>]*>/i.test(text)) {
            // Only top-level speech outside an HTML card is eligible. An inert template
            // never mounts the card, so hidden details and tool-generated forms stay out.
            if (typeof document==='undefined') return null;
            const template=document.createElement('template');
            template.innerHTML=text;
            text=Array.from(template.content.childNodes).filter(node=>node.nodeType===3)
                .map(node=>node.textContent.trim()).filter(Boolean).join('\n\n');
        }
        if (!text) return null;
        const stamp=[row.shellSentAt,row.realTimeDisplay].find(s=>typeof s?.localMinute==='string' && C.validDate(s.localMinute.slice(0,10)));
        return {id:String(row.id),role:row.role,text,day:stamp?.localMinute.slice(0,10)||'',zone:stamp?.zone||''};
    }
    function semanticSources(history,latestIndex,messages,offWorld) {
        const first=Math.max(0,latestIndex-23), wires=new Map();
        for (const m of messages) {
            if (m._classicMemory || !['assistant','user'].includes(m.role) || typeof m.content!=='string') continue;
            for (const index of m._sourceIndexes||[]) if (index>=first && index<=latestIndex) wires.set(index,m);
        }
        const sources=[], seen=new Set();
        for (let index=latestIndex;index>=first;index--) {
            const row=history[index];
            if (!row || row.worldDiscussion || offWorld(row)) break;
            const m=wires.get(index);
            if (m?.role!==row.role) continue;
            const source=sourceEvidence(row);
            if (!source) continue;
            // Regex processing, citations and merged model messages can differ from raw
            // history. Only retain original paragraphs actually present in the sent text.
            const parts=source.text.split(/\n+/).filter(line=>line.trim() && m.content.includes(line));
            if (!parts.length) continue;
            if (seen.has(source.id)) return [];
            seen.add(source.id);
            sources.unshift({...source,text:parts.join('\n'),rawText:row.content,sourceStamp:sourceStamp(row)});
        }
        const last=sources.at(-1);
        return last?.role==='user' && last.id===String(history[latestIndex]?.id) ? sources : [];
    }
    function semanticPrompt(sources) {
        const refs=sources.map(({id,role,day,zone,text})=>({id,role,day,zone,hint:text.slice(0,24)}));
        return '夫妻日历约定来源（按对话先后，hint 是原话开头，正文见聊天记录）：'+JSON.stringify(refs)+
            '。主线现实中双方已约好时可选用 family_calendar_propose。现在就做的事留在聊天；日期未定可留空。'+
            '已达成约定后即使又讨论了几轮，只补细节也沿用最初的提议及同意来源。收到了待确认回执只能说等你确认。';
    }

    // Recognise evidence for a *field*, after the model chose a specific proposal.
    // Match whole date/clock tokens so "下周五" cannot be shortened to "周五", or
    // "下午三点半" to "三点". Never use the generation clock or the current time zone.
    const dateWords=/\d{4}-\d{1,2}-\d{1,2}|(?:\d{4}年|今年|去年|明年)?\d{1,2}月\d{1,2}[日号]|(?:上上|下下|本|这|下|上)?(?:周|星期|礼拜)(?:一(?!起)|[二三四五六日天])|[一二两三四五六七八九十\d]+天[前后]|(?:大前|大后|前|后|明|今|昨)[天日早晚]/gu;
    const clockWords=/(?:(?:凌晨|清晨|早上|上午|中午|下午|傍晚|晚上)[ \t]*)?(?:[0-9０-９]{1,2}[:：][0-9０-９]{2}|[一二两三四五六七八九十零〇\d０-９]+[点时](?:半|[一二三]刻钟?|[零〇一二三四五六七八九十\d０-９]+分?)?)|全天/gu;
    const offsets={今:0,明:1,后:2,大后:3,昨:-1,前:-2,大前:-3};
    function checkFieldQuote(source,quote,pattern,label) {
        const tokens=Array.from(source.text.matchAll(pattern));
        const rangeLink=/^\s*(?:到|至|或(?:者)?|还是|、|[-~～—–])\s*$/u;
        const matches=tokens.some((match,i)=>{
            if (match[0]!==quote) return false;
            const from=match.index, to=from+quote.length;
            const left=source.text.slice(0,from), right=source.text.slice(to);
            if (/[\d０-９]$/u.test(left) && /^[\d０-９]/u.test(quote) ||
                /[\d０-９]$/u.test(quote) && /^[\d０-９]/u.test(right)) return false;
            if (/(?:大概|大约|大致|可能|也许|不是|最迟|最早)\s*$/u.test(left) ||
                /^\s*(?:左右|上下|前后|之前|之后|以前|以后|多钟?|多分)/u.test(right)) return false;
            const prev=tokens[i-1], next=tokens[i+1];
            if (prev && rangeLink.test(source.text.slice(prev.index+prev[0].length,from))) return false;
            return !next || !rangeLink.test(source.text.slice(to,next.index));
        });
        if (!matches) throw Error('请引用完整且已确定的原文'+label+'，范围、选项或约数需要澄清');
    }
    function checkedZone(source) {
        try {
            if (!source.zone) throw Error();
            new Intl.DateTimeFormat('zh-CN',{timeZone:source.zone});
        } catch { throw Error('原消息缺少可核对的时区，请明确日期与当地时间'); }
        return source.zone;
    }
    function dateField(source,quote,historicalDate=false) {
        checkFieldQuote(source,quote,dateWords,'日期');
        const numeric=/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(quote);
        const month=/^(?:(\d{4}|今|去|明)年)?(\d{1,2})月(\d{1,2})[日号]$/.exec(quote);
        let date;
        if (numeric || month) {
            const [,year,mm,dd]=numeric||month;
            const absolute=year && /^\d{4}$/.test(year);
            if (!absolute) {
                if (!source.day) throw Error('原消息缺少本地日期');
                checkedZone(source);
            }
            const yyyy=absolute ? year : String(Number(source.day.slice(0,4))+({去:-1,明:1}[year]||0)).padStart(4,'0');
            date=yyyy+'-'+mm.padStart(2,'0')+'-'+dd.padStart(2,'0');
            if (!C.validDate(date) || (!year && !historicalDate && date<source.day)) throw Error('请明确完整日期和年份');
            return date;
        }
        if (!source.day) throw Error('原消息缺少本地日期，无法换算相对日期');
        checkedZone(source);
        if (Object.hasOwn(offsets,quote.slice(0,-1))) return C.shift(source.day,offsets[quote.slice(0,-1)]);
        const distance=/^(.+)天([前后])$/.exec(quote);
        if (distance) {
            const n=digits(distance[1]);
            if (!Number.isSafeInteger(n) || n>3660) throw Error('请给出具体日期');
            return C.shift(source.day,distance[2]==='前'?-n:n);
        }
        const [,week,weekday]=/^(上上|下下|本|这|下|上)?(?:周|星期|礼拜)([一二三四五六日天])$/.exec(quote);
        const mondayBased=(new Date(source.day+'T12:00:00Z').getUTCDay()+6)%7;
        const dayIndex='一二三四五六日'.indexOf(weekday==='天'?'日':weekday);
        if (!week && dayIndex<mondayBased) throw Error('周次尚未确定，请确认具体哪一周');
        const weeks={'上上':-2,'上':-1,'下':1,'下下':2};
        return C.shift(source.day,dayIndex-mondayBased+(weeks[week]||0)*7);
    }
    function digits(text) {
        const n=text.normalize('NFKC').replace(/[零〇一二两三四五六七八九]/gu,c=>String('〇一二三四五六七八九'.indexOf(c==='零'?'〇':c==='两'?'二':c)));
        if (!n.includes('十')) return Number(n);
        const [tens,ones]=n.split('十');
        return Number(tens||1)*10+Number(ones||0);
    }
    function clockField(source,quote) {
        checkFieldQuote(source,quote,clockWords,'钟点');
        if (quote==='全天') return {time:'',zone:'',timing:'全天'};
        const normalized=quote.normalize('NFKC').replace(/[ \t]+/g,'');
        const [,period='',hourText,minutes='']=/^(凌晨|清晨|早上|上午|中午|下午|傍晚|晚上)?(.+?)(?::|[点时])(.*)$/.exec(normalized);
        let hour=digits(hourText);
        const minute=minutes==='半'?30 : minutes.includes('刻')?digits(minutes[0])*15 : digits(minutes.replace(/分$/u,'')||'0');
        if (!Number.isInteger(hour)||hour>23||!Number.isInteger(minute)||minute>59) throw Error('原文钟点无效');
        if (!period && !normalized.includes(':') && hour>=1 && hour<=12) throw Error('原文钟点缺少上午或下午，请澄清');
        if (period) {
            if (hour>12) throw Error('原文时段和钟点不一致，请澄清');
            if (period==='中午' && !(hour===12 || hour===11 || hour===1)) throw Error('中午的钟点不明确，请澄清');
            if (['下午','傍晚','晚上'].includes(period) && hour<12 || period==='中午' && hour===1) hour+=12;
            if (['凌晨','晚上'].includes(period) && hour===12 && /^(?:凌晨|晚上)(?:12|十二)/u.test(normalized)) {
                if (period==='晚上') throw Error('晚十二点跨日，请确认日期和零点');
                hour=0;
            }
        }
        return {time:String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0'),zone:checkedZone(source),timing:'具体时间'};
    }

    function semanticProposal(sources,args,previousValue=null) {
        if (!args || typeof args!=='object' || Array.isArray(args) ||
            Object.keys(args).some(k=>!Object.hasOwn(candidate.definition.function.parameters.properties,k) ||
                typeof args[k]!=='string' || !args[k].trim())) throw Error('新增约定包含无效字段');
        const last=sources.at(-1);
        if (last?.role!=='user') throw Error('缺少本轮可核对的主线来源');
        const ids=new Set([last.id]);
        function from(id) {
            const s=sources.find(row=>row.id===id);
            if (!s) throw Error('引用的消息不在本次可见的主线原话中');
            ids.add(s.id);
            return s;
        }
        const proposal=from(args.proposal), agreement=from(args.agreement);
        const start=sources.indexOf(proposal), accept=sources.indexOf(agreement);
        const hasBothSpeakers=sources.slice(start,accept+1).some(s=>s.role!==proposal.role);
        if (start>accept || (proposal===agreement ? proposal.role!=='user' : !hasBothSpeakers))
            throw Error('需要可核对的提议与双方同意依据');
        const titleSource=from(args.titleSource || args.proposal);
        if (!args.title || sources.indexOf(titleSource)<start || !titleSource.text.includes(args.title))
            throw Error('事项名称须摘取此次约定的主线原话');
        function field(sourceKey,valueKey) {
            if (!Object.hasOwn(args,sourceKey) && !Object.hasOwn(args,valueKey)) return null;
            const source=from(args[sourceKey]), quote=args[valueKey];
            if (!quote || sources.indexOf(source)<start || !source.text.includes(quote))
                throw Error('日期、钟点和地点须与此次约定引用的主线原话一致');
            return {source,quote};
        }
        const d=field('dateSource','dateQuote'), t=field('timeSource','timeQuote'), p=field('placeSource','place');
        const r=field('repeatSource','repeatQuote'), end=field('endSource','endQuote');
        if(!!args.frequency!==!!r || (end && !r && !previousValue?.repeat))throw Error('请核对约定的重复方式和原话');
        // Only a pair of individually cited boundaries can disambiguate an explicit interval.
        let startField=d,endField=end;
        if(d && end && d.source===end.source && d.quote!==end.quote){
            const range=d.source.text, first=range.indexOf(d.quote), last=range.indexOf(end.quote);
            if(first>=0 && last>=first+d.quote.length && /^(?:到|至|[-~～—–])$/u.test(range.slice(first+d.quote.length,last).trim())){
                startField={...d,source:{...d.source,text:range.slice(0,first+d.quote.length)}};
                endField={...end,source:{...end.source,text:range.slice(last)}};
            }
        }
        let date=startField ? dateField(startField.source,startField.quote) : previousValue?.date || '';
        let repeat=previousValue?.repeat;
        if(r || end) {
            const frequency=args.frequency||repeat.frequency;
            if(r && frequency==='weekly'){
                const match=/(?:周|星期|礼拜)([一二三四五六日天])/u.exec(r.quote);
                if(match){
                    const weekday='日一二三四五六天'.indexOf(match[1])%7;
                    if(!date && C.validDate(r.source.day)){
                        checkedZone(r.source);
                        date=C.shift(r.source.day,(weekday-new Date(r.source.day+'T12:00:00Z').getUTCDay()+7)%7);
                    }
                    if(date && new Date(date+'T12:00:00Z').getUTCDay()!==weekday)throw Error('请核对约定的星期和开始日期');
                }
            }
            if(!date)throw Error('请先确认重复约定从哪天开始');
            repeat=C.rule({frequency,until:endField?dateField(endField.source,endField.quote):repeat?.until||''},{date});
        }
        if (date && proposal.day && date<proposal.day) {
            throw Error('先前日期已经过去，请核对是否需要历史补录');
        }
        if (t && !date) checkFieldQuote(t.source,t.quote,clockWords,'钟点');
        let clock={time:'',zone:'',timing:date?'时间待定':'日期待定'};
        if (t && date) clock=clockField(t.source,t.quote);
        else if (date && ['具体时间','全天'].includes(previousValue?.timing)) {
            const {time,zone,timing}=previousValue;
            clock={time,zone,timing};
        }
        if (clock.timing==='具体时间') {
            // Use the message that supplied the date, even if another message first
            // proposed the activity. A newly cited date supersedes the previous anchor.
            const dateZone=checkedZone(d?.source || (previousValue?.dateZone?{zone:previousValue.dateZone}:r?.source));
            if (checkedZone(clock)!==dateZone) throw Error('日期与钟点所依据的时区不同，请核对');
        }
        // An undated schedule cannot have an exact clock in the calendar schema. Preserve
        // those words as a note. A later date alone must never promote them to a time.
        const priorNote=previousValue?.note || '';
        const clockLabel='钟点原话：';
        const [priorPlace,priorWords]=priorNote.startsWith(clockLabel)
            ? ['',priorNote.slice(clockLabel.length)] : priorNote.split('\n'+clockLabel);
        const words=t ? !date && t.quote : priorWords;
        const note=[p ? p.quote : priorPlace, words && clockLabel+words].filter(Boolean).join('\n');
        const value=C.details({title:args.title,category:'未来安排',status:'已约定',date,...clock,note});
        return {cmd:{scope:'create',annual:false,value,...(repeat?{repeat}:{})},proposal:proposal.id,agreement:agreement.id,
            sourceIds:sources.filter(s=>ids.has(s.id)).map(s=>s.id),dateSource:d?.source.id||r?.source.id||''};
    }
    function proposal(data,ctx,a) {
        const {owner,today,zone,source,text}=ctx;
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
    // Only legacy maintenance uses explicit commands. Everyday lookups and one-off
    // proposals are offered independently of the user's words.
    const historical=/补录|补记|补登|(?:记下|记录|登记|记到|记入).{0,24}(?:昨天|前天|上周|上个月|去年|已发生)/u;
    const annualRule=/每年|按年重复|年度重复/u;
    const editOrder=/改期|改到|改为|改成|修改|更正|更新|标为|标记为|标记完成|取消|清空备注|删除备注|记下.{0,45}备注/u;
    const explicitOperation=/^(?:帮我|请|把|将|补录|补记|补登|改期|修改|更正|取消|标记|清空备注|删除备注)|(?:日历|约定|安排).{0,24}(?:请|帮我)/u;
    function maintenanceAllowed(text) {
        return (directed.test(text) || explicitOperation.test(text)) &&
            (historical.test(text) || editOrder.test(text) || annualRule.test(text));
    }
    function toolsFor(text) {
        return maintenanceAllowed(text) ? [lookup,candidate,record] : [lookup,candidate];
    }
    function checkMaintenanceDate(data,ctx,args,cmd) {
        if (!args.date || !cmd?.value) return;
        const previous=cmd.id && C.occurrence(C.index(data,ctx.owner).get(cmd.id),cmd.year);
        if (previous?.date===args.date) return;
        // For a reschedule, the old date may also be mentioned before the destination.
        const text=ctx.text.split(/改到|改为|改成|挪到|提前到|推迟到/u).at(-1);
        const quotes=[...new Set(Array.from(text.matchAll(dateWords),m=>m[0]))];
        const hasRelative=quotes.some(q=>!/^\d{4}[-年]/u.test(q)) ||
            /(?:上|下)(?:个?月|周|星期|礼拜)|\d+号/u.test(text) && !quotes.length;
        if (!hasRelative) return;
        if (!ctx.anchor?.day || !ctx.anchor.zone) throw Error('原消息缺少本地日期或时区，请给出完整日历日期');
        if (!quotes.length) throw Error('请明确此次变更的具体日期');
        const days=new Set(quotes.map(q=>dateField({...ctx.anchor,text},q,historical.test(ctx.text))));
        if (days.size!==1 || !days.has(args.date) || cmd.value.date!==args.date)
            throw Error('日期与原指令发出时的本地日期不符，请明确目标日期');
    }
    function maintenanceProposal(data,ctx,a) {
        const text=ctx.text;
        if (!maintenanceAllowed(text) || !a || Object.keys(a).some(k=>!Object.hasOwn(record.definition.function.parameters.properties,k)))
            throw Error('进阶操作需要用户明确指令');
        if (a.action==='edit' && !editOrder.test(text)) throw Error('没有修改已有事项的明确指令');
        if (a.action==='create' && !(a.annual===true && annualRule.test(text) && directed.test(text) ||
            !a.annual && historical.test(text) && C.validDate(a.date) && a.date<=ctx.today))
            throw Error('单次未来约定须由用户点击确认卡保存');
        const plan=proposal(data,ctx,a);
        checkMaintenanceDate(data,ctx,a,plan.cmd);
        return plan;
    }
    window.CoupleCalendarChat={tools,lookup,record,candidate,toolsFor,maintenanceAllowed,maintenanceProposal,
        semanticSources,sourceEvidence,sourceStamp,sourceSignature,semanticPrompt,semanticProposal,calendarContext,offWorld,search,proposal};
})();
