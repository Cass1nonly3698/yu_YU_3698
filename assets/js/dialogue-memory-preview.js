// Read-only review of legacy cross-world summaries in the currently loaded main chat.
(() => {
    'use strict';
    const marker = '主线对话曾提及独立平行世界，剧情细节须按需核验原世界。';
    const priority = n => n >= 503 && n <= 505;
    const hasMarker = value => typeof value === 'string' && value.includes(marker);
    const matches = (left, right) => left.length === right.length && left.every((v, i) => v === right[i]);

    function scan({owner, branch, scope, history, turns, memories, visibleText, turnSummary}) {
        if (!owner || branch !== 'main' || scope !== owner) return [];
        const byId = new Map();
        history.forEach((row, index) => {
            if (row?.id != null) byId.set(row.id, byId.has(row.id) ? -1 : index);
        });
        const byIndex = new Map();
        for (const turn of turns) {
            for (const index of turn.sourceIndexes) byIndex.set(index, turn);
        }

        const entries = [];
        const claims = new Map();
        function collect(memory, parents) {
            if (!memory) return;
            const children = memory.sourceMemories;
            if (memory.secondaryCompressed || children?.length) {
                if (Array.isArray(children) && children.length) {
                    children.forEach(child => collect(child, [...parents, memory]));
                } else if (hasMarker(memory.summary)) {
                    entries.push({memory, parents, problem:'二次压缩缺少原逐轮摘要'});
                }
                return;
            }
            for (const id of new Set(Array.isArray(memory.sourceAssistantIds) ? memory.sourceAssistantIds : [])) {
                claims.set(id, (claims.get(id) || 0) + 1);
            }
            if (!memory.dialogueMemoryVersion && (memory.worldDiscussion || hasMarker(memory.summary))) {
                entries.push({memory, parents});
            }
        }
        memories.forEach(memory => collect(memory, []));

        const belongs = item => (!item?.owner || item.owner === owner)
            && (!item?.characterId || item.characterId === owner)
            && (!item?.storyScopeId || item.storyScopeId === scope)
            && (!item?.branchId || item.branchId === branch);
        function resolve(memory) {
            const user = memory.sourceUserIds, assistant = memory.sourceAssistantIds;
            if (!Array.isArray(user) || !user.length || !Array.isArray(assistant) || !assistant.length) {
                return {problem:'缺少双方原文标识'};
            }
            const ids = [...user, ...assistant], indices = ids.map(id => byId.get(id));
            if (indices.some(i => i === undefined)) return {problem:'原文已缺失'};
            if (indices.includes(-1) || new Set(indices).size !== indices.length || assistant.some(id => claims.get(id) !== 1)) {
                return {problem:'原文标识重复或多条摘要指向同一回复'};
            }
            const turn = byIndex.get(indices[0]);
            if (!turn || !matches(turn.user?._sourceIndexes || [], indices.slice(0, user.length))
                || !matches(turn.assistant?._sourceIndexes || [], indices.slice(user.length))) {
                return {problem:'原文的轮次、顺序或说话人已变化'};
            }
            const rows = indices.map(i => history[i]);
            if (!rows.every(belongs)) return {problem:'原文归属与当前主线不符'};
            if (rows.some(row => typeof row.content !== 'string' || !visibleText(row).trim())) return {problem:'缺少可核验的双方正文'};

            for (const [role, saved] of [['user', memory.sourceUserText], ['assistant', memory.sourceAssistantText]]) {
                // Legacy masked snapshots cannot attest the original wording.
                if (typeof saved !== 'string' || !saved) continue;
                const originals = rows.filter(row => row.role === role);
                if (hasMarker(saved)) {
                    const surviving = saved.split('\n').map(s => s.replace(/^用户在主线说：/, '').trim())
                        .filter(s => s && s !== marker);
                    if (surviving.some(s => !originals.some(row => row.content.includes(s)))) {
                        return {turn:turn.turn, problem:'旧摘要保留的原话与当前原文不一致'};
                    }
                    continue;
                }
                if (saved !== originals.map(row => row.content).join('\n\n') &&
                    saved !== originals.map(visibleText).join('\n\n')) {
                    return {turn:turn.turn, problem:'留存文字与当前原文不一致'};
                }
            }
            const dialogue = rows.map(row => ({role:row.role, content:visibleText(row)}));
            return {turn:turn.turn, proposed:turnSummary(dialogue)};
        }

        return entries.map(({memory, parents, problem}) => {
            const checked = ![memory, ...parents].every(belongs) ? {problem:'摘要归属与当前主线不符'}
                : problem ? {problem} : resolve(memory);
            return {
                turn: Number(memory.turn) || 0,
                original: [memory, ...parents].every(belongs) ? String(memory.summary || '') : '来源归属待核验',
                parents: parents.map(parent => '第 ' + (parent.turnStart || '?') + '–' + (parent.turnEnd || parent.turn || '?') + ' 轮'),
                ...checked
            };
        }).sort((a,b) => Number(priority(b.turn)) - Number(priority(a.turn)) || a.turn - b.turn);
    }
    // No chat lookup, comparison draft, IDs, free text or provider fields in the report.
    function statistics({owner,branch,scope,memories,canIndex,current}){
        if(!owner||scope!==owner||branch!=='main'||!Array.isArray(memories))return '';
        const rows=[], parents=new Set(), gaps=[], only=[];
        const number=n=>Number.isSafeInteger(n)&&n>0?n:'?';
        const range=m=>number(m.turnStart)+'–'+number(m.turnEnd||m.turn);
        const ids=x=>Array.isArray(x)&&x.length>0&&x.every(i=>typeof i==='string'?i.trim().length>0:Number.isSafeInteger(i));
        const legacy=m=>!m.dialogueMemoryVersion&&(m.worldDiscussion||hasMarker(m.summary));
        function walk(m,path=[],enabled=true,indexable=true){
            if(!m||m.chantSource||(m.owner&&m.owner!==owner)||(m.characterId&&m.characterId!==owner)
                ||(m.storyScopeId&&m.storyScopeId!==scope)||(m.branchId&&m.branchId!==branch))return;
            enabled=enabled&&m.enabled!==false;
            if(m.secondaryCompressed||m.sourceMemories?.length){
                if(Array.isArray(m.sourceMemories)&&m.sourceMemories.length)
                    m.sourceMemories.forEach(child=>walk(child,[...path,m],enabled,indexable&&m.secondaryCompressed===true&&m.classicMemory===true&&!!m.summary));
                else gaps.push(range(m));
                if(legacy(m)&&m.sourceMemories?.length&&!parents.has(m))only.push(range(m));
                return;
            }
            if(!legacy(m))return;
            path.forEach(parent=>parents.add(parent));
            const src=ids(m.sourceUserIds)?(ids(m.sourceAssistantIds)?'双方有标识':'仅用户有标识')
                :(ids(m.sourceAssistantIds)?'仅回复有标识':'缺少标识');
            const state=!enabled?'停用':!indexable||m.classicMemory!==true||!m.summary||!canIndex(m)?'排除':
                !m.embeddingQ?'未建':current(m)?'当前索引可用':'索引待核对';
            rows.push({turn:number(m.turn),src,groups:path.map(range).join(' / ')||'无',
                index:state+(m.embeddingQ?'（有向量）':'（无向量）')});
        }
        memories.forEach(m=>walk(m));
        rows.sort((a,b)=>Number(priority(b.turn))-Number(priority(a.turn))||(a.turn||0)-(b.turn||0));
        return ['主线旧摘要疑点 '+rows.length+' 条 · 涉及 '+parents.size+' 个压缩组',
            ...rows.map(m=>'第 '+m.turn+' 轮 · 来源 '+m.src+' · 压缩组 '+m.groups+' · '+m.index),
            ...(only.length?['仅组级有疑点 '+only.join('、')]:[]),
            ...(gaps.length?['缺逐轮来源的压缩组 '+gaps.join('、')]:[])].join('\n');
    }
    // No turn text, excerpts, keys, names, or provider fields are interpolated.
    // Never derive the retrieval mode from a title, an absent pointer or a flag.
    async function attribution({owner,scope,branch,memories,history,canIndex,current,verify,signal,onReferences}){
        if(!owner || owner!==scope || branch!=='main' || !Array.isArray(memories) || !Array.isArray(history))return '';
        const belongs=m=>m && !m.chantSource && (!m.owner||m.owner===owner) &&
            (!m.characterId||m.characterId===owner) && (!m.storyScopeId||m.storyScopeId===scope) &&
            (!m.branchId||m.branchId===branch);
        const byId=new Map(),seen=new Set(),matched=new Set(),groups=new Set(),gaps=new Set(),rows=[];
        const num=n=>Number.isSafeInteger(n)&&n>0?n:'?';
        const range=m=>num(m.turnStart)+'–'+num(m.turnEnd||m.turn);
        const list=a=>Array.isArray(a)?a:[];
        const modes=new Map([['manual','手动引用'],['auto','自动识别'],['follow','连续追问'],['report','本轮转述']]);
        for(const m of history)if(m?.id && belongs(m))byId.set(m.id,byId.has(m.id)?null:m);
        const bland=s=>typeof s==='string' && /^(?:主线对话曾关联番外，仅记录双方交流。|这段交谈涉及[^。]{1,32}，相关情节属于转述。)?用户在主线讲述了自己的话题。\s*角色在主线作出了回应。$/u.test(s.trim());
        const flagged=m=>m?.worldDiscussion || m?.dialogueMemoryVersion || list(m?.worldRecallSources).length ||
            m?.discussionEdited || hasMarker(m?.summary) || bland(m?.summary);
        const toCheck=memories.map(m=>({m,path:[],active:true}));
        while(toCheck.length){
            const {m,path,active}=toCheck.pop();
            if(!belongs(m)||seen.has(m))continue;
            seen.add(m);
            const enabled=active && m.enabled!==false;
            const children=list(m.sourceMemories);
            if(m.secondaryCompressed||children.length){
                if(!children.length)gaps.add(range(m));
                for(const child of children)toCheck.push({m:child,path:[...path,m],active:enabled});
                continue;
            }
            const user=list(m.sourceUserIds),assistant=list(m.sourceAssistantIds);
            const sources=[...user,...assistant].map(id=>byId.get(id));
            if(!flagged(m)&&!sources.some(flagged))continue;
            const linked=user.length && assistant.length && sources.every((s,i)=>s?.role===(i<user.length?'user':'assistant'));
            const refs=list(m.worldRecallSources).length?m.worldRecallSources:
                linked?sources.flatMap(s=>list(s.worldRecallSources)):[];
            const origins=new Set([m,...(linked?sources:[])].map(s=>modes.get(s?.discussionOrigin)).filter(Boolean));
            const edited=sources.some(s=>s?.discussionEdited);
            const changed=edited || (linked && (m.worldDiscussion && sources.some(s=>!s.worldDiscussion) ||
                !m.worldDiscussion && sources.some(s=>s.worldDiscussion)));
            path.forEach(p=>groups.add(p));
            for(const s of sources)if(s)matched.add(s);
            const index=!enabled?'已停用':!canIndex(m)||!m.classicMemory?'不参与索引':
                !m.embeddingQ?'无向量':current(m)?'有当前向量':'索引待核对';
            rows.push({turn:num(m.turn),groups:path.map(range).join(' / ')||'无',index,refs,
                link:linked?'双方标识可定位':'双方标识不全或不唯一',
                mode:origins.size===1?[...origins][0]:'未知',
                edit:edited?'编辑后需复核':changed?'标记不一致，原因未知':'编辑史未知',
                kind:bland(m.summary)?'空泛占位':hasMarker(m.summary)?'旧占位':m.dialogueMemoryVersion?'归属摘要':'关联标记',
                len:Array.from(String(m.summary||'')).length});
        }
        const unknown=[...byId.values()].filter(m=>m?.role==='assistant' && flagged(m) && !matched.has(m)).length;
        rows.sort((a,b)=>(Number(b.turn)||0)-(Number(a.turn)||0));
        onReferences?.(rows.some(r=>r.refs.length>0));
        const lines=['主线关联 '+rows.length+' 条 · 空泛占位 '+rows.filter(r=>r.kind==='空泛占位').length+
            ' 条 · 涉及 '+groups.size+' 个压缩组'];
        for(const r of rows){
            if(signal?.aborted)return '';
            let status=r.refs.length?'有引用，未核验':'无引用凭据，有效性未知';
            if(verify&&r.refs.length){
                let checked=true;
                for(const ref of r.refs){
                    if(signal?.aborted)return '';
                    try{
                        const valid=ref?.owner===owner && await verify(ref);
                        if(valid===null){checked=null;continue;}
                        if(!valid){checked=false;break;}
                    }catch{checked=false;break;}
                }
                status=checked===null?'来源有效性未知':checked?'引用现可核验':'引用未通过核验';
            }
            lines.push('第 '+r.turn+' 轮 · '+r.kind+' '+r.len+' 字 · 方式 '+r.mode+' · '+r.link+
                ' · '+status+' · '+r.edit+' · 压缩组 '+r.groups+' · '+r.index);
        }
        if(unknown)lines.push('另有 '+unknown+' 条带标记的回复未关联到逐轮摘要。');
        if(gaps.size)lines.push('缺少逐轮来源的压缩组 '+[...gaps].join('、'));
        return lines.join('\n');
    }
    globalThis.RPHubDialogueMemoryPreview = Object.freeze({scan,statistics,attribution});
})();
