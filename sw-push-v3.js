/* No fetch handler, app-shell cache, chat reads, model calls or periodic/background sync. */
importScripts('./assets/js/push-test-store.js', './assets/js/entry-delivery.js');
const TITLE = '老公💌';
const BODY = '老婆，今天也想你了。🐟💗';
const validId = id => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id);
self.addEventListener('push', event => {
    event.waitUntil((async () => {
        let data; try { data = event.data?.json(); } catch (_) {}
        if(data?.type==='chant' && validId(data.id)){
            await self.registration.showNotification('Chant',{body:'你收到一条新消息',tag:'chant-'+data.id,data:{chant:data.id}});
            return;
        }
        const id = validId(data?.id) ? data.id : crypto.randomUUID();
        const url = new URL('push-test.html', self.registration.scope);
        url.searchParams.set('notice', id);
        // Always show, even for malformed payload or unavailable IndexedDB. Never silent push.
        await self.registration.showNotification(TITLE, {
            body: BODY, icon: new URL('assets/pwa/haishen-192.png', self.registration.scope).href,
            tag: `haishen-test-${id}`, data: { id, url: url.href }
        });
        try { await HaishenPushStore.saveNotice({ id, title: TITLE, body: BODY, receivedAt: Date.now() }); } catch (_) {}
    })());
});
// A click may wake an existing home page before its message listener has loaded.
// The short-lived handoff carries no content or account data, and never enters backups.
// Replace only our own notification handler. The registration and subscription stay intact.
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
const homePage=new URL('index.html',self.registration.scope);
function homeClient(client){
    if(!client?.url||client.frameType==='nested')return false;
    const u=new URL(client.url);
    return u.origin===homePage.origin && [homePage.pathname,new URL('./',homePage).pathname].includes(u.pathname);
}
async function routeStore(mode,value){
    const db=await new Promise((ok,no)=>{
        const r=indexedDB.open('ShoreChantClick:'+homePage.pathname,1);
        r.onupgradeneeded=()=>r.result.createObjectStore('clicks');
        r.onsuccess=()=>ok(r.result);
        r.onerror=r.onblocked=()=>no(Error('click'));
    });
    try{return await new Promise((ok,no)=>{
        const tx=db.transaction('clicks','readwrite'),st=tx.objectStore('clicks'),req=st.get('latest');
        let current;
        req.onsuccess=()=>{
            current=req.result;
            if(mode==='set'){
                if(!current||!current.at||current.at<=value.at)st.put(value,'latest');
                return
            }
            if(mode==='window'){
                if(current?.nonce===value.nonce){
                    st.put({...current,kind:value.kind,...(value.client?{client:value.client}:{})},'latest');
                    st.put({v:'15',window:value.kind},'trace');
                }
                return
            }
            if(current&&(current.until<Date.now()||mode==='ack'&&current.chantLetter===value.id&&(!current.nonce||current.nonce===value.nonce))){
                st.delete('latest');current=null;
            }
        };
        tx.oncomplete=()=>ok(current);
        tx.onabort=()=>no(tx.error);
    })}finally{db.close()}
}
self.addEventListener('message',e=>{
    if(!homeClient(e.source))return;
    if(e.data?.type==='chant-ready')e.waitUntil(routeStore('read').then(p=>{if(p&&(!p.client||p.client===e.source.id))e.source.postMessage(p);e.source.postMessage({chantVersion:'15'})}).catch(()=>{}));
    if(e.data?.type==='chant-opened'&&validId(e.data.id))e.waitUntil(routeStore('ack',e.data).catch(()=>{}));
});
self.addEventListener('notificationclick', event => {
    event.waitUntil((async () => {
        const idFromTag=/^chant-([a-f0-9-]{36})$/i.exec(event.notification.tag||'')?.[1];
        const intent=event.notification.data?.chant||idFromTag;
        if(validId(intent)){
            const url=new URL('index.html',self.registration.scope);
            const packet={chantLetter:intent,at:Date.now(),until:Date.now()+120000,nonce:crypto.randomUUID()};
            url.searchParams.set('chant',intent);
            url.searchParams.set('handoff',packet.nonce);
            url.searchParams.set('until',packet.until);
            event.notification.close();
            // Start focus/openWindow in the click task, without waiting on IndexedDB.
            const stored=routeStore('set',packet).catch(()=>{});
            const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
            const screen=clients.filter(homeClient).sort((a,b)=>Number(b.focused)-Number(a.focused))[0];
            let landed, kind=screen?'warm':'cold';
            try{
                if(screen){screen.postMessage(packet);landed=await screen.focus()||screen}
                else landed=await self.clients.openWindow(url.href);
            }catch{kind='focus-failed'}
            await stored;
            if(landed&&!homeClient(landed)&&landed.url===new URL('push-test.html',homePage).href){
                kind='start-url';
                landed=await landed.navigate(url.href).catch(()=>null);
            }
            const client=homeClient(landed)?landed.id:null;
            await routeStore('window',{nonce:packet.nonce,kind,client}).catch(()=>{});
            const last=await routeStore('read').catch(()=>packet);
            if(last?.nonce===packet.nonce&&homeClient(landed))landed.postMessage?.({...packet,kind});
            return;
        }
        const id = validId(event.notification.data?.id) ? event.notification.data.id : '';
        const target = new URL('push-test.html', self.registration.scope);
        const key = crypto.randomUUID();
        target.searchParams.set('entry', 'notice');
        target.searchParams.set('delivery', key);
        if (id) target.searchParams.set('notice', id);
        // Faulty clients may land at the bare start URL. Keep it on the letter page.
        clickSequence++;
        unrecordedClicks.add(key);
        let recorded = false;
        try {
            await deliveryReceipts('readwrite', store => store.put(true, key), true);
            recorded = true;
            unrecordedClicks.delete(key);
        } catch (_) { /* Keep the manual veto until an explicit exit. */ }
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        // Embedded maintenance shares the letter URL. Navigating that frame
        // invalidates its host dialog, even if the subsequent focus fails.
        const isLetterWindow = client => {
            if (!client?.url || client.frameType === 'nested') return false;
            const url = new URL(client.url);
            return url.origin === target.origin && url.pathname === target.pathname;
        };
        const letters = windows.filter(isLetterWindow);
        if (!recorded) {
            // Without a durable receipt, an iOS restart could lose BOTH the query and the in-memory veto.
            // Only focus an already explicit letter/maintenance document; never cold-open an ambiguous URL.
            const letter = letters.find(client => {
                const params = new URL(client.url).searchParams;
                return params.has('notice') || params.has('an-return') ||
                    ['notice', 'maintenance'].includes(params.get('entry'));
            });
            if (letter) { await letter.focus(); event.notification.close(); }
            return;
        }
        event.notification.close();
        const [existing] = letters;
        let landed = existing ? await existing.navigate(target.href) : await self.clients.openWindow(target.href);
        // iOS may substitute the installed start URL. Repair the legacy landing or
        // a provably new, bare home window. Never redirect an existing chat/draft,
        // a Chant deep link, a nested frame or an unidentified client.
        const newHome = !existing && landed?.url === homePage.href && landed.id &&
            landed.frameType === 'top-level' && !windows.some(w => w.id === landed.id || homeClient(w));
        if (newHome || (isLetterWindow(landed) && landed.url === entryPage.href)) landed = await landed.navigate(target.href);
        if (existing) await existing.focus();
        if (isLetterWindow(landed) && landed.url === target.href) await forgetDeliveries([key]).catch(() => {});
    })());
});
