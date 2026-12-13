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
    globalThis.RPHubDialogueMemoryPreview = Object.freeze({scan,statistics});
})();
