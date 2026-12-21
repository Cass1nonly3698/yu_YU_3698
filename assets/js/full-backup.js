/* Full local backups. No network, model, push, or framework storage access. */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.RPHubFullBackup = api;
})(typeof window === 'undefined' ? globalThis : window, function () {
    'use strict';
    const FORMAT = 'RP-Hub encrypted backup', VERSION = 1, ITERATIONS = 600000;
    const MAX_BYTES = 128 * 1024 * 1024, MAX_FILE_BYTES = 180 * 1024 * 1024;
    const PENDING = 'rp_hub_full_backup_pending_v1', LOCK = 'rp-hub-local-data-v1';
    const JOURNAL = 'RPHubFullBackupJournal', MAIN = 'RPHubDB', LEGACY = 'SillyTavernDB';
    const POST='rp_hub_lemuria_v1', PHOTOS='rp_hub_lemuria_photos_v1';
    const postApi=()=>typeof module==='object' && module.exports?require('./lemuria-store.js'):globalThis.LemuriaPost;
    const SHELLS='rp_hub_shells_v1', SHELL_IMAGES='rp_hub_shell_assets_v1';
    const FRY='rp_hub_fry_journal_v1', FRY_MEDIA='rp_hub_fry_keepsakes_v1';
    const SOCIAL='rp_hub_chant_social_v1';
    const CALENDAR = 'rp_hub_couple_calendar_v1';
    const NOVEL_LIBRARY = 'rp_hub_novel_library';
    const GLOBAL = new Set(['characters', 'settings', 'presets', 'regex', 'global_regex', 'worldinfo',
        'global_worldinfo', 'worldinfo_settings', 'global_ui_templates', 'active_tools', 'user',
        'user_profiles', 'active_profile_id', 'last_active_char', 'memory_settings',
        'chat_preferences_v2', 'token_usage_history', 'proactive_v1', 'novel_library', 'couple_calendar_v1', 'lemuria_v1','lemuria_photos_v1','shells_v1', 'shell_assets_v1','fry_journal_v1','fry_keepsakes_v1','chant_social_v1','chant_group_archives_v1','chant_history_v1']);
    const LOCAL = ['rphub-appearance', 'rp_hub_visual_cottage_v1', 'rp_hub_proactive_config_v1'];
    class BackupError extends Error {
        constructor(code, message) { super(message); this.name = 'BackupError'; this.code = code; }
    }
    const fail = (code, message) => { throw new BackupError(code, message); };
    const PROFILE = 'rp_hub_chant_profile_v1', MEDIA = 'rp_hub_chant_media_v1_';
    const isMedia = k => typeof k === 'string' && /^rp_hub_chant_media_v1_[a-f0-9]{64}$/.test(k);
    const isDeviceRecord = k => k === PROFILE || isMedia(k);
    const allowedLocal = k => LOCAL.includes(k) || typeof k === 'string' && (
        /^chant:a:(remark|qiSignature|pins|introduced)$/.test(k) ||
        /^chant:draft:(qi|[a-f0-9-]{36})(:(voice|place|text))?$/.test(k) ||
        /^chant:a:read:[a-f0-9-]{36}$/.test(k) ||
        /^chant:c:archive:[a-zA-Z0-9-]{1,100}:main:[^\s]{1,512}$/.test(k));
    const allowed = key => isDeviceRecord(key) || typeof key === 'string' && key.startsWith('rp_hub_') && (
        GLOBAL.has(key.slice(7)) || /^(?:chat|classic_memories|branches|mailbox_v2)_.+/.test(key.slice(7)));
    const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
    const b64 = bytes => {
        let binary = '';
        for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
        return btoa(binary);
    };
    const BASE64 = new Int16Array(128).fill(-1);
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.split('').forEach((char, index) => { BASE64[char.charCodeAt(0)] = index; });
    const unb64 = (text, stage = 'DATA_BASE64') => {
        const labels = { OUTER_SALT: '外层盐值', OUTER_IV: '外层初始向量', OUTER_CIPHER: '外层密文', MEMORY_VECTOR: '解密后的记忆向量', TYPED_BYTES: '解密后的类型化数据', BUFFER_BYTES: '解密后的字节数据' };
        const invalid = () => fail('FORMAT', `${labels[stage] || '数据'}编码无效（${stage}）；本次校验已停止`);
        if (typeof text !== 'string' || text.length % 4) invalid();
        const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
        const end = text.length - padding, bytes = new Uint8Array(text.length / 4 * 3 - padding);
        const sextet = index => { const code = text.charCodeAt(index); return code < 128 ? BASE64[code] : -1; };
        // Fixed work per quartet, no backtracking, giant binary string or per-character callback array.
        for (let i = 0, j = 0; i < text.length; i += 4) {
            const a = sextet(i), b = sextet(i + 1), c = i + 2 < end ? sextet(i + 2) : 0, d = i + 3 < end ? sextet(i + 3) : 0;
            if (a < 0 || b < 0 || c < 0 || d < 0) invalid();
            bytes[j++] = a << 2 | b >> 4;
            if (i + 2 < end) bytes[j++] = b << 4 | c >> 2;
            if (i + 3 < end) bytes[j++] = c << 6 | d;
        }
        return bytes;
    };
    // Tagged encoding preserves undefined, dates, typed arrays and literal object keys without collisions.
    function pack(value, depth = 0) {
        if (depth > 100) fail('FORMAT', '数据嵌套过深');
        if (value === null) return ['null'];
        if (value === undefined) return ['undefined'];
        if (['string', 'boolean', 'number'].includes(typeof value)) {
            if (typeof value === 'number' && !Number.isFinite(value)) fail('FORMAT', '不支持的数值格式');
            return [typeof value, value];
        }
        if (value instanceof Date) return ['date', value.toISOString()];
        if (value instanceof ArrayBuffer) return ['buffer', b64(new Uint8Array(value))];
        if (ArrayBuffer.isView(value)) {
            if (!['Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array'].includes(value.constructor.name)) fail('FORMAT', '不支持的向量格式');
            return ['typed', value.constructor.name, b64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength))];
        }
        if (Array.isArray(value)) return ['array', Array.from(value, item => pack(item, depth + 1))];
        if (object(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value))) {
            return ['object', Object.keys(value).sort().map(key => [key, pack(value[key], depth + 1)])];
        }
        fail('FORMAT', '含有暂不支持的数据类型，未省略或转换');
    }
    function unpack(value, depth = 0) {
        if (depth > 100 || !Array.isArray(value)) fail('FORMAT', '数据结构无效');
        const [tag, data] = value;
        if (tag === 'null' && value.length === 1) return null;
        if (tag === 'undefined' && value.length === 1) return undefined;
        if (['string', 'boolean', 'number'].includes(tag) && value.length === 2 && typeof data === tag && (tag !== 'number' || Number.isFinite(data))) return data;
        if (tag === 'date' && value.length === 2 && typeof data === 'string' && Number.isFinite(Date.parse(data))) return new Date(data);
        if (tag === 'buffer' && value.length === 2) return unb64(data, 'BUFFER_BYTES').buffer;
        if (tag === 'typed' && value.length === 3) {
            const types = { Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array };
            if (!Object.hasOwn(types, data)) fail('FORMAT', '未知的向量类型');
            const bytes = unb64(value[2], 'TYPED_BYTES');
            if (bytes.length % types[data].BYTES_PER_ELEMENT) fail('FORMAT', '向量字节长度无效');
            return new types[data](bytes.buffer);
        }
        if (tag === 'array' && value.length === 2 && Array.isArray(data)) return data.map(item => unpack(item, depth + 1));
        if (tag === 'object' && value.length === 2 && Array.isArray(data)) {
            const seen = new Set();
            return Object.fromEntries(data.map(pair => {
                if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || seen.has(pair[0])) fail('FORMAT', '对象字段无效或重复');
                seen.add(pair[0]); return [pair[0], unpack(pair[1], depth + 1)];
            }));
        }
        fail('FORMAT', '未知的数据格式');
    }
    const canonical = value => JSON.stringify(pack(value));
    // V2. A small, authenticated stream of typed values; no archive-sized JSON,
    // Base64 string, UTF-8 conversion or single WebCrypto operation.
    const BLOCK=1024*1024, SLICE=65536, magic='RPHUB2\r\n';
    const bytesOf=x=>new Uint8Array(x.buffer||x,x.byteOffset||0,x.byteLength);
    const textEncoder=new TextEncoder(), textDecoder=new TextDecoder('utf-8',{fatal:true});
    const typed={Int8Array,Uint8Array,Uint8ClampedArray,Int16Array,Uint16Array,Int32Array,Uint32Array,Float32Array,Float64Array};
    const broken=()=>fail('FORMAT','备份文件损坏或不完整，请重新选取原文件。');
    // Each traversal owns its scratch space. Consumers copy a yielded line
    // into the current frame (or only count it) before requesting another.
    function mark(scratch,...args){
        const line=JSON.stringify(args)+'\n';
        if(!textEncoder.encodeInto)return textEncoder.encode(line);
        const need=line.length*3;
        if(!scratch.bytes||scratch.bytes.length<need)scratch.bytes=new Uint8Array(Math.max(4096,need));
        const {written,read}=textEncoder.encodeInto(line,scratch.bytes);
        if(read!==line.length)broken();
        return scratch.bytes.subarray(0,written);
    }
    function* pieces(v,depth=0,scratch={}){
        if(depth>100)fail('FORMAT','数据嵌套过深');
        if(typeof v==='string'&&v.length>SLICE){
            yield mark(scratch,'s');
            for(let i=0;i<v.length;i+=SLICE)yield mark(scratch,'p',v.slice(i,i+SLICE));
            yield mark(scratch,'end');
        }else if(v instanceof ArrayBuffer||ArrayBuffer.isView(v)){
            const name=v instanceof ArrayBuffer?'buffer':v.constructor.name;
            if(name!=='buffer'&&!Object.hasOwn(typed,name))fail('FORMAT','不支持的向量格式');
            const b=bytesOf(v);
            yield mark(scratch,'b',name);
            for(let i=0;i<b.length;i+=SLICE){
                const part=b.subarray(i,i+SLICE);
                yield mark(scratch,'raw',part.length);yield part;
            }
            yield mark(scratch,'end');
        }else if(Array.isArray(v)){
            yield mark(scratch,'a');
            for(const item of v)yield* pieces(item,depth+1,scratch);
            yield mark(scratch,'end');
        }else if(object(v)&&!(v instanceof Date)){
            if(![Object.prototype,null].includes(Object.getPrototypeOf(v)))fail('FORMAT','不支持的数据类型');
            yield mark(scratch,'o');
            for(const k of Object.keys(v).sort()){
                yield* pieces(k,depth+1,scratch);
                yield* pieces(v[k],depth+1,scratch);
            }
            yield mark(scratch,'end');
        }else yield mark(scratch,'v',pack(v,depth));
    }
    // Both consumers await WebCrypto before requesting the next view.
    // Keep one block per iterator instead of waiting for GC after each chunk.
    function* blocks(v,out=new Uint8Array(BLOCK)){
        let n=0;
        for(const part of pieces(v)){
            if(n+part.length>BLOCK){yield out.subarray(0,n);n=0}
            out.set(part,n);n+=part.length;
        }
        if(n)yield out.subarray(0,n);
    }
    function reader(){
        let root,filled=false,raw=0;
        const stack=[];
        function add(v){
            const parent=stack.at(-1);
            if(!parent){if(filled)broken();root=v;filled=true;return}
            if(parent.t==='a'){parent.v.push(v);return}
            if(parent.t!=='o')broken();
            if(parent.key===null){
                if(typeof v!=='string'||Object.hasOwn(parent.v,v))broken();
                parent.key=v;
            }else{
                Object.defineProperty(parent.v,parent.key,{value:v,configurable:true,enumerable:true,writable:true});
                parent.key=null;
            }
        }
        return {feed(chunk){
            for(let i=0;i<chunk.length;){
                const top=stack.at(-1);
                if(raw){
                    if(i+raw>chunk.length)broken();
                    top.v.push(chunk.slice(i,i+raw));i+=raw;raw=0;continue;
                }
                const j=chunk.indexOf(10,i);if(j<0)broken();
                const arr=JSON.parse(textDecoder.decode(chunk.subarray(i,j)));i=j+1;
                if(!Array.isArray(arr))broken();
                const [t,arg]=arr;
                if(t==='end'){
                    if(!top||top.key!==null)broken();
                    stack.pop();
                    if(top.t==='b'){
                        const buf=new Uint8Array(top.v.reduce((n,p)=>n+p.length,0));
                        let pos=0;for(const p of top.v){buf.set(p,pos);pos+=p.length}
                        add(top.name==='buffer'?buf.buffer:new typed[top.name](buf.buffer));
                    }else add(top.t==='s'?top.v.join(''):top.v);
                }else if(t==='raw'){
                    if(top?.t!=='b'||!Number.isInteger(arg)||arg<1||arg>SLICE)broken();
                    raw=arg;
                }else if(t==='p'){
                    if(top?.t!=='s'||typeof arg!=='string')broken();top.v.push(arg);
                }else if(t==='v')add(unpack(arg));
                else if(['o','s','a','b'].includes(t)){
                    if(stack.length>101||(t==='b'&&arg!=='buffer'&&!Object.hasOwn(typed,arg)))broken();
                    stack.push({t,name:arg,v:t==='o'?{}:[],key:null});
                }else broken();
            }
        },done(){if(raw||!filled||stack.length)broken();return root}};
    }
    function measure(x,stop=Infinity){
        let n=0;for(const b of pieces(x)){n+=b.length;if(n>stop)break}return n;
    }
    function compact(x){return measure(x,2*BLOCK)<=2*BLOCK}
    function equal(a,b){
        if(a===b)return true;
        if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
        if(a instanceof Date||b instanceof Date)return a instanceof Date&&b instanceof Date&&a.getTime()===b.getTime();
        const binary=v=>v instanceof ArrayBuffer||ArrayBuffer.isView(v);
        if(binary(a)||binary(b)){
            if(!binary(a)||!binary(b)||a.constructor!==b.constructor||a.byteLength!==b.byteLength)return false;
            const p=bytesOf(a),q=bytesOf(b);for(let i=0;i<p.length;i++)if(p[i]!==q[i])return false;
            return true;
        }
        if(Array.isArray(a)!==Array.isArray(b))return false;
        if(Array.isArray(a))return a.length===b.length&&a.every((v,i)=>equal(v,b[i]));
        const k=Object.keys(a);return k.length===Object.keys(b).length&&k.every(n=>Object.hasOwn(b,n)&&equal(a[n],b[n]));
    }
    const same=equal;


    const logical = key => key.startsWith('silly_tavern_') ? 'rp_hub_' + key.slice(13) : key;
    function counts(snapshot) {
        const out = { characters: 0, branches: 0, messages: 0, summaries: 0, compressed: 0, vectors: 0, worldinfo: 0, presets: 0, letters: 0, records: snapshot.records.length };
        const memories = list => { for (const m of list) { out.summaries++; if (m.secondaryCompressed) out.compressed++; if (m.embeddingQ || m.embedding?.length) out.vectors++; if (Array.isArray(m.sourceMemories)) memories(m.sourceMemories); } };
        for (const { key, value } of snapshot.records) {
            if (key === 'rp_hub_characters') { out.characters = value.length; for (const c of value) out.worldinfo += c.worldInfo?.length || 0; }
            else if (key.startsWith('rp_hub_chat_') && key !== 'rp_hub_chat_preferences_v2') out.messages += value.length;
            else if (key.startsWith('rp_hub_branches_')) out.branches += value.branches?.length || 0;
            else if (key.startsWith('rp_hub_classic_memories_')) memories(value);
            else if (key.startsWith('rp_hub_mailbox_v2_')) out.letters += value.length;
            else if (key === 'rp_hub_presets') out.presets = value.length;
            else if (key === 'rp_hub_global_worldinfo') out.worldinfo += value.length;
            else if(key===FRY){out.fryEntries=value.books.reduce((n,b)=>n+b.entries.length,0);out.fryNotes=value.books.reduce((n,b)=>n+b.entries.reduce((k,e)=>k+e.notes.length,0),0);}
            else if(key===FRY_MEDIA)out.fryImages=Object.keys(value.pool).length;
            else if(key===POST){out.postDrafts=value.items.filter(a=>a.draft).length;out.postLetters=value.items.length-out.postDrafts;}
            else if(key===PHOTOS)out.postPhotos=Object.keys(value).length;
            else if(key===SHELLS) out.shells=value.items.length;
            else if(key===SHELL_IMAGES) out.shellImages=Object.keys(value).length;
            else if (key === CALENDAR) {
                const undone = new Set(value.changes.filter(c => c.scope === 'undo').map(c => c.target));
                out.calendarItems = value.changes.filter(c => c.scope === 'create' && !undone.has(c.id)).length;
                out.calendarChanges = value.changes.length;
            }
            else if (key === NOVEL_LIBRARY) {
                out.novelBooks = value.books.length;
                out.novelChapters = value.books.reduce((sum, book) => sum + book.chapters.length, 0);
            }
        }
        return out;
    }
    function validateSocial(s) {
        const invalid=()=>fail('FORMAT','朋友圈资料或图片关联有误，请保留原备份');
        const shape=(v,fields)=>object(v) && Object.keys(v).length===fields.length &&
            fields.every(k=>Object.hasOwn(v,k));
        const distinct=list=>Array.isArray(list)&&new Set(list).size===list.length;
        const image=v=>typeof v==='string'&&/^data:image\/(jpeg|png|webp|gif);base64,/.test(v);
        if(!shape(s,['v','profiles','posts','groups','images']) || s.v!==1 || !Array.isArray(s.profiles)
            || !Array.isArray(s.posts) || !object(s.groups) || !object(s.images)) invalid();
        const people=new Set(['self','qi']), posts=new Set(), comments=new Set();
        for(const p of s.profiles){
            const text=['id','nickname','remark','handle','signature','persona','example'];
            if(!shape(p,[...text,'avatar','cover','qiFriend','comment','publish']) || !text.every(k=>typeof p[k]==='string')
                || !p.id || people.has(p.id) || !image(p.avatar) || (p.cover!==''&&!image(p.cover))
                || ['qiFriend','comment','publish'].some(k=>typeof p[k]!=='boolean')) invalid();
            people.add(p.id);
        }
        for(const group of Object.values(s.groups))if(!distinct(group)||group.some(id=>!people.has(id)))invalid();
        if(Object.values(s.images).some(v=>!image(v)))invalid();
        for(const p of s.posts){
            const fields=['id','author','text','at','photos','viewers','likes','comments'];
            if(Object.hasOwn(p,'place')){
                fields.push('place');
                if(typeof p.place!=='string'||[...p.place].length>80) invalid();
            }
            if(Object.hasOwn(p,'source')){
                fields.push('source');
                if(!object(p.source)||!['calendar','life','daily'].includes(p.source.kind)||
                    !['id','revision','stage'].every(k=>typeof p.source[k]==='string')||
                    !Number.isInteger(p.source.occurrence)||Object.keys(p.source).some(k=>!['kind','id','revision','stage','occurrence','progress'].includes(k))||
                    (p.source.progress!==undefined && (!shape(p.source.progress,['id','revision']) ||
                      !['id','revision'].every(k=>typeof p.source.progress[k]==='string')))) invalid();
            }
            if(!shape(p,fields) || typeof p.id!=='string'
                || posts.has(p.id) || !people.has(p.author) || typeof p.text!=='string' || !Number.isSafeInteger(p.at)
                || !Array.isArray(p.photos) || p.photos.some(id=>!Object.hasOwn(s.images,id)) || !Array.isArray(p.comments)
                || [p.likes,p.viewers].some(a=>!distinct(a)||a.some(id=>!people.has(id)))) invalid();
            posts.add(p.id);
            const thread=new Set();
            for(const c of p.comments){
                if(!shape(c,['id','author','at','text','sticker','reply']) || typeof c.id!=='string' || comments.has(c.id)
                    || !people.has(c.author) || !Number.isSafeInteger(c.at) || typeof c.text!=='string'
                    || (c.sticker!==''&&!Object.hasOwn(s.images,c.sticker)) || (c.reply!==''&&!thread.has(c.reply)))invalid();
                thread.add(c.id);comments.add(c.id);
            }
        }
    }
    const photoFields = ['selfAvatar','qiAvatar','qiCover','cover','wallpaper'];
    const imageTypes = ['image/jpeg','image/png','image/gif','image/webp'];
    function validateDeviceRecord(key, v) {
        const bad = () => fail('FORMAT','Chant 资料或媒体格式无法核对，已停止恢复');
        const validFile = f => object(f) && Object.keys(f).length === 2 && imageTypes.includes(f.type) &&
            f.bytes instanceof Uint8Array && f.bytes.length > 0 && f.bytes.length <= 8*1024*1024;
        if (!object(v)) bad();
        if (key === PROFILE) {
            for (const [k,val] of Object.entries(v)) {
                if (k === 'qiHandle') {
                    if (typeof val !== 'string' || !val || val.length > 64 || /[\s\u0000-\u001f\u007f]/u.test(val)) bad();
                    continue;
                }
                if (photoFields.includes(k) ? val !== null && !validFile(val) :
                    !['nickname','signature'].includes(k) || typeof val !== 'string') bad();
            }
        } else if (v.id !== key.slice(MEDIA.length) || !validFile(v.blob) || typeof v.label !== 'string' ||
            (v.groups!==undefined&&(!Array.isArray(v.groups)||v.groups.some(k=>!['family','art','sea'].includes(k))))||['favorite','allowed','used','linked','background'].some(k=>k in v && typeof v[k] !== 'boolean') ||
            (v.holds !== undefined && (!Array.isArray(v.holds)||v.holds.some(id=>typeof id!=='string'))) ||
            Object.keys(v).some(k=>!['id','blob','label','favorite','allowed','holds','used','linked','background','groups'].includes(k))) bad();
    }
    const historyApi=()=>typeof module==='object'&&module.exports?require('./chant-history.js'):globalThis.ChantHistory;
    function validate(snapshot) {
        if (!object(snapshot) || snapshot.schema !== 1 || !Array.isArray(snapshot.records) || !Array.isArray(snapshot.local)) fail('FORMAT', '未知备份版本或结构');
        if (Object.keys(snapshot).sort().join(',') !== 'local,records,schema') fail('FORMAT', '备份含未知的数据分区');
        if (snapshot.records.length > 100000 || snapshot.local.length > 100000) fail('FORMAT', '记录数量异常');
        const seen = new Set(), locals = new Set(), records = new Map(), scratch={};
        for (const r of snapshot.records) {
            if (!object(r) || Object.keys(r).some(k => !['key', 'value'].includes(k)) || !allowed(r.key) || seen.has(r.key)) fail('FORMAT', '含有未知、受保护或重复的数据键');
            seen.add(r.key); records.set(r.key, r.value); for(const _ of pieces(r.value,0,scratch)){ /* validate without constructing an encoded tree */ }
        }
        for (const r of snapshot.local) {
            if (!object(r) || Object.keys(r).some(k => !['key', 'value'].includes(k)) || !allowedLocal(r.key) || locals.has(r.key) || typeof r.value !== 'string') fail('FORMAT', '本地设置格式无效');
            locals.add(r.key);
        }
        if(records.has(POST)||records.has(PHOTOS)){
            try {
                const box=records.get(POST);
                postApi().validate(box,records.get(PHOTOS));
                const ids=new Set((records.get('rp_hub_characters')||[]).map(c=>c.uuid));
                for(const a of box.items)if(!ids.has(a.owner))throw Error();
            }catch(_){fail('FORMAT','小螺信箱的信件、归属、草稿或照片无法核对，已停止处理');}
        }
        if(records.has(SHELLS) || records.has(SHELL_IMAGES)){
            const api=typeof module==='object' && module.exports?require('./shell-store.js'):globalThis.ShoreShells;
            try { api.validate(records.get(SHELLS),records.get(SHELL_IMAGES)); }
            catch (_) { fail('FORMAT','拾贝集或原图无法校验，已停止处理'); }
        }
        if(records.has(FRY)||records.has(FRY_MEDIA)){
            const fry=typeof module==='object'&&module.exports?require('./fry-journal.js'):globalThis.FryJournal;
            try { fry.validate(records.get(FRY),records.get(FRY_MEDIA)??fry.emptyMedia()); }
            catch (_) {fail('FORMAT','成长手札、留言或图文关联无效');}
        }
        for (const [key,value] of records) if (isDeviceRecord(key)) validateDeviceRecord(key,value);
        if(records.has('rp_hub_chant_history_v1')){
            try{historyApi().validate(records.get('rp_hub_chant_history_v1'))}catch{fail('FORMAT','微信聊天原文或来源无法核对')}
        }
        if(records.has(SOCIAL)) validateSocial(records.get(SOCIAL));
        if(records.has('rp_hub_chant_group_archives_v1')){
            const groups=typeof module==='object' && module.exports?require('./chant-groups.js'):globalThis.ChantGroups;
            try { groups.validate(records.get(groups.key)); }
            catch { fail('FORMAT','群聊档案或来源关联有误，请保留原备份'); }
        }
        const chars = records.get('rp_hub_characters') || [];
        if (!Array.isArray(chars)) fail('FORMAT', '角色清单无效');
        const owners = new Set();
        for (const c of chars) {
            if (!object(c) || typeof c.uuid !== 'string' || !c.uuid || c.uuid.includes('__branch__') || owners.has(c.uuid)) fail('FORMAT', '角色 UUID 缺失或重复，不能重建身份');
            owners.add(c.uuid);
        }
        const arrayNames = new Set(['presets', 'regex', 'global_regex', 'worldinfo', 'global_worldinfo', 'global_ui_templates', 'active_tools', 'user_profiles', 'token_usage_history']);
        for (const [key, value] of records) {
            const name = key.slice(7);
            if (key === CALENDAR) {
                const calendar = typeof module === 'object' && module.exports ? require('./couple-calendar.js') : globalThis.CoupleCalendar;
                try { calendar.validate(value); }
                catch (_) { fail('FORMAT', '夫妻日历或修改记录无法校验，已停止处理'); }
            }
            if (key === NOVEL_LIBRARY) {
                // Inspect the generator's saved shape without projecting or rebuilding its data.
                if (!object(value) || value.version !== 1 || !Array.isArray(value.books) ||
                    value.books.some(book => !object(book) || typeof book.id !== 'string' || !book.id ||
                        !object(book.novel) || !Array.isArray(book.characters) || !Array.isArray(book.chapters) ||
                        book.chapters.some(chapter => !object(chapter))) ||
                    new Set(value.books.map(book => book.id)).size !== value.books.length)
                    fail('FORMAT', '独立小说库结构或版本无法识别，已停止处理');
            }
            if (arrayNames.has(name) && !Array.isArray(value)) fail('FORMAT', '条目集合格式无效');
            if (['settings', 'user', 'memory_settings', 'chat_preferences_v2', 'worldinfo_settings', 'proactive_v1'].includes(name) && !object(value)) fail('FORMAT', '设置记录格式无效');
            if (GLOBAL.has(name) || isDeviceRecord(key)) continue;
            const m = /^(chat|classic_memories|branches|mailbox_v2)_(.+)$/.exec(name);
            const scope = m[2], owner = scope.split('__branch__')[0];
            if (!owners.has(owner)) fail('FORMAT', '资料没有对应的角色 UUID');
            if (m[1] === 'branches') {
                if (!object(value) || !Array.isArray(value.branches) || new Set(value.branches.map(b => b?.id)).size !== value.branches.length) fail('FORMAT', '分支清单无效或重复');
                continue;
            }
            if (!Array.isArray(value) || value.some(v => !object(v))) fail('FORMAT', '消息或记忆集合无效');
            const ids = value.map(v => v.id).filter(Boolean);
            if (new Set(ids).size !== ids.length) fail('FORMAT', '消息或记忆 ID 重复');
            if (m[1] === 'classic_memories') {
                const chat = records.get('rp_hub_chat_' + scope);
                if (!Array.isArray(chat)) fail('FORMAT', '记忆缺少同分支原文');
                const messageIds = new Set(chat.map(v => v.id).filter(Boolean));
                const check = list => list.forEach(memory => {
                    if (!object(memory) || typeof memory.summary !== 'string') fail('FORMAT', '记忆正文格式无效');
                    for (const source of [...(memory.sourceUserIds || []), ...(memory.sourceAssistantIds || [])]) if (!messageIds.has(source)) fail('FORMAT', '记忆来源消息缺失，请先核查源数据');
                    if (memory.embeddingQ !== undefined && (memory.embeddingEncoding !== 'int8:maxabs:v1' || unb64(memory.embeddingQ, 'MEMORY_VECTOR').length !== memory.embeddingDims || !(memory.embeddingScale > 0))) fail('FORMAT', '记忆向量编码或维度无效（MEMORY_VECTOR_SHAPE）');
                    if (memory.sourceMemories !== undefined) { if (!Array.isArray(memory.sourceMemories)) fail('FORMAT', '二次记忆来源无效'); check(memory.sourceMemories); }
                });
                check(value);
            }
        }
        return snapshot;
    }
    function create(options = {}) {
        const env = { indexedDB: globalThis.indexedDB, localStorage: globalThis.localStorage,
            crypto: globalThis.crypto, locks: globalThis.navigator?.locks,
            estimate: () => globalThis.navigator?.storage?.estimate?.(), ...options };
        const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', { fatal: true });
        const hash = async value => b64(new Uint8Array(await env.crypto.subtle.digest('SHA-256', encoder.encode(canonical(value)))));
        const prefix=textEncoder.encode(magic);
        function parameters(header,n,last){
            if(n>=2**32)fail('SIZE','文件分块编号超出加密范围，已停止。');
            const iv=new Uint8Array(12);iv.set(header.subarray(25,33));
            new DataView(iv.buffer).setUint32(8,n);
            return {name:'AES-GCM',iv,additionalData:new Uint8Array([...header,last?1:0]),tagLength:128};
        }
        async function encryptParts(value,password,kind){
            const header=new Uint8Array(33);
            header.set(prefix);header[8]=kind==='journal'?2:1;
            env.crypto.getRandomValues(header.subarray(9));
            const key=await keyFor(password,header.subarray(9,25));
            const parts=[header];let n=0;
            async function write(chunk,last){
                const cipher=await env.crypto.subtle.encrypt(parameters(header,n++,last),key,chunk);
                const length=new Uint8Array(4);new DataView(length.buffer).setUint32(0,cipher.byteLength);
                parts.push(length,cipher);
                if(parts.length>=17)parts.splice(0,parts.length,new Blob(parts));
                if(kind==='backup'&&!last)env.progress?.('正在分块加密，已完成 '+n+' 块…');
            }
            for(const b of blocks(value))await write(b,false);
            await write(new Uint8Array(0),true);
            return new Blob(parts,{type:'application/octet-stream'});
        }
        async function decryptParts(file,password,kind){
            if(file.size<53)broken();
            const header=new Uint8Array(await file.slice(0,33).arrayBuffer());
            if(!prefix.every((v,i)=>header[i]===v)||header[8]!== (kind==='journal'?2:1))broken();
            const key=await keyFor(password,header.subarray(9,25));
            let offset=33,n=0;
            const values=reader();
            while(offset+20<=file.size){
                const size=new DataView(await file.slice(offset,offset+4).arrayBuffer()).getUint32(0);
                offset+=4;
                if(size<16||size>BLOCK+16||offset+size>file.size)broken();
                const cipher=await file.slice(offset,offset+size).arrayBuffer();
                offset+=size;
                let plain;
                try{plain=await env.crypto.subtle.decrypt(parameters(header,n++,size===16),key,cipher)}
                catch{fail('DECRYPT','密码错误或文件已损坏，未通过分块校验。')}
                if(size===16){
                    if(offset!==file.size)broken();
                    return values.done();
                }
                try{values.feed(new Uint8Array(plain))}catch{broken()}
                if(kind==='backup')env.progress?.('正在解密核对，已完成 '+Math.floor(offset/file.size*100)+'%…');
            }
            broken();
        }
        const order=s=>({records:[...s.records].sort((a,b)=>a.key.localeCompare(b.key)),local:[...s.local].sort((a,b)=>a.key.localeCompare(b.key))});
        const legacyFingerprint=s=>hash(order(s));
        async function fingerprint(s){
            const value=order(s);
            if(compact(value))return hash(value);
            const pending=new Uint8Array(32+BLOCK),digest=pending.subarray(0,32);
            for(const block of blocks(value,pending.subarray(32))){
                digest.set(new Uint8Array(await env.crypto.subtle.digest('SHA-256',pending.subarray(0,32+block.length))));
            }
            return 'v2:'+b64(digest);
        }
        async function readEnvelope(value,password,kind){
            if(value instanceof Blob){
                const sig=new Uint8Array(await value.slice(0,8).arrayBuffer());
                if(prefix.every((v,i)=>v===sig[i]))return decryptParts(value,password,kind);
                if(value.size>MAX_FILE_BYTES)broken();
                value=await value.text();
            }
            return unseal(value,password,kind);
        }
        // Store each large changed value once, and reference original records by key.
        function compactJob(job){
            const delta=(rows,old)=>rows.map(r=>!r.absent&&old.some(x=>x.key===r.key&&same(x.value,r.value))?{key:r.key,prior:true}:r);
            const {after,...rest}=job;
            return {...rest,deltaVersion:2,undo:delta(job.undo,job.before.records),undoLocal:delta(job.undoLocal,job.before.local)};
        }
        function inflateJob(j){
            if(!j.deltaVersion)return j;
            if(j.deltaVersion!==2)broken();
            const build=(rows,updates)=>{
                const map=new Map(rows.map(r=>[r.key,r]));
                for(const r of updates)r.absent?map.delete(r.key):map.set(r.key,r);
                return [...map.values()].sort((a,b)=>a.key.localeCompare(b.key));
            };
            const original=(rows,old)=>rows.map(r=>r.prior?old.find(x=>x.key===r.key):r);
            j.after={schema:1,records:build(j.before.records,j.writes),local:build(j.before.local,j.writesLocal)};
            j.undo=original(j.undo,j.before.records);j.undoLocal=original(j.undoLocal,j.before.local);
            return j;
        }


        async function exclusive(fn,restore=false) {
            if (!env.locks?.request) fail('LOCK_UNAVAILABLE', '此浏览器缺少安全恢复所需的跨窗口锁，请先升级浏览器');
            const run=lock=>{
                if (!lock) fail('BUSY', '请关闭其他新家窗口或正在运行的备份，再重试');
                return fn();
            };
            if(typeof window!=='undefined'&&window.frameElement&&window.parent.RPHubBackupGate?.borrow)
                return window.parent.RPHubBackupGate.borrow(window.frameElement,run,restore);
            return env.locks.request(LOCK,{mode:'exclusive',ifAvailable:true},run);
        }
        function openDB(name, createJournal = false) {
            return new Promise((resolve, reject) => {
                const r = createJournal ? env.indexedDB.open(name, 1) : env.indexedDB.open(name);
                r.onupgradeneeded = () => { if (createJournal) r.result.createObjectStore('jobs', { keyPath: 'id' }); else r.transaction.abort(); };
                r.onsuccess = () => resolve(r.result);
                r.onerror = () => reject(new BackupError('DATABASE', '无法安全打开已有数据库'));
                r.onblocked = () => reject(new BackupError('BUSY', '数据库被其他窗口占用'));
            });
        }
        async function exists(name) {
            if (!env.indexedDB?.databases) fail('DATABASE_LIST', '浏览器不支持安全枚举数据库，未打开或创建数据');
            return (await env.indexedDB.databases()).some(db => db.name === name);
        }
        async function read(name, table = 'store') {
            if (!await exists(name)) return [];
            const db = await openDB(name);
            try {
                if (!db.objectStoreNames.contains(table)) fail('FORMAT', '数据库缺少预期的数据表');
                return await new Promise((resolve, reject) => {
                    const tx = db.transaction(table, 'readonly'), result = [];
                    const r = tx.objectStore(table).openCursor();
                    r.onsuccess = () => { const cursor = r.result; if (cursor) { result.push({ key: cursor.key, value: cursor.value }); cursor.continue(); } };
                    tx.oncomplete = () => resolve(result); tx.onerror = tx.onabort = () => reject(new BackupError('DATABASE', '只读资料检查失败'));
                });
            } finally { db.close(); }
        }
        async function primaryRecordKeys(){
            if(!await exists(MAIN))return new Set();
            const db=await openDB(MAIN);
            try{return await new Promise((ok,no)=>{
                const r=db.transaction('store','readonly').objectStore('store').getAllKeys();
                r.onsuccess=()=>ok(new Set(r.result));r.onerror=()=>no(r.error);
            })}finally{db.close()}
        }
        async function verifyShellImages(snapshot){
            for(const {key,value} of snapshot.records)if(isMedia(key)){
                const bytes=new Uint8Array(await env.crypto.subtle.digest('SHA-256',value.blob.bytes));
                if(Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('')!==value.id)
                    fail('INTEGRITY','微信原图与素材编号不一致，已停止处理');
            }
            const pool=snapshot.records.find(r=>r.key===SHELL_IMAGES)?.value;
            const fryPool=snapshot.records.find(r=>r.key===FRY_MEDIA)?.value?.pool;
            const letters=snapshot.records.find(r=>r.key===POST)?.value;
            if(letters)try{await postApi().checkSelections(letters)}catch{fail('INTEGRITY','原信和选段不一致，请核对备份');}
            const photos=snapshot.records.find(r=>r.key===PHOTOS)?.value;
            for(const images of [pool,fryPool,photos])for(const [id,image] of Object.entries(images||{})){
                const bytes=new Uint8Array(await env.crypto.subtle.digest('SHA-256',image.bytes));
                const actual=Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');
                if(actual!==id)fail('INTEGRITY',images===photos?'小螺信箱照片与原图指纹不一致，已停止处理':'拾贝原图与收藏指纹不一致，已停止处理');
            }
            return snapshot;
        }
        async function capture() {
            const primary = await read(MAIN), legacy = await read(LEGACY), merged = new Map();
            for (const rows of [legacy, primary]) {
                for (const record of rows) {
                    const key = typeof record.key === 'string' ? logical(record.key) : record.key;
                    // The novel generator writes one exact key in MAIN. Never merge an unverified alias.
                    if (!allowed(key) || isDeviceRecord(key) || ([SOCIAL,NOVEL_LIBRARY, CALENDAR,POST,PHOTOS,SHELLS,SHELL_IMAGES,FRY,FRY_MEDIA].includes(key) && (rows !== primary || record.key !== key)))
                        fail('UNKNOWN_KEY', '发现未支持的数据键；为防遗漏，已停止备份或预检');
                    merged.set(key, { key, value: record.value });
                }
            }
            for (const [name, table, isProfile] of [['chant-local-profile','profile',true],['chant-media','assets',false]]) {
                for (const {key,value} of await read(name,table)) {
                    if (isProfile && key !== 'home') fail('FORMAT','遇到未知的 Chant 资料格式');
                    const copy = {...value}, target = isProfile ? PROFILE : MEDIA+key;
                    for (const field of isProfile ? photoFields : ['blob']) {
                        if (copy[field] instanceof Blob) copy[field] = {type:copy[field].type, bytes:new Uint8Array(await copy[field].arrayBuffer())};
                    }
                    validateDeviceRecord(target,copy);
                    merged.set(target,{key:target,value:copy});
                }
            }
            const keys = new Set(LOCAL);
            for (let i=0;i<env.localStorage.length;i++) {
                const key=env.localStorage.key(i);
                if (allowedLocal(key)) keys.add(key);
            }
            const local = [...keys].flatMap(key => { const value = env.localStorage.getItem(key); return value === null ? [] : [{ key, value }]; });
            return verifyShellImages(validate({ schema: 1, records: [...merged.values()].sort((a, b) => a.key.localeCompare(b.key)), local }));
        }
        async function keyFor(password, salt) {
            if (typeof password !== 'string' || password.length < 10 || password.length > 1024) fail('PASSWORD', '密码至少 10 个字符，请妥善保管');
            const material = await env.crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
            return env.crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
        }
        const aad = e => encoder.encode(JSON.stringify([e.format, e.version, e.kind, e.iterations, e.salt, e.iv]));
        async function seal(value, password, kind) {
            const plain = encoder.encode(canonical(value));
            if (plain.length > MAX_BYTES * (kind === 'journal' ? 4 : 1)) fail('SIZE', '完整数据或回退记录超过本版安全处理上限，未截断或省略');
            const salt = env.crypto.getRandomValues(new Uint8Array(16)), iv = env.crypto.getRandomValues(new Uint8Array(12));
            const envelope = { format: FORMAT, version: VERSION, kind, iterations: ITERATIONS, salt: b64(salt), iv: b64(iv) };
            const key = await keyFor(password, salt);
            const cipher = await env.crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(envelope), tagLength: 128 }, key, plain);
            return JSON.stringify({ ...envelope, cipher: b64(new Uint8Array(cipher)) });
        }
        async function unseal(text, password, kind) {
            if (typeof text !== 'string' || text.length > MAX_FILE_BYTES * (kind === 'journal' ? 4 : 1)) fail('SIZE', '文件过大或不是完整备份文件');
            let e;
            try { e = JSON.parse(text); } catch (_) { fail('FORMAT', '文件损坏或不是完整备份格式（FILE_JSON）'); }
            if (!object(e) || Object.keys(e).sort().join(',') !== 'cipher,format,iterations,iv,kind,salt,version' || e.format !== FORMAT || e.version !== VERSION || e.kind !== kind || e.iterations !== ITERATIONS) fail('FORMAT', '未知文件版本或加密参数，未尝试恢复');
            if (typeof e.salt === 'string' && e.salt.length !== 24) fail('FORMAT', '外层盐值长度无效（OUTER_SALT_LENGTH）');
            if (typeof e.iv === 'string' && e.iv.length !== 16) fail('FORMAT', '外层初始向量长度无效（OUTER_IV_LENGTH）');
            if (typeof e.cipher === 'string' && e.cipher.length > Math.ceil((MAX_BYTES * (kind === 'journal' ? 4 : 1) + 16) / 3) * 4) fail('FORMAT', '外层密文长度无效（OUTER_CIPHER_LENGTH）');
            const salt = unb64(e.salt, 'OUTER_SALT'), iv = unb64(e.iv, 'OUTER_IV'), cipher = unb64(e.cipher, 'OUTER_CIPHER');
            if (salt.length !== 16) fail('FORMAT', '外层盐值长度无效（OUTER_SALT_LENGTH）');
            if (iv.length !== 12) fail('FORMAT', '外层初始向量长度无效（OUTER_IV_LENGTH）');
            if (cipher.length < 16 || cipher.length > MAX_BYTES * (kind === 'journal' ? 4 : 1) + 16) fail('FORMAT', '外层密文长度无效（OUTER_CIPHER_LENGTH）');
            const key = await keyFor(password, salt);
            let plain;
            try { plain = await env.crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad(e), tagLength: 128 }, key, cipher); }
            catch (_) { fail('DECRYPT', '密码错误或文件已损坏（GCM_AUTH）；未写入任何资料'); }
            try { return unpack(JSON.parse(decoder.decode(plain))); }
            catch (error) { if (error?.name === 'BackupError') throw error; fail('FORMAT', '解密后的数据格式无效（CONTENT_JSON）'); }
        }
        async function backup(password) {
            return exclusive(async () => {
                if (env.localStorage.getItem(PENDING)) fail('PENDING', '请先处理上次未完成的恢复');
                const data = await capture();
                const archive = { formatVersion: 1, snapshotId: env.crypto.randomUUID(), createdAt: Date.now(), sourceVersion: 'vault-novel-library-1', data, digest: await fingerprint(data) };
                const result={counts:counts(data),snapshotId:archive.snapshotId};
                if(!compact(archive)){
                    archive.formatVersion=2;
                    return {...result,blob:await encryptParts(archive,password,'backup')};
                }
                return {...result,text:await seal(archive,password,'backup')};
            });
        }
        async function decrypt(text, password) {
            const archive = await readEnvelope(text, password, 'backup');
            if (!object(archive) || Object.keys(archive).sort().join(',') !== 'createdAt,data,digest,formatVersion,snapshotId,sourceVersion' || ![1,2].includes(archive.formatVersion) || typeof archive.snapshotId !== 'string' || !Number.isSafeInteger(archive.createdAt)) fail('FORMAT', '未知备份内容版本');
            validate(archive.data);
            await verifyShellImages(archive.data);
            const digest=await fingerprint(archive.data);
            if(archive.formatVersion===1&&digest.startsWith('v2:')&&await legacyFingerprint(archive.data)===archive.digest)archive.digest=digest;
            if (digest !== archive.digest) fail('INTEGRITY', '资料完整性校验未通过（CONTENT_DIGEST）');
            return archive;
        }
        const hasTimePreference = settings => object(settings) && Object.hasOwn(settings, 'realTimePreference');
        const withoutTimeHeadings = messages => messages.map(message => {
            if (message.role !== 'assistant' || !Object.hasOwn(message, 'realTimeDisplay')) return message;
            const { realTimeDisplay, ...rest } = message;
            return rest;
        });
        function merge(target, incoming) {
            const records = new Map(target.records.map(r => [r.key, r.value]));
            const incomingKeys = new Set(incoming.records.map(r => r.key));
            for (const r of incoming.records) {
                let value = r.value, prior = records.get(r.key);
                if(r.key==='rp_hub_chant_history_v1'&&prior)value=historyApi().merge(prior,value);
                if(r.key===SOCIAL){
                    const demo=new Set(['preview-studio','preview-friend','preview-walk']);
                    const posts=value.posts.filter(p=>!demo.has(p.id));
                    if(posts.length!==value.posts.length){
                        const images={...value.images};
                        const stillUsed=posts.some(p=>p.photos.includes('preview-studio-photo') || p.comments.some(c=>c.sticker==='preview-studio-photo'));
                        if(!stillUsed)delete images['preview-studio-photo'];
                        value={...value,posts,images};
                    }
                }
                if (r.key === 'rp_hub_settings' && hasTimePreference(prior) && !hasTimePreference(value)) {
                    value = { ...value, realTimePreference: prior.realTimePreference };
                }
                if (r.key.startsWith('rp_hub_chat_') && r.key !== 'rp_hub_chat_preferences_v2' && prior !== undefined) {
                    const memoryKey = 'rp_hub_classic_memories_' + r.key.slice('rp_hub_chat_'.length);
                    // A display-only difference does not invalidate existing summaries of the same chat.
                    if (!incomingKeys.has(memoryKey) && records.has(memoryKey)
                        && !same(withoutTimeHeadings(prior), withoutTimeHeadings(value))) records.set(memoryKey, []);
                }
                if (r.key === 'rp_hub_characters' && Array.isArray(prior)) {
                    const ids = new Set(value.map(c => c.uuid)); value = [...value, ...prior.filter(c => !ids.has(c.uuid))];
                }
                if (r.key.startsWith('rp_hub_branches_') && prior?.branches && value?.branches) {
                    const ids = new Set(value.branches.map(b => b.id)); value = { ...value, branches: [...value.branches, ...prior.branches.filter(b => !ids.has(b.id))] };
                }
                if (r.key.startsWith('rp_hub_mailbox_v2_') && Array.isArray(prior)) {
                    const ids = new Set(value.map(m => m.id)); value = [...value, ...prior.filter(m => !ids.has(m.id))];
                }
                records.set(r.key, value);
            }
            // A local deletion outranks a conflicting older archive, including mixed vector groups.
            const history=records.get('rp_hub_chant_history_v1');
            if(history?.removed?.length){
                const api=historyApi(),clean=api.merge(api.empty(),history);
                records.set(api.key,clean);
                for(const [key,value] of records)if(key.startsWith('rp_hub_classic_memories_')){
                    let rows=api.prune(value,clean.removed);
                    if(rows===value)continue;
                    // Importing a stale group must not replace newer unrelated
                    // memories with an empty list for the very same transcript.
                    const chatKey='rp_hub_chat_'+key.slice('rp_hub_classic_memories_'.length);
                    const before=target.records.find(r=>r.key===chatKey)?.value;
                    if(before&&same(before,records.get(chatKey))){
                        const prior=target.records.find(r=>r.key===key)?.value||[];
                        const ids=m=>[m.id,...(m.sourceMemories||[]).flatMap(ids)].filter(Boolean);
                        const seen=new Set(rows.flatMap(ids));
                        rows=rows.concat(api.prune(prior,clean.removed).filter(m=>m.id&&!ids(m).some(id=>seen.has(id))));
                    }
                    records.set(key,rows);
                }
                // Either side may have the newer deletion record. Keep independent
                // favourites and live references, never restore an orphaned original.
                for(const snapshot of [target,incoming]){
                    const original=snapshot.records.find(r=>r.key===api.key)?.value;
                    if(!original)continue;
                    for(const id of api.retired(original,clean)){
                        const prior=target.records.find(r=>r.key===MEDIA+id)?.value;
                        const asset=prior?.favorite?prior:records.get(MEDIA+id);
                        if(asset?.favorite||asset?.holds?.length)records.set(MEDIA+id,{...asset,used:false});
                        else records.delete(MEDIA+id);
                    }
                }
            }
            // A diary archive may have no media record until the first link. Its empty
            // media set belongs to the incoming journal, including on a populated target.
            if (incomingKeys.has(FRY) && !incomingKeys.has(FRY_MEDIA) && records.has(FRY_MEDIA))
                records.set(FRY_MEDIA,{items:[],pool:{}});
            const local = new Map(target.local.map(r => [r.key, r.value]));
            incoming.local.forEach(r => local.set(r.key, r.value));
            return validate({ schema: 1, records: [...records].map(([key, value]) => ({ key, value })).sort((a, b) => a.key.localeCompare(b.key)), local: [...local].map(([key, value]) => ({ key, value })) });
        }
        function listChanges(before,after){
            const changes=[];
            for(const type of ['records','local']){
                const old=new Map(before[type].map(r=>[r.key,r.value]));
                for(const r of after[type]){
                    if(!old.has(r.key)||!same(old.get(r.key),r.value))changes.push({key:r.key,type,conflict:old.has(r.key)});
                    old.delete(r.key);
                }
                if(type==='records')for(const key of old.keys())if(isMedia(key))changes.push({key,type,conflict:true,absent:true});
            }
            return changes;
        }
        async function preflight(archive) {
            return exclusive(async () => {
                if (env.localStorage.getItem(PENDING)) fail('PENDING', '请先处理上次未完成的恢复');
                validate(archive.data);
                await verifyShellImages(archive.data);
                if (await fingerprint(archive.data) !== archive.digest) fail('INTEGRITY', '备份已被改动');
                const before = await capture(), after = merge(before, archive.data), changes = listChanges(before,after);
                const settingsIn = snapshot => snapshot.records.find(r => r.key === 'rp_hub_settings')?.value;
                const keepsTimePreference = hasTimePreference(settingsIn(before)) && !hasTimePreference(settingsIn(archive.data));
                const plan = { archive, targetDigest: await fingerprint(before), afterDigest: await fingerprint(after),
                    changes, counts: counts(archive.data), keepsTimePreference };
                const estimate = await env.estimate?.();
                const available = estimate && Number.isFinite(estimate.quota) && Number.isFinite(estimate.usage) ? Math.max(0, estimate.quota - estimate.usage) : null;
                const required = changes.length ? measure(before)+2*measure(changes.filter(c=>!c.absent).map(c=>after[c.type].find(r=>r.key===c.key)))+65536 : 0;
                if (available !== null && available < required) fail('QUOTA', '预检发现可用空间不足以保留加密回退记录，未开始恢复');
                plan.capacity = { available, required };
                plan.planDigest = await hash({ source: archive.digest, target: plan.targetDigest, after: plan.afterDigest, changes });
                return plan;
            });
        }
        async function journal(action, record) {
            const db = await openDB(JOURNAL, true);
            try { return await new Promise((resolve, reject) => {
                const tx = action === 'get' ? db.transaction('jobs', 'readonly') : db.transaction('jobs', 'readwrite', { durability: 'strict' }), store = tx.objectStore('jobs');
                const req = action === 'get' ? store.get(record) : action === 'put' ? store.put(record) : store.delete(record);
                tx.oncomplete = () => resolve(req.result);
                tx.onerror = tx.onabort = e => {
                    const quota=e.target?.error?.name==='QuotaExceededError'||tx.error?.name==='QuotaExceededError';
                    if (action==='put'&&quota) return reject(new BackupError('QUOTA','浏览器没有足够空间保存回退记录，尚未写入。请保留原文件，关闭其他窗口，待空间可用后再试。'));
                    reject(new BackupError('JOURNAL','加密回退记录未能安全保存或读取'));
                };
            }); } finally { db.close(); }
        }
        async function writeMain(entries, job) {
            // Each database commits atomically. The encrypted recovery journal spans all of them.
            for (const [name,table,profile] of [['chant-local-profile','profile',true],['chant-media','assets',false]]) {
                const group = entries.filter(r=>profile ? r.key === PROFILE : isMedia(r.key));
                if (!group.length) continue;
                const db = await new Promise((ok,no)=>{
                    const req=env.indexedDB.open(name,1);
                    req.onupgradeneeded=()=>req.result.createObjectStore(table,profile?undefined:{keyPath:'id'});
                    req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error);
                    req.onblocked=()=>no(new BackupError('BUSY','请先关闭其他 Chant 窗口'));
                });
                try {
                    await new Promise((ok,no)=>{
                        const tx=db.transaction(table,'readwrite'),store=tx.objectStore(table);
                        tx.oncomplete=ok;tx.onabort=()=>no(tx.error||new BackupError('WRITE','Chant 资料写入失败'));
                        for(const row of group) {
                            const key=profile?'home':row.key.slice(MEDIA.length);
                            if(row.absent){store.delete(key);continue}
                            const v={...row.value};
                            for(const field of profile?photoFields:['blob']) if(v[field]) v[field]=new Blob([v[field].bytes],{type:v[field].type});
                            if(profile)store.put(v,key);else store.put(v);
                        }
                    });
                } finally {db.close()}
            }
            entries=entries.filter(r=>!isDeviceRecord(r.key));
            if (!entries.length) return;
            let db;
            if (await exists(MAIN)) db = await openDB(MAIN);
            else db = await new Promise((resolve, reject) => {
                const r = env.indexedDB.open(MAIN, 1); r.onupgradeneeded = () => r.result.createObjectStore('store');
                r.onsuccess = () => resolve(r.result); r.onerror = () => reject(new BackupError('DATABASE', '无法创建新家资料库'));
            });
            try { await new Promise((resolve, reject) => {
                const tx = db.transaction('store', 'readwrite', { durability: 'strict' }), store = tx.objectStore('store');
                const write = () => {
                    try { for (const r of entries) r.absent ? store.delete(r.key) : store.put(r.value, r.key); }
                    catch (_) { tx.abort(); reject(new BackupError('WRITE', '资料事务未提交，可能空间不足')); }
                };
                if (entries.some(r => r.key === NOVEL_LIBRARY)) {
                    // The standalone editor can save without the app lock. Compare and write in one transaction.
                    const read = store.openCursor(NOVEL_LIBRARY);
                    read.onsuccess = () => {
                        const cursor = read.result;
                        const matches = snapshot => {
                            const record = snapshot.records.find(r => r.key === NOVEL_LIBRARY);
                            return record ? !!cursor && same(cursor.value, record.value) : !cursor;
                        };
                        if (matches(job.before) || matches(job.after)) write();
                        else { tx.abort(); reject(new BackupError('CHANGED', '小说库在恢复期间发生变化，已保留现场')); }
                    };
                } else write();
                tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(new BackupError('WRITE', '资料写入失败或存储空间不足'));
            }); } finally { db.close(); }
        }
        const point = async name => { if (env.failpoint) await env.failpoint(name); };
        async function compatible(job) {
            const current = await capture();
            for (const type of ['records', 'local']) {
                const old = new Map(job.before[type].map(r => [r.key, r.value])), next = new Map(job.after[type].map(r => [r.key, r.value]));
                const actual = new Map(current[type].map(r => [r.key, r.value]));
                for (const key of new Set([...old.keys(), ...next.keys(), ...actual.keys()])) {
                    const is = map => actual.has(key) === map.has(key) && (!actual.has(key) || same(actual.get(key), map.get(key)));
                    if (!is(old) && !is(next)) fail('CHANGED', '恢复期间资料发生额外变化；已保留现场，请勿继续聊天');
                }
            }
        }
        async function finish(job) {
            // Keep the encrypted journal until verification and both storage phases have succeeded.
            env.localStorage.removeItem(PENDING);
            // A crash here only leaves an encrypted, inactive journal, never a missing active rollback.
            try { await journal('delete', job.id); } catch (_) { /* No active restore remains. */ }
        }
        async function rollback(job) {
            await compatible(job);
            await writeMain(job.undo, job);
            for (const r of job.undoLocal) r.absent ? env.localStorage.removeItem(r.key) : env.localStorage.setItem(r.key, r.value);
            if (await fingerprint(await capture()) !== job.beforeDigest) fail('VERIFY', '回退核对未通过，请保留恢复记录');
            await finish(job);
            return { status: 'rolled-back' };
        }
        async function apply(job) {
            await compatible(job);
            await point('before-main');
            await writeMain(job.writes, job);
            await point('after-main');
            for (const r of job.writesLocal) env.localStorage.setItem(r.key, r.value);
            await point('after-local');
            if (await fingerprint(await capture()) !== job.afterDigest) fail('VERIFY', '恢复后的逐项一致性核对失败');
            await point('after-verify');
            await finish(job);
            return { status: 'verified', counts: counts(job.after) };
        }
        async function restore(plan, password, confirmation = {}) {
            return exclusive(async () => {
                if (env.localStorage.getItem(PENDING)) fail('PENDING', '请先处理上次未完成的恢复');
                if (confirmation.planDigest !== plan.planDigest || (plan.changes.some(c => c.conflict) && confirmation.replaceConflicts !== true)) fail('CONFIRM', '请核对预检结果并明确确认冲突替换');
                if (await fingerprint(plan.archive.data) !== plan.archive.digest) fail('INTEGRITY', '备份已被改动');
                const before = await capture();
                if (await fingerprint(before) !== plan.targetDigest) fail('STALE', '预检后目标资料已变化，请重新预检');
                const after = merge(before, plan.archive.data);
                if (await fingerprint(after) !== plan.afterDigest) fail('INTEGRITY', '恢复计划不匹配');
                const expectedChanges = listChanges(before,after);
                if (!same(expectedChanges, plan.changes) || await hash({ source: plan.archive.digest, target: plan.targetDigest, after: plan.afterDigest, changes: expectedChanges }) !== plan.planDigest) fail('INTEGRITY', '预检确认清单已变化');
                if (!plan.changes.length) return { status: 'unchanged', counts: counts(after) };
                const raw = new Map();
                const primaryKeys=await primaryRecordKeys();
                for(const r of before.records)if(primaryKeys.has(r.key)||r.key===PROFILE)raw.set(r.key,r.value);
                for(const r of before.records)if(isMedia(r.key))raw.set(r.key,r.value);
                const job = { id: env.crypto.randomUUID(), before, after, beforeDigest: plan.targetDigest, afterDigest: plan.afterDigest,
                    writes: plan.changes.filter(c => c.type === 'records').map(c => c.absent ? {key:c.key,absent:true} : after.records.find(r => r.key === c.key)),
                    writesLocal: plan.changes.filter(c => c.type === 'local').map(c => after.local.find(r => r.key === c.key)),
                    undo: plan.changes.filter(c => c.type === 'records').map(c => raw.has(c.key) ? { key: c.key, value: raw.get(c.key) } : { key: c.key, absent: true }),
                    undoLocal: plan.changes.filter(c => c.type === 'local').map(c => { const value = env.localStorage.getItem(c.key); return value === null ? { key: c.key, absent: true } : { key: c.key, value }; }) };
                const envelope = await encryptParts(compactJob(job), password, 'journal');
                const estimate = await env.estimate?.();
                if (estimate && Number.isFinite(estimate.quota) && Number.isFinite(estimate.usage) && estimate.quota - estimate.usage < envelope.size + measure(job.writes)) fail('QUOTA', '可用空间不足以同时保留资料与加密回退记录，未开始恢复');
                await journal('put', { id: job.id, envelope });
                try { env.localStorage.setItem(PENDING, job.id); } catch (_) { await journal('delete', job.id); fail('QUOTA', '无法保存恢复状态，未开始恢复'); }
                try { return await apply(job); }
                catch (error) {
                    if (error.code === 'SIMULATED_CRASH') throw error;
                    try { await rollback(job); } catch (_) { fail('RECOVERY_REQUIRED', '恢复未完成；加密回退记录已保留，请使用同一密码继续或回退'); }
                    fail('ROLLED_BACK', '恢复未完成，已核对并回退到恢复前资料；原推送身份未触碰');
                }
            },true);
        }
        async function recover(password, mode = 'resume') {
            return exclusive(async () => {
                if (!['resume', 'rollback'].includes(mode)) fail('FORMAT', '恢复操作无效');
                const id = env.localStorage.getItem(PENDING);
                if (!id) return { status: 'nothing-pending' };
                const saved = await journal('get', id);
                if (!saved) fail('JOURNAL', '恢复记录缺失，请保留当前资料及原备份文件');
                const job = inflateJob(await readEnvelope(saved.envelope, password, 'journal'));
                if(!job.deltaVersion){
                    if(job.beforeDigest!==await legacyFingerprint(job.before)||job.afterDigest!==await legacyFingerprint(job.after))broken();
                    job.beforeDigest=await fingerprint(job.before);job.afterDigest=await fingerprint(job.after);
                }else if(job.beforeDigest!==await fingerprint(job.before)||job.afterDigest!==await fingerprint(job.after))broken();
                if (job.id !== id) fail('INTEGRITY', '恢复记录标识不匹配');
                return mode === 'rollback' ? rollback(job) : apply(job);
            });
        }
        return Object.freeze({ backup, decrypt, preflight, restore, recover, capture, fingerprint, pending: () => env.localStorage.getItem(PENDING) });
    }
    return Object.freeze({ create, pack, unpack, validate, counts, allowed, constants: { PENDING, LOCK, MAX_BYTES, MAX_FILE_BYTES, ITERATIONS } });
});
