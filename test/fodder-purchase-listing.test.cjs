const { test } = require('node:test');
const assert = require('node:assert/strict');
const { read, functions } = require('./helpers.cjs');
const source = read(require('../release.json').fodder.file);
const code = functions(source, ['fodderListingPrices', 'createFodderPurchaseListing']);
const prices = Function('return ' + code.fodderListingPrices)();
const listing = Function('return ' + code.createFodderPurchaseListing)();
const increment = value => value >= 100000 ? 1000 : value >= 50000 ? 500 : value >= 10000 ? 250 : value >= 1000 ? 100 : 50;
const limits = { minimum:150, maximum:15000000 };

test('listing uses the live BIN or a legal tax-covered BIN, including auction bids and price-band boundaries', () => {
    const quote = (cost, live, range = limits) => prices(cost, live, range, increment, 150, 200);
    assert.deepEqual(quote(9500, 12000), { start:11750, buyNow:12000 });
    assert.deepEqual(quote(9500, 9800), { start:9900, buyNow:10000 });
    assert.deepEqual(quote(47500, 50000), { start:50000, buyNow:50500 });
    assert.deepEqual(quote(900, 900), { start:900, buyNow:950 });
    assert.deepEqual(quote(150, 200), { start:150, buyNow:200 });
    assert.deepEqual(quote(8000, 10000, { minimum:10000, maximum:15000 }), { start:10000, buyNow:10250 });
    assert.throws(() => quote(47500, 50000, { minimum:150, maximum:50000 }), /上限/);
    for (const cost of [0, -10, NaN, Infinity]) assert.throws(() => quote(cost, 1000));
    for (const cost of [200, 950, 1050, 10250, 49750, 99500, 100000, 999000]) {
        const rates = quote(cost, 200);
        assert.ok(rates.buyNow * .95 >= cost && rates.start * .95 >= cost - 100);
        assert.ok(rates.start < rates.buyNow);
    }
});

function scenario() {
    const version = 16777260, target = { resourceId:version, name:'Player' };
    const item = { id:31, definitionId:version, tradable:true, isPlayer:() => true, hasPriceLimits:() => true, getPriceLimits:() => limits };
    const root = { isConnected:true, querySelector:key => key === 'input' ? state.input : state.output };
    const state = { version, target, item, root, input:{checked:true}, output:{}, owner:'pc:12', stopped:false,
        quote:{ lowest:12000, complete:true }, items:[{ ...item, id:99 }, item], queries:[], calls:[], reply:{ success:true } };
    const w = { ItemPile:{ PURCHASED:6 }, repositories:{ Item:{ setDirty() {} } }, services:{ Item:{
        requestUnassignedItems:() => ({ success:true, response:{items:state.items} }),
        list:(...args) => { state.calls.push(args); return state.reply; }
    } } };
    const api = { scope:() => state.owner, pace:async () => {}, observe:async x => x, items:r => r.response.items,
        search:async id => { state.queries.push(id); return state.quote; }, increment, minBid:() => 150, minBuy:() => 200 };
    const controller = listing(w, api, prices);
    state.begin = () => controller.begin(root);
    state.api = api;
    state.buy = (session, card = item, cost = 9500) => session.afterBought(target, card, cost, () => state.stopped);
    return state;
}

test('each confirmed copy uses its own fresh quote and cost, even for the same version', async () => {
    const s = scenario();
    s.input.checked = false; assert.equal(s.begin(), null);
    s.input.checked = true;
    const session = s.begin();
    assert.equal(await s.buy(session), true);
    const another = { ...s.item, id:32 };
    s.items.push(another); s.quote.lowest = 9800;
    assert.equal(await s.buy(session, another), true);
    assert.deepEqual(s.queries, [s.version, s.version]);
    assert.deepEqual(s.calls, [[s.item, 11750, 12000, 10800], [another, 9900, 10000, 10800]]);
    assert.equal(await s.buy(session, another), false);
    assert.equal(s.calls.length, 2);
});

test('no listing on missing instance, ambiguous ID, wrong version, stop or changed account', async () => {
    for (const change of [
        s => { s.items = [s.items[0]]; }, s => { s.items = [s.item, s.item]; },
        s => { s.items = [{ ...s.item, definitionId:s.version + 1 }]; }, s => { s.item.tradable = false; },
        s => { s.api.search = async () => { s.owner = 'console:13'; return s.quote; }; },
        s => { s.api.search = async () => { s.stopped = true; return s.quote; }; },
        s => { s.api.search = async () => { s.root.isConnected = false; return s.quote; }; }
    ]) {
        const s = scenario(), session = s.begin(); change(s);
        assert.equal(await s.buy(session), false);
        assert.equal(s.calls.length, 0);
        assert.equal(session.active(), false);
    }
});

test('an incomplete quote uses its observed price before a previous one and still applies the tax floor', async () => {
    const s = scenario(), session = s.begin();
    assert.equal(await s.buy(session), true);
    const another = { ...s.item, id:32 };
    s.items.push(another); s.quote = {lowest:9800, complete:false};
    assert.equal(await s.buy(session, another), true);
    assert.deepEqual(s.calls[1], [another, 9900, 10000, 10800]);
    assert.match(s.output.textContent, /本次已见最低报价（兜底）/);
});

test('an empty quote or temporary search error can reuse a recent exact-version quote within the same task', async t => {
    t.mock.timers.enable({apis:['Date']});
    const s = scenario(), session = s.begin();
    assert.equal(await s.buy(session), true);
    const another = { ...s.item, id:32 }, third = { ...s.item, id:33 }, fourth = { ...s.item, id:34 };
    s.items.push(another, third, fourth);
    s.quote = {lowest:null, complete:true};
    t.mock.timers.tick(5 * 60 * 1000);
    assert.equal(await s.buy(session, another), true);
    assert.deepEqual(s.calls[1], [another, 11750, 12000, 10800]);
    assert.match(s.output.textContent, /同版本近期报价（兜底）/);
    s.api.search = async () => { throw Object.assign(new Error('market search failed'), {code:503}); };
    assert.equal(await s.buy(session, third), true);
    assert.deepEqual(s.calls[2], [third, 11750, 12000, 10800]);
    t.mock.timers.tick(5 * 60 * 1000 + 1);
    assert.equal(await s.buy(session, fourth), true);
    assert.equal(s.calls.length, 3, 'reusing a quote must not extend its lifetime');
    assert.match(s.output.textContent, /1 张留在未分配区.*查询失败/);
});

test('without an applicable quote the card stays unassigned and later cards can still be listed', async () => {
    const s = scenario(), session = s.begin();
    s.api.search = async () => { throw Object.assign(new Error('timeout'), {timeout:true}); };
    assert.equal(await s.buy(session), true);
    assert.equal(s.calls.length, 0);
    assert.match(s.output.textContent, /1 张留在未分配区.*查价超时/);

    const another = { ...s.item, id:32 }, otherVersion = { ...s.item, id:33, definitionId:s.version + 1 };
    s.items.push(another, otherVersion);
    s.api.search = async id => ({lowest:id === s.version ? 12000 : null, complete:true});
    assert.equal(await s.buy(session, another), true);
    assert.equal(await session.afterBought({resourceId:otherVersion.definitionId, name:'Other version'},
        otherVersion, 9500, () => false), true);
    assert.equal(s.calls.length, 1, 'a different card version cannot use the cached quote');
    assert.match(s.output.textContent, /已挂出 1 张.*2 张留在未分配区.*Other version/);
    assert.equal(session.active(), true);
});

test('market throttling or denied access still stops, even with an earlier quote', async () => {
    for (const error of [
        Object.assign(new Error('throttled'), {throttled:true, code:512}),
        Object.assign(new Error('market search failed'), {code:401})
    ]) {
        const s = scenario(), session = s.begin();
        assert.equal(await s.buy(session), true);
        const another = { ...s.item, id:32 };
        s.items.push(another);
        s.api.search = async () => { throw error; };
        assert.equal(await s.buy(session, another), false);
        assert.equal(session.active(), false);
        assert.equal(s.calls.length, 1);
    }
});

test('a refused or unconfirmed listing stops without resubmission', async () => {
    for (const reply of [null, {status:'timeout'}, {success:false, status:473}]) {
        const s = scenario(), session = s.begin();
        s.reply = reply;
        assert.equal(await s.buy(session), false);
        assert.match(s.output.textContent, /挂牌未确认/);
        assert.equal(await s.buy(session), false);
        assert.equal(s.calls.length, 1);
    }
});
