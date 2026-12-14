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
            if(mode==='set'){st.put(value,'latest');return}
            if(current&&(current.until<Date.now()||mode==='ack'&&current.chantLetter===value)){
                st.delete('latest');current=null;
            }
        };
        tx.oncomplete=()=>ok(current);
        tx.onabort=()=>no(tx.error);
    })}finally{db.close()}
}
self.addEventListener('message',e=>{
    if(!homeClient(e.source))return;
    if(e.data?.type==='chant-ready')e.waitUntil(routeStore('read').then(p=>{if(p)e.source.postMessage(p)}).catch(()=>{}));
    if(e.data?.type==='chant-opened'&&validId(e.data.id))e.waitUntil(routeStore('ack',e.data.id).catch(()=>{}));
});
self.addEventListener('notificationclick', event => {
    event.waitUntil((async () => {
        if(validId(event.notification.data?.chant)){
            const url=new URL('index.html',self.registration.scope);
            url.searchParams.set('chant',event.notification.data.chant);
            event.notification.close();
            const packet={chantLetter:event.notification.data.chant,until:Date.now()+120000};
            await routeStore('set',packet).catch(()=>{});
            const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
            const screen=clients.filter(homeClient).sort((a,b)=>Number(b.focused)-Number(a.focused))[0];
            if(screen){
                screen.postMessage(packet);
                await screen.focus().catch(()=>{});
            }else{
                const opened=await self.clients.openWindow(url.href);
                if(homeClient(opened))opened.postMessage(packet);
            }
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
        const existing = windows.find(client => { const u = new URL(client.url); return u.origin === target.origin && u.pathname === target.pathname; });
        if (!recorded) {
            // Without a durable receipt, an iOS restart could lose BOTH the query and the in-memory veto.
            // Only focus an already explicit letter/maintenance document; never cold-open an ambiguous URL.
            const letter = windows.find(client => {
                const u = new URL(client.url);
                return u.origin === target.origin && u.pathname === target.pathname &&
                    (u.searchParams.has('notice') || u.searchParams.has('an-return') ||
                        ['notice', 'maintenance'].includes(u.searchParams.get('entry')));
            });
            if (letter) { await letter.focus(); event.notification.close(); }
            return;
        }
        event.notification.close();
        let landed = existing ? await existing.navigate(target.href) : await self.clients.openWindow(target.href);
        // Repair only a known letter client when the browser drops the destination parameters.
        // Never navigate a returned chat client or create a second window as a retry.
        if (landed?.url === entryPage.href) landed = await landed.navigate(target.href);
        if (existing) await existing.focus();
        if (landed?.url === target.href) await forgetDeliveries([key]).catch(() => {});
    })());
});
