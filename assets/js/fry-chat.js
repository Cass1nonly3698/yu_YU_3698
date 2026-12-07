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
    root.FryChat={relevant,tools:[find,record],execute};
})(globalThis);
