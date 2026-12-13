(function(root){
    const J=root.FryJournal;
    const string={type:'string'},integer={type:'integer'};
    function tool(callName,name,description,properties,required){
        return {type:'family-journal',callName,name,definition:{type:'function',function:{name:callName,description,
            parameters:{type:'object',properties,required,additionalProperties:false}}}};
    }
    const find=tool('fry_journal_find','翻成长手札','按日期或关键词查主线成长记录。需要全文时用 entry 和 offset 分页。没有日记的日期可查看当天计算状态，不能据此推断剧情已发生。',
        {day:string,keyword:string,entry:string,offset:integer},[]);
    const record=tool('fry_journal_write','写成长手札','通读本轮和近期双方可见的主线剧情，结合动作、反问和此前约定判断是否已经同意写。分清是否书写与写哪些内容：已同意后商量取舍可跨多轮，只排除某段素材就略过那一段，无需重新确认；仍在商量时可先聊。实际落笔时调用 create 或 append 保存爹地亲笔纯文字，HTML卡片不能代替保存。取消、推迟、已换题、普通闲聊、仅提议将来写、梦境及番外不写。目标有歧义先问。日期以剧情所述那天为准。补写可指定 entry 和 rev，省略时仅可补该日唯一篇。只按执行回执确认成功。',
        {action:{type:'string',enum:['create','append','edit','correct','state']},entry:string,note:string,rev:integer,day:string,text:string,weight:{type:'number'},length:{type:'number'},tint:string,nest:string,toy:string},['action']);
    const relevant=text=>/手札|成长日记|成长记录|遂遂|小小鱼|小胖鱼|小尾巴|阿贝贝|神力检查/.test(text);
    const explicitVerb=/记下|写下|记录|补记|补写|补充|留言|写进|写入|写.{0,10}(?:日记|一篇|手札)|(?:手札|日记).{0,8}写|记.{0,8}手札|改为|修改|更正|纠正|更新/;
    function maintenanceAllowed(text){
        // Stage directions provide context, but never supply a spoken imperative.
        const speech=text.replace(/（[^（）]*）|\([^()]*\)/gu,' ').trim();
        const handover=/(?:推|递|放).{0,10}(?:面前|手边|手里)|等.{0,6}(?:落笔|提笔)/.test(text);
        const maintenance=explicitVerb.test(text) && /改为|修改|更正|纠正|更新|调整|(?:记下|记录).{0,10}(?:实测|检查结果|体重|尾长|尾巴长度|鱼窝|伴彩)/.test(speech)
            && (!handover || /(?:请|帮我|麻烦你).{0,24}(?:改为|修改|更正|纠正|更新)/.test(text))
            && !/别.{0,4}(记|写|改)|不要.{0,5}(记|写|改)|假如|假设|开玩笑/.test(text);
        if(!maintenance)return false;
        const excluded=/假设|假如|如果|要是|开玩笑|[“”「」<>]|转述|(?:说过|他说|她说|梦里|梦中)|别.{0,10}(?:记|写|补)|不(?:要|用|必|想|能|会).{0,10}(?:记|写|补)|不写|不记|没让|算了|再说|改天|下次再|以后再|等.{0,12}再(?:写|记)|(?:回头|待会儿?|等会儿?|今晚|明天|后天).{0,10}(?:再写|再记|给.{0,6}(?:记|写))|(?:让我|由我|我自己|我来|她来|妈咪来)(?:来)?(?:记|写|补)/u;
        if(excluded.test(text))return false;
        const reading=/翻(?:一下|看)|查(?:一查|一下|看)|找出|看看|读读|读给|念给|哪一页|记(?:下|录)了什么|写(?:下)?了什么|以便.{0,8}查阅/u;
        if(reading.test(speech) && !/(?:再|然后|接着|并且)(?:给.{0,8})?(?:写|补|记上|记下|留言)/u.test(speech))return false;
        return true;
    }
    // Parse calendar literals, not intent. A yearless date can support a historical
    // entry across New Year, but never generates a write or selects that date by itself.
    function spokenDate(match, sent){
        if(match.iso)return match.iso;
        if(match.relative)return sent&&root.CoupleCalendar.shift(sent,match.relative.startsWith('前')?-2:-1);
        const digits='〇一二三四五六七八九';
        const arabic=s=>s.replace(/[零〇一二两三四五六七八九]/gu,c=>String(digits.indexOf(c==='零'?'〇':c==='两'?'二':c)));
        function part(s){
            const n=arabic(s);
            if(!n.includes('十'))return Number(n);
            const [tens,ones]=n.split('十');
            return Number(tens||1)*10+Number(ones||0);
        }
        const md=String(part(match.month)).padStart(2,'0')+'-'+String(part(match.date)).padStart(2,'0');
        if(match.year)return arabic(match.year)+'-'+md;
        if(!sent)return null;
        let year=Number(sent.slice(0,4));
        if(match.yearWord==='去年')year--;
        else if(match.yearWord==='明年')year++;
        else if(!match.yearWord && md>sent.slice(5))year--;
        return String(year).padStart(4,'0')+'-'+md;
    }
    const dateWords=/(?<iso>\b\d{4}-\d{2}-\d{2}\b)|(?:(?<year>\d{4}|[零〇一二三四五六七八九]{4})年|(?<yearWord>去年|今年|明年))?(?<month>\d{1,2}|[一二两三四五六七八九十]{1,2})月(?<date>\d{1,2}|[一二两三四五六七八九十]{1,3})[日号]|(?<relative>昨天|昨晚|昨日|前天|前晚|前日)/gu;
    // Use original local send dates from visible mainline turns, never the generation,
    // regeneration or retry clock. Only dates, not quoted dialogue, travel with a draft.
    function dateContext(history,index,offWorld,messages){
        const shown=new Map(),first=Math.max(0,index-15);
        for(const message of messages){
            if(message._classicMemory || !['user','assistant'].includes(message.role))continue;
            for(const source of message._sourceIndexes||[])if(source>=first&&source<=index)shown.set(source,message);
        }
        function localDay(r){
            for(const stamp of [r?.shellSentAt,r?.realTimeDisplay]){
                const day=stamp?.localMinute?.slice(0,10);
                if(J.date(day))return day;
            }
            return null;
        }
        const turnDay=localDay(history[index]);
        const days=new Set(),sentDays=new Set(),dayRuns=[];
        let unresolved=false;
        for(let i=index;i>=first;i--){
            const row=history[i];
            if(!row || !['user','assistant'].includes(row.role) || row.worldDiscussion || offWorld(row))break;
            if(i!==index&&!shown.has(i))continue;
            const sent=localDay(row);
            if(J.date(sent)){
                days.add(sent);sentDays.add(sent);
                if(dayRuns.at(-1)?.day===sent)dayRuns.at(-1).count++;
                else dayRuns.push({day:sent,count:1});
            }
            if(typeof row.content==='string'){
                const visible=shown.get(i)?.content;
                if(typeof visible!=='string')continue;
                const speech=root.RPHubUtils.parseCot(row.content).main
                    .replace(/<!--[^]*?(?:-->|$)|`{3}[^]*?(?:`{3}|$)|<(script|style|html|ui_template_updates)\b[^>]*>[^]*?(?:<\/\1\s*>|$)|<[^>]*>/gi,' ');
                for(const match of speech.matchAll(dateWords)){
                    if(!visible.includes(match[0]))continue;
                    const date=spokenDate(match.groups,sent);
                    if(!J.date(date)||(turnDay&&date>turnDay)||days.size>=24){unresolved=true;continue;}
                    days.add(date);
                }
            }
        }
        const anchor=J.date(turnDay)?turnDay:null;
        const crossed=sentDays.size>1;
        return {turnDay:anchor,days:[...days].filter(d=>!anchor||d<=anchor).sort(),crossed,unresolved,dayRuns:crossed?dayRuns:[]};
    }
    function annotationTool(entry){
        return tool('fry_journal_annotate','追加妈咪批注',
            '仅用于当前讨论的 '+entry.day+' 这篇已保存的爹地手札。结合近期交流判断妈咪是否亲自写下要附在这篇的批注，邀请后直接给出的原话也算。只提交本轮用户实际批注的连续原文 quote，逐字保留标点和换行，不含旁白、指令。不能代写或润色，不用爹地工具代存。普通对话、让你写、引用、假设、取消、推迟、换题或不确定是哪篇都不保存。以回执为准。',
            {quote:string},['quote']);
    }
    async function annotate(db,ctx,quote,entry,signal){
        const current=()=>ctx.world==='main'&&!signal?.aborted&&ctx.current();
        if(!current()||!ctx.source||typeof ctx.text!=='string'||!entry?.id||!Number.isSafeInteger(entry.rev))
            throw Error('请先核对批注和原篇');
        const start=typeof quote==='string'?ctx.text.indexOf(quote):-1;
        if(start<0||!quote.trim()||ctx.text.lastIndexOf(quote)!==start)
            throw Error('请从这条消息中选取一段完整、连续的原话');
        const result=await J.write(db,{world:'main',owner:ctx.owner,by:'mom',guard:current,
            request:JSON.stringify([ctx.source,'journal-mom']),
            userExcerpt:{id:ctx.source,text:ctx.text,start,end:start+quote.length}},
            {op:'annotate',id:entry.id,rev:entry.rev});
        return {entry:result.id,status:result.repeated?'这条批注已经处理过，没有重复添加':'已追加妈咪批注'};
    }
    function toolsFor(text,dates){
        const maintain=relevant(text)&&maintenanceAllowed(text);
        const fn=record.definition.function,p=fn.parameters;
        const properties=maintain ? {...p.properties} : {text:string,day:string,entry:string,rev:integer};
        // New writing may carry proposed measurements, never authority to change stored values.
        properties.measurement={type:'object',properties:{weight:{type:'number',description:'体重，克'},length:{type:'number',description:'尾长，厘米'}},additionalProperties:false};
        properties.action=maintain?p.properties.action:{type:'string',enum:['create','append']};
        let description=fn.description+' 测量记录也是手札正文。实际测量并约定记入时，用一次 create 或 append 保存完整纯文字记录，已知实测值可同时放入 measurement 供本人核对，不猜数字，不把预计值当实测。正文和数据分别以回执为准，待核对不等于已更新。';
        if(dates){
            if(dates.turnDay)description+=' 原消息本地日期 '+dates.turnDay+'。';
            if(dates.crossed || dates.unresolved || dates.days.length>1 || !dates.turnDay)description+=' 可核对的日期：'+(dates.days.join('、')||'无')+'。须根据剧情明确选 day；日期有歧义、未来或不在列表中时先问，不得改填今天。';
            if(dates.crossed&&dates.dayRuns?.length)description+=' 近期有时间记录的原话，从近到远依次为：'+dates.dayRuns.map(r=>r.day+' 的 '+r.count+' 条').join('、')+'。';
        }
        description+=(maintain?' 历史修改先查原文、作者与版本，成长数值只用用户确认的实测值。':'');
        const write={...record,definition:{type:'function',function:{...fn,description,parameters:{
            ...p,properties,required:maintain?['action']:['action','text']
        }}}};
        return [find,write];
    }
    function query(b,a,today){
        if(a.day&&!J.date(a.day))throw Error('日期无效');
        const offset=a.offset??0;if(!Number.isSafeInteger(offset)||offset<0)throw Error('位置无效');
        if(a.entry){
            const e=b.entries.find(x=>x.id===a.entry);if(!e)throw Error('没有这篇主线日记');
            const body=e.notes.map(n=>(n.by==='mom'?'妈咪':'爹地')+'：'+n.text).join('\n');
            return {entry:e.id,day:e.day,rev:e.rev,notes:e.notes.map(n=>({id:n.id,by:n.by})).slice(0,60),snapshot:e.snapshot,
                text:body.slice(offset,offset+2000),next:offset+2000<body.length?offset+2000:null};
        }
        const all=b.entries.filter(e=>(!a.day||e.day===a.day)&&(!a.keyword||e.notes.some(n=>n.text.includes(a.keyword)))).sort((x,y)=>y.day.localeCompare(x.day)||y.at-x.at);
        return {count:all.length,day:a.day||today,state:J.snapshot(b,a.day||today),next:offset+8<all.length?offset+8:null,
            entries:all.slice(offset,offset+8).map(e=>({id:e.id,day:e.day,rev:e.rev,preview:e.notes[0]?.text.slice(0,110)}))};
    }
    function groundedDay(ctx,args){
        const dates=ctx.journalDates;
        const anchor=dates?dates.turnDay:ctx.today;
        if(args.day===undefined && (dates?.crossed||dates?.unresolved||dates?.days.length>1||!J.date(anchor)))throw Error('请确认这篇留言属于哪一天');
        const day=args.day===undefined?anchor:args.day;
        if(!J.date(day)||(anchor&&day>anchor))throw Error('剧情日期无效或在原消息之后');
        if(day!==anchor && !(dates?dates.days.includes(day):ctx.text.includes(day)))throw Error('这一天缺少主线日期依据');
        return day;
    }
    const textRequest=source=>JSON.stringify([source,'journal-text']);
    async function pinTarget(db,ctx,args){
        if(args.action!=='append'||args.entry!==undefined||args.rev!==undefined)return args;
        if(ctx.world!=='main'||!ctx.current())throw Error('主线已变化');
        const book=J.bookFor(await J.read(db),ctx.owner);
        if(!ctx.current())throw Error('主线已变化');
        const receipt=J.receiptFor(book,ctx.source,textRequest(ctx.source));
        if(receipt){
            const entry=book.entries.find(e=>e.id===receipt.entry);
            if(receipt.undone||!entry)throw Object.assign(Error('此前落笔已撤销或移除'),{code:'JOURNAL_CLOSED'});
            return {...args,entry:entry.id,rev:entry.rev,day:entry.day};
        }
        const day=groundedDay(ctx,args);
        const matches=book?.entries.filter(e=>e.day===day)||[];
        if(matches.length!==1)throw Error('所选日期没有唯一可补写的篇目，请先选择');
        return {...args,entry:matches[0].id,rev:matches[0].rev,day};
    }
    async function execute(db,ctx,call,args,signal){
        const guard=()=>ctx?.current()&&!signal.aborted;
        if(!guard()||ctx.world!=='main')throw Error('仅主线可访问成长手札');
        const data=await J.read(db),book=J.bookFor(data,ctx.owner)||J.newBook(ctx.owner);
        if(!guard())throw Error('主线已变化');
        if(call===find.callName)return query(book,args,ctx.today);
        const text=ctx.text;
        if(call!==record.callName || typeof ctx.source!=='string'||!ctx.source)throw Error('手札操作来源无效');
        const op=args.action;
        if(op==='create'||op==='append'){
            if(Object.keys(args).some(k=>!['action','day','text','entry','rev','measurement'].includes(k)) ||
                typeof args.text!=='string'||!args.text.trim()||/<[^>]+>/.test(args.text))
                throw Error('只可提交爹地自己的纯文字留言');
            const request=textRequest(ctx.source);
            const prior=J.receiptFor(book,ctx.source,request);
            if(prior){
                if(prior.undone || !book.entries.some(e=>e.id===prior.entry))
                    throw Object.assign(Error('此前落笔已撤销或移除'),{code:'JOURNAL_CLOSED'});
                return {status:'本轮已处理，未重复写入',entry:prior.entry,repeated:true};
            }
            // An explicit append is anchored by the existing entry and revision. It cannot
            // change that entry's date; the journal transaction checks any supplied date.
            const specific=op==='append' && args.entry!==undefined;
            if(args.day!==undefined&&!J.date(args.day))throw Error('日期无效');
            const day=specific ? (args.day??ctx.journalDates?.turnDay??ctx.today) : groundedDay(ctx,args);
            if(!J.date(day))throw Error('日期无效');
            if(op==='create' && (args.entry!==undefined||args.rev!==undefined))throw Error('新增篇目不指定原篇');
            if(op==='append' && ((args.entry===undefined)!==(args.rev===undefined)||
                (args.entry!==undefined && (typeof args.entry!=='string'||!args.entry||!Number.isSafeInteger(args.rev)||args.rev<1))))throw Error('请核对要补写的篇目及版本');
            const result=await J.write(db,{world:ctx.world,owner:ctx.owner,by:'dad',guard,source:ctx.source,
                request,turnDay:ctx.journalDates?ctx.journalDates.turnDay:ctx.today},{op,day,text:args.text,id:args.entry,rev:args.rev,explicitDay:args.day!==undefined});
            const saved={status:result.repeated?'本轮已处理，未重复写入':'已写入成长手札',entry:result.id,repeated:result.repeated};
            if(args.measurement!==undefined && !result.repeated){
                const m=args.measurement;
                saved.status+='。测量数据尚未更新，需要本人核对';
                if(m && typeof m==='object' && !Array.isArray(m) && Object.keys(m).length &&
                   Object.keys(m).every(k=>J.metrics.includes(k))){
                    try {J.validRules(m);saved.proposedMeasurement=m;} catch { /* Only the valid note was saved. */ }
                }
            }
            return saved;
        }
        if(args.measurement!==undefined)throw Error('测量建议只随新写或补写留言提交');
        if(!relevant(text)||!maintenanceAllowed(text))throw Error('当轮没有明确授权此项手札操作');
        const day=args.day??ctx.today;
        if(!J.date(day))throw Error('日期无效');
        let a;
        if(['state','correct'].includes(op)){
            const patch=Object.fromEntries([...J.metrics,...J.attributes].filter(k=>Object.hasOwn(args,k)).map(k=>[k,args[k]]));
            for(const v of Object.values(patch))if(!text.includes(String(v)))throw Error('请先确认实际状态或测量数值');
            a=op==='state'?{op:'rules',revision:book.revision,day,patch}:{op,id:args.entry,rev:args.rev,patch};
        }else a={op,day,id:args.entry,rev:args.rev,note:args.note,text:args.text};
        if(!['edit','state','correct'].includes(op))throw Error('未知记录操作');
        if(['edit','correct'].includes(op)&&!args.entry)throw Error('请先查询要修改的日记');
        const request=JSON.stringify([ctx.source,op,args.entry||'',args.note||'']);
        const result=await J.write(db,{world:ctx.world,owner:ctx.owner,by:'dad',guard,request},a);
        return {status:result.repeated?'本轮已记录，未重复写入':'已写入成长手札',entry:result.id};
    }
    root.FryChat={toolsFor,annotationTool,annotate,dateContext,groundedDay,pinTarget,tools:[find,record],execute};
})(globalThis);
