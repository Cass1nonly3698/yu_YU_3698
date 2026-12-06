const assert = require('node:assert/strict');
const path = require('node:path');
const {launch, syntheticFixture, appEval} = require('./residence-harness.cjs');

(async () => {
    const data = syntheticFixture();
    for (const key of ['rp_hub_chat_char-a', 'rp_hub_chat_char-a__branch__side']) {
        const rows = data.records.find(r => r.key === key).value;
        const pair = rows.slice(0, 2);
        for (let i = 0; i < 120; i++) rows.push({...pair[i % 2], id: key + i});
    }
    const {browser, page, blocked, errors} = await launch({fixture:data});
    try {
        await appEval(page, a => { a.currentView='chat'; a.userInput='主线未发送草稿'; });
        const list = page.locator('.cottage-message-scroll');
        const latest = page.getByRole('button', {name:'回到最新消息',exact:true});
        await list.waitFor();
        const frame = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        for (const width of [320,390,430]) {
            await page.setViewportSize({width,height:844});
            await appEval(page, a => a.jumpLatest());
            await latest.waitFor({state:'hidden'});
            await list.evaluate(e => {e.scrollTop -= 680;});
            await latest.waitFor();
            await frame();
            assert.equal(await latest.innerText(), '');
            const icon = await latest.boundingBox();
            const input = await page.locator('.input-island').boundingBox();
            assert.ok(Math.abs(icon.x+icon.width/2-input.x-input.width/2)<1);
            assert.ok(icon.y+icon.height<=input.y+2 && icon.height>=44);
            const endOfVisibleText = await list.evaluate(e => e.getBoundingClientRect().bottom - parseFloat(e.style.getPropertyValue('--latest-gutter')));
            assert.ok(endOfVisibleText <= icon.y+2,'message body ends above the arrow');
            if(width===390 && process.env.CALENDAR_QA_OUTPUT)await page.screenshot({path:path.join(process.env.CALENDAR_QA_OUTPUT,'05-聊天回到最新消息.png')});
            await latest.click();
            await latest.waitFor({state:'hidden'});
            assert.ok(await list.evaluate(e=>e.scrollHeight-e.scrollTop-e.clientHeight<5));
            assert.equal(await appEval(page,a=>a.userInput),'主线未发送草稿');
        }
        await list.evaluate(e=>{e.scrollTop-=380;});
        await appEval(page,a=>{a.pendingCardInteraction='合成卡片草稿';});
        await latest.waitFor();await frame();
        const preview=page.locator('[data-composer-preview]').first();
        await preview.waitFor();
        const buttonBox=await latest.boundingBox(),previewBox=await preview.boundingBox();
        assert.ok(buttonBox.y+buttonBox.height<=previewBox.y+2,'card preview remains accessible');
        await appEval(page,a=>{a.clearPendingCardInteraction();});
        await latest.click();
        const originalTop=await list.evaluate(e=>{e.scrollTop-=420;return e.scrollTop;});
        await appEval(page,a=>a.locateOriginalChat({owner:'char-a',branch:'side',id:'rp_hub_chat_char-a__branch__side20'}));
        assert.equal(await appEval(page,a=>a.activeStoryBranchId),'side');
        await appEval(page,a=>{a.userInput='支线未发送草稿';});
        await list.evaluate(e=>{e.scrollTop-=400;});
        await latest.click();
        assert.equal(await appEval(page,a=>a.activeStoryBranchId),'side');
        await page.getByRole('button',{name:/返回原聊天世界/}).click();
        await page.waitForFunction(()=>document.querySelector('#app').__vue_app__._container._vnode.component.proxy.activeStoryBranchId==='main');
        assert.equal(await appEval(page,a=>a.userInput),'主线未发送草稿');
        await frame();
        assert.ok(Math.abs(await list.evaluate(e=>e.scrollTop)-originalTop)<3,'original chat reading position');
        await appEval(page,a=>a.locateOriginalChat({owner:'char-a',branch:'side',id:'rp_hub_chat_char-a__branch__side20'}));
        assert.equal(await appEval(page,a=>a.userInput),'支线未发送草稿');
        assert.equal(await page.getByRole('button',{name:/返回拾贝集/}).count(),0);
        await appEval(page,a=>a.openResidenceEntry('cabinet'));
        await page.getByRole('searchbox',{name:'搜索原文'}).fill('晚饭');
        await page.locator('.archive-hits button').first().click();
        await page.getByRole('button',{name:/中定位原文/}).click();
        await latest.waitFor();
        assert.equal(await appEval(page,a=>a.activeStoryBranchId),'main');
        assert.equal(await appEval(page,a=>a.userInput),'主线未发送草稿');
        await latest.click();
        await latest.waitFor({state:'hidden'});
        assert.ok(!blocked.some(url=>url.includes('completions')));
        assert.deepEqual(errors,[]);
        console.log('PASS 320/390/430px, centered icon, clear reading area, hide on arrival, world isolation, two drafts, no generation.');
    } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
