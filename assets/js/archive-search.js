// Read existing, named records only. The application's compatibility getters can migrate on read.
const MAIN = 'main';
const PAGE_SIZE = 24;
const unavailable = '资料暂时不可读取，请稍后重试。';
const stale = '这条来源已变动或无法唯一定位，请返回重新搜索。';

function checkReady() {
    if (localStorage.getItem('rp_hub_full_backup_pending_v1') || !RPHubStorage.getMainDb()) {
        throw new Error(unavailable);
    }
}

function get(db, key) {
    if (!db) return Promise.resolve(undefined);
    return new Promise((resolve, reject) => {
        const tx = db.transaction('store', 'readonly');
        const req = tx.objectStore('store').get(key);
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = tx.onabort = () => reject(new Error(unavailable));
    });
}

async function read(name) {
    checkReady();
    const value = await get(RPHubStorage.getMainDb(), 'rp_hub_' + name);
    if (value !== undefined) return value;
    return get(RPHubStorage.getLegacyDb(), 'silly_tavern_' + name);
}

function array(value) {
    if (value === undefined) return [];
    if (!Array.isArray(value)) throw new Error(unavailable);
    return value;
}

async function registeredCharacter(owner) {
    const matches = array(await read('characters')).filter(c => c?.uuid === owner);
    if (matches.length !== 1) throw new Error(stale);
    return matches[0];
}

export async function catalogue(owner) {
    checkReady();
    if (typeof owner !== 'string' || !owner || owner.includes('__branch__')) return [];
    await registeredCharacter(owner);
    const saved = await read('branches_' + owner);
    if (saved !== undefined && !Array.isArray(saved?.branches)) throw new Error(unavailable);
    const branches = RPHubStoryBranches.normalizeStoryBranches({uuid:owner}, saved);
    return branches.filter(b => !b.id.includes('__branch__')).map(b => ({id:b.id, name:b.name, boundary:b.storyBoundary}));
}

function assertOwner(owner) {
    if (typeof owner !== 'string' || !owner || owner.includes('__branch__')) throw new Error('请先选择角色。');
}

async function sourcesFor(owner, scope) {
    if (scope === 'global') return [{kind:'global', label:'全局世界书'}];
    assertOwner(owner);
    if (scope === 'character') return [{kind:'character', owner, label:'角色世界书'}];
    if (scope !== MAIN && scope !== 'worlds' && !scope?.startsWith('branch/')) throw new Error(stale);
    const branches = await catalogue(owner);
    const selected = scope === 'worlds' ? branches.filter(b => b.id !== MAIN)
        : branches.filter(b => b.id === (scope === MAIN ? MAIN : scope.slice('branch/'.length)));
    if (!selected.length && scope !== 'worlds') throw new Error(stale);
    return selected.map(b => ({kind:'chat', owner, branch:b.id, label:b.name,boundary:b.boundary}));
}

async function loadRows(source) {
    if (source.kind === 'chat') {
        const scope = RPHubStoryBranches.getStoryBranchScopeId(source.owner, source.branch);
        return array(await read('chat_' + scope));
    }
    let entries;
    if (source.kind === 'character') {
        const character = await registeredCharacter(source.owner);
        entries = array(character.worldInfo);
    } else {
        const globals = await read('global_worldinfo');
        if (globals !== undefined) entries = array(globals).map(e => ({...e, scope:'global'}));
        else entries = array(await read('worldinfo'));
    }
    return entries.filter(e => e && typeof e === 'object').map(e => {
        const normalized = RPHubCardUtils.normalizeWorldInfoEntry(e, {systemNames:RPHubConfig.systemWorldInfoNames});
        return {...normalized, id:e.id};
    }).filter(e => e.scope === source.kind);
}

const validChat = row => row && ['assistant','user'].includes(row.role) && typeof row.content === 'string';
const isChat = source => source.kind === 'chat';

// A template's contents belong to an inert document. Never mount, clone into the live DOM,
// or pass source markup to the chat renderer (its frames may deliberately execute scripts).
function readable(raw) {
    const prose = /<\s*(?:thinking|think|cot)\s*>/i.test(raw) ? RPHubUtils.parseCot(raw).main : raw;
    let text = prose.replace(/<(ui_template_state_context|ui_template_updates|next_response)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
        .replace(/\[M\d{1,6}\]/g, '').trim();
    if (!/[<`*_#\[&~>|\\]/.test(text)) return text;
    text = text.replace(/(?:```|~~~)[ \t]*(?:html|xml|vue)\s*\n([\s\S]*?)(?:```|~~~|$)/gi, '$1');
    const template = document.createElement('template');
    template.innerHTML = marked.parse(text);
    const fragment = template.content;
    fragment.querySelectorAll('thinking,think,cot,ui_template_updates,ui_template_state_context,next_response,script,style,head,title,template,iframe,object,embed,svg,canvas,noscript,[hidden],[aria-hidden="true"],input,select,textarea').forEach(node => node.remove());
    for (const node of fragment.querySelectorAll('[style]')) {
        if (node.style.display === 'none' || node.style.visibility === 'hidden') node.remove();
    }
    for (const image of fragment.querySelectorAll('img')) image.replaceWith(image.alt || '');
    for (const node of fragment.querySelectorAll('br,p,div,section,article,header,footer,li,h1,h2,h3,h4,h5,h6,tr,td,blockquote,pre,summary')) {
        node.after('\n');
    }
    return (fragment.textContent || '').replace(/[^\S\n]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}

function body(source, row) {
    if (isChat(source)) return readable(row.content);
    return [row.comment, row.keys?.join(' · '), readable(String(row.content || ''))].filter(Boolean).join('\n\n');
}

const fold = text => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined,{granularity:'grapheme'}) : null;

// Convert normalized offsets back to raw grapheme boundaries; preserve case, emoji and line breaks.
function matchRanges(text, needle, all=false) {
    const normalized = fold(text);
    let start = normalized.indexOf(needle);
    if (!needle || start < 0) return [];
    const matches = [];
    while (start >= 0) {
        matches.push([start, start + needle.length]);
        if (!all) break;
        start = normalized.indexOf(needle,start + needle.length);
    }
    if (normalized === text || (normalized.length === text.length && text.normalize('NFKC') === text && !/\s{2,}/.test(text))) return matches;

    const segments = graphemes ? graphemes.segment(text) : text.matchAll(/\P{M}\p{M}*|\p{M}+/gu);
    const projected = [];
    let offset=0, left, previousSpace=false, index=0;
    for (const item of segments) {
        const part=item.segment ?? item[0], normalizedPart=fold(part);
        let next=offset + normalizedPart.length;
        if (previousSpace && normalizedPart.startsWith(' ')) next--;
        previousSpace=normalizedPart.endsWith(' ');
        while (index < matches.length && next > matches[index][0]) {
            if (left === undefined) left=item.index;
            if (next < matches[index][1]) break;
            const end=item.index + part.length;
            // A single compatibility glyph can map to more than one matching normalized character.
            if (!projected.length || left >= projected.at(-1)[1]) projected.push([left,end]);
            left=undefined;index++;
        }
        if (index === matches.length) break;
        offset=next;
    }
    return projected;
}

function pieces(text, needle, first, snippet) {
    if (!first) return {before:text, hit:'', after:''};
    const [start,end]=first;
    const left=snippet ? Math.max(0,start-45) : 0;
    const right=snippet ? Math.min(text.length,end+76) : text.length;
    const before=(left ? '…' : '') + text.slice(left,start);
    const hit=text.slice(start,end);
    const remaining=text.slice(end,right);
    const after=remaining + (right<text.length ? '…' : '');
    const additional=matchRanges(remaining,needle,true);
    if (!additional.length) return {before,hit,after};
    const tail=[];
    let pos=0;
    for (const [from,to] of additional) {
        if (pos<from) tail.push({text:after.slice(pos,from)});
        tail.push({text:after.slice(from,to),hit:true});
        pos=to;
    }
    if (pos<after.length) tail.push({text:after.slice(pos)});
    return {before,hit,after,tail};
}

function stamp(row, chat) {
    return chat && row.role === 'assistant'
        ? RPHubRealTime.formatHeading(row.realTimeDisplay).replace(/^【|】$/g,'') : '';
}

function rowLabel(row, chat) {
    return chat ? row.name || (row.role==='user'?'用户':'角色') : row.comment || '无标题条目';
}

function signature(row, chat) {
    if (!row) return '';
    const text = chat ? JSON.stringify([row.role,row.name||'',row.content]) : JSON.stringify([row.comment,row.keys,row.content]);
    let a=2166136261,b=5381;
    for (let i=0;i<text.length;i++) {
        const c=text.charCodeAt(i);
        a=Math.imul(a^c,16777619); b=Math.imul(b,33)^c;
    }
    return [text.length,a,b].join('.');
}

function anchor(rows, i, chat) {
    return {id:rows[i].id ?? null, index:i, signature:signature(rows[i],chat),
        left:signature(rows[i-1],chat), right:signature(rows[i+1],chat)};
}

function guard(signal) {
    if (signal?.aborted) throw new DOMException('Cancelled','AbortError');
    checkReady();
}
const pause = () => new Promise(resolve=>setTimeout(resolve,0));

const isWorld = source => isChat(source) && source.branch !== MAIN;
const region = (cut, index) => cut === null ? 'unknown' : index < cut ? 'inherited' : 'unique';
const revision = source => JSON.stringify(source.boundary ?? null);

async function storyRange(source, rows, selection) {
    if (!isWorld(source)) return {start:0,end:rows.length,cut:null};
    // A still-open V1 shell can load this module after an update. Keep complete history accessible.
    const cut = await RPHubStoryBranches.resolveStoryBoundary?.(source.owner,source.branch,source.boundary,rows) ?? null;
    if (selection === 'all') return {start:0,end:rows.length,cut};
    if (cut === null) return {start:0,end:0,cut};
    return selection === 'inherited' ? {start:0,end:cut,cut} : {start:cut,end:rows.length,cut};
}

// Read the registered world from its own scope. No use of the active chat or mutable parent.
export async function readWorldSource(owner, world, signal) {
    guard(signal);
    if (world === MAIN) throw new Error(stale);
    const [source] = await sourcesFor(owner,'branch/'+world);
    const rows = await loadRows(source);
    const {cut} = await storyRange(source,rows,'all');
    guard(signal);
    return {source,rows,cut};
}

function sharedContext(rows, cut) {
    // Use the chat's consecutive-speaker and proactive-turn rules without copying message bodies.
    const roles = rows.slice(0,cut).map(row => row && {role:row.role,proactive:row.proactive,
        _preventContextMerge:row._preventContextMerge});
    const floors=RPHubContextUtils.getPostprocessedChatMessages(roles)
        .filter(row=>row.role==='user' || row.role==='assistant');
    let start=floors.length;
    for (let turns=0;start>0 && turns<2;turns++) {
        const last=floors[--start];
        if (last.role==='assistant' && !last.proactive && start>0 && floors[start-1].role==='user') start--;
    }
    return floors.slice(start).flatMap(row=>row._sourceIndexes);
}

function documentLine(source, rows, index, cut, needle='', focus=false) {
    const row=rows[index], chat=isChat(source), text=body(source,row);
    return {index,focus,label:rowLabel(row,chat),time:stamp(row,chat),
        region:isWorld(source)?region(cut,index):null,
        parts:pieces(text,needle,focus && needle?matchRanges(text,needle)[0]:null,false)};
}

// An explicit, paged reader also works before the first story-specific message exists.
export async function browseHistory(owner, world, page, signal) {
    const {source,rows,cut}=await readWorldSource(owner,world,signal);
    const end=cut ?? rows.length;
    const indices=[];
    for (let i=0;i<end;i++) if (validChat(rows[i])) indices.push(i);
    const pages=Math.max(1,Math.ceil(indices.length/PAGE_SIZE));
    const current=Math.min(Math.max(0,page),pages-1);
    const lines=indices.slice(current*PAGE_SIZE,(current+1)*PAGE_SIZE)
        .map(index=>documentLine(source,rows,index,cut));
    return {lines,label:source.label,unknown:cut===null,page:current,pages};
}

// A cursor is the first undisplayed hit, scoped to a source, not a DOM or combined-floor index.
export async function search({owner, scope, query, cursor, signal, selection='unique'}) {
    guard(signal);
    if (!['unique','all','inherited'].includes(selection)) throw new Error(stale);
    const needle=fold(query.trim()), results=[], unknown=[];
    if (!needle) return {results,next:null,unknown};
    const sources=await sourcesFor(owner,scope);
    const first=cursor?sources.findIndex(s=>s.branch===cursor.branch && s.kind===cursor.kind):0;
    if (first<0) throw new Error(stale);
    let deadline=performance.now()+9;
    for (let s=first;s<sources.length;s++) {
        guard(signal);
        const source=sources[s],chat=isChat(source),rows=await loadRows(source);
        const {start,end,cut}=await storyRange(source,rows,selection);
        guard(signal);
        if (isWorld(source) && cut===null) unknown.push(source.label);
        if (s===first && cursor && (cursor.index<start || cursor.index>=end || cursor.revision!==revision(source)
            || cursor.selection!==selection || signature(rows[cursor.index],chat)!==cursor.signature)) throw new Error(stale);
        for (let i=(s===first && cursor ? cursor.index : start);i<end;i++) {
            if (performance.now()>=deadline) {
                await pause(); guard(signal); deadline=performance.now()+9;
            }
            const row=rows[i];
            if (chat && !validChat(row)) continue;
            const text=body(source,row),[range]=matchRanges(text,needle);
            if (!range) continue;
            if (results.length===PAGE_SIZE) return {results,unknown,next:{selection,revision:revision(source),kind:source.kind,branch:source.branch,index:i,signature:signature(row,chat)}};
            results.push({source,selection,region:isWorld(source)?region(cut,i):null,anchor:anchor(rows,i,chat),label:rowLabel(row,chat),time:stamp(row,chat),
                disabled:!chat && !row.enabled,excerpt:pieces(text,needle,range,true)});
        }
    }
    guard(signal);
    return {results,next:null,unknown};
}

export async function locate(result, query, signal, radius=2, includeShared=false) {
    guard(signal);
    const {source,anchor:key}=result,chat=isChat(source);
    const branch = chat ? (await catalogue(source.owner)).find(b=>b.id===source.branch) : null;
    if (chat && !branch) throw new Error(stale);
    const current=branch ? {...source,boundary:branch.boundary} : source;
    if (revision(current)!==revision(source)) throw new Error(stale);
    const rows=await loadRows(current), candidates=[];
    const {start,end,cut}=await storyRange(current,rows,result.selection);
    let deadline=performance.now()+9;
    for (let i=0;i<rows.length;i++) {
        if (performance.now()>=deadline) {
            await pause(); guard(signal); deadline=performance.now()+9;
        }
        const row=rows[i];
        if (!row || (chat && !validChat(row)) || (row.id??null)!==key.id) continue;
        if (signature(row,chat)===key.signature) candidates.push(i);
    }
    if (candidates.length>1) {
        const exact=candidates.filter(i=>signature(rows[i-1],chat)===key.left && signature(rows[i+1],chat)===key.right);
        if (exact.length!==1) throw new Error(stale);
        candidates.length=0; candidates.push(exact[0]);
    }
    if (candidates.length!==1) throw new Error(stale);
    if (key.id==null && candidates[0]!==key.index) {
        const i=candidates[0];
        if (!(key.left && key.left===signature(rows[i-1],chat)) && !(key.right && key.right===signature(rows[i+1],chat))) throw new Error(stale);
    }
    guard(signal);
    const at=candidates[0], lines=[], needle=fold(query.trim());
    if (at<start || at>=end || (isWorld(source) && result.region!==region(cut,at))) throw new Error(stale);
    const left=chat?Math.max(start,at-radius):at, right=chat?Math.min(end-1,at+radius):at;
    const canExpandShared=isWorld(source) && result.selection==='unique' && cut>0 && left===cut;
    if (canExpandShared && includeShared) {
        for (const i of sharedContext(rows,cut)) if (validChat(rows[i])) lines.push(documentLine(source,rows,i,cut));
    }
    for (let i=left;i<=right;i++) {
        if (chat && !validChat(rows[i])) continue;
        lines.push(documentLine(source,rows,i,cut,needle,i===at));
    }
    return {lines,label:branch?.name || source.label,canExpandShared,more:chat && (left>start || right<end-1)};
}

// Use the same registration, boundary, visible text and message identity as the cabinet.
export function worldMessageAnchor(rows, index) {
    return anchor(rows, index, true);
}
export {readable as worldMessageText};
export async function readWorldMemory(owner, world, signal) {
    guard(signal);
    if (world === MAIN || !(await catalogue(owner)).some(item => item.id === world)) throw new Error(stale);
    const scope = RPHubStoryBranches.getStoryBranchScopeId(owner, world);
    const memories = array(await read('classic_memories_' + scope));
    guard(signal);
    return memories;
}
