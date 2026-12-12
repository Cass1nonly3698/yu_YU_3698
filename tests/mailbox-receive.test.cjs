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
test('emphasis, questions and conditional plans survive without allowing completed scene actions', () => {
    for (const [input, expected] of [
        ['留了**一杯茶**给你。', '留了一杯茶给你。'], ['想要 _抱抱_ 吗？', '想要 抱抱 吗？'],
        ['还不知道你已经起床了没有。'], ['等明天你醒来，我给你看幅画。'],
        ['也许你回到了家。'], ['你起床了吗？'], ['还想问问你醒来了没有。']
    ]) assert.equal(M.cleanContent(input), expected || input);
    for (const input of ['第二天，你醒来，我拉着你起床。', '我们已经回到了画室。',
        '你已经走出家门。今天开心吗？', '*你已经起身走向门口*', '<p>合成留言</p>', '海'.repeat(601)]) {
        assert.throws(() => M.cleanContent(input));
    }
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
