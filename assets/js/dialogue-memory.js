// Shared by chat, calendar, journal and the (optional) world reader. Classification
// never looks up a world. An expression such as a title can be a subject, not consent.
(() => {
    const quoted = /《[^》\n]*》|「[^」\n]*」|【[^】\n]*】|『[^』\n]*』|“[^”\n]*”|"[^"\n]*"/gu;
    const mentionsDream = /梦见|梦到|做(?:了|过|的)?(?:一个|一场|个|场)?(?:奇怪的|很长的|噩|好|美)?梦|梦里|梦中|噩梦|那个梦|我的梦|这个梦|从梦中/u;
    const world = /平行世界|独立世界|那个世界|那条世界线|番外|支线|在[^。？！；，、\s]{1,12}世界里/u;
    const change = /换(?:一)?个话题|不说这个了|聊别的|到此为止|说点别的|聊点别的|(?:只|仅)(?:问|聊|说|谈)(?:主线|现实)|(?:回到|说回|切回|回归)(?:主线|现实|正题)|(?:不是|排除|不包括|不要引用|别引用|不聊|不谈|先不说|不说)(?:那[个篇条])?(?:番外|支线|平行世界)/u;
    const decline = /别提|不要提|别回忆|不想回忆|不要回忆|别再说|不想提|别说|不要说|不要再提/u;
    const create = /(?:写|编|创作|生成|开|续写).{0,6}(?:番外|支线|故事)|新编|编一/u;
    const cultural = /这本书|那本书|这部|这首|这幅|读者|诗人|诗集|片名|故事片|剧中|剧里|剧评|编剧|原作|画廊|展馆|画布|摄影|艺术品|作者|作家|导演|主演|演员|文学|书名|读过|读完|原著|小说|书评|影评|作品|电影|影视|电视|剧集|剧本|拍摄|出版|美术|艺术家|艺术展|画家|画作|油画|绘画|[幅张这那你我]画|画的|画展|展览|个展|布展|策展|展厅|开幕|展名|改名|命名|取名|起名|(?:写|拍|画|读|看|展出)(?:的|了|过)?\s*◇/u;
    const personal = /今天|明天|后天|今[早晚]|下周|周[日一二三四五六天]|早餐|午饭|晚饭|咱家|我们家|我(?:们|俩)(?:一起|当时|那天|上次|去年|约好|说好|决定|自己的|看过)|咱们|咱俩|夫妻日历|成长手札|我(?:的)?(?:爸|妈|父母|家人|童年|小时候)|现实中|主线里/u;
    const asksStory = /[？?吗呢]|记得|还记着|印象|引用|回忆|回顾|重温|讲讲|说说|查查|想起|核对|看看|回到|告诉我|接着|继续|后来|如何|怎样|什么|哪里|怎么/u;
    const explicitSource = /(?:引用|查阅|调取|查看|打开|回到|切回|核对|查一下)(?:我们(?:的)?|那个|那篇|那段|原来(?:的)?)?(?:◇)?(?:独立世界|平行世界|番外|支线)|(?:番外|独立世界|支线)(?:◇|原文|原剧情)/u;
    const retelling = /(?:我给你讲|我想告诉你|我做了|我梦|我刚梦|我昨天梦|梦里|转述|讲过的|我说的是|这件事让我)/u;
    const fiction = /(?:剧本|故事|台词|虚构情节)(?:中|里|是|写道|[：:])|假想|假设在|假如在/u;
    function classify(input) {
        const text = String(input || '').trim().replace(quoted,'◇');
        // A later return to the present doesn't cancel an earlier, explicit question.
        const pivot = text.search(change);
        const first = pivot < 0 ? text : text.slice(0,pivot);
        const work = cultural.test(text);
        const dream = mentionsDream.test(text);
        // Separate a work's parallel-world motif from a request to read our own
        // narrative. A retelling still needs isolation even if nothing is read.
        const source = explicitSource.test(first);
        const frame = world.test(first) && (source || !cultural.test(first) ||
            /^(?:还记得|你记得|在)?(?:◇)?(?:番外|独立世界|支线)(?:里|中|的|，)/u.test(first));
        const exit = pivot >= 0 && !frame;
        const inhibit = exit || decline.test(first) || create.test(first);
        const explicit = !inhibit && frame && (source || asksStory.test(first) ||
            (!retelling.test(first) && /^(?:◇|[\p{L}\p{N}]{1,8})?(?:番外|支线|独立世界)(?:里|中|的|[：:])/u.test(first)));
        const reported = dream || frame || (!work && fiction.test(text));
        const realLife = personal.test(text);
        const ordinary = !explicit && (work || realLife || inhibit || reported);
        const independent = work || exit || (realLife && !/^(?:就按|还是照|照着|帮我把那|把那件)|(?:那个|那件|原样|那样).{0,10}(?:记上|记下|安排)/u.test(text));
        return {explicit, reported, ordinary, independent, exit, dream, work, hasTitle:text.includes('◇')};
    }

    // Only attributed, verbatim pieces of the present conversation may survive
    // a narrated frame. No plot text is sent to a second model for classification.
    const storyFrames = [
        ['假设', /假设|假如|如果|要是/u],
        ['梦境', mentionsDream],
        ['小说或故事', /小说|故事里|故事中|书里|书中|那篇故事/u],
        ['番外', world]
    ];
    const hasFrame = text => storyFrames.some(([, pattern]) => pattern.test(text));
    const nested = /[「」『』“”"《》]|写道|台词|原文|故事中|[他她](?:曾经)?说/u;
    const feeling = /害怕|好怕|有点怕|难过|担心|紧张|安心|难受|好多了|谢谢|松了口气|踏实|不安|惊醒|心里|想哭|眼泪|心酸|想念|想起|想家|开心|委屈|心慌|感动|心疼|后怕/u;
    const interaction = /慢慢说|听你说|听完|听着你|搂住|搂紧|轻拍|点点头|摸了摸|揉了揉|亲了亲|靠着|我答应|我陪|我来接|不着急|陪着|抱抱|抱我|抱一下|拥抱|抱住|抱进怀里|握[住着紧].{0,4}手|牵.{0,4}手|安慰|拍.{0,5}背|陪.{0,6}(?:你|我|坐|一会)|别怕|我在(?:这里|这儿|呢)|听你|听着呢|放[下了]*心|靠在|递给.{0,5}水|擦.{0,4}眼泪|说好了|约好了|一言为定/u;
    const conversational = /^(?:可以|要不要|能不能|请|好呀|好啊|好[，,]|我想|我们.{0,16}(?:吧|好吗)|一起.{0,16}吧)|(?:吗|吧|好吗)[？?。！!]*$/u;
    const speakers = /^(?:[（(*]*[我你他她祁]|[（(*]*把你|别怕|别担心|不怕|抱抱|抱我|陪我|谢谢|好[，。呀啊！]|嗯[，。！]|说好|慢慢说|不着急|好怕|有点|真让|真的|还是|听你|约好|一言为定)/u;
    const here = /^(?:另外[，,]?)?(?:回到(?:主线|现实)|说回(?:现实|主线)|主线(?:里|中|这边)?[，,:：]|现实(?:里|中|这边|中的我们)|现实[，,:：]|醒过来|回过神|(?:可|但|而)?(?:此刻|现在)的(?:我|你)|在现实(?:中|里)|讲到这|说到这|刚醒|我醒来|我醒后|我现在|醒来|醒了|醒后|睡醒|听完|讲完|说完|此刻|此时的我|现在(?:的我|我|你|[，,])|这让我|想到这里|说到这里)/u;
    const arrangement = /(?:我们|我俩|咱们|咱俩)?(?:说好|定好|约定|约好|确认|答应|记得|一起去)|(?:今晚|明天|后天|周[日一二三四五六天]|下周).{0,22}(?:去|看|测量|见|一起|接|吃|修|来)/u;
    function visible(text) {
        return window.RPHubUtils.parseCot(String(text || '')).main
            .replace(/<(ui_template_updates|ui_template_state_context|next_response|script|style|html)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
            .replace(/\[M\d{1,6}\]/g, '').trim();
    }
    function excerpt(text, mixed=true) {
        let reported=false, present=false;
        const selected=[];
        for (const paragraph of text.split(/\n+/u)) {
            const clean=paragraph.trim().replace(/^[*]+|[*]+$/gu,'').trim();
            if (!clean) continue;
            const speech=clean.match(/^(?:“([^“”]+)”|「([^「」]+)」|"([^"]+)")$/u);
            const line=speech ? speech[1]||speech[2]||speech[3] : clean;
            if (/^>|\x60\x60\x60|[<>]/u.test(line)) {reported=true;present=false;continue;}
            // Bound embedded quotations before splitting at their punctuation.
            for (const raw of line.replace(quoted,'「引文」。').match(/[^。！？!?；;]+[。！？!?；;]*/gu)||[]) {
                let phrase=raw.trim();
                // Split only at an unquoted pivot. A sentence inside the
                // story stays there across newlines and reported direct speech.
                if (!speech) {
                    let offset=0;
                    for (const clause of phrase.split(/(?<=[，,：:])/u)) {
                        if (here.test(clause.trim()) && !hasFrame(clause) && !nested.test(clause)) {
                            const tail=phrase.slice(offset).trim();
                            if (!nested.test(tail) && !hasFrame(tail)) {
                                phrase=tail;reported=false;present=true;
                            }
                            break;
                        }
                        offset+=clause.length;
                    }
                }
                if (nested.test(phrase)||hasFrame(phrase)||fiction.test(phrase)) {reported=true;present=false;continue;}
                if (reported || !phrase || phrase.length>180) continue;
                const anchored=present || speakers.test(phrase) || !mixed;
                if (anchored && (interaction.test(phrase) || feeling.test(phrase) ||
                    ((present || !mixed) && (conversational.test(phrase) || arrangement.test(phrase))))) selected.push(phrase);
            }
        }
        return selected.join('');
    }
    function turnSummary(messages) {
        const parts=[],topics=new Set();
        const mixed=(messages||[]).some(m=>m?.worldDiscussion || hasFrame(visible(m?.content).replace(quoted,'◇')));
        for (const msg of messages || []) {
            if (!msg || !['assistant','user'].includes(msg.role)) continue;
            const text=visible(msg.content);
            if (!text) continue;
            if (msg.role==='user') for(const [topic,pattern] of storyFrames)
                if(pattern.test(text.replace(quoted,'◇')))topics.add(topic);
            const quote=excerpt(text,mixed);
            const speaker=msg.role==='user'?'用户在主线说':'角色在主线回应';
            if (quote) parts.push(speaker+'「'+quote+'」');
            else if (msg.role==='assistant') parts.push('角色在主线作出了回应');
            else if(topics.has('梦境'))parts.push('用户向角色讲述了自己的梦');
            else if(topics.has('番外'))parts.push(asksStory.test(text)?'用户向角色询问了番外的情节':'用户向角色转述了番外');
            else parts.push('用户在主线谈起了这个话题');
        }
        if (!parts.length) return '';
        const attribution=topics.size?'这段交谈涉及'+[...topics].join('、')+'，相关情节属于转述。':'主线对话曾关联番外，仅记录双方交流。';
        return attribution+[...new Set(parts)].map(part=>part.endsWith('」')?part:part+'。').join(' ');
    }
    window.RPHubDialogueMemory=Object.freeze({classify,turnSummary,mainlineWords:text=>excerpt(visible(text))});
})();
