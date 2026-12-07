// Personal font files stay in this origin's device storage, outside the family vault.
export const fonts = [
    {slot:'dad',label:'爹地 · 我爱万伟伟手写体',family:'FryDadLocal',digest:'178f32d8011a69f488abd7d92c9f03642c3f37509cccd386eb87dfb0fd487060'},
    {slot:'mom',label:'妈咪 · 平方上上谦体',family:'FryMomLocal',digest:'8b2cf9d3b620dc2a65df85df8b6b361ed6d24d6ce082f3d4d37b72b8283bfb77'}
];
const active = new Map();
function stored(slot,bytes) {
    return new Promise((resolve,reject)=>{
        const request=indexedDB.open('shore-journal-device-fonts',1);
        request.onupgradeneeded=()=>request.result.createObjectStore('fonts');
        request.onerror=()=>reject(request.error);
        request.onsuccess=()=>{
            const db=request.result;
            const tx=db.transaction('fonts',bytes?'readwrite':'readonly');
            const store=tx.objectStore('fonts');
            const operation=bytes?store.put(bytes,slot):store.get(slot);
            tx.oncomplete=()=>{db.close();resolve(operation.result);};
            tx.onabort=()=>{db.close();reject(tx.error||new Error('本机字体存储不可用'));};
        };
    });
}
async function activate(font,bytes,save) {
    const face=await new FontFace(font.family,bytes).load();
    if(save)await stored(font.slot,bytes);
    document.fonts.add(face);
    if(active.has(font.slot))document.fonts.delete(active.get(font.slot));
    active.set(font.slot,face);
}
export async function restoreFont(font) {
    if(active.has(font.slot))return true;
    const bytes=await stored(font.slot);
    if(bytes && !active.has(font.slot))await activate(font,bytes,false);
    return active.has(font.slot);
}
export async function importFont(font,file) {
    if(file.size>8*1024*1024)throw new Error('请选择验收版本的原始 TTF 文件');
    const bytes=await file.arrayBuffer();
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
    if(hash!==font.digest)throw new Error('文件与这套已选字体不一致，请重新选择原始 TTF 文件');
    await activate(font,bytes,true);
}
