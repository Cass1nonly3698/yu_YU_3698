// Runs once for a new entry document. Returning to a suspended page never starts a new decision.
(() => {
    'use strict';
    const root = document.documentElement;
    const url = new URL(location.href);
    // Old installed icons and notification launches can both arrive here.
    // The test form is opt-in in the HTML itself; timeouts must never reveal it.
    const maintenance = url.searchParams.get('entry') === 'maintenance';
    const notice = url.searchParams.get('entry') === 'notice' || url.searchParams.has('notice');
    function reveal(id) { document.getElementById(id)?.removeAttribute('hidden'); }
    function showLetter() { reveal('entry-content'); }
    if (maintenance || notice) showLetter();
    if (maintenance) {
        reveal('entry-settings');
        reveal('entry-footer');
        document.getElementById('entry-maintenance')?.setAttribute('hidden', '');
    }
    const controller = navigator.serviceWorker?.controller;
    const expected = new URL('sw-push-v3.js', url).href;
    if (controller?.scriptURL === expected && url.searchParams.get('entry') === 'notice') {
        try { controller.postMessage({type:'an-entry-delivered-v1'}); } catch (_) { /* Letter remains usable. */ }
    }
    try{
    const bareStart = new URL('push-test.html',url);
    if(window.top===window&&url.href===bareStart.href&&
        (navigator.standalone===true||matchMedia('(display-mode: standalone)').matches)&&
        localStorage.getItem('ChantAccess:'+new URL('./',url).pathname+':owner')){
        const r=indexedDB.open('ShoreChantClick:'+new URL('index.html',url).pathname,1);
        r.onupgradeneeded=()=>r.result.createObjectStore('clicks');
        r.onsuccess=()=>{
            const db=r.result,q=db.transaction('clicks').objectStore('clicks').get('latest');
            q.onsuccess=()=>{
                const p=q.result;
                if(!p?.client&&p?.until>Date.now()&&/^[0-9a-f-]{36}$/i.test(p.chantLetter)&&location.href===url.href)
                    location.replace(new URL('index.html',url).href);
            };
            db.close();
        };
    }
    }catch{/* Restricted storage must not interrupt ordinary startup. */}
    const nav = performance.getEntriesByType('navigation')[0];
    const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
    // Some engines count their initial about:blank entry. It is not a previous app page.
    const firstPage = history.length === 1 ||
        (window.navigation?.currentEntry?.index === 0 && !window.navigation.canGoBack);
    if (!root.hasAttribute('data-direct-home') || window.top !== window || !standalone ||
        document.visibilityState !== 'visible' || document.referrer || !firstPage ||
        nav?.type !== 'navigate' || url.href !== new URL('push-test.html', url).href ||
        controller?.scriptURL !== expected || controller.state !== 'activated') {
        root.removeAttribute('data-direct-home');
        return;
    }

    window.anHomeEntry = new Promise(resolve => {
        const channel = new MessageChannel();
        let finished = false;
        let navigating = false;
        let registration;
        function compatible() {
            return registration?.scope === new URL('./', url).href && registration.active === controller &&
                !registration.installing && !registration.waiting && navigator.serviceWorker.controller === controller;
        }
        function finish(event) {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            channel.port1.close();
            window.removeEventListener('pointerdown', finish, true);
            window.removeEventListener('keydown', finish, true);
            root.removeAttribute('data-direct-home');
            document.removeEventListener('visibilitychange', visibilityChanged);
            window.removeEventListener('pagehide', finish);
            navigator.serviceWorker.removeEventListener('controllerchange', finish);
            resolve(navigating && (event?.type === 'pagehide' || document.hidden) ? 'leaving' : 'stay');
        }
        function visibilityChanged() { if (document.hidden) finish(); }
        const timer = setTimeout(finish, 800);
        window.addEventListener('pointerdown', finish, true);
        window.addEventListener('keydown', finish, true);
        window.addEventListener('pagehide', finish, {once:true});
        document.addEventListener('visibilitychange', visibilityChanged);
        navigator.serviceWorker.addEventListener('controllerchange', finish);
        channel.port1.onmessage = ({data}) => {
            if (finished || navigating) return;
            if (data?.version !== 1 || data.home !== true || !Array.isArray(data.keys) || data.keys.length ||
                document.hidden || !compatible()) {
                if (data?.version === 1 && Array.isArray(data.keys) && data.keys.length) {
                    showLetter();
                    document.querySelector('nav a[href]')?.addEventListener('click', event => {
                        if (event.isTrusted) controller.postMessage({type:'an-entry-manual-v1', keys:data.keys});
                    }, {once:true});
                }
                finish();
                return;
            }
            navigating = true;
            try { location.replace(new URL('index.html', url).href); } catch (_) { finish(); }
        };
        // Worker URLs are the same across releases. Only the controlling, active worker can attest.
        navigator.serviceWorker.getRegistration(url.href).then(current => {
            registration = current;
            if (finished) return;
            if (!compatible()) return finish();
            controller.postMessage({type:'an-entry-probe-v1'}, [channel.port2]);
        }).catch(finish);
    });
})();
