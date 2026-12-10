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
        const handover=/(?:推|递|放).{0,10}(?:面前|手边|手里)|等.{0,6}(?:落笔|提笔)/.test(text);
        if(handover && !/(?:请|帮我|麻烦你).{0,24}(?:改为|修改|更正|纠正|更新)/.test(text))
            throw Error('当前没有明确的写入操作');
        if(['create','append'].includes(args.action) &&
            (/假设|假如|如果|要是|开玩笑|别写|不写|不想写|没让|(?:改天|下次|以后|回头|待会儿?|等会儿?|今晚|明天|后天)(?:再|一起|来|给遂遂|给宝宝|我们|你|我|帮我|可以|要){0,4}(?:写|补写|记手札|留言)|等.{0,8}再写/.test(text) ||
            !/(?:请|麻烦你|帮我|帮遂遂|你(?:来|给|帮|把|在)|爹地(?:来|给|帮)|咱们来|我们来).{0,32}(?:写|记|补|留言)|^(?:给(?:宝宝|遂遂|小鱼).{0,10}(?:留言|写|记)|在.{0,10}(?:手札|日记).{0,10}(?:写|补)|写(?:下|一?篇|成长日记|成长手札)|记下|记录|补记|补写|补充|写进|写入|把.{0,35}(?:写|记|补))/.test(text)))
            throw Error('当前没有明确的落笔邀请');
        if(!/(记下|写下|记录|补记|补写|补充|留言|写进|写入|写.{0,10}(?:日记|一篇|手札)|(?:手札|日记).{0,8}写|记.{0,8}手札|改为|修改|更正|纠正|更新)/.test(text)||/别.{0,4}(记|写|改)|不要.{0,5}(记|写|改)|假如|假设|开玩笑/.test(text))throw Error('当轮没有明确要求写入手札');
        const op=args.action,day=args.day||ctx.today;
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
        const request=JSON.stringify([ctx.source,op,args.entry||'',args.note||'']);
        const result=await J.write(db,{world:ctx.world,owner:ctx.owner,by:'dad',guard,request},a);
        return {status:result.repeated?'本轮已记录，未重复写入':'已写入成长手札',entry:result.id};
    }
    root.FryChat={relevant,cardNote,tools:[find,record],execute};
})(globalThis);
