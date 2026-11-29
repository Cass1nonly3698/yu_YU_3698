/* Synthetic fixtures, fresh IndexedDB and no outbound requests. */
const { chromium, webkit } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const baseline = process.env.RP_HUB_OPENING_BASELINE;
const siteRoot = baseline ? path.resolve(baseline) : root;
const out = process.env.RP_HUB_OPENING_OUTPUT || path.join(root, 'test-results/local-opening');
const origin = 'https://local-opening-test.invalid';
const vendors = {
    'https://unpkg.com/vue@3/dist/vue.global.prod.js': 'vue.js',
    'https://cdn.jsdelivr.net/npm/marked/marked.min.js': 'marked.js',
    'https://cdn.jsdelivr.net/npm/dompurify@3.0.6/dist/purify.min.js': 'purify.js',
    'https://cdn.jsdelivr.net/npm/sortablejs@latest/Sortable.min.js': 'sortable.js'
};
const types = {
    '.js':'application/javascript', '.css':'text/css', '.html':'text/html',
    '.webp':'image/webp', '.png':'image/png', '.jpg':'image/jpeg'
};
const mediaName = 'RPHubLocalOpening';
const mediaKey = '/';
const deadline = 12000;

function createFixture(tmp, name, seconds, color = 'teal') {
    const file = path.join(tmp, name + '.mp4');
    execFileSync(process.env.RP_HUB_FFMPEG || 'ffmpeg', [
        '-v', 'error', '-f', 'lavfi', '-i', `color=c=${color}:s=180x240:r=30:d=${seconds}`,
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-profile:v', 'main', '-an',
        '-movflags', '+faststart', file
    ]);
    return fs.readFile(file);
}

async function inBrowser(mode, fn, record = false) {
    if (process.env.RP_HUB_OPENING_CASES && !process.env.RP_HUB_OPENING_CASES.split(',').includes(mode)) return;
    const browser = await (process.env.RP_HUB_OPENING_ENGINE === 'webkit' ? webkit : chromium).launch({
        timeout:15000,
        ...(process.env.RP_HUB_OPENING_ENGINE === 'webkit' ? {} : {
        ...(process.env.RP_HUB_CHROMIUM ? { executablePath:process.env.RP_HUB_CHROMIUM } : {}),
        args:['--single-process','--no-zygote','--disable-crash-reporter'] })
    });
    try {
        const viewport = { width:390, height:844 };
        const context = await browser.newContext({
            viewport, serviceWorkers:'block', reducedMotion: mode === 'reduced' ? 'reduce' : 'no-preference',
            ...(record ? { recordVideo:{ dir:out, size:viewport } } : {})
        });
        await context.route('**/*', async route => {
            const url = new URL(route.request().url());
            if (mode === 'slow-head' && url.hostname === 'unpkg.com') await new Promise(resolve => setTimeout(resolve, 5400));
            if (vendors[url.href]) {
                const body = await fs.readFile(path.join(process.env.RP_HUB_VENDOR_DIR, vendors[url.href]));
                return route.fulfill({ contentType:types['.js'], body });
            }
            if (url.origin === 'https://cdn.tailwindcss.com') {
                const body = await fs.readFile(process.env.RP_HUB_TAILWIND);
                return route.fulfill({ contentType:types['.js'], body });
            }
            if (url.origin !== origin) return route.fulfill({ status:204 });
            if (url.pathname === '/seed') return route.fulfill({ contentType:types['.html'], body:'<!doctype html><title>Synthetic QA</title>' });

            if (mode === 'slow-startup' && url.pathname === '/assets/js/local-opening.js') {
                await new Promise(resolve => setTimeout(resolve, 650));
            }
            if (url.pathname === '/assets/js/local-opening.js') {
                if (mode === 'settings-slow' || mode === 'settings-skip') await new Promise(resolve => setTimeout(resolve, 5400));
                if (mode === 'settings-failed') return route.fulfill({status:404,body:''});
                if (mode === 'cpu-after-frame') await new Promise(resolve => setTimeout(resolve, 500));
            }
            if (url.pathname === '/assets/js/app.js') {
                if (mode === 'slow-app-network') await new Promise(resolve => setTimeout(resolve, 5400));
                if (mode === 'monitor-bound') return route.fulfill({contentType:types['.js'],body:''});
            }
            const file = path.resolve(siteRoot, '.' + url.pathname);
            assert.ok(file.startsWith(siteRoot + path.sep));
            try {
                let body = await fs.readFile(file);
                if (mode === 'prepare-clock' && url.pathname === '/index.html') {
                    body = Buffer.from(body.toString().replace('    if (globalThis.indexedDB) startOpening(overlay)',
                        '    { const stop=performance.now()+2200; while(performance.now()<stop){} }\n    if (globalThis.indexedDB) startOpening(overlay)'));
                }
                return route.fulfill({ contentType:types[path.extname(file)] || 'application/octet-stream', body });
            } catch (_) {
                return route.fulfill({ status:404 });
            }
        });
        const errors = [];
        const page = await context.newPage();
        page.setDefaultTimeout(deadline);
        page.on('pageerror', error => errors.push(error.message));
        await page.addInitScript(({ mode, mediaName }) => {
            window.qaOpening = { started:0, ended:0, fade:0, opened:0, startsInMs:[], quota:false, emptyVisible:false };
            window.qaOpening.revoked = 0;
            const revoke = URL.revokeObjectURL.bind(URL);
            URL.revokeObjectURL = url => { window.qaOpening.revoked++; revoke(url); };
            if (mode === 'no-observer') Object.defineProperty(window,'PerformanceObserver',{configurable:true,value:undefined});
            const later = window.setTimeout.bind(window);
            window.setTimeout = (callback, delay, ...args) => {
                const player = document.querySelector('#local-opening.is-playing video');
                if (mode.startsWith('watchdog-') && player && Math.abs(delay - (player.duration * 1000 + 650)) < 1) window.qaPlaybackWatchdog = callback;
                return later(callback,delay,...args);
            };
            const storeOpen = indexedDB.open.bind(indexedDB);
            indexedDB.open = (name, ...args) => {
                if (name === mediaName) { window.qaOpening.opened++; if (mode === 'idb-failure' && location.pathname === '/index.html') throw new DOMException('Synthetic media read failure','UnknownError'); }
                const request = storeOpen(name, ...args);
                if (mode === 'hung-idb' && name === mediaName && location.pathname === '/index.html') {
                    const setSuccess = Object.getOwnPropertyDescriptor(IDBRequest.prototype,'onsuccess').set;
                    Object.defineProperty(request,'onsuccess',{set(handler){setSuccess.call(request,()=>request.result.close());}});
                }
                return request;
            };
            window.qaOpening.mediaWrites = 0;
            const nativePut = IDBObjectStore.prototype.put;
            IDBObjectStore.prototype.put = function (...args) {
                if (this.transaction.db.name === mediaName) window.qaOpening.mediaWrites++;
                if (this.transaction.db.name === mediaName && window.qaOpening.quota) {
                    throw new DOMException('Synthetic write quota', 'QuotaExceededError');
                }
                return nativePut.apply(this, args);
            };
            const play = HTMLMediaElement.prototype.play;
            HTMLMediaElement.prototype.play = function (...args) {
                if (this.closest('#local-opening')) {
                    window.qaOpening.started++;
                    if (mode === 'denied') return Promise.reject(new DOMException('Simulated autoplay failure', 'NotAllowedError'));
                    if (mode === 'late') return new Promise(() => {});
                    if (mode === 'slow-decode') return new Promise(resolve => setTimeout(resolve, 700)).then(() => play.apply(this, args));
                }
                return play.apply(this, args);
            };
            if (mode === 'no-frame-callback') {
                HTMLVideoElement.prototype.requestVideoFrameCallback = () => 1;
            }
            if (['slow-startup', 'slow-chat', 'hung-chat'].includes(mode)) {
                const read = IDBObjectStore.prototype.get;
                const setSuccess = Object.getOwnPropertyDescriptor(IDBRequest.prototype, 'onsuccess').set;
                IDBObjectStore.prototype.get = function (key) {
                    const request = read.call(this, key);
                    if (this.transaction.db.name === 'RPHubDB'
                        && (key === 'rp_hub_characters' || key === 'rp_hub_chat_char-a')) {
                        Object.defineProperty(request, 'onsuccess', {
                            set(handler) {
                                setSuccess.call(request, event => setTimeout(() => handler.call(request, event),
                                    mode === 'hung-chat' ? 4500 : mode === 'slow-chat' ? 1900 : 900));
                            }
                        });
                    }
                    return request;
                };
                requestAnimationFrame(function observeEmptyState() {
                    if (document.querySelector('#app:not([v-cloak]) .chat-empty')?.getClientRects().length) {
                        window.qaOpening.emptyVisible = true;
                    }
                    if (!performance.getEntriesByName('rphub-chat-startup-ready').length) requestAnimationFrame(observeEmptyState);
                });
            }
            if (mode === 'slow-idb' || mode === 'late-idb') {
                const setComplete = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, 'oncomplete').set;
                Object.defineProperty(IDBTransaction.prototype, 'oncomplete', {
                    configurable:true,
                    set(handler) {
                        const tx = this;
                        setComplete.call(tx, tx.db.name === mediaName && tx.mode === 'readonly'
                            ? event => setTimeout(() => handler.call(tx, event), mode === 'late-idb' ? 2300 : 700)
                            : handler);
                    }
                });
            }
            if (mode === 'hidden-start' && location.pathname === '/index.html') {
                Object.defineProperty(document, 'visibilityState', { configurable:true, value:'hidden' });
                setTimeout(() => {
                    delete document.visibilityState;
                    document.dispatchEvent(new Event('visibilitychange'));
                }, 600);
            }
            document.addEventListener('ended', event => {
                if (event.target.closest('#local-opening')) window.qaOpening.ended++;
            }, true);
            const observer = new MutationObserver(rows => {
                for (const row of rows) {
                    const node = row.target;
                    if (node.id !== 'local-opening' || row.attributeName !== 'class') continue;
                    if (node.classList.contains('is-playing') && !node.classList.contains('is-fading')) {
                        const start = Number(node.dataset.startedAt ?? (Number(node.dataset.deadline) - 400));
                        window.qaOpening.startsInMs.push(performance.now() - start);
                        if (mode === 'cpu-after-frame' && !window.qaOpening.cpuInjected) {
                            window.qaOpening.cpuInjected = true;
                            later(() => { const stop=performance.now()+5400; while(performance.now()<stop){} }, 50);
                        }
                    }
                    if (node.classList.contains('is-fading')) window.qaOpening.fade++;
                }
            });
            observer.observe(document, {attributes:true, attributeFilter:['class'], subtree:true});
        }, { mode, mediaName });
        const result = await fn(page);
        assert.deepEqual(errors, []);
        await context.close();
        return result;
    } finally {
        await browser.close();
    }
}

async function seed(page, video, { corrupt = false, recovery = false } = {}) {
    await page.goto(origin + '/seed');
    await page.addScriptTag({ path:path.join(root, 'tests/fixtures/full-backup-fixture.js') });
    await page.evaluate(async ({ base64, mediaName, mediaKey, corrupt, recovery }) => {
        async function insert(name, table, fill) {
            const db = await new Promise((resolve, reject) => {
                const request = indexedDB.open(name, 1);
                request.onupgradeneeded = () => request.result.createObjectStore(table);
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });
            await new Promise((resolve, reject) => {
                const tx = db.transaction(table, 'readwrite');
                fill(tx.objectStore(table));
                tx.oncomplete = resolve;
                tx.onabort = () => reject(tx.error);
            });
            db.close();
        }
        const fixture = makeFullBackupFixture();
        const row = key => fixture.records.find(item => item.key === key).value;
        row('rp_hub_branches_char-a').activeBranchId = 'main';
        Object.assign(row('rp_hub_settings'), { imageGenKey:'', apiKey:'', apiProviderKeys:{} });
        row('rp_hub_characters').forEach(character => { character.avatar = ''; });
        for (const item of fixture.records.filter(record => record.key.startsWith('rp_hub_chat_') && Array.isArray(record.value))) {
            for (const message of item.value) {
                delete message.imageAttachments;
                delete message.reasoning;
                delete message.toolCalls;
            }
        }
        row('rp_hub_chat_char-a')[0].content = '今天想在海边多坐一会儿。';
        row('rp_hub_chat_char-a')[1].content = '好，等这一阵浪退下去。';
        await insert('RPHubDB', 'store', store => {
            for (const record of fixture.records) store.put(record.value, record.key);
        });
        localStorage.setItem('roleplay_hub_update_id', '10226');
        if (base64 || corrupt) {
            const bytes = corrupt ? new Uint8Array(12) : Uint8Array.from(atob(base64), char => char.charCodeAt(0));
            const blob = new Blob([bytes], { type:'video/mp4' });
            await insert(mediaName, 'media', store => store.put({ version:1, blob, duration:3.03 }, mediaKey));
        }
        if (recovery) localStorage.setItem('rp_hub_full_backup_pending_v1', 'synthetic-pending-marker');
    }, { base64:video?.toString('base64'), mediaName, mediaKey, corrupt, recovery });
}

async function chatReady(page) {
    await page.waitForFunction(() => {
        const app = document.querySelector('#app')?.__vue_app__?._container?._vnode?.component?.proxy;
        return app?.currentCharacter?.uuid === 'char-a' && app.chatHistory?.length === 2;
    }, null, { timeout:deadline });
}

async function openPage(page) {
    await page.goto(origin + '/index.html', { waitUntil:'domcontentloaded', timeout:deadline });
    await chatReady(page);
}

const traces = page => page.evaluate(() => window.qaOpening);
const opening = page => page.locator('#local-opening');
const hide = page => page.waitForFunction(() => document.querySelector('#local-opening').hidden
    && !document.querySelector('#local-opening video').hasAttribute('src'), null, { timeout:deadline });
const visibleVideo = page => page.waitForFunction(() => document.querySelector('#local-opening').classList.contains('is-playing'),
    null, { timeout:deadline });

async function settings(page) {
    await page.evaluate(() => {
        document.querySelector('#app').__vue_app__._container._vnode.component.proxy.currentView = 'settings';
    });
    await page.getByRole('button', { name:'设置本机开场视频' }).click({ timeout:deadline });
    return page.getByRole('dialog', { name:'本机开场视频' });
}

async function status(dialog, pattern) {
    await dialog.getByRole('status').filter({ hasText:pattern }).waitFor({timeout:deadline});
}

async function select(dialog, buffer, mimeType = 'video/mp4') {
    await dialog.locator('input[type=file]').setInputFiles({ name:'synthetic.mp4', mimeType, buffer });
}

async function testSettings(clips, pass) {
    await inBrowser('settings', async page => {
        await seed(page);
        await openPage(page);
        await hide(page);
        assert.equal(await page.locator('.entry-transition-book').count(), 0);
        assert.equal((await traces(page)).started, 0);
        assert.equal(await page.evaluate(async name => (await indexedDB.databases()).some(db => db.name === name), mediaName), false);
        pass.push('missing media skips animation and does not create a media database');

        let dialog = await settings(page);
        await status(dialog, '尚未设置');
        await select(dialog, clips.normal, 'application/octet-stream');
        await status(dialog, '已保存在本机');
        assert.equal(await dialog.getByRole('button', { name:'替换视频' }).isEnabled(), true);
        await page.screenshot({ path:path.join(out, 'settings-local-opening.png') });

        await select(dialog, Buffer.from('not mp4'));
        await status(dialog, '请选择 MP4');
        await select(dialog, Buffer.alloc(5 * 1024 * 1024 + 1));
        await status(dialog, '超过 5 MiB');
        await select(dialog, clips.long);
        await status(dialog, '5 秒以内');
        const truncated = clips.normal.subarray(0, 64);
        await select(dialog, truncated);
        await status(dialog, '无法解码');
        pass.push('rejects non-MP4, corrupt MP4, oversize and longer-than-five-second files before replacing');

        await dialog.getByRole('button', { name:'预览' }).click();
        await page.waitForFunction(() => {
            const video = document.querySelector('.local-opening-settings__preview');
            return !video.hidden && video.currentTime > 0.12 && video.muted && !video.loop;
        }, null, { timeout:deadline });
        assert.ok(Math.abs(await dialog.locator('video').evaluate(video => video.duration) - 3.03) < 0.06);
        await dialog.getByRole('button', { name:'关闭' }).click();
        await page.waitForFunction(() => !document.querySelector('.local-opening-settings__preview').hasAttribute('src'),
            null, { timeout:deadline });
        pass.push('settings import and silent preview work and the blob URL is released on close');

        dialog = await settings(page);
        await status(dialog, '已设置本机');
        await select(dialog, clips.exactLimits);
        await status(dialog, '已保存在本机');
        await page.evaluate(() => { window.qaOpening.quota = true; });
        await select(dialog, clips.normal);
        await status(dialog, '本机存储空间不足');
        await dialog.getByRole('button', { name:'预览' }).click();
        await page.waitForFunction(() => document.querySelector('.local-opening-settings__preview').duration === 5,
            null, { timeout:deadline });
        await page.evaluate(() => { window.qaOpening.quota = false; });
        pass.push('accepts exactly 5 MiB / 5 seconds and preserves the old clip when replacement fails on quota');

        await select(dialog, clips.replacement);
        await status(dialog, '已保存在本机');
        await dialog.getByRole('button', { name:'关闭' }).click();
        await page.reload({ waitUntil:'domcontentloaded', timeout:deadline });
        await visibleVideo(page);
        assert.equal(await opening(page).locator('video').evaluate(video => video.duration), 1);
        await hide(page);
        pass.push('successful replacement survives document reload');

        dialog = await settings(page);
        await status(dialog, '已设置本机');
        page.once('dialog', confirmation => confirmation.dismiss());
        await dialog.getByRole('button', { name:'移除' }).click();
        assert.equal(await dialog.getByRole('button', { name:'预览' }).isEnabled(), true);
        page.once('dialog', confirmation => confirmation.accept());
        await dialog.getByRole('button', { name:'移除' }).click();
        await status(dialog, '已移除');
        await dialog.getByRole('button', { name:'关闭' }).click();
        await page.reload({ waitUntil:'domcontentloaded', timeout:deadline });
        await chatReady(page);
        await hide(page);
        assert.equal((await traces(page)).started, 0);
        pass.push('cancelled removal preserves the clip; confirmed removal persists and disables the opening');
    });
}

async function testPlayback(clips, pass) {
    const normal = await inBrowser('normal', async page => {
        await seed(page, clips.normal);
        await openPage(page);
        await visibleVideo(page);
        const style = await opening(page).evaluate(root => {
            const layer = getComputedStyle(root);
            const video = root.querySelector('video');
            return { color:layer.backgroundColor, pointer:layer.pointerEvents, fit:getComputedStyle(video).objectFit,
                width:root.getBoundingClientRect().width, muted:video.muted, loop:video.loop, inline:video.playsInline };
        });
        assert.deepEqual(style, { color:'rgb(17, 44, 66)', pointer:'none', fit:'contain', width:390, muted:true, loop:false, inline:true });
        await hide(page);
        const trace = await traces(page);
        assert.equal(trace.started, 1);
        assert.equal(trace.ended, 1);
        assert.equal(trace.fade, 1);
        assert.equal(trace.startsInMs.length, 1);
        assert.ok(trace.startsInMs[0] <= 1830);
        pass.push('first frame appears within the budget; the muted, proportionally contained video ends and fades once');

        const branches = await page.evaluate(async () => {
            const app = document.querySelector('#app').__vue_app__._container._vnode.component.proxy;
            const start = app.activeStoryBranchId;
            await app.switchStoryBranch('side', { notify:false });
            const side = app.activeStoryBranchId;
            await app.switchStoryBranch('main', { notify:false });
            window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted:false }));
            document.dispatchEvent(new Event('visibilitychange'));
            return [start, side, app.activeStoryBranchId];
        });
        assert.deepEqual(branches, ['main','side','main']);
        assert.equal((await traces(page)).started, 1);
        pass.push('main/side/main switching and ordinary foreground events never replay the video');
        return trace;
    });
    for (const mode of ['denied', 'late', 'corrupt', 'reduced']) {
        await inBrowser(mode, async page => {
            await seed(page, clips.normal, { corrupt:mode === 'corrupt' });
            await openPage(page);
            await hide(page);
            const trace = await traces(page);
            assert.equal(trace.startsInMs.length, 0);
            assert.equal(trace.fade, 0);
            assert.equal(trace.started, mode === 'reduced' ? 0 : 1);
            if (mode === 'reduced') assert.equal(trace.opened, 0);
            if (mode === 'denied' || mode === 'late') {
                const dialog = await settings(page);
                await dialog.getByText('本次开场诊断', { exact:true }).click();
                const report = await dialog.locator('[data-opening-diagnosis]').filter({ hasText:/chat-ready \d+/ }).textContent();
                assert.match(report, mode === 'denied' ? /浏览器拒绝启动视频[\s\S]*NotAllowedError/ : /视频首帧超时/);
                assert.match(report, /chat-ready \d+/);
            }
            pass.push('chat still mounts with no visible opening: ' + mode);
        });
    }

    await inBrowser('hidden-start', async page => {
        await seed(page, clips.normal);
        await openPage(page);
        if (await page.evaluate(() => document.visibilityState === 'hidden')) {
            assert.equal((await traces(page)).started, 0);
        }
        await visibleVideo(page);
        assert.equal((await traces(page)).started, 1);
        pass.push('initially hidden document begins playback after it becomes visible');
    });

    await inBrowser('background', async page => {
        await seed(page, clips.normal);
        await openPage(page);
        await visibleVideo(page);
        await page.evaluate(() => {
            Object.defineProperty(document, 'visibilityState', { configurable:true, value:'hidden' });
            document.dispatchEvent(new Event('visibilitychange'));
            delete document.visibilityState;
            document.dispatchEvent(new Event('visibilitychange'));
        });
        await hide(page);
        assert.equal((await traces(page)).started, 1);
        pass.push('backgrounding during the video cleans it up without replay on return');
    });

    await inBrowser('paused', async page => {
        await seed(page, clips.normal);
        await openPage(page);
        await visibleVideo(page);
        await opening(page).locator('video').evaluate(video => video.pause());
        await hide(page);
        assert.equal((await traces(page)).fade, 0);
        pass.push('an unexpected playback pause dismisses the opening immediately');
    });

    await inBrowser('stalled', async page => {
        await seed(page, clips.normal);
        await openPage(page);
        await visibleVideo(page);
        await opening(page).locator('video').evaluate(video => video.dispatchEvent(new Event('stalled')));
        await page.waitForTimeout(80);
        assert.equal(await opening(page).evaluate(node => node.hidden), false);
        await hide(page);
        assert.equal((await traces(page)).ended, 1);
        pass.push('a transient stalled event does not prematurely dismiss playable video');
    });

    await inBrowser('recovery', async page => {
        await seed(page, clips.normal, { recovery:true });
        await page.goto(origin + '/index.html', { waitUntil:'commit', timeout:deadline }).catch(error => {
            if (!String(error).includes('ERR_ABORTED')) throw error;
        });
        await page.waitForURL('**/full-backup.html?recovery=1', { timeout:deadline });
        assert.equal(await page.evaluate(() => !!window.RPHubStorage), false);
        assert.equal((await traces(page)).started, 0);
        pass.push('pending restore still goes directly to the recovery gate');
    });
    return normal;
}

async function testStartupFromPush(clip, pass) {
    await inBrowser('slow-startup', async page => {
        await seed(page, clip);
        await page.goto(origin + '/push-test.html');
        await page.getByRole('link', { name:/回小家/ }).click();
        await page.waitForURL('**/index.html', { timeout:deadline });
        if (baseline) {
            await chatReady(page);
            const trace = await traces(page);
            assert.equal(trace.started, 0);
            assert.equal(trace.emptyVisible, true);
            await fs.writeFile(path.join(out, 'startup-reproduction.json'), JSON.stringify(trace, null, 2) + '\n');
            return;
        }
        await visibleVideo(page);
        assert.equal(await page.evaluate(() => performance.getEntriesByName('rphub-chat-startup-ready').length), 0);
        await chatReady(page);
        assert.equal((await traces(page)).emptyVisible, false);
        assert.equal((await traces(page)).ended, 0);
        await hide(page);
        assert.equal((await traces(page)).ended, 1);
        const dialog = await settings(page);
        await dialog.getByText('本次开场诊断', { exact:true }).click();
        const report = await dialog.locator('[data-opening-diagnosis]').filter({ hasText:/chat-ready \d+/ }).textContent();
        assert.match(report, /已播放[\s\S]*idb-result[\s\S]*play-accepted[\s\S]*first-frame[\s\S]*chat-ready \d+/);
        await fs.writeFile(path.join(out, 'startup-timeline.txt'), report + '\n');
        pass.push('push page navigation with a delayed script and chat reads plays without a false empty state');
    });
}

async function testStartupRaces(clip, pass) {
    for (const mode of ['no-frame-callback', 'slow-idb', 'slow-decode', 'late-idb', 'slow-chat', 'hung-chat']) {
        await inBrowser(mode, async page => {
            await seed(page, clip);
            await page.goto(origin + '/index.html', { waitUntil:'domcontentloaded', timeout:deadline });
            if (mode === 'late-idb') {
                await hide(page);
                await page.waitForTimeout(2500);
                assert.equal((await traces(page)).started, 0);
            } else {
                await visibleVideo(page);
                if (mode === 'slow-chat' || mode === 'hung-chat') {
                    await page.waitForFunction(() => window.qaOpening.ended === 1);
                    assert.equal((await traces(page)).fade, 0);
                    if (mode === 'slow-chat') await chatReady(page);
                }
                await hide(page);
                assert.equal((await traces(page)).ended, 1);
            }
            await chatReady(page);
            assert.equal((await traces(page)).emptyVisible, false);
            const dialog = await settings(page);
            await dialog.getByText('本次开场诊断', { exact:true }).click();
            const report = await dialog.locator('[data-opening-diagnosis]').filter({hasText:/chat-ready \d+/}).textContent();
            if (mode === 'late-idb') assert.match(report, /读取视频超时/);
            else assert.match(report, /已播放/);
            if (mode === 'slow-chat') {
                assert.match(report, /handoff-wait/);
                assert.doesNotMatch(report, /handoff-timeout/);
            }
            if (mode === 'hung-chat') assert.match(report, /handoff-timeout/);
            await fs.writeFile(path.join(out, mode + '-timeline.txt'), report + '\n');
            pass.push('bounded startup and handoff: ' + mode);
        });
    }
    await inBrowser('interaction', async page => {
        await seed(page, clip);
        await openPage(page);
        await visibleVideo(page);
        // Events from scripts do not count as a user skipping the opening.
        await page.locator('#app').dispatchEvent('pointerdown');
        assert.equal(await opening(page).evaluate(node => node.hidden), false);
        await page.locator('#app').click({ position:{x:10,y:300} });
        await hide(page);
        const dialog = await settings(page);
        await dialog.getByText('本次开场诊断', { exact:true }).click();
        assert.match(await dialog.locator('[data-opening-diagnosis]').filter({hasText:/chat-ready \d+/}).textContent(), /操作小家时取消/);
        pass.push('only a trusted interaction in the chat cancels the opening');
    });
}


async function diagnosis(page) {
    const dialog = await settings(page);
    await dialog.getByText('本次开场诊断', {exact:true}).click();
    return {dialog, report:await dialog.locator('[data-opening-diagnosis]').filter({hasText:/诊断 v4[\s\S]*chat-ready \d+/}).textContent()};
}

async function testInlineStartup(clip, pass) {
    for (const mode of ['settings-slow','settings-failed']) {
        await inBrowser(mode,async page => {
            await seed(page,clip);
            await openPage(page);
            await visibleVideo(page);
            await hide(page);
            // Import UI is optional: diagnosis must work while it is unavailable.
            const {dialog, report} = await diagnosis(page);
            assert.match(report,/boot-enter 0[\s\S]*video-prepare-start \d+/);
            assert.match(report,/settings-state (pending|load-error)/);
            assert.equal(await dialog.getByRole('button',{name:'导入视频',exact:true}).isDisabled(),true);
            await dialog.getByRole('button',{name:'关闭',exact:true}).click();
            await hide(page);
            assert.equal((await traces(page)).ended,1);
            assert.equal((await traces(page)).fade,1);
            if (mode === 'settings-slow') {
                await page.waitForFunction(()=>window.RPHubLocalOpening.diagnostics().includes('settings-state ready'));
                const d = await settings(page);
                await status(d,'已设置');
                assert.equal((await traces(page)).started,1);
                assert.equal(await d.getByRole('button',{name:'预览',exact:true}).isEnabled(),true);
                const text = await page.evaluate(()=>RPHubLocalOpening.diagnostics());
                const row = text.split('\n').find(x=>x.startsWith('resource settings'));
                assert.match(row,/response-end [\d-]+.*eval-gap \d+/);
                assert.match(text,/settings-eval-start [5-9]\d{3}/);
                await fs.writeFile(path.join(out,'settings-slow-timeline.txt'),text+'\n');
            }
            pass.push('inline playback and fallback diagnosis survive independent settings: '+mode);
        });
    }
    await inBrowser('settings-slow',async page => {
        await seed(page,clip);await openPage(page);await visibleVideo(page);
        const {dialog} = await diagnosis(page);
        // Keep this dialog open until the delayed module upgrades it in place.
        await status(dialog,'已设置');
        assert.equal(await dialog.locator('details').evaluate(x=>x.open),true);
        await select(dialog,clip);await status(dialog,'已保存在本机');
        assert.equal((await traces(page)).started,1);
        pass.push('a diagnosis dialog opened early upgrades to functioning import settings without restarting the opening');
    });
    await inBrowser('settings-skip',async page=>{
        await seed(page,clip);await openPage(page);await visibleVideo(page);
        await page.locator('#app').click({position:{x:10,y:300}});await hide(page);
        await page.waitForFunction(()=>RPHubLocalOpening.diagnostics().includes('settings-state ready'));
        assert.equal((await traces(page)).started,1);
        assert.match(await page.evaluate(()=>RPHubLocalOpening.diagnostics()),/操作小家时取消/);
        pass.push('trusted skip stays terminal after the delayed settings module arrives');
    });
    for (const mode of ['slow-head','slow-app-network','prepare-clock']) {
        await inBrowser(mode,async page=>{
            await seed(page,clip);
            await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded',timeout:15000});
            await chatReady(page);await hide(page);
            const {report}=await diagnosis(page);assert.match(report,/已播放/);
            assert.equal((await traces(page)).started,1);
            const at = label => Number(report.match(new RegExp('(?:^|\\n)'+label+' (\\d+)'))[1]);
            assert.ok(at('first-frame')-at('video-prepare-start') < 1800);
            assert.ok(Number(report.match(/video-prepare-duration (\d+)/)[1])<1800);
            if(mode==='prepare-clock') assert.ok(at('video-prepare-start')>=2200);
            if(mode==='slow-head') assert.ok(Number(report.match(/navigation · boot-enter (\d+)/)[1])>=5400);
            await fs.writeFile(path.join(out,mode+'-v4-timeline.txt'),report+'\n');
            pass.push('separate prepare clock with unchanged 1800ms budget: '+mode);
        });
    }
    await inBrowser('cpu-after-frame',async page=>{
        await seed(page,clip);
        await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded',timeout:15000});
        await chatReady(page);await hide(page);
        const {report}=await diagnosis(page);
        assert.match(report,/已播放/);assert.doesNotMatch(report,/视频提前结束|播放未及时结束/);
        assert.equal((await traces(page)).fade,1);
        assert.equal((await traces(page)).revoked,1);
        assert.ok(Number(report.match(/main-thread-delay · max (\d+)/)[1])>5000);
        assert.ok(Number(report.match(/resource settings[^\n]*eval-gap (\d+)/)[1])>4000);
        await fs.writeFile(path.join(out,'cpu-after-frame-timeline.txt'),report+'\n');
        pass.push('a 5.4s long task is distinguished from download latency and a completed video fades once');
    });
    for(const mode of ['watchdog-ended','watchdog-timeout']) {
        await inBrowser(mode,async page=>{
            await seed(page,clip);await openPage(page);await visibleVideo(page);
            await page.waitForFunction(()=>typeof window.qaPlaybackWatchdog==='function');
            await page.evaluate(mode=>{
                const video=document.querySelector('#local-opening video');
                if(mode==='watchdog-ended') Object.defineProperty(video,'ended',{configurable:true,get:()=>true});
                window.qaPlaybackWatchdog();
                if(mode==='watchdog-ended') {
                    video.dispatchEvent(new Event('ended'));
                    video.dispatchEvent(new Event('ended'));
                    window.qaPlaybackWatchdog();
                }
            },mode);
            await hide(page);
            const {report}=await diagnosis(page);
            if(mode==='watchdog-ended') {assert.match(report,/已播放[\s\S]*ended-reconciled/);assert.equal((await traces(page)).fade,1);}
            else {assert.match(report,/播放未及时结束/);assert.equal((await traces(page)).fade,0);}
            assert.equal((await traces(page)).revoked,1);
            await page.evaluate(()=>window.qaPlaybackWatchdog());
            assert.equal((await traces(page)).revoked,1);
            pass.push('watchdog/ended competition is idempotent: '+mode);
        });
    }
    for(const mode of ['idb-failure','hung-idb','no-observer']) {
        await inBrowser(mode,async page=>{
            await seed(page,clip);await openPage(page);await hide(page);
            if(mode==='hung-idb') await page.waitForFunction(()=>RPHubLocalOpening.diagnostics().includes('本次开场 · 读取视频超时'));
            const {report}=await diagnosis(page);
            assert.match(report,mode==='idb-failure'?/读取视频失败/:mode==='hung-idb'?/读取视频超时/:/已播放[\s\S]*long-tasks · unavailable/);
            pass.push('independent app initialization and diagnosis: '+mode);
        });
    }
    await inBrowser('normal',async page=>{
        await seed(page,clip);await openPage(page);await hide(page);
        const before=await page.evaluate(async()=>{
            const row=await RPHubLocalOpening.savedMedia();
            return {duration:row.duration,size:row.blob.size,type:row.blob.type,version:row.version,hash:[...new Uint8Array(await crypto.subtle.digest('SHA-256',await row.blob.arrayBuffer()))].map(x=>x.toString(16).padStart(2,'0')).join('')};
        });
        await page.addScriptTag({path:path.join(root,'assets/js/local-opening.js')});
        const core=await page.locator('#local-opening-core').textContent();
        await page.addScriptTag({content:core});
        const after=await page.evaluate(async()=>{
            const row=await RPHubLocalOpening.savedMedia();
            return {duration:row.duration,size:row.blob.size,type:row.blob.type,version:row.version,hash:[...new Uint8Array(await crypto.subtle.digest('SHA-256',await row.blob.arrayBuffer()))].map(x=>x.toString(16).padStart(2,'0')).join('')};
        });
        assert.deepEqual(after,before);assert.equal((await traces(page)).started,1);assert.equal((await traces(page)).mediaWrites,0);
        pass.push('re-evaluating startup/settings cannot replay and preserves the stored media record');
    });
    await inBrowser('monitor-bound',async page=>{
        await seed(page);
        await page.clock.install();
        await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'});await hide(page);
        await page.clock.fastForward(10100);
        const samples=await page.evaluate(()=>Number(RPHubLocalOpening.diagnostics().match(/samples (\d+)/)[1]));
        await page.clock.fastForward(5000);
        assert.equal(await page.evaluate(()=>Number(RPHubLocalOpening.diagnostics().match(/samples (\d+)/)[1])),samples);
        pass.push('diagnostic sampling stops after its bound even without app readiness');
    });
}

async function recordLocal(file) {
    const video = await fs.readFile(file);
    await inBrowser('normal', async page => {
        await seed(page);
        await openPage(page);
        const dialog = await settings(page);
        await status(dialog, '尚未设置');
        await select(dialog, video);
        await status(dialog, '已保存在本机');
        await dialog.getByRole('button', { name:'关闭' }).click();
        await page.reload({ waitUntil:'domcontentloaded', timeout:deadline });
        await visibleVideo(page);
        await chatReady(page);
        const choice = await opening(page).locator('video').evaluate(player => ({
            duration:player.duration, width:player.videoWidth, height:player.videoHeight
        }));
        assert.ok(choice.width > 0 && choice.height > 0 && choice.duration <= 5);
        await page.screenshot({ path:path.join(out, 'komodo-local-opening.png') });
        await hide(page);
        const trace = await traces(page);
        assert.equal(trace.ended, 1);
        assert.equal(trace.fade, 1);
        const detail = await settings(page);
        await detail.getByText('本次开场诊断', {exact:true}).click();
        const report = await detail.locator('[data-opening-diagnosis]').filter({hasText:/诊断 v4/}).textContent();
        await detail.screenshot({path:path.join(out,'komodo-startup-diagnostics-v4.png')});
        await fs.writeFile(path.join(out,'komodo-startup-diagnostics-v4.txt'),report+'\n');
        await page.waitForTimeout(450);
        const recording = page.video();
        await page.close();
        await recording.saveAs(path.join(out, 'komodo-local-opening.webm'));
        await fs.writeFile(path.join(out, 'local-sample-verification.json'),
            JSON.stringify({ media:choice, started:trace.started, ended:trace.ended, faded:trace.fade, outboundRequests:0 }, null, 2) + '\n');
    }, true);
}

async function run() {
    await fs.mkdir(out, { recursive:true });
    if (process.env.RP_HUB_OPENING_LOCAL_SAMPLE) {
        await recordLocal(process.env.RP_HUB_OPENING_LOCAL_SAMPLE);
        return;
    }
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'rphub-opening-test-'));
    try {
        const [normal, exact, long, replacement] = await Promise.all([
            createFixture(tmp, 'normal', 3.03), createFixture(tmp, 'exact', 5),
            createFixture(tmp, 'long', 5.3), createFixture(tmp, 'replacement', 1, 'blue')
        ]);
        if (baseline) {
            await testStartupFromPush(normal, []);
            return;
        }
        const padding = Buffer.alloc(5 * 1024 * 1024 - exact.length);
        padding.writeUInt32BE(padding.length, 0);
        padding.write('free', 4, 'ascii');
        const clips = { normal, long, replacement, exactLimits:Buffer.concat([exact, padding]) };
        const pass = [];
        let trace;
        if (process.env.RP_HUB_OPENING_SUITE !== 'inline') {
            await testSettings(clips, pass);
            trace = await testPlayback(clips, pass);
            await testStartupFromPush(normal, pass);
            await testStartupRaces(normal, pass);
        }
        await testInlineStartup(normal, pass);
        const result = { passed:pass.length, cases:pass, normal:trace, networkRequests:0, syntheticOnly:true };
        await fs.writeFile(path.join(out, 'local-opening-regression.json'), JSON.stringify(result, null, 2) + '\n');
        console.log(JSON.stringify(result, null, 2));
    } finally {
        await fs.rm(tmp, { recursive:true, force:true });
    }
}

run().catch(error => { console.error(error.stack); process.exitCode = 1; });
