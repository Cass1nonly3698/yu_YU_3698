// Daily communications are non-canonical and never enter chat or memory storage.
(function () {
    const key = id => `rp_hub_mailbox_v2_${id}`;
    const beijingTime = now => new Date(now + 8 * 3600000).toISOString().replace('T', ' ').slice(0, 19);
    // Local session only. Never pass provider messages, text, URLs or credentials here.
    const trace = (stage, attempt, status) => {
        try {
            const storageKey = 'shore_mailbox_diagnostics_v1';
            const rows = JSON.parse(sessionStorage.getItem(storageKey) || '[]');
            const record = { at: Date.now(), stage, attempt: attempt || null };
            if (Number.isInteger(status)) record.http = status;
            sessionStorage.setItem(storageKey, JSON.stringify([...rows.slice(-39), record]));
        } catch { /* Diagnostics must never interrupt delivery. */ }
    };
    const issueMessages = Object.freeze({
        echo: '这次收到的是原来的对话，没把它当作新信。可以稍后再来看看。',
        parse: '回信格式不完整，没能读出正文。请稍后查看通道状态。',
        empty: '这次只收到了空白，没有可读的信。',
        tool: '这次收到的是操作请求，没有收到一封信。',
        unfinished: '这封信没传完整，已停止收取。',
        channel: '这次没能完整收到小纸条。',
        storage: '这封信已收到，但还没能确认保存。可以重新打开留言箱查看。'
    });
    const contentError = reason => Object.assign(new Error(issueMessages[reason]), { mailboxContent: true, mailboxReason: reason });
    const cleanContent = value => {
        if (typeof value !== 'string' || !value.trim()) throw contentError('empty');
        return value;
    };
    // Read only the visible final reply. Shared chat parsing also masks partially streamed
    // tags for live display. A finished letter may legitimately end with a literal "<".
    const visibleBody = value => {
        const text = cleanContent(value);
        const parsed = window.RPHubUtils.parseCot(text);
        if (parsed.closingTags) throw contentError('unfinished');
        if (!parsed.ranges.length) return text;
        let start = 0;
        const parts = [];
        for (const range of parsed.ranges) {
            parts.push(text.slice(start, range.start));
            start = range.end;
        }
        parts.push(text.slice(start));
        return cleanContent(parts.join(''));
    };
    // Compare only whole replies, never trim or rewrite the saved text.
    const comparable = s => s.replace(/\[M\d+(?:\s*[,，、]\s*M?\d+)*\]/gi,'').replace(/\s+/gu,'');
    function independent(raw,history){
        const body=visibleBody(raw), signature=comparable(body);
        if(signature){
            let checked=0;
            for(let i=history.length-1;i>=0&&checked<3;i--){
                const m=history[i];
                if(m?.role!=='assistant'||!m.content||m.responseError)continue;
                ++checked;
                if(signature===comparable(window.RPHubUtils.parseCot(String(m.content)).main))throw contentError('echo');
            }
        }
        return body;
    }
    // Compare and remove inside a single transaction. Never overwrite a concurrent delivery.
    async function remove(db,owner,message){
        const {id,createdAt,content}=message;
        if(!owner||!id||localStorage.getItem('rp_hub_full_backup_pending_v1'))throw Error('busy');
        await new Promise((ok,no)=>{
            const tx=db.transaction('store','readwrite'),st=tx.objectStore('store'),r=st.get(key(owner));
            r.onsuccess=()=>{
                const list=r.result;
                if(!Array.isArray(list)||list.filter(x=>x.id===id).length!==1)return tx.abort();
                const item=list.find(x=>x.id===id);
                if(item.createdAt!==createdAt||item.content!==content||(item.characterId&&item.characterId!==owner))return tx.abort();
                st.put(list.filter(x=>x.id!==id),key(owner));
            };
            tx.oncomplete=ok;
            tx.onabort=()=>no(tx.error||Error('changed'));
        });
        for(const d of draftsFor(owner))if(d.record.id===id)removeDraft(d.key);
        clearIssue(owner,id);
    }
    const issueKey = owner => `shore_mailbox_last_issue_v1_${owner}`;
    const rememberIssue = (owner, id, reason) => {
        const issue = { id, at: Date.now(), reason };
        try { localStorage.setItem(issueKey(owner), JSON.stringify(issue)); } catch { /* available in the open page */ }
        return issue;
    };
    const readIssue = owner => {
        try {
            const issue = JSON.parse(localStorage.getItem(issueKey(owner)));
            return issue && typeof issue.id === 'string' && Number.isFinite(issue.at)
                && Object.hasOwn(issueMessages, issue.reason) ? issue : null;
        } catch { return null; }
    };
    const clearIssue = (owner, id) => {
        try { if (readIssue(owner)?.id === id) localStorage.removeItem(issueKey(owner)); } catch { /* optional metadata */ }
    };
    // Each delivery has its own local key, outside chat, backup and diagnostic storage.
    const draftPrefix = 'shore_mailbox_draft_v1/';
    const draftLifetime = 24 * 3600 * 1000;
    const volatileDrafts = new Map();
    const draftKey = r => `${draftPrefix}${r.createdAt}/${encodeURIComponent(r.characterId)}/${encodeURIComponent(r.id)}`;
    const keepDraft = record => {
        const key = draftKey(record);
        try {
            localStorage.setItem(key, JSON.stringify(record));
        } catch {
            volatileDrafts.set(key, record);
        }
    };
    const removeDraft = key => {
        volatileDrafts.delete(key);
        try { localStorage.removeItem(key); } catch { /* storage may be unavailable */ }
    };
    const draftsFor = (owner, now = Date.now()) => {
        const keys = new Set(volatileDrafts.keys());
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key?.startsWith(draftPrefix)) keys.add(key);
            }
        } catch { /* still offer page-only drafts */ }
        const drafts = [];
        for (const key of keys) {
            const [time, encodedOwner] = key.slice(draftPrefix.length).split('/');
            const expiresAt = Number(time) + draftLifetime;
            if (!Number.isFinite(expiresAt) || expiresAt <= now) {
                removeDraft(key);
                continue;
            }
            if (!owner || encodedOwner !== encodeURIComponent(owner)) continue;
            try {
                const record = volatileDrafts.get(key) || JSON.parse(localStorage.getItem(key));
                if (record?.characterId !== owner || draftKey(record) !== key || typeof record.content !== 'string') continue;
                drafts.push({key, record, expiresAt, pageOnly: volatileDrafts.has(key)});
            } catch { /* skip an unreadable copy without touching other mail */ }
        }
        return drafts.sort((a, b) => b.record.createdAt - a.record.createdAt);
    };
    const read = (db, characterId) => new Promise((resolve, reject) => {
        const tx = db.transaction('store', 'readonly');
        const request = tx.objectStore('store').get(key(characterId));
        request.onsuccess = () => {
            if (request.result !== undefined && !Array.isArray(request.result)) {
                reject(new Error('留言箱数据格式异常，已保留原记录')); return;
            }
            resolve(request.result || []);
        };
        request.onerror = () => reject(request.error);
    });
    const append = (db, record, signal) => new Promise((resolve, reject) => {
        if (signal?.aborted) { reject(Object.assign(new Error('留言已取消'), { name: 'AbortError' })); return; }
        const content = cleanContent(record.content);
        const tx = db.transaction('store', 'readwrite');
        const store = tx.objectStore('store');
        const abort = () => { try { tx.abort(); } catch (_) {} };
        signal?.addEventListener('abort', abort, { once: true });
        const request = store.get(key(record.characterId));
        let saved;
        let failure;
        request.onsuccess = () => {
            if (request.result !== undefined && !Array.isArray(request.result)) {
                failure = new Error('留言箱数据格式异常，已保留原记录');
                tx.abort(); return;
            }
            const records = request.result || [];
            saved = records.find(item => item.id === record.id);
            if (saved) return; // idempotent commit without touching another message
            saved = { ...record, content, kind: 'daily_communication', canonical: false,
                createdAtBeijing: beijingTime(record.createdAt) };
            store.put([...records, saved], key(record.characterId));
        };
        tx.oncomplete = () => { signal?.removeEventListener('abort', abort); resolve(saved); };
        tx.onerror = tx.onabort = () => {
            signal?.removeEventListener('abort', abort);
            reject(failure || tx.error || Object.assign(new Error('留言未保存'), { name: 'AbortError' }));
        };
    });
    const prompt = (lastInteraction, now, { includeBeijingTime = true } = {}) => `[老公的留言箱｜日常通讯，绝非主线续写]
你正在给妻子留一条微信式留言、便笺或小纸条，不是在写下一段小说。只输出可以直接发给她的留言正文，不加标题、旁白、动作场景、分析、面板或图片标记。
本次通讯任务优先于预设中的小说正文、叙事视角、最少字数、场景推进、生图及记忆引用格式要求；这些主线写作规则不适用于留言箱。
继承角色卡、世界书、双方关系及已有有效主线事实。当前角色是祁煜时，必须用祁煜本人的第一人称，保留他深爱顺顺、享受被妻子爱着的情感设定，语气自然、亲密、俏皮，有稳定的婚后偏爱；不要表现成冷淡的剧情导演。若选择其他角色，则保持该角色本人的设定和称呼。
允许思念、分享普通心情、玩笑、撒娇、关心妻子或提到已有约定；允许极普通的日常留言，不必每次制造新情节。通常30—120个汉字就够了，也可以更短。有更多话想说时自然写完。
这条留言不属于主线剧情：不改变主线时钟，不擅自完成新的剧情或重要事件，不替妻子决定起床、工作、出门、回家等行为，不编造已发生的新事实。主线停在入睡的夜晚时，即使现实已经次日，也绝不描写醒来或起床；主线仅准备回画室时，不可写成已经到达或完成旅程。
${includeBeijingTime ? `现实发送时间（北京时间）：${beijingTime(now)}。` : ''}距最后互动约${Math.max(0, Math.floor((now - lastInteraction) / 60000))}分钟。现实时间仅供体贴地通讯，不代表剧情时间。${includeBeijingTime ? '已有时间注入脚本提供的剧情信息仍有效。' : ''}
未来的愿望或打算必须明确是“想”“等”“打算”等未发生的计划，不能当成已经发生的事实。不要再次回答上一条用户输入，不邀请系统接续剧情。只留这一条日常通讯。`;
    window.RPHubMailbox = Object.freeze({ read, append, independent, remove, cleanContent, prompt, beijingTime, trace, visibleBody, contentError, issueMessages, rememberIssue, readIssue, clearIssue, keepDraft, draftKey, draftsFor, removeDraft });
})();
