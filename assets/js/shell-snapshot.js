// Freeze the displayed document without mounting a chat renderer or starting an image job.
const S=window.ShoreShells;
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const digestText=text=>S.digest(new TextEncoder().encode(text));
export async function requestKey(url){
    const u=new URL(url,location.href);
    u.searchParams.delete('token');
    return digestText(u.href);
}
const policy="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; frame-src about:; form-action 'none'; base-uri 'none'";
export function documentHtml(html, size=16) {
    return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+policy+'"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}html,body{margin:0;overflow-wrap:anywhere}body{font:'+size+'px/1.7 system-ui;color:#293e52}p{margin:.35em 0 .8em}img,iframe,svg,canvas{max-width:100%}iframe{width:100%;border:0}pre{white-space:pre-wrap}button,input{font:inherit}figure{margin:0}table{max-width:100%}</style></head><body>'+html+'</body></html>';
}
export function sourceKey(rows,index) {
    const row=rows[index],id=String(row?.id??'');
    return id && rows.filter(m=>m?.role===row.role && String(m.id??'')===id).length===1
        ? JSON.stringify([row.role,id]) : JSON.stringify([row.role,id,index,String(row.content||'').slice(0,64)]);
}
export async function locate(item,rows) {
    const source=item.source,role=item.reply.role;
    const matches=rows.flatMap((r,i)=>r?.role===role && (!source.id || String(r.id??'')===source.id)?[i]:[]);
    if(source.id && matches.length===1 && source.key===JSON.stringify([role,source.id]))return matches[0];
    let prefix;
    try{const parts=JSON.parse(source.key);if(parts.length===4)prefix=parts[3];}catch(_){}
    const exact=[];
    for(const i of matches){
        const text=String(rows[i].content||'');
        if(prefix!==undefined && !text.startsWith(prefix))continue;
        if(await digestText(text)===source.fingerprint)exact.push(i);
    }
    return exact.length===1?exact[0]:-1;
}
function sent(row,zone) {
    const stamp=row.realTimeDisplay || row.shellSentAt;
    if(/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(stamp?.localMinute||''))return {day:stamp.localMinute.slice(0,10),when:stamp.localMinute.replace('T',' ')+' '+(stamp.zone||'')};
    const time=row.timestamp??row.createdAt;
    if(!time || (typeof time!=='number' && !/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(time)))return {day:'',when:''};
    const date=new Date(typeof time==='number' && time>0 && time<1e11?time*1000:time);
    if(!Number.isFinite(+date))return {day:'',when:''};
    const value=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(date);
    return {day:value.slice(0,10),when:value+' '+zone};
}
const safeTags=new Set('div span p h1 h2 h3 h4 h5 h6 header footer main article section aside nav ul ol li dl dt dd table thead tbody tfoot tr td th caption colgroup col b strong em i u s del sup sub small br hr pre code blockquote details summary img figure figcaption style svg g path rect circle ellipse polygon polyline line defs linearGradient radialGradient stop text tspan use clipPath mask symbol math mrow mi mn mo ruby rt kbd mark'.toLowerCase().split(' '));
const safeAttrs=/^(?:class|id|title|lang|dir|alt|open|width|height|colspan|rowspan|viewbox|d|fill|stroke|stroke-width|stroke-linecap|stroke-linejoin|fill-rule|clip-rule|points|transform|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|offset|stop-color|stop-opacity|opacity|preserveaspectratio|xmlns)$/i;
const dataImage=/data:image\/[\w.+-]+;base64,[A-Za-z0-9+/]+=*/gi;
async function replaceAsync(text,re,fn){
    let result='',pos=0;
    for(const m of text.matchAll(re)){result+=text.slice(pos,m.index)+await fn(m);pos=m.index+m[0].length;}
    return result+text.slice(pos);
}
function pixels(img) {
    if(!img?.complete || !img.naturalWidth)throw Error('图片尚未加载完成，请稍后再拾取');
    const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
    canvas.getContext('2d').drawImage(img,0,0);
    try{return canvas.toDataURL('image/png');}catch(_){throw Error('当前图片不允许读取原图，本次收藏未保存');}
}
export async function capture({rows,index,rowElement,contextElement,render,owner,world,worldName,userName,charName,zone,finishedImage}) {
    const images={},generated={},memo=new Map();
    async function imageRef(url,img,finalUrl=false) {
        if(!url)throw Error('原图尚未就绪，请稍后再拾取');
        if(memo.has(url))return memo.get(url);
        let data=url;
        let cacheOnly=false;
        if(!/^(?:data:image\/|blob:)/i.test(url) && !finalUrl) {
            const resolved=new URL(url,img?.baseURI || location.href);
            if(resolved.origin===location.origin){data=resolved.href;cacheOnly=true;}
            else data=pixels(img);
        }
        let bytes,type;
        try {
            if(data.startsWith('data:')){
                const comma=data.indexOf(','),meta=data.slice(5,comma).split(';');
                type=meta[0].toLowerCase();
                if(comma<0 || !S.mimePattern.test(type))throw Error();
                const body=data.slice(comma+1);
                if(meta.includes('base64')){
                    const binary=atob(body);
                    bytes=new Uint8Array(binary.length);
                    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
                }else bytes=new TextEncoder().encode(decodeURIComponent(body));
            }else{
                const response=await fetch(data,{method:'GET',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',...(cacheOnly?{cache:'only-if-cached',mode:'same-origin'}:{})});
                if(!response.ok)throw Error();
                const blob=await response.blob();
                if(!S.mimePattern.test(blob.type))throw Error();
                type=blob.type;bytes=new Uint8Array(await blob.arrayBuffer());
            }
        }catch(_){
            if((!finalUrl && !cacheOnly) || !img)throw Error('无法读取已有图片，本次收藏未保存');
            return imageRef(pixels(img),null);
        }
        if(!bytes.length)throw Error('原图为空，本次收藏未保存');
        const id=await S.digest(bytes);
        images[id]??={type,bytes};
        const ref='shore-image:'+id;memo.set(url,ref);return ref;
    }
    async function css(text,node) {
        // Background images need the same offline lifetime as inline images.
        return replaceAsync(text.replace(/@import\s+[^;]+;/gi,''),/url\(\s*(['"]?)(.*?)\1\s*\)/gi,async m=>{
            const url=m[2].trim();
            if(url.startsWith('#'))return m[0];
            if(!url.startsWith('data:image/')&&!url.startsWith('blob:')) {
                if(/\.(?:woff2?|ttf|otf)(?:[?#]|$)/i.test(url)||url.startsWith('data:font/'))return 'none';
                const resolved=new URL(url,node.baseURI);
                if(resolved.origin===location.origin)return 'url("'+await imageRef(resolved.href,null)+'")';
                throw Error('卡片含未能离线保存的外部背景图，本次收藏未保存');
            }
            return 'url("'+await imageRef(url,null)+'")';
        });
    }
    async function children(el){let html='';for(const child of el.childNodes)html+=await freeze(child);return html;}
    async function freeze(el){
        if(el.nodeType===3)return escape(el.nodeValue);
        if(el.nodeType!==1)return '';
        const tag=el.localName.toLowerCase();
        if(['script','noscript','link','meta','base','object','embed','source','audio','video','title','head'].includes(tag))
            return tag==='head'?await children(el):'';
        if(el.matches('.generated-image-card[data-image-request]')){
            const img=el.querySelector('img'), final=finishedImage(el);
            if(!final)throw Error('生成图片仍在排队或未成功，请等原图出现后再拾取');
            const ref=await imageRef(final.url,img,final.canFetch===true);
            generated[await requestKey(el.dataset.imageRequest)]=ref.slice(12);
            const position=el.getBoundingClientRect();
            const ratio=position.width && position.height?'aspect-ratio:'+position.width+'/'+position.height+';':'';
            const fit=img ? el.ownerDocument.defaultView.getComputedStyle(img).objectFit : 'contain';
            return '<figure style="margin:0;max-width:100%;overflow:hidden;'+ratio+
                escape(await css(el.getAttribute('style')||'',el))+'"><img style="display:block;width:100%;height:100%;object-fit:'+escape(fit)+'" src="'+ref+'" alt="生成图片"></figure>';
        }
        if(tag==='iframe'){
            let doc;try{doc=el.contentDocument;}catch(_){}
            if(!doc?.body || doc.readyState!=='complete' || doc.URL==='about:blank')throw Error('卡片尚未就绪或不允许读取，请打开原回复后再拾取');
            const html=await children(doc.head)+await freeze(doc.body);
            const height=Math.max(50,Math.ceil(el.getBoundingClientRect().height),doc.body.scrollHeight);
            return '<iframe sandbox="allow-same-origin" style="height:'+height+'px" srcdoc="'+escape(documentHtml(html))+'"></iframe>';
        }
        if(tag==='canvas')return '<img src="'+await imageRef(el.toDataURL(),null)+'">';
        if(tag==='style')return '<style>'+(await css(el.textContent,el)).replace(/<\/style/gi,'')+'</style>';
        if(['textarea','select','input'].includes(tag))return el.type==='password'?'':escape(el.value||'');
        const outTag=safeTags.has(tag)?el.localName:'div';
        let attrs='';
        let style=el.getAttribute('style') || '';
        if(el.isConnected && (el.classList.length || style.includes('var('))){
            const computed=el.ownerDocument.defaultView.getComputedStyle(el);
            // Preserve the actual card theme even if its class rules live outside its document.
            const props=['display','color','background-color','font-family','font-size','font-weight','font-style','line-height','text-align','white-space','border-radius','border','padding','margin','align-items','justify-content','flex-direction','gap','grid-template-columns','text-decoration','box-shadow'];
            style+=';'+props.map(k=>k+':'+computed.getPropertyValue(k)).join(';');
            if(computed.backgroundImage!=='none')style+=';background-image:'+computed.backgroundImage;
        }
        if(style)attrs+=' style="'+escape(await css(style,el))+'"';
        for(const attr of el.attributes){
            const name=attr.name;
            if(safeAttrs.test(name))attrs+=' '+name+'="'+escape(attr.value)+'"';
            else if(tag==='use' && name==='href' && attr.value.startsWith('#'))attrs+=' href="'+escape(attr.value)+'"';
        }
        if(tag==='img')attrs+=' src="'+await imageRef(el.currentSrc||el.getAttribute('src'),el)+'"';
        return '<'+outTag+attrs+'>'+(['img','br','hr','col'].includes(tag)?'':await children(el)+'</'+outTag+'>');
    }
    async function part(row,element) {
        const raw=await replaceAsync(String(row.content||''),dataImage,m=>imageRef(m[0],null));
        const blocks=element ? [...element.querySelectorAll('.message-content-wrapper > .markdown-body,.message-content-wrapper > template,.message-content-wrapper > .ui-template-message-block .ui-template-render,.message-content-wrapper > .grid img,.markdown-body')].filter(el=>!el.closest('.native-thinking-wrapper')&&!el.parentElement.closest('.markdown-body,.ui-template-render')) : [];
        let html='';
        if(blocks.length){for(const block of blocks)html+=await freeze(block);}
        else{
            const template=document.createElement('template');template.innerHTML=render(row);
            for(const attachment of row.imageAttachments||[])html+='<img src="'+await imageRef(attachment.dataUrl,null)+'">';
            html+=await children(template.content);
        }
        return {role:row.role,name:row.name||(row.role==='user'?userName:charName),raw,html,...sent(row,zone)};
    }
    const row=rows[index],previous=rows.slice(0,index).findLast(m=>m.role==='user');
    const reply=await part(row,rowElement),context=previous?await part(previous,contextElement):null;
    const plain=document.createElement('template');plain.innerHTML=reply.html;
    plain.content.querySelectorAll('style,script').forEach(n=>n.remove());
    const summary=(plain.content.textContent||'').replace(/\s+/g,' ').trim().slice(0,160) || (/<iframe/.test(reply.html)?'图文卡片':'图片');
    const item={id:crypto.randomUUID(),owner,world,worldName,source:{id:String(row.id??''),key:sourceKey(rows,index),index,fingerprint:await digestText(String(row.content||''))},
        savedAt:Date.now(),title:'',summary,reply,context,refs:Object.keys(images),generated,links:[]};
    return {item,images};
}
export function dataUrls(pool){
    return Object.fromEntries(Object.entries(pool).map(([id,{type,bytes}])=>{
        let binary='';for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
        return [id,'data:'+type+';base64,'+btoa(binary)];
    }));
}
export function displayPart(part,urls,size){
    const html=part.html.replace(/shore-image:([a-f0-9]{64})/g,(_,id)=>urls[id]||'');
    return documentHtml(html,size);
}
