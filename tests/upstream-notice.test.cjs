/* Run without the network. A version poll must never mark a release as read. */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const vm = require('node:vm');
const source = require('node:fs').readFileSync(require.resolve('../assets/js/update-check.js'), 'utf8');

function launch(storage, api = 'https://fixture.invalid') {
    const events = [];
    let check;
    let version;
    const window = { RPHubLatestUpdate: { id: 10226 }, dispatchEvent: event => events.push(event.detail.versionId) };
    const document = { hidden: true, querySelector: () => ({ content: api }), addEventListener() {} };
    vm.runInNewContext(source, {
        window, localStorage: storage,
        Vue: { onMounted: fn => fn(), onBeforeUnmount() {} },
        document,
        CustomEvent: class { constructor(type, data) { this.detail = data.detail; } },
        setInterval(fn) { check = fn; },
        clearInterval() {},
        fetch: async () => ({ ok: true, json: async () => ({ updateAvailable: true, latestVersionId: version }) })
    });
    // Start without mounting a background poll. Use the real timer callback.
    const apiCheck = window.RPHubUpdateCheck;
    apiCheck.useUpdateCheck();
    document.hidden = false;
    return { events, ...apiCheck, async poll(id) { version = id; await check(); } };
}
test('acknowledgement is independent of release detection and the bundled changelog', async () => {
    const state = new Map([['roleplay_hub_update_id', '10226']]);
    const storage = { getItem: k => state.get(k), setItem: (k,v) => state.set(k,v) };
    const first = launch(storage);
    for (const id of ['bad', null, [10228], 10226, '10228', 10228]) await first.poll(id);
    assert.deepEqual(first.events, [10228]);
    assert.equal(state.size, 1);
    const next = launch(storage);
    await next.poll(10228);
    assert.deepEqual(next.events, [10228]);
    next.confirm(10228);
    first.confirm(10227);
    const reopened = launch(storage);
    for (const id of [10227, 10228, 10229]) await reopened.poll(id);
    assert.deepEqual(reopened.events, [10229]);
    assert.equal(state.get('roleplay_hub_update_id'), '10226');
    assert.equal(state.get(first.readKey), '10228');
    assert.equal(launch(storage, 'https://other.invalid').unread(10228), true);
});
test('storage errors do not prevent the next release from being shown', async () => {
    const box = launch({ getItem() { throw Error('blocked'); }, setItem() { throw Error('quota'); } });
    box.confirm(10228);
    await box.poll(10228); await box.poll(10229);
    assert.deepEqual(box.events, [10229]);
});
