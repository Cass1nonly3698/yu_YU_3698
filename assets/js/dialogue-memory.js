// Derive a short record of the exchange without treating a story as witnessed history.
// Keep quotations intact (including questions, negations and speaker attribution).
(() => {
    const storyFrames = [
        ['假设', /假设|假如|如果|要是/u],
        ['梦境', /梦见|梦到|做.{0,4}梦|梦里|梦中|噩梦|那个梦|我的梦|这个梦/u],
        ['小说或故事', /小说|故事里|故事中|书里|书中|那篇故事/u],
        ['番外', /番外|平行世界/u]
    ];
    const hasFrame = text => storyFrames.some(([, pattern]) => pattern.test(text));
    const nested = /[「」『』“”"《》]|(?:写道|台词|原文|故事中)|[他她](?:曾经)?说/u;
    const interaction = /慢慢说|听你说|不着急|陪着|抱抱|抱我|拥抱|抱住|抱进怀里|握住.{0,4}手|牵.{0,4}手|安慰|拍.{0,5}背|陪.{0,6}(?:你|我|坐|一会)|别怕|我在(?:这里|这儿|呢)|听你|听着呢|放[下了]*心|心疼|害怕|好怕|难过|担心|紧张|安心|难受|好多了|谢谢|松了口气/u;
    const conversational = /^(?:可以|要不要|能不能|请|好呀|好啊|好[，,]|我想|我们.{0,16}(?:吧|好吗)|一起.{0,16}吧)|(?:吗|吧|好吗)[？?。！!]*$/u;
    function visible(text) {
        const raw = String(text || '');
        return window.RPHubUtils.parseCot(raw).main
            .replace(/<(ui_template_updates|ui_template_state_context|next_response|script|style|html)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
            .replace(/\[M\d{1,6}\]/g, '').trim();
    }
    function excerpt(text) {
        // Stay inside the reported frame across sentences. Only an explicit change
        // of perspective lets the rest of that passage contribute a local feeling.
        let reported = false;
        const selected = [];
        for (const paragraph of text.split(/\n+/u)) {
            // A stand-alone line of spoken dialogue is common in roleplay. A quotation
            // inside somebody else's story remains a quotation inside that story.
            const clean = paragraph.trim().replace(/^[*]+|[*]+$/gu, '').trim();
            const speech = clean.match(/^(?:“([^“”]+)”|「([^「」]+)」|"([^"]+)")$/u);
            const line = speech ? (speech[1] || speech[2] || speech[3]) : clean;
            if (/^>|\x60\x60\x60|[<>]/u.test(line)) {
                reported = true;
                continue;
            }
            // Punctuation within an embedded quote must not turn a character's words
            // into a new mainline utterance. Preserve a boundary after a closed quote.
            const outsideQuotes = line.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/gu, '「引文」。');
            for (const raw of outsideQuotes.match(/[^。！？!?]+[。！？!?]*/gu) || []) {
                let phrase = raw.trim();
                if (nested.test(phrase)) { reported = true; continue; }
                if (hasFrame(phrase)) reported = true;
                if (reported) {
                    if (speech || /假如|如果|要是|假设/u.test(phrase)) continue;
                    const pivot = /(?:^|[，,；;])\s*((?:醒来(?:之后|以后|后)?|醒了(?:以后|之后)?|醒后|听完|此刻的我|现在的我).*)/u.exec(phrase);
                    if (!pivot || hasFrame(pivot[1]) || !interaction.test(pivot[1])) continue;
                    phrase = pivot[1];
                }
                if (phrase && phrase.length <= 96 && (interaction.test(phrase) || (!reported && conversational.test(phrase)))) {
                    selected.push(phrase);
                    if (selected.length === 2) return selected.join('');
                }
            }
        }
        return selected.join('');
    }
    function turnSummary(messages) {
        const parts = [], topics = new Set();
        for (const msg of messages || []) {
            if (!msg || !['assistant','user'].includes(msg.role)) continue;
            const text = visible(msg.content);
            if (!text) continue;
            if (msg.role === 'user') {
                for (const [topic, pattern] of storyFrames) if (pattern.test(text)) topics.add(topic);
            }
            const quote = excerpt(text);
            const speaker = msg.role === 'user' ? '用户在主线说' : '角色在主线回应';
            if (quote) parts.push(speaker + '「' + quote + '」');
            else parts.push(msg.role === 'user' ? '用户在主线讲述了自己的话题' : '角色在主线作出了回应');
        }
        if (!parts.length) return '';
        const attribution = topics.size ? '这段交谈涉及' + [...topics].join('、') + '，相关情节属于转述。' : '主线对话曾关联番外，仅记录双方交流。';
        return attribution + [...new Set(parts)].map(part => part.endsWith('」') ? part : part + '。').join(' ');
    }
    window.RPHubDialogueMemory = Object.freeze({turnSummary});
})();
