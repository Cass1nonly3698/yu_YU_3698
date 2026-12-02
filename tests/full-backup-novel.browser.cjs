// Opens the actual vault and novel generator in disposable browser contexts, with all resources served locally.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const makeLibrary = require('./fixtures/full-backup-novel.cjs');

const root = path.resolve(__dirname, '..');
const origin = 'https://synthetic-vault.invalid';
const password = 'only-synthetic-fixture';
const novelKey = 'rp_hub_novel_library';
const denied = [];
const pageErrors = [];

async function newPage(browser) {
    const ctx = await browser.newContext({ acceptDownloads: true, serviceWorkers: 'block', viewport: { width: 1100, height: 850 } });
    await ctx.route('**/*', async route => {
        const { origin: host, pathname } = new URL(route.request().url());
        if (host === origin) {
            const file = path.resolve(root, '.' + pathname);
            if (!file.startsWith(root + path.sep)) throw new Error('Unexpected fixture path');
            const contentType = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(file)];
            return contentType ? route.fulfill({ path: file, contentType }) : route.fulfill({ status: 404 });
        }
        const vendors = new Map([
            ['https://unpkg.com/vue@3/dist/vue.global.prod.js', path.join(process.env.RP_HUB_VENDOR_DIR, 'vue.js')],
            ['https://cdn.jsdelivr.net/npm/marked/marked.min.js', path.join(process.env.RP_HUB_VENDOR_DIR, 'marked.js')],
            ['https://cdn.tailwindcss.com/', process.env.RP_HUB_TAILWIND]
        ]);
        const local = vendors.get(route.request().url());
        if (local) return route.fulfill({ path: local, contentType: 'text/javascript' });
        if (host === 'https://fonts.googleapis.com') return route.fulfill({ contentType: 'text/css', body: '' });
        denied.push({ method: route.request().method(), host });
        return route.abort();
    });
    const page = await ctx.newPage();
    page.on('pageerror', error => pageErrors.push(error.message));
    page.setDefaultTimeout(9000);
    await page.goto(origin + '/full-backup.html');
    return page;
}

async function createAndReopen(page) {
    await page.getByRole('button', { name: '书架', exact: true }).click();
    await page.getByRole('button', { name: '新建书籍', exact: true }).click();
    const newBook = page.getByText('新书', { exact: true }).first();
    await newBook.waitFor();
    const automatic = await page.evaluate(() => {
        const app = document.querySelector('#app').__vue_app__._container._vnode.component.proxy;
        return app.currentBookId === app.books.at(-1).id;
    });
    if (!automatic) await newBook.click();
    await page.getByRole('button', { name: '设定', exact: true }).click();
    const title = page.getByPlaceholder('无题', { exact: true });
    assert.equal(await title.inputValue(), '');
    await title.fill('恢复后新建的合成书');
    await title.press('Tab');
    await page.getByRole('button', { name: '书架', exact: true }).click();
    await page.getByText('恢复后新建的合成书', { exact: true }).first().waitFor();
    await page.reload();
    await page.getByRole('button', { name: '设定', exact: true }).click();
    assert.equal(await title.inputValue(), '恢复后新建的合成书');
    return automatic;
}

async function main() {
    const launch = () => chromium.launch({ executablePath: process.env.RP_HUB_CHROMIUM,
        args: ['--single-process', '--no-zygote', '--disable-crash-reporter'] });
    let browser = await launch();
    try {
        const src = await newPage(browser);
        const expected = makeLibrary();
        await src.evaluate(({ key, library }) => new Promise((resolve, reject) => {
            const req = indexedDB.open('RPHubDB');
            req.onupgradeneeded = () => req.result.createObjectStore('store');
            req.onsuccess = () => {
                const db = req.result, tx = db.transaction('store', 'readwrite');
                tx.objectStore('store').put(library, key);
                tx.oncomplete = () => { db.close(); resolve(); };
                tx.onerror = () => reject(tx.error);
            };
            req.onerror = () => reject(req.error);
        }), { key: novelKey, library: expected });
        await src.locator('#export-password').fill(password);
        await src.locator('#export-confirm').fill(password);
        const download = src.waitForEvent('download');
        await src.locator('#export-button').click();
        const file = await download;
        const buffer = await fs.readFile(await file.path());
        assert.match(file.suggestedFilename(), /\.rphub$/);
        assert.ok(!buffer.includes(Buffer.from('SYNTHETIC-NOVEL-ONLY')));
        await src.locator('#status').filter({ hasText: '2 本独立小说，共 2 章' }).waitFor();

        // Compare the original generator's new-book interaction with the restored one.
        const oldNovel = execFileSync('git', ['show', '9e793d8:novel/index.html'], { cwd: root });
        await src.route('**/novel/index.html', route => route.fulfill({ body: oldNovel, contentType: 'text/html; charset=utf-8' }));
        await src.goto(origin + '/novel/index.html');
        const baselineAutoSelect = await createAndReopen(src);
        const baselineErrors = pageErrors.splice(0);
        await browser.close();
        browser = await launch();
        const target = await newPage(browser);
        await target.setViewportSize({ width: 390, height: 844 });
        await target.locator('#restore-tab').click();
        await target.locator('#backup-file').setInputFiles({ name: 'synthetic.rphub', mimeType: 'application/octet-stream', buffer });
        await target.locator('#restore-password').fill(password);
        await target.locator('#preflight').click();
        await target.locator('#preview').waitFor();
        assert.equal(await target.locator('#restore-button').isDisabled(), true);
        const counts = await target.locator('#counts').innerText();
        assert.match(counts, /独立小说\s+2/);
        assert.match(counts, /小说章节\s+2/);
        assert.match(await target.locator('#changes').innerText(), /独立小说库/);
        const visible = await target.locator('body').innerText();
        for (const hidden of ['SYNTHETIC-NOVEL-ONLY', '合成灯塔', '合成草稿']) assert.ok(!visible.includes(hidden));
        assert.equal(await target.evaluate(async () => (await indexedDB.databases()).some(db => db.name === 'RPHubDB')), false);
        if (process.env.RP_HUB_BACKUP_OUTPUT) {
            await fs.mkdir(process.env.RP_HUB_BACKUP_OUTPUT, { recursive: true });
            await target.locator('#preview').screenshot({ path: path.join(process.env.RP_HUB_BACKUP_OUTPUT, 'novel-preview.png') });
        }
        await target.locator('#confirm-restore').check();
        await target.locator('#restore-button').click();
        await target.locator('#status').filter({ hasText: '完整性验证通过' }).waitFor();
        const restored = await target.evaluate(async key => (await RPHubFullBackup.create().capture()).records.find(r => r.key === key).value, novelKey);
        assert.deepEqual(restored, expected);

        await target.setViewportSize({ width: 1100, height: 850 });
        await target.goto(origin + '/novel/index.html');
        const sidebar = target.getByRole('button', { name: '设定', exact: true });
        await sidebar.click();
        const title = target.getByPlaceholder('无题', { exact: true });
        assert.equal(await title.inputValue(), '合成潮汐');
        await target.getByRole('button', { name: '书架', exact: true }).click();
        await target.getByText('合成灯塔', { exact: true }).first().click();
        await sidebar.click();
        assert.equal(await title.inputValue(), '合成灯塔');
        await title.fill('恢复后编辑的合成书名');
        await title.press('Tab');
        await target.waitForFunction(async () => {
            const req = indexedDB.open('RPHubDB');
            const saved = await new Promise(resolve => {
                req.onsuccess = () => {
                    const db = req.result, tx = db.transaction('store', 'readonly');
                    const get = tx.objectStore('store').get('rp_hub_novel_library');
                    tx.oncomplete = () => { db.close(); resolve(get.result); };
                };
            });
            return saved.books[0].title === '恢复后编辑的合成书名' && saved.currentBookId === saved.books[0].id;
        });
        await target.reload();
        await sidebar.click();
        assert.equal(await title.inputValue(), '恢复后编辑的合成书名');
        const candidateAutoSelect = await createAndReopen(target);
        assert.equal(candidateAutoSelect, baselineAutoSelect);
        assert.deepEqual(denied, []);
        assert.deepEqual(pageErrors, baselineErrors);
        assert.ok(baselineErrors.every(message => /loadBook/.test(message)), 'unexpected generator error');
        console.log(JSON.stringify({ baselineAutoSelect, candidateAutoSelect, generatorErrors: baselineErrors }));
        console.log('PASS: encrypted download, read-only mobile preview, confirmed restore, exact whole-library equality, original novel generator load/switch/edit/reopen/create, no outbound API requests');
    } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
