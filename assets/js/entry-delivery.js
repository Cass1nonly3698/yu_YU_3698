// Worker-only receipt book. Keys are random navigation nonces, never notification or device IDs.
// Commit before opening a window so a worker restart cannot turn a lost deep link into a home launch.
async function deliveryReceipts(mode, operation, create = false) {
    const db = await new Promise((resolve, reject) => {
        let stopped = false;
        let absent = false;
        function fail() {
            stopped = true;
            clearTimeout(timer);
            reject(new Error('Delivery store unavailable'));
        }
        const timer = setTimeout(fail, 600);
        const request = indexedDB.open('AnEntryDeliveryV1:' + new URL(self.registration.scope).pathname, 1);
        request.onupgradeneeded = event => {
            if (create) request.result.createObjectStore('pending');
            else {
                absent = event.oldVersion === 0;
                request.transaction.abort();
            }
        };
        request.onsuccess = () => {
            clearTimeout(timer);
            if (stopped) request.result.close();
            else resolve(request.result);
        };
        request.onblocked = fail;
        request.onerror = () => {
            if (!absent || stopped) return fail();
            clearTimeout(timer);
            resolve(null);
        };
    });
    if (!db) return [];
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction('pending', mode);
            const request = operation(tx.objectStore('pending'));
            const timer = setTimeout(() => {
                try { tx.abort(); } catch (_) { /* May already have committed. */ }
                reject(new Error('Delivery receipt timed out'));
            }, 600);
            tx.oncomplete = () => { clearTimeout(timer); resolve(request?.result); };
            tx.onabort = tx.onerror = () => { clearTimeout(timer); reject(tx.error); };
        });
    } finally { db.close(); }
}

const entryPage = new URL('push-test.html', self.registration.scope);
const deliveryNonce = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const unrecordedClicks = new Set();
let clickSequence = 0;

function forgetDeliveries(keys) {
    return deliveryReceipts('readwrite', store => { for (const key of keys) store.delete(key); })
        .then(() => { for (const key of keys) unrecordedClicks.delete(key); });
}

self.addEventListener('message', event => {
    const client = event.source;
    if (client?.type !== 'window' || !client.url) return;
    const url = new URL(client.url);
    if (url.origin !== entryPage.origin || url.pathname !== entryPage.pathname) return;
    const command = event.data?.type;
    if (command === 'an-entry-delivered-v1' && url.searchParams.get('entry') === 'notice') {
        const key = url.searchParams.get('delivery');
        if (deliveryNonce.test(key)) event.waitUntil(forgetDeliveries([key]).catch(() => {}));
        return;
    }
    if (url.href !== entryPage.href) return;
    if (command === 'an-entry-manual-v1' && Array.isArray(event.data.keys)) {
        // A manual exit only acknowledges the receipts this page actually saw.
        const keys = event.data.keys.filter(key => typeof key === 'string' && deliveryNonce.test(key));
        event.waitUntil(forgetDeliveries(keys).catch(() => {}));
    }
    if (command !== 'an-entry-probe-v1' || !event.ports[0]) return;
    const port = event.ports[0];
    event.waitUntil((async () => {
        try {
            const sequence = clickSequence;
            const stored = await deliveryReceipts('readonly', store => store.getAllKeys());
            const keys = [...new Set([...stored, ...unrecordedClicks])];
            port.postMessage({version:1, home:keys.length === 0 && sequence === clickSequence, keys});
        } catch (_) { port.postMessage({version:1, home:false}); }
    })());
});
