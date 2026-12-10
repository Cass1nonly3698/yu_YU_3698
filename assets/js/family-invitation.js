// Recognise a bounded exchange of visible mainline messages. Nothing is stored between turns.
(() => {
    const accept = /^(?:好[呀啊哇哦的啦]?|可以呀?|嗯[嗯]?，?好[呀啊]?|就这么定(?:了)?|说定了)[。！!~～]*$/u;
    const doubtful = /如果|假如|假设|或|还是|也许|可能|说着玩|玩笑|并不|不打算|不能|不愿|不想|不会|不要|不写|不记|没说|没约|没定|别|不如先等等|算了|取消|改天再说|才怪|并非|梦[里中见到]|梦境|小说|故事里|转述|据说|[<>【】]/u;
    const book = /手札|成长日记|给遂遂.{0,8}(?:日记|留言)/u;
    const writing = /(?:写|补|留|记).{0,16}(?:手札|日记|一篇|几句|留言)|(?:手札|日记).{0,12}(?:写|补|落笔|留言)/u;
    const later = /明[天晚早]|后天|今晚|晚上再|改天|以后|下次|回头|之后再|以后再|等会|待会|一会儿再|等.{1,12}再写/u;
    const agreement = /说好|约好|约定好|说定/u;
    const ready = /^(?:好[呀的啊]?[，,。！!]?\s*)?(?:我|爹地|祁煜)?(?:已经)?(?:把笔准备好(?:了)?|准备好(?:了)?|等你(?:把(?:手札|本子)拿来)?|这就拿笔|拿好(?:了)?笔)[。！!]?$/u;
    const gesture = /(?:把|将)(?:那本|这本|成长)?手札(?:轻轻)?(?:推|递|放)(?:到|给|向)(?:了)?(?:他|你|爹地|祁煜)(?:的)?(?:面前|手里|手边)?/u;
    const expectWriting = /(?:等(?:待|着)?|盼着)(?:祁煜|爹地|他|你)(?:来|亲自)?(?:落笔|提笔|动笔|写下|写字)/u;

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
    function clean(row,role,offWorld) {
        return row?.role===role && typeof row.content==='string' && row.id && !row.proactive && !row.imageAttachments?.length && !row.toolCalls?.length && !row.calendarActions?.length &&
            !row.worldDiscussion && !offWorld(row) && !/[<>「」“”]/u.test(visible(row)) && !doubtful.test(visible(row));
    }
    function journalAction(text) {
        return /补写|补充|这篇.{0,10}(?:留言|几句)|(?:这篇|今天的日记).{0,8}补/u.test(text)?'append':'create';
    }
    function diaryOffer(text) {
        const proposition=text.replace(/[，,]?(?:好吗|好不好|可以吗|行吗|怎么样|好么)[？?。！!]*$/u,'');
        if(/[，,、；;]/u.test(proposition))return false;
        if(!book.test(text)||!writing.test(text)||/改写|更正|修改|删除|代写|转抄|上周|上次|昨天|前天|去年|那篇|第.{1,5}篇|[0-9]|[一二三四五六七八九十]+月|写过|写完|写了|已经|没写|读过|然后|顺便|也想|[。！？!?].+/u.test(proposition))return false;
        return /^(?:那|今晚|现在)?(?:要不要|让)?(?:我(?:们)?|爹地|咱们)(?:现在|今晚|来|想|可以|想要){0,3}(?:一起)?(?:(?:给|为)(?:遂遂|宝宝|小鱼)|(?:给|在)(?:今天|这篇|今天这篇|这本|成长|鱼苗){1,4}(?:手札|日记)(?:里|上)?|把(?:今天|这一刻|这个瞬间).{0,12})?(?:写|补写|补|留|记)/u.test(proposition);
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
        if(!clean(user,'user',offWorld)||!clean(previous,'assistant',offWorld))return null;
        const answer=visible(user),offer=visible(previous);
        let decision=null,first=index-1;
        if(accept.test(answer)){
            if(diaryOffer(offer)&&!later.test(offer))decision={kind:'journal',action:journalAction(offer)};
            else decision=outing(offer,previous);
        }else if(gesture.test(answer)&&expectWriting.test(answer)&&!/[？?]|不|没|只|却|改成|然后去|随后去|祁煜(?:把|将)|他(?:把|将)|之后|明天|下次/u.test(answer)){
            // A previous commitment plus a present handover are both necessary.
            const prior=history[index-2],earlier=history[index-3];
            let plan='';
            if(clean(prior,'user',offWorld) && /^(?:好[的呀啊]?|可以)(?:[，,](?:说定了|就这么定了|我来写))?[。！!]*$/u.test(offer) &&
                /^(?:今晚|今天|现在)?(?:我们|咱们|祁煜|爹地|你)(?:今晚|今天|现在)?(?:来|一起|给遂遂|来给遂遂|一起给遂遂){0,2}(?:写|补写)/u.test(visible(prior)) &&
                diaryOffer(visible(prior).replace(/^(今晚|今天|现在)?(?:祁煜|爹地|你)/u,'$1我'))){
                first=index-2;plan=visible(prior);
            }else if(/(?:按(?:照)?|照着)(?:我们|两人|双方)(?:之前|此前|先前)?(?:说好|约好)的.{0,8}(?:今晚|现在).{0,12}(?:写|补).{0,10}(?:手札|日记)/u.test(answer)){
                first=index;plan=answer;
            }else if((ready.test(offer) || (diaryOffer(offer) && agreement.test(offer))) && clean(prior,'user',offWorld)){
                if(/^(?:我们|咱们|爸妈|爹地妈咪)(?:之前|已经|早就|刚刚)?(?:说好|约好|约定好|说定)/u.test(visible(prior)) &&
                    !/[?？]|吗|没|不|她写|妈咪写|妈妈写/u.test(visible(prior)) && book.test(visible(prior)) && writing.test(visible(prior))){
                    first=index-2;plan=visible(prior);
                }else if(accept.test(visible(prior))&&clean(earlier,'assistant',offWorld)&&diaryOffer(visible(earlier))){
                    first=index-3;plan=visible(earlier);
                }
            }
            const plannedDay=(history[first].shellSentAt??history[first].realTimeDisplay)?.localMinute?.slice(0,10);
            const acceptedDay=(user.shellSentAt??user.realTimeDisplay)?.localMinute?.slice(0,10);
            if(plan&&!/明天|后天|改天|以后|下次/u.test(plan) &&
                (!/今晚|今天/.test(plan) || (CoupleCalendar.validDate(plannedDay)&&plannedDay===acceptedDay)))decision={kind:'journal',action:journalAction(plan)};
        }
        if(!decision)return null;
        const rows=history.slice(first,index+1);
        const signature=r=>JSON.stringify([r.role,r.id,r.content,r.shellSentAt?.localMinute,r.realTimeDisplay?.localMinute,r.shellSentAt?.zone,r.realTimeDisplay?.zone]);
        const signatures=rows.map(signature);
        return {...decision,current:()=>rows.every((row,i)=>history[first+i]===row&&!offWorld(row)&&signature(row)===signatures[i])
            && !history.slice(index+1).some(row=>row.role==='user')};
    }
    function definition(tool,invitation){
        const journal=invitation.kind==='journal';
        const action=journal?invitation.action:'create';
        const properties={action:{type:'string',enum:[action]}};
        if(journal)properties.text={type:'string',description:'爹地亲笔留言的完整纯文字'};
        else {
            properties.title={type:'string',enum:[invitation.title]};
            properties.date={type:'string',enum:[invitation.date]};
            if(invitation.time)properties.time={type:'string',enum:[invitation.time]};
        }
        return {type:'function',function:{name:tool.callName,
            description:journal?'将双方刚确认要写的爹地留言存入手札。':'保存刚刚达成的唯一主线约定。',
            parameters:{type:'object',properties,required:Object.keys(properties),additionalProperties:false}}};
    }
    window.ShoreFamilyInvitation={resolve,definition};
})();
