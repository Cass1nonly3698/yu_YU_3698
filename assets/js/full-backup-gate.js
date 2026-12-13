/* Loaded before application initialization; never touches push identity. */
(function () {
    'use strict';
    const pending = 'rp_hub_full_backup_pending_v1', lockName = 'rp-hub-local-data-v1';
    const redirect = () => location.replace(new URL('full-backup.html?recovery=1', location.href).href);
    const blocked = () => { try { return !!localStorage.getItem(pending); } catch (_) { return true; } };
    if (blocked()) redirect();
    let release, started = false, borrowing=false, reload=false, departed=false;
    function hold(mount){
        navigator.locks.request(lockName, { mode: 'shared' }, async () => {
            if(departed)return;
            if(blocked()) return redirect();
            const lifetime=new Promise(resolve=>{release=resolve});
            mount?.();
            await lifetime;
        }).catch(()=>{document.body.textContent='资料锁初始化失败，请关闭其他窗口后重开。'});
    }
    // Queue the tool's exclusive section and our next shared lease before yielding the old
    // lease. A second live window still prevents entry, and closing a frame cannot steal it.
    async function borrow(frame,operation,restore){
        if(!release||borrowing||blocked()||reload||departed||
           frame!==document.querySelector('dialog[data-home-tool="backup"] iframe')||
           frame.contentDocument?.URL!==new URL('full-backup.html',location.href).href)
            return operation(null);
        borrowing=true;
        const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),1600);
        const previous=release;release=null;
        const waiting=navigator.locks.request(lockName,{mode:'exclusive',signal:abort.signal},async lock=>{
            clearTimeout(timer);
            if(departed||!frame.isConnected||blocked()||window.RPHubStorage?.writesArePaused?.())return operation(null);
            if(restore)window.RPHubStorage?.setWritesPaused(true);
            try{
                const result=await operation(lock);
                if(restore&&result?.status==='verified')reload=true;
                return result;
            }finally{
                if(restore&&!reload&&!blocked())window.RPHubStorage?.setWritesPaused(false);
            }
        });
        hold();previous();
        try{return await waiting}
        catch(e){if(e?.name==='AbortError'&&abort.signal.aborted)return operation(null);throw e}
        finally{clearTimeout(timer);borrowing=false;if(blocked())redirect()}
    }
    window.addEventListener('pagehide', () => {departed=true;release?.()}, { once: true });
    window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
    window.addEventListener('storage', event => { if (event.key === pending && event.newValue && !borrowing && blocked()) redirect(); });
    window.RPHubBackupGate = Object.freeze({
        borrow, needsReload:()=>reload||blocked(),
        start(mount) {
            if (started) return;
            started = true;
            if (blocked()) return redirect();
            if (!navigator.locks?.request) return mount(); // Existing chat still works; the tool will refuse unsafe restoration.
            hold(mount);
        }
    });
})();
