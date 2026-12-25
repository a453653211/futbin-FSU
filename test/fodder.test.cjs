const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const acorn = require('acorn');
const { functions, read } = require('./helpers.cjs');
const source = read(require('../release.json').fodder.file);
const names = ['installFodderPublicBridge', 'patchFodderBuyRun', 'patchFodderLatestBridge', 'patchFodderGalleryBridge', 'patchFodderScoreCandidates', 'useFodderMatchCheck', 'galleryPriceRange', 'parsePlayer', 'mergeRosters', 'checkVariantIds', 'createFodderTokenReturn'];
const code = Object.values(functions(source, ['fodderBindings',...names])).join('\n');
function setup(window = {}) {
    const ctx = { window, URL, Set, Map, Date, console, GM_xmlhttpRequest: () => { throw new Error('No live requests permitted'); },
        num: v => v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null };
    vm.createContext(ctx); vm.runInContext(code, ctx); return ctx;
}
function tokenStore() {
    const tab = 'fodder-token-store', owner = {id:8,sku:'pc27'}, article = {id:12};
    const w = {queueMicrotask, services:{User:{getUser:()=>({getSelectedPersona:()=>owner})}}};
    const grid = {isConnected:true,clientHeight:400,scrollTop:615}, bar = {scrollLeft:120};
    const nav = {items:[{id:tab}],getRootElement:()=>bar};
    const view = {_navigation:nav,storePacks:[],getStoreCategory:()=>tab};
    const groups = new WeakMap([[view,{selected:'blue',container:grid}]]);
    const rewards = new WeakMap([[article,{currency:'blue'}]]);
    const api = setup().createFodderTokenReturn(w,tab,groups,rewards);
    const controller = {startingCategory:'mypacks',getView:()=>view,viewmodel:{},setCategory:api.wrap(function(id) {
        if (id === tab) groups.get(view).selected = api.initial.get(view) ?? 'amber';
        return id;
    })};
    api.remember(controller,view,article);
    controller.viewmodel = {getPacks:()=>[article]};
    grid.scrollTop = bar.scrollLeft = 0;
    return {controller,view,owner,groups,nav,grid,bar,tab};
}

test('token return uses the same controller once, even if EA selects the default before the token tab is registered', () => {
    const {controller,view,groups,nav,grid,bar,tab} = tokenStore();
    assert.equal(({...controller}).setCategory('mypacks'), 'mypacks');
    nav.items = [];
    assert.equal(controller.setCategory('mypacks'), 'mypacks');
    nav.items.push({id:tab});
    assert.equal(controller.setCategory('mypacks'), tab);
    assert.deepEqual([groups.get(view).selected, grid.scrollTop, bar.scrollLeft], ['blue',615,120]);
    assert.equal(controller.setCategory(controller.startingCategory), 'mypacks');
});

test('token return expires on an unrelated selection, missing offers, ambiguous tabs or account/platform changes', async () => {
    for (const change of [
        s => { s.owner.id++; }, s => { s.owner.sku = 'ps27'; },
        s => { s.nav.items.push({id:s.tab}); }, s => { s.controller.viewmodel.getPacks = () => []; },
        s => { s.nav.items = []; }, s => { s.controller.viewmodel = null; }
    ]) {
        const s = tokenStore();
        change(s);
        assert.equal(s.controller.setCategory('mypacks'), 'mypacks');
        assert.equal(s.grid.scrollTop, 0);
    }
    const {controller} = tokenStore();
    assert.equal(controller.setCategory('promo'), 'promo');
    await Promise.resolve();
    assert.equal(controller.setCategory('mypacks'), 'mypacks');
});

test('matching checks only selected items on demand, discards old prices and allows explicit retries', () => {
    const { useFodderMatchCheck } = setup(), attempts = new Set(), requests = [];
    let mode = 'listed', running = false, ids = [1], stops = 0;
    let rows = { 1: { live:43000, typed:45250 }, 2: { live:20000 }, 3: { live:null } };
    function render() {
        return useFodderMatchCheck({
            mode, rows, ids, running, ref:() => ({ current:attempts }), effect:callback => callback(),
            check:items => requests.push(Array.from(items)), select:value => { mode = value; },
            update:change => { rows = change(rows); }, stop:() => { stops++; }
        });
    }
    render().selectBasis('live');
    assert.deepEqual(requests, []);
    assert.equal(rows[1].live, null);
    assert.equal(rows[1].typed, null);
    render(); render();
    assert.deepEqual(requests, [[1]], 'a pending or failed lookup must not loop');
    rows[1].live = 29000;
    ids = [1, 2];
    render();
    assert.deepEqual(requests, [[1], [2]], 'a new selection does not requery a verified selection');
    rows[2].live = 0;
    render().requestQuotes(ids);
    assert.equal(rows[1].live, null, 'refresh removes the old successful result before the request');
    assert.equal(rows[2].live, null);
    running = true;
    ids = [1, 3]; render();
    running = false;
    ids = [1, 2, 3]; render();
    assert.deepEqual(requests.at(-1), [2, 3], 'reselect an unpriced row skipped during a previous batch');
    running = true; render().selectBasis('paid');
    assert.equal(stops, 1);
    running = false; render().selectBasis('live'); render();
    assert.deepEqual(requests.at(-1), [1, 2, 3], 'reentering live mode starts a fresh round');
});

test('Fodder public bridge only allows explicit FC27 catalogue/player GET sources', () => {
    const replies = [], ctx = setup();
    const w = { location: { origin: 'https://www.ea.com' }, addEventListener() {}, postMessage: value => replies.push(value) };
    const allow = ctx.installFodderPublicBridge(w, 'test-channel').allowed;
    const gold = 'https://www.futbin.org/futbin/api/27/getFilteredPlayers?platform=PC&rating=84-84&sort=pc_price&order=asc&page=1&version=gold';
    assert.equal(allow(gold), true);
    assert.equal(allow(gold.replace('rating=84-84&sort=pc_price&order=asc', 'rating=83-99&sort=rating&order=desc')), true);
    for (const url of [gold.replace('84-84', '82-82'), gold.replace('pc_price', 'ps_price'), gold.replace('gold', 'totw'),
        gold.replace('page=1', 'page=2'), gold + '&rating=85-85']) assert.equal(allow(url), false, url);
    for (const url of ['https://www.futbin.com/27/squads', 'https://www.futbin.com/27/totw/RTTK?holo=true',
        'https://www.futbin.com/27/totw/Thunderstruck%20Team%202', 'https://www.futbin.com/27/totw/Thunderstruck%20Team%202?holo=true',
        'https://www.futbin.org/futbin/api/27/fetchPlayerInformationMinimal?ID=100&platform=PC']) assert.equal(allow(url), true, url);
    for (const url of ['https://www.ea.com/ut/game/fc27/transfermarket', 'https://www.futbin.com/26/squads',
        'https://www.futbin.com/27/squads?token=secret', 'https://www.futbin.com/27/totw/RTTK?x=1',
        'https://www.futbin.com/27/totw/Team%2F2', 'https://www.futbin.com/27/totw/Team%25202',
        'https://user:password@www.futbin.com/27/squads', 'http://www.futbin.com/27/squads']) assert.equal(allow(url), false, url);
});
test('Fodder minimal metadata binds exact resource/version and platform price, rewards stay unavailable', () => {
    const c = setup(), row = { futbinId: 123, variant: 'holo' };
    const data = { data: [{ ID: 123, Player_Resource: 456, pc_LCPrice: 900, ps_LCPrice: 700, pc_MinPrice: 150, pc_MaxPrice: 10000 }] };
    assert.equal(c.parsePlayer(data, row, 'PC').resourceId, 456); assert.equal(c.parsePlayer(data, row, 'PC').price, 900);
    assert.equal(c.parsePlayer({ data: [{ ...data.data[0], isSbc: true }] }, row, 'PC').market, false);
    assert.throws(() => c.parsePlayer(data, { futbinId: 124 }, 'PC'), /编号未唯一匹配/);
    assert.throws(() => c.parsePlayer({ data: [{ ID: 123, Player_Resource: 0 }] }, row, 'PC'), /卡片编号/);
});
test('Fodder ambiguous normal/holo version IDs cannot become separately purchasable cards', () => {
    const c = setup();
    const merged = c.mergeRosters([{ futbinId: 1 }], [{ futbinId: 1 }, { futbinId: 2 }]);
    assert.equal(merged.rows.length, 2); assert.match(merged.warning, /排除/);
    const rows = c.checkVariantIds([{ resourceId: 777, variant: 'normal', status: 'metadata' },
        { resourceId: 777, variant: 'holo', status: 'metadata' }]);
    assert.ok(rows.every(r => r.status === 'error'));
});
test('hosted rebuilds can rename bindings but cannot mix identifiers or duplicate a pack hook', () => {
    const {fodderBindings} = setup();
    const tpl = 'run(@target.resourceId,@cap);if(@result.coins)';
    const {match,bind} = fodderBindings('run(w.resourceId,A);if(T.coins) report(w,T); other(v);', 'test');
    match(tpl);
    match('report(@target,@result)');
    assert.equal(bind('@target,@result.item,@cap'), 'w,T.item,A');
    assert.throws(() => match('other(@target)'), /引用不一致/);
    for (const text of ['run(w.resourceId,A);if(T.failed)', 'run(w.resourceId,A);if(T.coins)'.repeat(2)])
        assert.throws(() => fodderBindings(text,'test').match(tpl), /未唯一匹配/);
    assert.throws(() => fodderBindings('run(w.resourceId,w);if(T.coins)','test').match(tpl), /名称冲突/);
    const shadowed = fodderBindings('run(w.resourceId,A);if(T.coins)','test',['w']);
    shadowed.match(tpl);
    assert.throws(() => shadowed.bind('@target'), /遮蔽/);
});
test('Fodder adapter fails on unknown/duplicate factory or missing risk confirmation', () => {
    const c = setup(), core = read('test/fixtures/fodder-core.js');
    const patch = c.patchFodderBuyRun(core, acorn);
    const latest = c.patchFodderLatestBridge(patch.source, acorn, patch.adapter);
    assert.doesNotThrow(() => new vm.Script(latest.source));
    assert.throws(() => c.patchFodderBuyRun('function unknown(){}', acorn), /未识别/);
    assert.throws(() => c.patchFodderBuyRun(core + core, acorn), /未识别/);
    assert.throws(() => c.patchFodderLatestBridge(patch.source.replace('buy.riskTitle', 'changed'), acorn, patch.adapter), /风险确认/);
});
test('Gallery adapter binds only one verified native loader and quote path, with no guessed API fallback', () => {
    const c = setup(), core = read('test/fixtures/fodder-core.js');
    const patched = c.patchFodderGalleryBridge(core, acorn).source;
    assert.doesNotThrow(() => new vm.Script(patched));
    assert.throws(() => c.patchFodderGalleryBridge(core + core, acorn), /唯一匹配/);
    assert.throws(() => c.patchFodderGalleryBridge(core.replace('/api/gallery/', '/changed/'), acorn), /唯一匹配/);
    assert.throws(() => c.patchFodderGalleryBridge(core.replace('galleryPrices(ids).catch', 'Promise.resolve({}).catch'), acorn), /报价接口/);
    assert.throws(() => c.patchFodderGalleryBridge(patched, acorn), /唯一匹配/);
});
test('Gallery name lookup prioritizes exact names, keeps distinct identities and rejects unusable queries', () => {
    const ctx = { norm: value => String(value || '').trim().replace(/\s+/g, ' ') };
    vm.runInNewContext(Object.values(functions(source, ['playerNameKey', 'findGalleryPlayers'])).join('\n'), ctx);
    const players = [
        { id: 51, commonName: 'Jota', firstName: 'João', lastName: 'Silva', rating: 79 },
        { id: 52, firstName: 'Thiago', lastName: 'Silva', rating: 85 },
        { id: 53, firstName: 'Test', lastName: 'Silvano', rating: 92 },
        { id: -1, commonName: 'Silva' }, null
    ];
    const ids = value => Array.from(ctx.findGalleryPlayers(players, value), p => p.id);
    assert.deepEqual(ids('silva'), [52, 51, 53]);
    assert.deepEqual(ids('Joao-SILVA'), [51]);
    assert.deepEqual(ids(' Jot '), [51]);
    assert.deepEqual(ids('missing'), []);
    assert.throws(() => ids(' - '), /请输入/);
    assert.throws(() => ctx.findGalleryPlayers(undefined, 'silva'), /尚未就绪/);
});
test('Gallery filters native single-card recommendations before pagination and keeps goal plans and existing selections', () => {
    let minimum = 10000;
    const ctx = setup({ __fodderLatestCards: { scoreMinimum: () => minimum } });
    // Keep the native candidate and pagination expressions, with a two-card page for this test.
    const core = `
        const SA = 2, v = null, f = key => key;
        let refreshes = 0;
        function ce(){refreshes++}
        function ip(data){return new Map(data.map(card=>[card.id,card.price]))}
        function Sp(plan,data,ids){return ids}
        function scoreView(e,r,p=false,c=null){
            let a=null,n=r,l=null,T=new Set(e.selected);
            let x=ip(n,l),I=new Map(r.map((J)=>[J.id,J])),C=p?c.ids:[],_=C.length?C:e.goal?[]:r.map((J)=>J.id),R=e.ptsShown||SA;
            let L=C.length?C:_.slice(0,R),ye=Sp(a,n,L,{byUp:I,price:x,picked:T,grouped:C.length>0});
            return{levels:v,plan:ye,limit:R,moreLabel:!C.length&&_.length>R?f("gallery.showMore"):null,onMore:()=>{e.ptsShown=R+SA,ce()}}}
    `;
    const patch = text => ctx.patchFodderScoreCandidates(text, acorn);
    assert.throws(() => patch(core.replace('gallery.showMore', 'changed')), /唯一匹配/);
    assert.throws(() => patch(core + core), /唯一匹配/);
    const patched = patch(core);
    assert.throws(() => patch(patched), /唯一匹配/);
    vm.runInContext(patched, ctx);
    const gallery = { selected: [] };
    const upgrades = [650, 10000, 9950, 11000, 0, 25000, NaN].map((price, id) => ({ id, price }));
    const view = () => ctx.scoreView(gallery, upgrades);
    assert.deepEqual(Array.from(view().plan), [1, 3]);
    assert.equal(view().moreLabel, 'gallery.showMore');
    view().onMore();
    assert.deepEqual(Array.from(view().plan), [1, 3, 5]);
    assert.equal(view().moreLabel, null);
    minimum = 20000;
    ctx.window.__fodderScoreCandidates.refresh();
    assert.equal(vm.runInContext('refreshes', ctx), 2);
    assert.deepEqual(Array.from(view().plan), [5]);
    gallery.selected = [3];
    assert.deepEqual(Array.from(view().plan), [3, 5]);
    assert.deepEqual(Array.from(ctx.scoreView({ ...gallery, goal: 15 }, upgrades, true, { ids: [0, 2] }).plan), [0, 2]);
    assert.deepEqual(Array.from(ctx.scoreView({ ...gallery, goal: 15 }, upgrades).plan), []);
    assert.equal(upgrades.length, 7);
});
test('Gallery price filter verifies the same page limit throughout hosted 2.0 pagination', () => {
    const ctx = setup({ __fodderLatestCards: { scoreMinimum: () => 10000 } });
    const core = `
        window.__fodder=Object.freeze({get gallery(){return null}});
        const T9=1,oe=()=>{},f=x=>x,xh=n=>n,KI=(i,j)=>j;
        function score(e,o,g){
          let b=!!g,n=new Map(o.map(p=>[p.id,p.price])),c=null,i=null,W=new Set(e.selected);
          let A=xh(n,c),I=new Map(o.map((ee)=>[ee.id,ee])),L=b?g.ids:[],E=L.length?L:e.goal?[]:o.map((ee)=>ee.id),q=e.ptsShown||T9;
          let j=L.length?[]:E.slice(0,q),at=L.length?null:KI(i,j,{byUp:I,price:A,picked:W,grouped:!1});
          return{at,limit:q,moreLabel:!L.length&&E.length>q?f("gallery.showMore"):null,onMore:()=>{e.ptsShown=q+T9,oe()}}}`;
    const patch = text => ctx.patchFodderScoreCandidates(text, acorn);
    assert.throws(() => patch(core.replace('q+T9', 'other+T9')), /引用不一致/);
    assert.throws(() => patch(core.replace('>q?', '>L?')), /引用不一致|名称冲突/);
    assert.throws(() => patch(core + core), /唯一匹配/);
    for (const input of [core, core.replace(/\bL\b/g, 'idsForPlan').replace(/\bq\b/g, 'L')]) {
        const c = setup(ctx.window);
        vm.runInContext(patch(input), c);
        const state = { selected: [] }, items = [900, 10000, 14000].map((price, id) => ({ price, id }));
        const view = c.score(state, items);
        assert.deepEqual(Array.from(view.at), [1]);
        view.onMore();
        assert.deepEqual(Array.from(c.score(state, items).at), [1, 2]);
        assert.equal(c.score(state, items, { ids: [0] }).at, null);
    }
});
test('Gallery quote adapter retains sequential await and concurrent catch support after minification', async () => {
    const c = setup(), core = read('test/fixtures/fodder-core.js');
    const current = 'const pricePromise = galleryPrices(ids).catch(error => (console.debug(\'gallery: no prices\', error), {}));';
    assert.ok(core.includes(current));
    const legacy = core.replace(current, `let result = {};
        try { result = await galleryPrices(ids); }
        catch (error) { console.debug('gallery: no prices', error); }
        const pricePromise = Promise.resolve(result);`);
    for (const input of [core, legacy]) {
        const compact = (await require('terser').minify(input, { compress: false })).code;
        for (const source of [input, compact]) {
            const ctx = setup();
            ctx.document = { createElement: () => ({ append() {} }), body: { append() {} } };
            vm.runInContext(ctx.patchFodderGalleryBridge(source, acorn).source, ctx);
            const bridge = ctx.window.__fodderGalleryBridge;
            const a = await bridge.load('clubs', 'team-a');
            assert.equal(a.cards[0].id, 9101); assert.equal(a.cards[0].collected, true);
            assert.equal((await bridge.prices([9101], 'PS'))[9101], 1000);
            assert.equal(ctx.window.__mockGalleryQuotes.at(-1).platform, 'console');
        }
    }
    const ambiguous = core.replace('const gradePromise = Promise.resolve();',
        "const duplicate = galleryPrices(ids).catch(error => (console.debug('gallery: no prices', error), {}));");
    assert.throws(() => c.patchFodderGalleryBridge(ambiguous, acorn), /报价接口/);
});
test('Gallery bridge validates category/set identity and refreshes only explicit version/platform quotes', async () => {
    const c = setup();
    c.window.window = c.window; c.document = { createElement: () => ({ append() {} }), body: { append() {} } };
    vm.runInContext(c.patchFodderGalleryBridge(read('test/fixtures/fodder-core.js'), acorn).source, c);
    const bridge = c.window.__fodderGalleryBridge;
    const a = await bridge.load('clubs', 'team-a'), b = await bridge.load('other', 'team-a');
    assert.equal(a.cards[0].id, 9101); assert.equal(a.cards[0].collected, true); assert.equal(b.cards[0].id, 9107);
    await assert.rejects(bridge.load('unknown', 'team-a'), /唯一匹配/);
    await assert.rejects(bridge.prices([0], 'PC'), /参数无效/);
    await assert.rejects(bridge.prices([9101], 'unknown'), /参数无效/);
    c.window.__fodder.priceCache = { 'pc:9101': 500, 'console:9101': 600, 'pc:9102': 700 };
    await bridge.prices([9101], 'PC');
    assert.deepEqual(c.window.__fodder.priceCache, { 'console:9101': 600, 'pc:9102': 700 });
    assert.equal(c.window.__mockGalleryQuotes.at(-1).platform, 'pc');
    assert.equal(a.cards[0].collected, true, 'free buying must not reset historical collection state');
});
test('Gallery accepts unknown concept limits independently of quotes and rejects explicit bad ranges or missing entities', () => {
    const { galleryPriceRange } = setup();
    for (const item of [{ getPriceLimits: () => null }, {}, { getPriceLimits: () => ({}) },
        { getPriceLimits: () => { throw new Error('listing limits not loaded'); } },
        { getPriceLimits: () => ({ minimum: 150, maximum: 100000 }) }]) {
        assert.equal(galleryPriceRange(item).min, 200);
    }
    assert.equal(galleryPriceRange(null), null);
    assert.deepEqual({...galleryPriceRange({})}, {min:200, max:15000000});
    assert.deepEqual({...galleryPriceRange({getPriceLimits:()=>({minimum:500,maximum:5200})})}, {min:500,max:5200});
    for (const range of [{ minimum: 0, maximum: 0 }, { maximum: 0 }, { minimum: 150, maximum: 100 }, { minimum: NaN, maximum: 10000 }])
        assert.equal(galleryPriceRange({ getPriceLimits: () => range }), null);
});
test('Manual limits require one verified calculation, preserve lower native limits and stop rounding above the cap', () => {
    const ctx = setup(), core = read('test/fixtures/fodder-core.js');
    const patch = ctx.patchFodderBuyRun(core, acorn);
    const site = 'prices(t.price,p,limits(t.resourceId))';
    const adapt = s => ctx.patchFodderLatestBridge(s, acorn, patch.adapter).source;
    assert.throws(()=>adapt(patch.source.replace(site,site+','+site)), /未唯一匹配/);
    assert.match(adapt(patch.source.replace(site,'[]')), /manualCaps:false/);
    const calc = functions(source, ['cappedPrices']).cappedPrices;
    assert.ok(adapt(patch.source).includes(calc));
    const run = Function('return ('+calc+')')();
    const p = {minPct:40, maxPct:150, tries:2, __fgCaps:{1:975}};
    const prices = (n,p,limit) => [p.minPct,p.maxPct].map(pct=>Math.min(limit,Math.round(n*pct/5000)*50));
    const quote = (id, limit=10000) => run(prices,{resourceId:id,price:1000},p,limit);
    assert.deepEqual(quote(1), [975,975]);
    assert.deepEqual(quote(1,800), [800,800]);
    assert.deepEqual(quote(2), [400,1500]);
    for(const n of [0,199,1000.5,15000001,Infinity]) { p.__fgCaps[1]=n; assert.throws(()=>quote(1), /无效/); }
});
