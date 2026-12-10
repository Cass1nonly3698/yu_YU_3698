// Recognise a bounded exchange of visible mainline messages. Nothing is stored between turns.
(() => {
    const accept = /^(?:好[呀啊哇哦的啦]?|可以呀?|嗯[嗯]?，?好[呀啊]?|就这么定(?:了)?|说定了)[。！!~～]*$/u;
    const doubtful = /如果|假如|假设|或|还是|也许|可能|说着玩|玩笑|并不|不打算|不能|不愿|不想|不会|不要|不写|不记|没说|没约|没定|别|不如先等等|算了|取消|改天再说|才怪|并非|梦[里中见到]|梦境|小说|故事里|转述|据说|[<>【】]/u;
    // A single sentence may include quoted speech, but never take an embedded quotation,
    // tool output, hidden thought or HTML card as the speaker's own proposal.
    function visible(row) {
        let body=window.RPHubUtils.parseCot(row.content).main.trim();
        const speech=/^\*(?:他|祁煜|爹地)(?:笑|微笑|轻笑|点头|弯起眼睛)[^*“”「」？！?]{0,18}\*\s*([“「].+[”」])$/u.exec(body);
        const attributed=/^(?:祁煜|爹地|他)(?:[轻柔低笑着声地了]*)?(?:问|说|提议)(?:道|了句)?[：:，,]\s*([“「].+[”」])$/u.exec(body);
        if((speech||attributed)&&!doubtful.test(body))body=(speech||attributed)[1];
        body=body.replace(/^\*([^*]+)\*$/u,'$1').trim();
        return body.replace(/^(?:“([^“”]+)”|「([^「」]+)」)$/u,(_,a,b)=>a||b);
    }
    function eligible(row,role,offWorld) {
        return row?.role===role && typeof row.content==='string' && row.id && !row.proactive && !row.imageAttachments?.length && !row.toolCalls?.length && !row.calendarActions?.length &&
            !row.worldDiscussion && !offWorld(row);
    }
    function unambiguous(text){
        return !/[<>「」“”]/u.test(text) && !doubtful.test(text);
    }
    function clean(row,role,offWorld){
        return eligible(row,role,offWorld) && unambiguous(visible(row));
    }
    // Only readily verifiable, single proposed outings are auto-recorded. Other wording
    // continues to use the existing explicit calendar and confirmation-card flow.
    function outing(text,row) {
        if(!/一起|咱们|我们|要不要|好吗|好不好/u.test(text))return null;
        const match=/^(?:那|好呀，)?(?:我们|咱们)?(今天|明天|后天|\d{4}-\d{2}-\d{2}|找一天|找个时间|哪天有空|有空的时候|下次|改天|有空时)?(?:[ ]*([01]?\d|2[0-3])[:：]([0-5]\d)[ ]*)?(?:我们|咱们)?(?:要不要)?(?:一起)?(?:去)?([^，。！？；、,;!?]{2,22}?)(?:[，,]?(?:吧|好吗|好不好|怎么样|可以吗))?[？?。！!]*$/u.exec(text);
        if(!match)return null;
        const title=match[4];
        // Conservative verb + object grammar; never split a compound plan into a guessed first action.
        if(!/^(?:散步|野餐|游泳|看展览?|看海|逛街|买菜|做饭|(?:看|逛|参观|挑选|选|买|听|吃|打|拍|参加|练习|去)[\p{Script=Han}]{1,10}|带遂遂(?:去)?(?:复查|检查|游泳))$/u.test(title)
            || /和|再|然后|顺便|以及|或者|要不|还是|不|想|算|过了|了|先|再说|时间|星期|周末/u.test(title)
            || /(?:看|逛|吃|买|参观|散步|听).+(?:看|逛|吃|买|参观|散步|听|做饭)/u.test(title))return null;
        const day=(row.shellSentAt??row.realTimeDisplay)?.localMinute?.slice(0,10);
        const offsets={今天:0,明天:1,后天:2};
        let date='';
        if(Object.hasOwn(offsets,match[1])){
            if(!CoupleCalendar.validDate(day))return null;
            date=CoupleCalendar.shift(day,offsets[match[1]]);
        }else if(match[1]?.includes('-')){
            if(!CoupleCalendar.validDate(match[1]))return null;
            date=match[1];
        }
        const time=match[2]?match[2].padStart(2,'0')+':'+match[3]:'';
        const zone=time?(row.shellSentAt??row.realTimeDisplay)?.zone:'';
        if(time&&(!date||!zone))return null;
        return {kind:'calendar',title,date,time,zone};
    }

    function resolve(history,index,offWorld) {
        const user=history[index],previous=history[index-1];
        if(!clean(user,'user',offWorld)||!clean(previous,'assistant',offWorld)||!accept.test(visible(user)))return null;
        const decision=outing(visible(previous),previous);
        if(!decision)return null;
        const first=index-1,rows=[previous,user];
        const signature=r=>JSON.stringify([r.role,r.id,r.content,r.shellSentAt?.localMinute,r.realTimeDisplay?.localMinute,r.shellSentAt?.zone,r.realTimeDisplay?.zone]);
        const signatures=rows.map(signature);
        return {...decision,current:()=>rows.every((row,i)=>history[first+i]===row&&!offWorld(row)&&signature(row)===signatures[i])
            && !history.slice(index+1).some(row=>row.role==='user')};
    }
    function definition(tool,invitation){
        const properties={action:{type:'string',enum:['create']},
            title:{type:'string',enum:[invitation.title]},date:{type:'string',enum:[invitation.date]}};
        if(invitation.time)properties.time={type:'string',enum:[invitation.time]};
        return {type:'function',function:{name:tool.callName,
            description:'保存刚刚达成的唯一主线约定。',
            parameters:{type:'object',properties,required:Object.keys(properties),additionalProperties:false}}};
    }
    window.ShoreFamilyInvitation={resolve,definition};
})();
