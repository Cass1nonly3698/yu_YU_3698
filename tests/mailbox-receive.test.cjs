const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { indexedDB } = require('fake-indexeddb');

const window = {};
for (const name of ['proactive-messages', 'mailbox']) {
    vm.runInNewContext(fs.readFileSync(require.resolve('../assets/js/' + name + '.js'), 'utf8'), { window });
}
const { RPHubMailbox: M, RPHubProactive: P } = window;
test('preserves the complete plain-text letter, including formatting and natural language', () => {
    for (const text of [
        '信'.repeat(1056), '💌'.repeat(601), '給你 <抱抱>。', '一抹晚霞留给你。',
        '你醒来时再拆这张纸条。', '第二天的早餐我来想办法。',
        '**想你**，_想你_。', '*第一行\n第二行*', '  开头\n\n结尾  ',
        '```\n这也是我想留给你的话。\n```', '<b>晚安</b>'
    ]) assert.equal(M.cleanContent(text), text);
    for (const value of ['', ' \n ', undefined, {}]) assert.throws(() => M.cleanContent(value), /正文|空白/);
});
test('same-day contention, midnight refund, duplicate and stale receipts', async () => {
    const db = await new Promise(resolve => {
        const req = indexedDB.open('notes', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('store');
        req.onsuccess = () => resolve(req.result);
    });
    const beforeMidnight = Date.UTC(2026, 11, 12, 15, 59);
    const start = beforeMidnight - 7200000;
    const cfg = P.normalize({ enabled: true });
    const claim = (id, at) => P.claim(db, id, cfg, at, start, {receipt:true});
    await P.touch(db, 'a', start);
    await P.touch(db, 'b', start);
    const contenders = await Promise.all(Array.from({length:10}, () => claim('a', beforeMidnight)));
    const won = contenders.filter(Boolean);
    assert.equal(won.length, 1);
    const next = beforeMidnight + 120000;
    await claim('b', next);
    assert.equal(await P.releaseUnsent(db, 'a', won[0]), true);
    const retry = await claim('a', next);
    assert.ok(retry);
    assert.equal(await P.releaseUnsent(db, 'a', won[0]), false);
    const state = await P.read(db);
    assert.equal(state.daily[P.dayKey(beforeMidnight)], 0);
    assert.equal(state.daily[P.dayKey(next)], 2);
    assert.equal(state.characters.a.lastAttempt, next);
    db.close();
});

test('temporary original is local to the owner, supports concurrent receipts, discard and 24h expiry', () => {
    const values = new Map();
    const storage = {
        key: i => [...values.keys()][i], get length() { return values.size; },
        getItem: k => values.get(k) ?? null, setItem: (k,v) => values.set(k,v), removeItem: k => values.delete(k)
    };
    const fresh = () => {
        const page = {window:{}, localStorage:storage};
        vm.runInNewContext(fs.readFileSync(require.resolve('../assets/js/mailbox.js'), 'utf8'),page);
        return page.window.RPHubMailbox;
    };
    const now = Date.now(), a={characterId:'a',id:'first',createdAt:now,content:'合成私信'}, b={...a,characterId:'b'};
    const m=fresh(); m.keepDraft(a); m.keepDraft({...a,id:'second'}); m.keepDraft(b);
    const next=fresh();
    assert.deepEqual(Array.from(next.draftsFor('a'), d=>d.record.id).sort(),['first','second']);
    assert.equal(next.draftsFor('b').length,1); assert.equal(next.draftsFor('c').length,0);
    next.removeDraft(next.draftKey(a)); assert.equal(next.draftsFor('a').length,1);
    assert.equal(next.draftsFor('b',now+86400000).length,0); assert.equal(values.size,0);
    storage.setItem=()=>{throw new Error('storage full');};
    next.keepDraft(a);
    assert.equal(next.draftsFor('a')[0].pageOnly,true);
    assert.equal(fresh().draftsFor('a').length,0);
    next.removeDraft(next.draftKey(a)); assert.equal(next.draftsFor('a').length,0);
});
