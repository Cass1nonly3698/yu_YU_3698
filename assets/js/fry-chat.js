(function(root){
    const J=root.FryJournal;
    const string={type:'string'},integer={type:'integer'};
    function tool(callName,name,description,properties,required){
        return {type:'family-journal',callName,name,definition:{type:'function',function:{name:callName,description,
            parameters:{type:'object',properties,required,additionalProperties:false}}}};
    }
    const find=tool('fry_journal_find','翻成长手札','按日期或关键词查主线成长记录。需要全文时用 entry 和 offset 分页。没有日记的日期可查看当天计算状态，不能据此推断剧情已发生。',
        {day:string,keyword:string,entry:string,offset:integer},[]);
    const record=tool('fry_journal_write','写成长手札','仅按当轮明确请求落笔。新增或补留言只能写爹地自己的原文。修改需先查询 entry、note 和 rev；更正快照用 correct，更新某天起的状态用 state。只按工具实际返回确认结果。',
        {action:{type:'string',enum:['create','append','edit','correct','state']},entry:string,note:string,rev:integer,day:string,text:string,weight:{type:'number'},length:{type:'number'},tint:string,nest:string,toy:string},['action']);
    const relevant=text=>/手札|成长日记|成长记录|遂遂|小小鱼|小胖鱼|小尾巴|阿贝贝|神力检查/.test(text);
    const explicitVerb=/记下|写下|记录|补记|补写|补充|留言|写进|写入|写.{0,10}(?:日记|一篇|手札)|(?:手札|日记).{0,8}写|记.{0,8}手札|改为|修改|更正|纠正|更新/;
    const explicitAddress=/(?:请|麻烦你|帮我|帮遂遂|你(?:来|给|帮|把|在)|爹地(?:来|给|帮)|咱们来|我们来).{0,32}(?:写|记|补|留言)|^(?:给(?:宝宝|遂遂|小鱼).{0,10}(?:留言|写|记)|在.{0,10}(?:手札|日记).{0,10}(?:写|补)|写(?:下|一?篇|成长日记|成长手札)|记下|记录|补记|补写|补充|写进|写入|把.{0,35}(?:写|记|补))/;
    function writeScope(text){
        // Stage directions provide context, but never supply a spoken imperative.
        const speech=text.replace(/（[^（）]*）|\([^()]*\)/gu,' ').trim();
        const handover=/(?:推|递|放).{0,10}(?:面前|手边|手里)|等.{0,6}(?:落笔|提笔)/.test(text);
        const maintenance=explicitVerb.test(text) && /改为|修改|更正|纠正|更新|调整|(?:记下|记录).{0,10}(?:实测|检查结果|体重|尾长|尾巴长度|鱼窝|伴彩)/.test(speech)
            && (!handover || /(?:请|帮我|麻烦你).{0,24}(?:改为|修改|更正|纠正|更新)/.test(text))
            && !/别.{0,4}(记|写|改)|不要.{0,5}(记|写|改)|假如|假设|开玩笑/.test(text);
        const actions=maintenance?['edit','state','correct']:[];
        const excluded=/假设|假如|如果|要是|开玩笑|[“”「」<>]|转述|(?:说过|他说|她说|梦里|梦中)|别.{0,10}(?:记|写|补)|不(?:要|用|必|想|能|会).{0,10}(?:记|写|补)|不写|不记|没让|算了|再说|改天|下次再|以后再|等.{0,12}再(?:写|记)|(?:回头|待会儿?|等会儿?|今晚|明天|后天).{0,10}(?:再写|再记|给.{0,6}(?:记|写))|(?:让我|由我|我自己|我来|她来|妈咪来)(?:来)?(?:记|写|补)/u;
        if(excluded.test(text))return {actions:[]};
        const reading=/翻(?:一下|看)|查(?:一查|一下|看)|找出|看看|读读|读给|念给|哪一页|记(?:下|录)了什么|写(?:下)?了什么|以便.{0,8}查阅/u;
        if(reading.test(speech) && !/(?:再|然后|接着|并且)(?:给.{0,8})?(?:写|补|记上|记下|留言)/u.test(speech))return {actions:[]};
        const legacy=!handover && explicitAddress.test(text) && explicitVerb.test(text) &&
            !/(?:今晚|明天|后天|回头|等会儿?|待会儿?|以后|下次)(?:再|一起|来|给遂遂|给宝宝|我们|你|我|帮我|可以|要){0,4}(?:写|补写|记手札|留言)/u.test(speech);
        if(legacy)return {actions:[...actions,'create','append']};

        // A current request needs a family-journal target, an addressee/imperative and a writing verb.
        const command=speech.replace(/^(?:老公|爹地|亲爱的|祁煜|爸爸)[，,、！!\s]*/u,'');
        const target=/手札|成长(?:日记|记录)|(?:给|为)(?:咱们?|我们|咱家|咱们家)?(?:宝宝|遂遂|小鱼)/u;
        const directed=/^(?:现在|快点?|赶紧|来|请|麻烦你|帮我|你来|你帮忙|你|咱们来|我们来){0,4}(?:把|将|给|为|在|拿出|翻开|打开|写|记|补|留|添)/u;
        const inscription=/记(?:下|上|入|进|到|录)|(?:写|补)(?:下|上|入|进|到|写|记)|(?:写|记|留|补|添)[^。！？!?]{0,18}(?:一笔|一篇|几句|两句|手札|日记|留言)|留个言/u;
        if(!target.test(command)||!directed.test(command)||!inscription.test(command.replace(/成长记录/g,'手札'))||
            /要不要|是不是|记得|是否|还是|或者|以后|回头|待会|等会|明天|后天|今晚再|也许|可能|已经|写过|记过|问问|说说|聊聊|告诉|什么意思|[？?]/u.test(command))return {actions};
        const action=/补写|补记|补上|补充|(?:这篇|本篇).{0,12}(?:留言|几句)/u.test(command)?'append':'create';
        return {actions:[action],direct:action};
    }
    function toolsFor(text){
        const {actions,direct}=writeScope(text);
        if(!actions.length)return [find];
        const fn=record.definition.function,p=fn.parameters;
        const properties=direct ? {text:p.properties.text,day:p.properties.day} : {...p.properties};
        if(direct==='append')Object.assign(properties,{entry:p.properties.entry,rev:p.properties.rev});
        properties.action={...p.properties.action,enum:actions};
        const required=direct ? ['action','text',...(direct==='append'?['entry','rev']:[])] : p.required;
        const parameters={...p,properties,required};
        return [find,{...record,definition:{...record.definition,function:{...fn,parameters}}}];
    }
    // A relay may return the finished letter as a card even when native tools were requested.
    // Only an explicitly delimited plain-text note can be committed; never save or mount the card.
    function cardNote(html){
        if(typeof html!=='string' || !html.includes('<fry-dad-note>'))return null;
        const template=document.createElement('template');
        template.innerHTML=html;
        const notes=template.content.querySelectorAll('fry-dad-note');
        if(notes.length!==1 || notes[0].children.length || notes[0].attributes.length ||
            notes[0].closest('pre,code,script,style,textarea,[hidden]'))return null;
        if(!/<\/fry-dad-note>/i.test(html))return null;
        return notes[0].textContent.trim() || null;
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
    async function execute(db,ctx,call,args,signal){
        const guard=()=>ctx?.current()&&!signal.aborted;
        if(!guard()||ctx.world!=='main')throw Error('仅主线可访问成长手札');
        const data=await J.read(db),book=J.bookFor(data,ctx.owner)||J.newBook(ctx.owner);
        if(!guard())throw Error('主线已变化');
        if(call===find.callName)return query(book,args,ctx.today);
        const text=ctx.text;
        const invitation=ctx.invitation;
        if(invitation?.kind==='journal'){
            if(args.action!==invitation.action||Object.keys(args).some(k=>!['action','text'].includes(k))||
                typeof args.text!=='string'||!args.text.trim()||/<[^>]+>/.test(args.text))throw Error('请仅提交爹地亲笔的留言正文');
            const request=JSON.stringify([ctx.source,'journal-invitation']);
            const result=await J.write(db,{world:ctx.world,owner:ctx.owner,by:'dad',guard,request},{
                op:invitation.action,day:ctx.today,id:invitation.entry,rev:invitation.rev,text:args.text
            });
            return {status:result.repeated?'本轮已记录，未重复写入':'已写入成长手札',entry:result.id,repeated:result.repeated};
        }
        const scope=writeScope(text),op=args.action,day=args.day||ctx.today;
        if(!scope.actions.includes(op))throw Error('当轮没有明确授权此项手札操作');
        if(scope.direct){
            if(day!==ctx.today || Object.keys(args).some(k=>!['action','day','text','entry','rev'].includes(k)) ||
                typeof args.text!=='string' || !args.text.trim() || /<[^>]+>/.test(args.text))
                throw Error('本次邀请只允许写当天的爹地留言');
            if(op==='append' && !book.entries.some(e=>e.id===args.entry && e.day===day))
                throw Error('请先核对当天要补写的篇目');
        }
        if(!J.date(day))throw Error('日期无效');
        let a;
        if(['state','correct'].includes(op)){
            const patch=Object.fromEntries([...J.metrics,...J.attributes].filter(k=>Object.hasOwn(args,k)).map(k=>[k,args[k]]));
            for(const v of Object.values(patch))if(!text.includes(String(v)))throw Error('请先确认实际状态或测量数值');
            a=op==='state'?{op:'rules',revision:book.revision,day,patch}:{op,id:args.entry,rev:args.rev,patch};
        }else a={op,day,id:args.entry,rev:args.rev,note:args.note,text:args.text};
        if(!['create','append','edit','state','correct'].includes(op))throw Error('未知记录操作');
        if(['append','edit','correct'].includes(op)&&!args.entry)throw Error('请先查询要补写的日记');
        if(op==='create'&&args.entry)throw Error('新增日记不指定原篇');
        const request=scope.direct ? JSON.stringify([ctx.source,'journal-direct']) : JSON.stringify([ctx.source,op,args.entry||'',args.note||'']);
        const result=await J.write(db,{world:ctx.world,owner:ctx.owner,by:'dad',guard,request},a);
        return {status:result.repeated?'本轮已记录，未重复写入':'已写入成长手札',entry:result.id};
    }
    root.FryChat={relevant:text=>relevant(text)||!!writeScope(text).direct,toolsFor,cardNote,tools:[find,record],execute};
})(globalThis);
