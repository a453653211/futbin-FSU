const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { read, root } = require('./helpers.cjs');
const installEaMocks = require('./fixtures/ea-browser.js');
const release = require('../release.json');
const highValue = require('./high-value-browser.cjs');
const galleryBuying = require('./fodder-gallery-browser.cjs');
const eaURL = 'https://www.ea.com/ea-sports-fc/ultimate-team/web-app/';
const fsu = read(release.fsu.file), fodder = read(release.fodder.file), oao = read(release.oao.file);
const prototypes = {};
for (const m of fsu.matchAll(/\b([A-Za-z_$][\w$]*)\.prototype\.([A-Za-z_$][\w$]*)/g)) (prototypes[m[1]] ||= []).push(m[2]);
for (const m of fsu.matchAll(/\bnew ((?:UT|EA|FC)[\w$]+)\b/g)) prototypes[m[1]] ||= [];
const listHTML = Array.from({ length: 5 }, (_, i) => `<a href="/27/totw/Batch${i}">EA FC 27 Batch ${i} Created: October ${16 - i}, 2026</a>`).join('');
const teamHTML = slug => `<h1>EA FC 27 ${slug}</h1><table>${Array.from({ length: 30 }, (_, i) => `<tr><td>87</td><td><a href="/27/player/${i + 100}/player-${i}">Player ${i}</a></td></tr>`).join('')}</table>`;
function publicBody(url, refreshed = false) {
    const u = new URL(url);
    if (u.pathname.endsWith('/getFilteredPlayers') && u.searchParams.get('version') === 'gold') {
        const pc = { 83: 650, 84: refreshed ? 1600 : 1000, 85: 3400, 86: 5500 };
        const ps = { 83: 700, 84: 950, 85: 2100, 86: 5500 };
        const scores = { 83: 410, 84: 830, 85: 2100, 86: 4100 };
        const range = u.searchParams.get('rating');
        const rating = Number(range.split('-')[0]);
        const row = (rating, i) => ({ ID: rating * 100 + i + 10000, resource_id: rating * 100 + i,
            common_name: `Gold ${rating}-${i}`, rating, raretype: 0, signature: false, itemScore: scores[rating],
            pc_LCPrice: pc[rating] + 50 * i, ps_LCPrice: ps[rating] + 50 * i,
            pc_MinPrice: 650, ps_MinPrice: 650, pc_MaxPrice: 10000, ps_MaxPrice: 10000 });
        const data = range === '83-99' ? [row(86, 0), row(85, 0), row(84, 0), row(83, 0)]
            : [{ ...row(rating, 15), raretype: 3, pc_LCPrice: 150, ps_LCPrice: 150 },
                { ...row(rating, 16), signature: true, pc_LCPrice: 150, ps_LCPrice: 150 },
                { ...row(rating, 17), pc_LCPrice: 0, ps_LCPrice: null },
                ...Array.from({ length: rating === 86 ? 3 : 12 }, (_, i) => row(rating, i)), row(rating, 1)];
        const rows = refreshed && range === '84-84' ? data.filter(c => c.resource_id !== 8401) : data;
        return JSON.stringify({ errorcode: 200, data: rows });
    }
    const highValueBody = highValue.publicBody(url);
    if (highValueBody !== undefined) return highValueBody;
    if (u.pathname === '/27/squads') return listHTML;
    if (u.pathname.includes('/27/totw/')) return teamHTML(u.pathname.split('/').at(-1));
    if (u.pathname.includes('fetchPlayerInformationMinimal')) {
        const id = Number(u.searchParams.get('ID'));
        return JSON.stringify({ data: [{ ID: id, Player_Resource: id === 18401 ? 8401 : id + 1000,
            pc_LCPrice: id === 18401 ? 2000 : 1000, pc_MinPrice: 150, pc_MaxPrice: 10000 }] });
    }
    return '{}';
}
async function checkFodderRanking(page, changePrices) {
    const before = await page.evaluate(() => {
        const search = services.Item.searchConceptItems;
        services.Item.searchConceptItems = criteria => {
            const obs = search(criteria), observe = obs.observe;
            obs.observe = (owner, cb) => observe.call(obs, owner, (event, result) => {
                for (const item of result.response.items) {
                    if (item.definitionId >= 8300 && item.definitionId < 8700)
                        item.rating = item.definitionId === 8409 ? 85 : Math.floor(item.definitionId / 100);
                }
                cb(event, result);
            });
            return obs;
        };
        return { runs: __mockRuns.length, risk: __riskCalls };
    });
    const picker = page.getByRole('dialog', { name: '献祭卡', exact: true });
    const cards = picker.locator('[data-fgnew-card]');
    const card = id => picker.locator(`[data-fgnew-card="${id}"]`);
    const quantity = id => card(id).locator('..').locator('input');
    const bulkQuantity = picker.getByRole('spinbutton', { name: '每张已选卡的数量' });
    const applyBulk = picker.getByRole('button', { name: '应用到已选', exact: true });
    const summary = picker.locator('.fgnew-count');
    const tabs = picker.getByRole('tab');
    await page.locator('#fgnew-fodder-tab').click();
    await card(8400).waitFor();
    assert.match(await summary.innerText(), /已选 1 种.*合计 1 张/, 'the outstanding Gallery copy is also visible in Fodder');
    await picker.getByRole('button', { name: '清空选择', exact: true }).click();
    assert.deepEqual(await tabs.locator('strong').allTextContents(), ['84 分 · 120.48 金币/百点', '86 分 · 134.15 金币/百点', '83 分 · 158.54 金币/百点']);
    assert.match(await tabs.nth(0).innerText(), /统一参考价 1,000 金币/);
    assert.equal(await cards.locator('.fgnew-card-price').count(), 0);
    assert.deepEqual(await cards.evaluateAll(nodes => nodes.map(n => Number(n.dataset.fgnewCard))), Array.from({ length: 10 }, (_, i) => 8400 + i));
    assert.equal(await card(8409).isDisabled(), true);
    assert.equal(await applyBulk.isDisabled(), true);
    await card(8400).click();
    const qty = quantity(8400);
    await qty.fill('2'); await qty.press('Tab');
    await bulkQuantity.fill('21'); await applyBulk.click();
    assert.equal(await qty.inputValue(), '2');
    for (let id = 8401; id <= 8405; id++) await card(id).click();
    await bulkQuantity.fill('20'); await applyBulk.click();
    assert.match(await summary.innerText(), /合计 7 张/);
    assert.match(await picker.locator('.fgnew-message.fgnew-error:not(.fgnew-bridge-status)').innerText(), /每种16张/);
    await card(8405).click();
    await applyBulk.click();
    assert.match(await summary.innerText(), /合计 100 张 · 参考总价 100,000/);
    for (let id = 8402; id <= 8404; id++) await card(id).click();
    await tabs.nth(1).click();
    assert.equal(await cards.count(), 3, 'show the available count when a rating has fewer than ten');
    await card(8600).click();
    await bulkQuantity.fill('2'); await bulkQuantity.press('Enter');
    assert.equal(await quantity(8601).inputValue(), '1', 'bulk quantity only changes selected cards');
    assert.match(await summary.innerText(), /合计 6 张 · 参考总价 15,000/);
    changePrices();
    await picker.getByRole('button', { name: '刷新榜单 / 价格', exact: true }).click();
    await picker.getByRole('tab', { name: /85 分/ }).waitFor();
    assert.deepEqual(await tabs.locator('strong').allTextContents(), ['86 分 · 134.15 金币/百点', '83 分 · 158.54 金币/百点', '85 分 · 161.90 金币/百点']);
    await picker.locator('.fgnew-review').click();
    assert.equal(await qty.inputValue(), '2');
    assert.equal(await quantity(8600).inputValue(), '2');
    assert.equal(await quantity(8401).inputValue(), '2', 'keep a selection absent from the refreshed bulk price page');
    await quantity(8600).fill('1'); await quantity(8600).press('Tab');
    await quantity(8401).fill('1'); await quantity(8401).press('Tab');
    for (const id of [8400, 8401]) assert.match(await card(id).innerText(), /84 分档 · 1,600 金币/);
    assert.match(await summary.innerText(), /3 种 · 合计 4 张 · 参考总价 10,300/);
    assert.equal(await page.evaluate(() => __mockRuns.length), before.runs);
    await picker.locator('.fgnew-purchase').click();
    const buy = page.locator('#fgnew-buy-overlay');
    assert.deepEqual(await buy.locator('.fgnew-row-range').allTextContents(), ['960 – 1,440', '960 – 1,440', '3,300 – 4,950']);
    await buy.getByRole('button', { name: '开始购买', exact: true }).click();
    await page.waitForFunction(runs => __mockRuns.length === runs + 1 && document.querySelector('.fgnew-phase')?.textContent.includes('等待'), before.runs);
    await page.clock.fastForward(300000);
    await page.waitForFunction(() => !__fodderLatestCards.status().running);
    const outcome = await page.evaluate(({ runs }) => ({ risk: __riskCalls, rounds: __mockRuns.slice(runs).map(r => ({
        targets: r.targets.map(t => [t.resourceId, t.price]), prefs: r.prefs, leaveUnassigned: r.options.leaveUnassigned
    })) }), before);
    assert.equal(outcome.risk, before.risk + 1);
    assert.deepEqual(outcome.rounds.map(r => r.targets), [[[8400, 1600], [8401, 1600], [8600, 5500]], [[8400, 1600]]]);
    for (const round of outcome.rounds) {
        assert.deepEqual(round.prefs, { minPct: 60, maxPct: 90, tries: 2 });
        assert.equal(round.leaveUnassigned, true);
    }
    await buy.getByRole('button', { name: '返回选卡', exact: true }).click();
    await picker.locator('.fgnew-review').click();
    await card(8601).click();
    await page.evaluate(() => { services.User.getUser().getSelectedPersona().isPlaystation = true; });
    await picker.getByRole('button', { name: '刷新榜单 / 价格', exact: true }).click();
    await card(8500).waitFor();
    assert.match(await tabs.nth(0).innerText(), /统一参考价 2,100 金币/);
    assert.match(await picker.locator('.fgnew-count').innerText(), /已选 0 种/);
    await page.setViewportSize({ width: 390, height: 844 });
    const gridFits = await picker.locator('.fgnew-grid').evaluate(grid => grid.clientHeight > 0 && grid.scrollWidth <= grid.clientWidth + 1);
    assert.ok(gridFits);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await picker.getByRole('button', { name: '关闭', exact: true }).click();
    await page.evaluate(() => { services.User.getUser().getSelectedPersona().isPlaystation = false; });
    console.log('PASS fodder ranking, shared rating prices, cross-rating bulk quantities, atomic limits, refresh, confirmation and retry');
}
async function checkSharedBuying(page) {
    const before = await page.evaluate(() => {
        // Two exact versions appear in both sources, with different reference prices.
        const team = __fodder.gallery.sets.get('clubs:team-a');
        for (const id of [8600, 8601]) team.cards.push({ id, name: 'Shared ' + id, rating: 86 });
        return { runs: __mockRuns.length, risk: __riskCalls };
    });
    const picker = page.locator('#fgnew-picker-overlay');
    const tab = name => picker.locator('.fgnew-mode-tabs').getByRole('button', { name, exact: true }).click();
    const card = id => picker.locator('[data-fgnew-card="' + id + '"]');
    const summary = picker.locator('.fgnew-count');
    const buy = page.locator('#fgnew-buy-overlay');
    await page.locator('#fgnew-fodder-tab').click();
    await card(8600).click();
    await card(8600).locator('..').getByRole('spinbutton').fill('2');
    await card(8600).locator('..').getByRole('spinbutton').press('Tab');
    await tab('自由选购');
    await card(9101).click();
    await card(8601).click();
    assert.equal(await card(8600).getAttribute('aria-pressed'), 'true');
    assert.match(await summary.innerText(), /3 种.*4 张.*13,000/);
    await tab('最新卡');
    assert.match(await summary.innerText(), /3 种.*4 张.*13,000/);
    await tab('献祭卡');
    await picker.getByRole('tab', { name: /86 分/ }).click();
    assert.equal(await card(8601).getAttribute('aria-pressed'), 'true');
    await picker.locator('.fgnew-select-visible').click();
    await card(8602).click();
    assert.match(await summary.innerText(), /3 种.*4 张.*13,000/, 'select all preserves the original source price');
    for (const [mode, refresh] of [['自由选购', '刷新球队 / 价格'], ['献祭卡', '刷新榜单 / 价格']]) {
        await tab(mode);
        await page.waitForFunction(() => !document.querySelector('.fgnew-purchase').disabled);
        await page.clock.fastForward(300001);
        await picker.locator('.fgnew-purchase').click();
        assert.equal(await buy.count(), 0, 'expired prices require refresh');
        await picker.getByRole('button', { name: refresh, exact: true }).click();
        await page.waitForFunction(() => !document.querySelector('.fgnew-purchase').disabled);
        await picker.locator('.fgnew-review').click();
        assert.equal(await picker.locator('[data-fgnew-card]').count(), 3);
        assert.match(await card(8600).innerText(), /86 分档 · 5,500 金币/);
        assert.match(await card(8601).innerText(), /收藏馆准确版本[\s\S]*1,000 金币/);
        await picker.locator('.fgnew-purchase').click();
        assert.equal(await buy.locator('.fgnew-buy-row').count(), 3);
        if (mode === '自由选购') await buy.getByRole('button', { name: '关闭', exact: true }).click();
    }
    assert.equal(await page.evaluate(() => __mockRuns.length), before.runs);
    await buy.getByRole('button', { name: '开始购买', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.fgnew-phase')?.textContent.includes('等待'));
    await page.clock.fastForward(300000);
    await page.waitForFunction(() => !__fodderLatestCards.status().running);
    const result = await page.evaluate(n => ({ risk: __riskCalls,
        orders: __mockRuns.slice(n).map(run => run.targets.map(t => [t.resourceId, t.price])) }), before.runs);
    assert.equal(result.risk, before.risk + 1);
    assert.deepEqual(result.orders, [[[8600, 5500], [9101, 1000], [8601, 1000]], [[8600, 5500]]]);
    await buy.getByRole('button', { name: '返回选卡', exact: true }).click();
    await tab('自由选购');
    assert.match(await summary.innerText(), /已选 0 种/);
    await picker.getByRole('button', { name: '关闭', exact: true }).click();
    console.log('PASS shared Gallery/Fodder selection, overlapping versions, both price refreshes and one mixed purchase');
}
async function checkLatestGalleryList(page) {
    // Same-day releases keep FUTBIN's order. Some squad paths contain encoded spaces.
    const promos = [
        ['ThunderstruckIcons2', 'Thunderstruck Icons 2', '27.11.26'],
        ['Thunderstruck%20Team%202', 'Thunderstruck Team 2', '27.11.26'],
        ['TOTW11', 'Team Of The Week 11', '25.11.26'],
        ['FC%20Pro%20Team%201', 'FC Pro Team 1', '23.11.26'],
        ['ThunderstruckIcons', 'Thunderstruck Icons', '20.11.26']
    ];
    const catalogue = promos.map(([slug, name, date]) => `<a href="/27/totw/${slug}">${name} <span>${date}</span></a>`).join('');
    const titles = promos.slice(0, 3).map(([, name]) => 'EA FC 27 ' + name);
    // Synthetic catalogue IDs: the last two rows are distinct versions of the same player.
    const names = ['Alessandro Nesta', 'Bruno Miguel Borges Fernandes', 'Warren Zaïre-Emery', 'Micky van de Ven', 'Micky van de Ven'];
    const roster = (indices, holo) => '<h1>EA FC 27 Thunderstruck Team 2</h1>' +
        (holo ? '' : '<a href="/27/totw/Thunderstruck%20Team%202?holo=true">Holo</a>') +
        '<table>' + indices.map(i => `<tr><td>87</td><td><a href="/27/player/${100 + i}/test">${names[i]}</a></td></tr>`).join('') + '</table>';
    await page.route('**/public?**', route => {
        const url = new URL(new URL(route.request().url()).searchParams.get('url'));
        if (url.pathname === '/27/squads') return route.fulfill({ body: catalogue });
        if (url.pathname === '/27/totw/ThunderstruckIcons2') return route.fulfill({ body: teamHTML(promos[0][1]) });
        if (url.pathname !== '/27/totw/Thunderstruck%20Team%202') return route.fallback();
        const holo = url.searchParams.has('holo');
        return route.fulfill({ contentType: 'text/plain', body: roster(holo ? [4] : [0, 1, 2, 3], holo) });
    });
    await page.goto(eaURL);
    await page.evaluate(() => {
        localStorage.removeItem('fg-latest-public-catalogue-v3-27');
        localStorage.setItem('fg-latest-public-catalogue-v2-27', JSON.stringify({
            at: Date.now(), squads: [{ slug: 'Old', name: 'EA FC 27 Old' }]
        }));
    });
    await bootScripts(page);
    await page.evaluate(() => {
        __fodder.gallery.index.push({ slug: 'ligue1', name: '法甲', sets: [{ slug: 'psg', name: '巴黎圣日耳曼' }] });
        __fodder.gallery.sets.set('ligue1:psg', { cards: [{ id: 9300, name: 'Nuno Mendes', rating: 85 }] });
    });
    await page.locator('#fgnew-latest-tab').click();
    const picker = page.locator('#fgnew-picker-overlay');
    await picker.getByRole('tab', { name: /Thunderstruck Team 2/ }).click();
    assert.deepEqual(await picker.getByRole('tab').locator('strong').allTextContents(), titles);
    const tab = name => picker.locator('.fgnew-mode-tabs').getByRole('button', { name, exact: true }).click();
    for (const [i, name] of names.entries()) {
        const version = i === 4 ? '签名／全息版' : '普通版';
        await picker.getByRole('button', { name: new RegExp(name + ' · ' + version) }).click();
    }
    await tab('自由选购');
    await picker.getByLabel('分类', { exact: true }).selectOption('ligue1');
    await picker.getByRole('button', { name: /Nuno Mendes · 收藏馆准确版本/ }).click();
    const buy = page.locator('#fgnew-buy-overlay');
    for (const [source, refresh] of [['自由选购', '刷新球队 / 价格'], ['最新卡', '刷新批次 / 价格']]) {
        if (source === '最新卡') await tab(source);
        await picker.getByRole('button', { name: refresh, exact: true }).click();
        await picker.locator('.fgnew-purchase').click();
        assert.deepEqual(await buy.locator('.fgnew-buy-name').allTextContents(), [...names, 'Nuno Mendes']);
        assert.deepEqual(await buy.locator('.fgnew-buy-row').evaluateAll(nodes => nodes.map(n => n.dataset.resourceId)),
            ['1100', '1101', '1102', '1103', '1104', '9300']);
        assert.deepEqual(await buy.locator('.fgnew-buy-variant').allTextContents(),
            ['普通版', '普通版', '普通版', '普通版', '签名／全息版', '收藏馆准确版本']);
        await buy.getByRole('button', { name: '关闭', exact: true }).click();
    }
    assert.equal(await page.evaluate(() => window.__mockRuns?.length || 0), 0);
    await picker.getByRole('button', { name: '关闭', exact: true }).click();
    await page.reload();
    await bootScripts(page);
    assert.deepEqual(await page.evaluate(() => __fodderLatestCards.status().batches), titles, 'restore the encoded squad from the current catalogue cache');
    await page.unroute('**/public?**');
    console.log('PASS five latest versions including normal/Holo van de Ven plus PSG Mendes in one six-row purchase preview');
}
async function bootScripts(page) {
    await page.addScriptTag({ path: require.resolve('lodash/lodash.js') });
    await page.evaluate(installEaMocks, prototypes);
    await page.evaluate(() => {
        window.GM_xmlhttpRequest = options => {
            fetch('/public?url=' + encodeURIComponent(options.url)).then(r => r.text()).then(text =>
                options.onload?.({ status: 200, responseText: text, finalUrl: options.url })).catch(error => options.onerror?.(error));
            return { abort() {} };
        };
    });
    await page.addScriptTag({ content: fsu });
    assert.equal(await page.evaluate(() => !!window.events?.smartSbcFill), true);
    await page.addScriptTag({ content: oao });
    await page.addScriptTag({ content: fodder });
    await page.waitForFunction(() => window.__fodderLatestCards?.status().ready, null, { timeout: 10000 });
}
async function checkGallerySidebar(browser) {
    const page = await browser.newPage();
    try {
        const fixture = read('test/fixtures/fodder-core.js');
        const core = fixture.slice(0, fixture.lastIndexOf('    const nav =')) + `
        function label(key) { return key === 'gallery.title' ? '图鉴' : key; }
        const hubId = 'fodder-gg-nav-tab', galleryId = 'fodder-gg-gallery-screen';
        function nativeScreen(config) {
            function open() {
                if (document.getElementById(config.screenId)) return;
                document.querySelector('#fodder-gg-hub')?.remove();
                const screen = document.createElement('section'); screen.id = config.screenId;
                config.renderBody(screen); document.body.append(screen);
            }
            return { open, syncChrome() {}, mountTab() {
                if (config.parentTabId || document.getElementById(config.tabId)) return;
                const tab = document.createElement('button'); tab.id = config.tabId;
                tab.className = 'ut-tab-bar-item'; tab.innerHTML = config.tabHtml();
                tab.onclick = open; document.querySelector('.ut-tab-bar').append(tab);
            } };
        }
        const gallery = nativeScreen({ ns:'gallery', parentTabId:hubId, screenId:galleryId,
            label:() => label('gallery.title'), renderBody:screen => {
                const row = document.createElement('nav');
                for (const name of ['全部套装', '获取代币', '提升分数']) {
                    const tab = document.createElement('button'); tab.textContent = name; row.append(tab);
                }
                screen.append(row);
            } });
        function syncGallery() { gallery.syncChrome(); }
        const feature = { id:'gallery', ids:['fodder-gg-gallery-screen'], mount:() => { syncGallery(); } };
        const cleanup = { backendUi:['fodder-gg-nav-tab', 'fodder-gg-gallery-screen'] };
        window.__mockCleanup = () => cleanup.backendUi.forEach(id => document.getElementById(id)?.remove());
        window.__mockDisableGallery = () => feature.ids.forEach(id => document.getElementById(id)?.remove());
        window.__mockRenderSidebar = () => {
            document.querySelector('.ut-tab-bar')?.remove();
            const nav = document.createElement('nav'); nav.className = 'ut-tab-bar';
            const hub = document.createElement('button'); hub.id = hubId; hub.textContent = 'Fodder GG';
            hub.onclick = () => {
                const tile = document.createElement('button'); tile.id = 'fodder-gg-hub'; tile.textContent = '图鉴';
                tile.onclick = gallery.open; document.body.append(tile);
            };
            nav.append(hub); document.body.prepend(nav); feature.mount(); feature.mount();
        };
        window.__mockRenderSidebar();
        })();`;
        let nativeCore = core;
        await page.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.href === eaURL) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' });
            if (url.pathname === '/client.core.js') return route.fulfill({ contentType: 'application/javascript', body: nativeCore,
                headers: { 'access-control-allow-origin': '*' } });
            return route.fulfill({ contentType: 'application/json', body: '{}' });
        });
        const sidebar = page.locator('.ut-tab-bar > #fodder-gg-gallery-tab');
        const gallery = page.locator('#fodder-gg-gallery-screen');
        await page.goto(eaURL);
        await bootScripts(page);
        assert.equal(await sidebar.count(), 1, 'the hub-only core needs a direct Gallery entry');
        assert.equal(await gallery.count(), 0, 'mounting must not open Gallery');
        await page.evaluate(() => __mockRenderSidebar());
        assert.equal(await sidebar.count(), 1, 'EA sidebar rebuild restores a single entry');
        await sidebar.click();
        await gallery.getByRole('button', { name: '自由选购' }).waitFor();
        await gallery.getByRole('button', { name: '最新卡' }).waitFor();
        await gallery.getByRole('button', { name: '自由选购' }).click();
        await page.locator('.fgnew-gallery-label select').first().waitFor();
        await page.evaluate(() => __mockDisableGallery());
        assert.equal(await sidebar.count(), 0);
        assert.equal(await gallery.count(), 0);
        await page.evaluate(() => __mockRenderSidebar());
        await page.evaluate(() => __mockCleanup());
        assert.equal(await sidebar.count(), 0);
        assert.equal(await page.evaluate(() => (window.__mockRuns?.length || 0) + __eaCalls.buys + __eaCalls.saves + __eaCalls.submits), 0);

        const registered = core.replace('function nativeScreen(config)', 'const routes = new Map(); function register(ns, api) { routes.set(ns, api); } function nativeScreen(config)')
            .replace('return { open, syncChrome()', 'function close() {} function isOpen() {} return register(config.ns, { open, close, isOpen }), { open, close, isOpen, syncChrome()');
        nativeCore = registered;
        await page.goto(eaURL);
        await bootScripts(page);
        await sidebar.click();
        await gallery.getByRole('button', { name: '自由选购' }).waitFor();
        nativeCore = registered.replace('register(config.ns, { open, close, isOpen })', 'register(config.ns, { open: close, close, isOpen })');
        await page.goto(eaURL);
        await bootScripts(page);
        assert.equal(await sidebar.count(), 0, 'a mismatched registered route must preserve native navigation');
        nativeCore = core.replace('syncChrome() {}, mountTab()', 'syncChrome() {}, changedTab()');
        await page.goto(eaURL);
        await bootScripts(page);
        assert.equal(await sidebar.count(), 0, 'an unknown cleanup structure must leave native navigation alone');
        await page.locator('#fodder-gg-nav-tab').click();
        await page.locator('#fodder-gg-hub').click();
        await gallery.getByRole('button', { name: '自由选购' }).waitFor();
        assert.equal(await page.evaluate(() => __mockCoreLoads), 1);
        console.log('PASS Gallery sidebar shortcut, native Gallery entry, sidebar remount and safe fallback');
    } finally { await page.close(); }
}
async function checkScoreRanking(page) {
    const panel = page.locator('.fgnew-score-ranking');
    const rows = panel.locator('tbody tr');
    const ids = () => rows.evaluateAll(list => list.map(row => Number(row.dataset.resourceId)));
    const mount = () => page.evaluate(() => {
        const screen = document.createElement('section'); screen.id = 'fodder-gg-gallery-screen';
        screen.innerHTML = '<div class="fdk-gl-flat"><div class="fdk-lv-cards"></div><form class="fdk-lv-add"></form><p>第 1/21 次购买</p></div>';
        document.body.append(screen);
        const gallery = __fodder.gallery;
        gallery.topTab = 'pts'; gallery.goal = 15; gallery.selected = [991];
        gallery.bought = [106]; gallery.cardInfo = new Map([
            [101, { name: 'Same Player', rating: 89, rare: 7 }], [102, { name: 'Same Player', rating: 90, rare: 8 }]
        ]);
        __fodder.config = { rarities: { 7: 'Base', 8: 'Promo' } };
        __fodder.personaHash = 'test-hash'; __fodder.personaHashFor = String(services.User.getUser().getSelectedPersona().id);
        gallery.opp = { base: 'test-hash|f|pc', owned: [{ id: 105 }], data: { upgrades: [
            [101,10000,6000], [102,25000,20000], [103,9950,50000], [104,20000,12000],
            [105,10000,50000], [106,10000,50000], [107,18000,0], [108,0,1000], [102,25000,20000]
        ].map(([id,price,gain]) => ({ id, price, gain })) } };
    });
    await mount();
    await panel.locator('summary').click();
    await rows.first().waitFor();
    assert.deepEqual(await ids(), [102, 101, 104], 'rank all single-card upgrades by value independently of an active plan');
    assert.match(await rows.first().innerText(), /Promo.*ID 102/s);
    assert.equal(await rows.first().locator('td').last().innerText(), '8,000');
    await panel.locator('input').fill('20000');
    assert.deepEqual(await ids(), [102, 104]);
    await panel.locator('input').fill('30000');
    assert.match(await panel.innerText(), /没有达到最低卡价/);
    await panel.locator('input').fill('10000');
    await page.evaluate(() => { __fodder.gallery.opp.base = 'test-hash|f|console'; });
    await panel.getByText(/当前账号或平台/).waitFor();
    assert.equal(await rows.count(), 0);
    await page.evaluate(() => { __fodder.gallery.opp.base = 'test-hash|f|pc'; __fodder.gallery.opp.data.upgrades = [{ id: 104, price: 12000, gain: 3000 }]; });
    await rows.first().waitFor();
    assert.deepEqual(await ids(), [104]);
    await page.evaluate(() => { __fodder.personaHashFor = 'different-persona'; });
    await panel.getByText(/当前账号或平台/).waitFor();
    assert.deepEqual(await page.evaluate(() => [__fodder.gallery.goal, __fodder.gallery.selected, __eaCalls.buys, (window.__mockRuns || []).length]),
        [15, [991], 0, 0]);
    await page.evaluate(() => { __fodder.gallery.topTab = 'tok'; });
    await panel.waitFor({ state: 'detached' });
    await page.evaluate(() => { document.getElementById('fodder-gg-gallery-screen').remove(); __fodder.gallery.selected = []; });
    console.log('PASS Gallery single-card ranking, inclusive price floor, score efficiency, card versions, account/platform isolation and manual purchase only');
}
async function checkNativeScoreRanking(browser, core) {
    // Keep the hosted Gallery view and pagination. Replace startup and external reads for the fixture.
    const startup = 'WO(),mJ(),X$(),$q(),xj(),eF(),qU(),AR(),iJ(),VF(),yL(Hp),vJ(),tq()';
    assert.equal(core.split(startup).length, 2);
    const offline = core.replace(startup, `mJ();
        window.__fodder = {personaHash:'test',personaHashFor:String(services.User.getUser().getSelectedPersona().id)};
        Cp=()=>{}; WA=()=>{}; Np=()=>{}; Qi=()=>{};
        VA=()=>ke(fK,{view:k$(),onOpen:I$});
        window.mountScore=()=>{
            const gallery=Z();
            gallery.topTab='pts'; gallery.plansAsked=true;
            gallery.levels=[{level:10,points:100}];
            const upgrades=[650,700,1000,9950,10000,...Array.from({length:22},(_,i)=>11000+i*1000)]
                .map((price,i)=>({id:i+100,price,gain:500}));
            gallery.cardInfo=new Map(upgrades.map(row=>[row.id,{name:'Card '+row.id,rating:87}]));
            gallery.opp={base:'test|f|pc',owned:[],data:{upgrades}};
            const screen=document.createElement('section'); screen.id='fodder-gg-gallery-screen';
            Mn=Bt(VA());screen.append(Mn.element);document.body.append(screen);
        };`);
    const page = await browser.newPage();
    try {
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/*', route => {
            const url = route.request().url();
            if (url === eaURL) return route.fulfill({ contentType:'text/html', body:'<!doctype html><body></body>' });
            if (url === 'https://fodder.gg/client.core.js') return route.fulfill({ contentType:'application/javascript',
                body:offline, headers:{ 'access-control-allow-origin':'*' } });
            return route.abort();
        });
        await page.goto(eaURL);
        await bootScripts(page);
        await page.evaluate(() => mountScore());
        const rows = page.locator('.fdk-pg-who');
        const panel = page.locator('.fgnew-score-ranking');
        const summary = panel.locator('summary');
        const minimum = panel.locator('input');
        const more = page.locator('.fdk-gl-more button');
        assert.match(await summary.innerText(), /10,000/);
        assert.equal(await rows.count(), 20);
        assert.match(await rows.first().innerText(), /Card 104/);
        await more.click();
        assert.equal(await rows.count(), 23);
        assert.equal(await more.count(), 0);
        await summary.click();
        await minimum.fill('25000');
        assert.equal(await rows.count(), 8);
        assert.match(await rows.first().innerText(), /Card 119/);
        assert.equal(await panel.locator('tbody tr').count(), 8);
        await minimum.fill('');
        assert.equal(await rows.count(), 8);
        await minimum.fill('40000');
        assert.equal(await rows.count(), 0);
        assert.equal(await more.count(), 0);
        await minimum.fill('650');
        assert.equal(await rows.count(), 27);
        assert.equal(await page.evaluate(() => __eaCalls.buys), 0);
        assert.deepEqual(errors, []);
        console.log('PASS hosted Gallery grid, price floor before Show more, and shared ranking input');
    } finally { await page.close(); }
}
async function main() {
    const browser = await chromium.launch({ headless: true, ...(process.env.FC27_CHROMIUM_PATH ? { executablePath: process.env.FC27_CHROMIUM_PATH } : {}) });
    try {
        const listingOnly = process.argv.includes('--purchase-listing');
        if (listingOnly && !process.env.FC27_FODDER_CORE_PATH) throw new Error('Set FC27_FODDER_CORE_PATH to the hosted core for this regression');
        if (process.env.FC27_FODDER_CORE_PATH) {
            const core = fs.readFileSync(process.env.FC27_FODDER_CORE_PATH, 'utf8');
            await require('./fodder-purchase-listing-browser.cjs')(browser, fodder, core, bootScripts, eaURL, publicBody);
            if (listingOnly) return;
            await require('./fodder-market-browser.cjs')(browser, fodder, core);
            await checkNativeScoreRanking(browser, core);
        }
        await checkGallerySidebar(browser);
        const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
        let goldRefreshed = false;
        const errors = []; page.on('pageerror', error => errors.push(error.stack || error.message));
        await page.route('**/*', route => {
            const u = new URL(route.request().url());
            if (u.href === eaURL) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head></head><body><h1>FC27 offline test</h1></body></html>' });
            if (u.pathname === '/client.core.js') return route.fulfill({ contentType: 'application/javascript', body: read('test/fixtures/fodder-core.js'), headers: { 'access-control-allow-origin': '*' } });
            if (u.pathname === '/public') return route.fulfill({ contentType: 'text/plain', body: publicBody(u.searchParams.get('url'), goldRefreshed) });
            return route.fulfill({ contentType: 'application/json', body: '{}', headers: { 'access-control-allow-origin': '*' } });
        });
        await page.goto(eaURL);
        await bootScripts(page);
        assert.equal(await page.evaluate(() => __fodderLatestCards.status().galleryReady), true);
        assert.deepEqual(errors, []);
        assert.equal(await page.evaluate(() => window.__eaCalls.buys + window.__eaCalls.saves + window.__eaCalls.submits), 0);
        console.log('PASS full FSU + OAO + Fodder startup; no automatic saves, purchases or submits');
        await checkScoreRanking(page);
        const academy = await page.evaluate(() => {
            const view = new UTAcademyHubView();
            const slot = { id: 1, name: 'Paid evolution', status: AcademySlotState.NOT_STARTED, coins: 500, points: 50 };
            const label = (slot, currencies) => view.generateSlot(slot, currencies).getRootElement().textContent;
            const labels = [
                label(slot, { coinsEnabled: true, pointsEnabled: false }),
                label(slot, { coinsEnabled: false, pointsEnabled: true }),
                label(slot, { coinsEnabled: false, pointsEnabled: false }),
                label({ ...slot, coins: 0, points: 0, name: 'Free evolution' })
            ];
            const controller = new UTAcademyHubViewController();
            let unobserved = 0;
            const request = { unobserve(owner) { if (owner === controller) unobserved++; } };
            const failed = { success: false, status: 503 };
            const loaded = { success: true, data: { slots: [{ id: 2, endTime: 30 }, { id: 3, endTime: 10 }] } };
            const errorHandled = controller.onRequestHubDataComplete(request, failed) === failed;
            controller.onRequestHubDataComplete(request, loaded);
            return { labels, errorHandled, unobserved, order: loaded.data.slots.map(s => s.id) };
        });
        assert.deepEqual(academy, { labels: ['Paid evolution 500 coins', 'Paid evolution 50 points',
            'Paid evolution', 'Free evolution'], errorHandled: true, unobserved: 2, order: [3, 2] });
        console.log('PASS Evolutions currency options, free tiles, slot ordering and native failure handling');
        await page.waitForFunction(() => __fodderLatestCards.status().entryVisible);
        // The live core now exposes three Gallery tabs; Complete Sets is no longer a top tab.
        await page.evaluate(() => {
            const row = document.querySelector('#mock-gallery-tabs');
            row.querySelectorAll('button:not(#fgnew-latest-tab)').forEach((button, index) => {
                if (index === 3) button.remove();
            });
        });
        await page.waitForTimeout(1100); // Let the existing one-second mounting check run.
        assert.equal(await page.evaluate(() => __fodderLatestCards.status().entryVisible), true,
            'latest cards must remain visible with the three current Gallery tabs');
        assert.equal(await page.locator('#mock-gallery-tabs > #fgnew-latest-tab').count(), 1);
        assert.equal(await page.locator('#fgnew-latest-tab').evaluate(n => n.previousElementSibling.textContent), '提升分数');
        for (const [labels, leaf] of [
            [['All Sets', 'Earn Tokens', 'Increase Score'], false],
            [['全部套裝', '獲取代幣', '提升分數'], true],
            [['分类', '代币', '分数', '套装'], false],
            [['全部套装', '获取代币', '提升分数'], false]
        ]) {
            await page.evaluate(({ labels, leaf }) => {
                const row = document.createElement('div'); row.id = 'mock-gallery-tabs';
                row.style.display = 'flex';
                for (const label of labels) {
                    const control = document.createElement(leaf ? 'span' : 'button');
                    control.textContent = label; row.append(control);
                }
                document.querySelector('#mock-gallery-tabs').replaceWith(row);
            }, { labels, leaf });
            await page.waitForFunction(() => document.querySelector('#mock-gallery-tabs > #fgnew-latest-tab') &&
                __fodderLatestCards.status().entryVisible);
            assert.equal(await page.locator('#fgnew-latest-tab').count(), 1);
            assert.equal(await page.locator('#fgnew-latest-tab').evaluate(n => n.previousElementSibling.textContent), labels.at(-1));
        }
        await page.evaluate(() => { document.querySelector('#mock-gallery-tabs').hidden = true; });
        await page.waitForFunction(() => !__fodderLatestCards.status().entryVisible);
        await page.evaluate(() => { document.querySelector('#mock-gallery-tabs').hidden = false; });
        await page.waitForFunction(() => __fodderLatestCards.status().entryVisible);
        assert.equal(await page.evaluate(() => __eaCalls.buys + __eaCalls.saves + __eaCalls.submits), 0);
        console.log('PASS three/four-tab Gallery layouts, Chinese/Traditional/English labels, leaf controls, remount and hide/restore without duplicates or automatic tasks');
        await page.evaluate(() => {
            Object.assign(info.set, { goldenrange: 82, shield_flag: [], shield_league: [] });
            info.lock = [1];
            window.__inventory = [mockPlayer(1), mockPlayer(2, { loans: 5 }), mockPlayer(3, { upgrades: {} }), mockPlayer(4), mockPlayer(5),
                mockPlayer(6, { rating: 90 }), mockPlayer(7, { rareflag: 20 }), mockPlayer(8, { isEnrolledInAcademy: () => true }),
                mockPlayer(9, { endTime: 999999 }), mockPlayer(10)];
            const squad = mockSquad([mockPlayer(11)]);
            const req = { keys: () => [1], getFirstKey: () => 1, getFirstValue: () => 78, getValue: () => [78], count: 2, scope: 1, buildString: () => '>=78' };
            const challenge = { id: 25, setId: 7, name: 'Offline challenge', eligibilityOperation: 0, eligibilityRequirements: [req], squad,
                onDataChange: { notify() {} } };
            const controller = new UTSBCSquadOverviewViewController();
            window._appMain = { _rootViewController: { currentController: { currentController: { currentController: controller } } } };
            controller._challenge = challenge; controller._squad = squad;
            controller.initWithSBCSet();
            const detail = new UTSBCSquadDetailPanelViewController(); detail._challenge = challenge;
            const host = document.createElement('div'); host.id = 'sbc-actions'; document.body.append(host);
            const view = { _btnExchange: new UTStandardButtonControl(), _btnSquadBuilder: new UTStandardButtonControl(),
                _challengeDetails: { getRootElement: () => host, _groupRewardList: { getRootElement: () => host } } };
            view._btnExchange.setText('EA exchange'); host.append(view._btnExchange.getRootElement());
            detail._view = view; detail.initWithSBCSet();
            window.__sbcController = controller;
        });
        assert.equal(await page.getByRole('button', { name: '智能填充（按任务条件）', exact: true }).count(), 1);
        assert.equal(await page.getByRole('button', { name: '整组规划 / 缺卡补购', exact: true }).count(), 1);
        await page.getByRole('button', { name: '智能填充（按任务条件）', exact: true }).click();
        await page.waitForFunction(() => !info.run.smartSbc);
        const outcome = await page.evaluate(() => ({ ...__eaCalls, ids: __sbcController._challenge.squad.getPlayers().slice(0, 2).map(s => s.item.id) }));
        assert.equal(outcome.saves, 1, JSON.stringify(outcome)); assert.equal(outcome.submits, 0); assert.equal(outcome.buys, 0);
        assert.deepEqual(outcome.ids, [11, 4], 'keep the placed player; reject lock, loan, evolution, active squad, high rating and special cards');
        console.log('PASS actual FSU27.1 challenge hooks, unique buttons, real filters and smart-fill save without submit');
        // Exercise the real FSU card renderer after a squad change, without re-entering SBC.
        await page.evaluate(() => {
            repositories.Item.unassigned = new Map();
            repositories.Item.storage = new Map();
            __sbcController.className = 'UTSBCSquadOverviewViewController';
            const clubValues = repositories.Item.club.items.values;
            repositories.Item.club.items.values = () => __inventory;
            info.academy = [];
            Object.assign(info.set, { card_price: true, card_meta: false });
            const bodyType = events.getPlayerBodyType;
            events.getPlayerBodyType = () => null;
            const host = document.createElement('div');
            host.className = 'ut-squad-pitch-view sbc'; host.id = 'sbc-price-regression';
            document.body.append(host);
            const palette = { getExpColorMap: () => ({ name: { r: 255, g: 255, b: 255 },
                background: { r: 0, g: 0, b: 0 }, dividers: { r: 255, g: 255, b: 255 } }) };
            const player = id => mockPlayer(id, { type: 'player', isLeftFoot: () => false,
                getSkillMoves: () => 3, getWeakFoot: () => 3, isGK: () => false });
            const mount = (id, index, cached = false) => {
                const p = player(id), slot = document.createElement('div');
                slot.className = 'ut-squad-slot-view'; slot.setAttribute('index', index);
                host.append(slot);
                const v = new UTPlayerItemView(); v.__root = document.createElement('div');
                v.__root.className = 'small player item'; slot.append(v.__root);
                // Fodder's real remote core owns this separate badge and may add it late.
                const badge = document.createElement('div'); badge.className = 'fodder-gg-item-price';
                badge.textContent = '1,000'; slot.append(badge);
                if (cached) info.roster.data[id] = { n: 850, y: 0 };
                else delete info.roster.data[id];
                v.renderItem(p, palette);
                return { v, p, slot, badge };
            };
            window.__priceRegression = { mount, player, palette, host, bodyType, clubValues,
                originalLoad: events.loadPlayerInfo, originalPrice: events.getPriceForUrl, batches: [], pending: [] };
            events.getPriceForUrl = ids => new Promise(resolve => {
                __priceRegression.batches.push(ids);
                __priceRegression.pending.push(() => resolve(Object.fromEntries(ids.filter(id => id !== 8103)
                    .map(id => [id, { n: 1000 + id, y: 0 }]))));
            });
            __priceRegression.cards = [mount(8101, 0, true), mount(8102, 1), mount(8103, 2)];
        });
        await page.waitForFunction(() => document.querySelectorAll('#sbc-price-regression .fsu-PriceBar').length === 3, null, { timeout: 5000 })
            .catch(error => { throw new Error(error.message + '\n' + errors.join('\n')); });
        const priceBefore = await page.evaluate(() => ({
            overlap: getComputedStyle(__priceRegression.cards[0].badge).display !== 'none',
            requests: __priceRegression.batches.length
        }));
        assert.equal(priceBefore.overlap, false, 'a priced FSU card must not also show the Fodder price badge');
        await page.waitForFunction(() => __priceRegression.batches.length === 1);
        assert.deepEqual(await page.evaluate(() => __priceRegression.batches[0].slice().sort()), [8102, 8103], 'batch only the two missing versions');
        await page.evaluate(() => __priceRegression.pending.shift()());
        await page.waitForFunction(() => __priceRegression.cards[1].slot.querySelector('.fsu-PriceValue').textContent.replace(/\D/g, '') === '9102');
        assert.deepEqual(await page.evaluate(() => __priceRegression.cards.map(c => ({
            fsu: c.slot.querySelectorAll('.fsu-PriceBar').length,
            fodder: getComputedStyle(c.badge).display !== 'none'
        }))), [{ fsu: 1, fodder: false }, { fsu: 1, fodder: false }, { fsu: 1, fodder: true }], 'keep the alternate quote when FSU has no price');
        await page.evaluate(() => {
            const r = __priceRegression, c = r.cards[1];
            c.v.renderItem(c.p, r.palette); c.v.renderItem(c.p, r.palette);
            const lateBadge = c.badge.cloneNode(true); c.slot.append(lateBadge);
        });
        await page.waitForFunction(() => Array.from(__priceRegression.cards[1].slot.querySelectorAll('.fodder-gg-item-price')).every(b => getComputedStyle(b).display === 'none'));
        assert.equal(await page.evaluate(() => __priceRegression.cards[1].slot.querySelectorAll('.fsu-PriceBar').length), 1);
        assert.equal(await page.evaluate(() => __priceRegression.batches.length), 1, 'cached re-renders must not request prices again');
        await page.evaluate(() => {
            const r = __priceRegression;
            r.reused = r.mount(8104, 3);
            r.reused.v.renderItem(r.reused.p, r.palette);
            r.reused.v.renderItem(r.reused.p, r.palette);
        });
        await page.waitForFunction(() => __priceRegression.batches.length === 2);
        assert.deepEqual(await page.evaluate(() => __priceRegression.batches[1]), [8104], 'coalesce repeated renders of an uncached version');
        await page.evaluate(() => {
            const r = __priceRegression;
            r.reused.p = r.player(8105); r.reused.v.renderItem(r.reused.p, r.palette);
        });
        await page.waitForFunction(() => __priceRegression.batches.length === 3);
        await page.evaluate(() => __priceRegression.pending[1]());
        await page.waitForFunction(() => __priceRegression.reused.slot.querySelector('.fsu-PriceValue').textContent.replace(/\D/g, '') === '9105');
        await page.evaluate(() => __priceRegression.pending[0]());
        await page.waitForFunction(() => info.roster.data[8104]?.n === 9104);
        assert.equal(await page.evaluate(() => __priceRegression.reused.slot.querySelector('.fsu-PriceValue').textContent.replace(/\D/g, '')), '9105', 'late quote for the old card must not replace the current version');
        await page.evaluate(() => {
            const r = __priceRegression;
            r.pending.length = 0;
            r.removed = r.mount(8106, 4);
        });
        await page.waitForFunction(() => __priceRegression.batches.length === 4);
        await page.evaluate(() => {
            __priceRegression.removed.slot.remove();
            __priceRegression.pending.shift()();
        });
        await page.waitForFunction(() => info.roster.data[8106]?.n === 9106);
        assert.equal(await page.evaluate(() => __priceRegression.removed.slot.isConnected), false);
        await page.evaluate(() => {
            const r = __priceRegression;
            info.set.card_price = false;
            r.disabled = r.mount(8107, 5, true);
        });
        await page.waitForFunction(() => __priceRegression.disabled.v.__root.querySelector('span[p-id]'));
        assert.equal(await page.evaluate(() => __priceRegression.disabled.slot.querySelectorAll('.fsu-PriceBar').length), 0, 'respect the card price display setting');
        assert.equal(await page.evaluate(() => getComputedStyle(__priceRegression.disabled.badge).display !== 'none'), true);
        await page.evaluate(() => {
            const r = __priceRegression;
            events.loadPlayerInfo = r.originalLoad; events.getPriceForUrl = r.originalPrice;
            events.getPlayerBodyType = r.bodyType; r.host.remove();
            repositories.Item.club.items.values = r.clubValues;
            info.set.card_price = true;
        });
        console.log('PASS SBC live card price batching, no FSU/Fodder overlap, missing-price fallback, repeated renders, stale replies, removed cards and display setting');
        const hooks = await page.evaluate(() => UTSBCSquadOverviewViewController.prototype.initWithSBCSet.toString());
        await page.addScriptTag({ content: fsu });
        assert.equal(await page.evaluate(() => UTSBCSquadOverviewViewController.prototype.initWithSBCSet.toString()), hooks);
        await highValue.run(page);
        await page.getByRole('button', { name: '最新卡', exact: true }).click();
        await page.waitForFunction(() => document.querySelectorAll('.fgnew-card:not(:disabled)').length === 30);
        assert.equal(await page.locator('.fgnew-batch').count(), 3);
        const layout = await page.evaluate(() => {
            const grid = document.querySelector('.fgnew-grid'), card = document.querySelector('.fgnew-card-tile');
            return { tile: card.getBoundingClientRect().height, scrollHeight: grid.scrollHeight, height: grid.clientHeight,
                qty: card.querySelector('input').getBoundingClientRect().height };
        });
        assert.ok(layout.tile >= 350 && layout.qty >= 27 && layout.scrollHeight > layout.height, JSON.stringify(layout));
        for (const [width, height] of [[1280, 720], [390, 844]]) {
            await page.setViewportSize({ width, height });
            const small = await page.evaluate(() => {
                const grid = document.querySelector('.fgnew-grid');
                return { card: document.querySelector('.fgnew-card-tile').getBoundingClientRect().height,
                    width: grid.clientWidth, scrollWidth: grid.scrollWidth, height: grid.clientHeight, scrollHeight: grid.scrollHeight };
            });
            assert.ok(small.card >= 350 && small.height > 0 && small.scrollHeight > small.height && small.scrollWidth <= small.width + 1,
                `${width}x${height}: ${JSON.stringify(small)}`);
        }
        await page.setViewportSize({ width: 1440, height: 1000 });
        console.log('PASS 3 recent batches, 30 full-height native card faces, quantity controls and internal scrolling');
        const tile = i => page.locator('.fgnew-card-tile').nth(i);
        const choose = async (i, count) => {
            await tile(i).locator('.fgnew-card').click();
            if (count !== 1) { await tile(i).locator('input').fill(String(count)); await tile(i).locator('input').press('Tab'); }
        };
        // Quantity caps: an out-of-range number is rejected, and total copies cannot exceed 100.
        for (let i = 0; i < 5; i++) await choose(i, 20);
        await tile(5).locator('.fgnew-card').click();
        assert.match(await page.locator('.fgnew-count').innerText(), /合计 100 张/);
        await page.getByRole('button', { name: '清空选择', exact: true }).click();
        await choose(0, 1); await tile(0).locator('input').fill('21'); await tile(0).locator('input').press('Tab');
        assert.equal(await tile(0).locator('input').inputValue(), '1');
        await tile(0).locator('input').fill('3'); await tile(0).locator('input').press('Tab'); await choose(1, 1);
        await page.getByRole('button', { name: '购买所选球员', exact: true }).click();
        await page.getByRole('button', { name: '开始购买', exact: true }).click();
        await page.waitForFunction(() => __mockRuns?.length === 1 && document.querySelector('.fgnew-phase')?.textContent.includes('等待'));
        assert.equal(await page.evaluate(() => __fodderLatestCards.status().running), true);
        await page.evaluate(() => events.smartSbcFill(__sbcController, __sbcController._fsu.smartSbcBtn));
        assert.equal(await page.evaluate(() => __eaCalls.saves), 1, 'Fodder active task must block smart SBC');
        await page.clock.fastForward(300000);
        await page.waitForFunction(() => __mockRuns.length === 2);
        await page.clock.fastForward(300000);
        await page.waitForFunction(() => !__fodderLatestCards.status().running);
        const rounds = await page.evaluate(() => ({ risk: __riskCalls, runs: __mockRuns.map(r => ({ ids: r.targets.map(t => t.resourceId), prefs: r.prefs,
            flags: [r.options.leaveUnassigned, r.options.keepDuplicates] })), cards: document.querySelector('.fgnew-progress-count').textContent }));
        assert.deepEqual(rounds.runs.map(r => r.ids), [[1100, 1101], [1100], [1100]]);
        assert.equal(rounds.risk, 1); assert.match(rounds.cards, /4\s*\/\s*4/);
        for (const r of rounds.runs) { assert.deepEqual(r.prefs, { minPct: 60, maxPct: 90, tries: 2 }); assert.deepEqual(r.flags, [true, true]); }
        console.log('PASS 1–20/100 caps, exact-version 3+1 quantities, no double counting, only shortages retried every 5 minutes, fixed price settings');
        // Stop during the five-minute wait must prevent any later round.
        await page.getByRole('button', { name: '返回选卡', exact: true }).click();
        await page.getByRole('button', { name: '刷新批次 / 价格', exact: true }).click();
        await page.waitForFunction(() => document.querySelectorAll('.fgnew-card:not(:disabled)').length === 30 && !document.querySelector('.fgnew-select-visible').disabled);
        await choose(2, 2);
        await page.getByRole('button', { name: '购买所选球员', exact: true }).click();
        await page.getByRole('button', { name: '开始购买', exact: true }).click();
        await page.waitForFunction(() => __mockRuns.length === 4);
        await page.getByRole('button', { name: '停止购买', exact: true }).click();
        await page.clock.fastForward(600000);
        assert.equal(await page.evaluate(() => __mockRuns.length), 4);
        assert.equal(await page.evaluate(() => __fodderLatestCards.status().running), false);
        console.log('PASS stop cancels remaining quantities and future retry timers');
        await page.getByRole('button', { name: '返回选卡', exact: true }).click();
        await page.getByRole('button', { name: '清空选择', exact: true }).click();
        await page.getByRole('button', { name: '刷新批次 / 价格', exact: true }).click();
        await page.waitForFunction(() => document.querySelectorAll('.fgnew-card:not(:disabled)').length === 30 && !document.querySelector('.fgnew-select-visible').disabled);
        await page.evaluate(() => { window.__mockOutcome = 'unknown'; });
        await choose(3, 2);
        await page.getByRole('button', { name: '购买所选球员', exact: true }).click();
        await page.getByRole('button', { name: '开始购买', exact: true }).click();
        await page.waitForFunction(() => __mockRuns.length === 5 && !__fodderLatestCards.status().running);
        await page.clock.fastForward(600000);
        assert.equal(await page.evaluate(() => __mockRuns.length), 5);
        assert.match(await page.locator('.fgnew-run-info').innerText(), /不明确/);
        console.log('PASS ambiguous native outcome halts quantity retries');
        // The shared native factory also protects original Gallery purchases during smart SBC.
        const blocked = await page.evaluate(() => {
            info.run.smartSbc = true;
            try { __fodder.mockFactory([{ resourceId: 9001, price: 1000 }]); return false; }
            catch (error) { return /智能 SBC/.test(error.message); }
            finally { info.run.smartSbc = false; }
        });
        assert.equal(blocked, true);
        console.log('PASS smart SBC blocks the shared Fodder purchase factory; duplicate FSU does not install hooks twice');
        await page.getByRole('button', { name: '返回选卡', exact: true }).click();
        await page.getByRole('button', { name: '清空选择', exact: true }).click();
        await page.getByRole('button', { name: '收藏馆', exact: true }).click();
        await page.evaluate(() => {
            window.__mockOutcome = 'bad';
            const modal = document.createElement('section'); modal.id = 'mock-gallery-modal'; modal.setAttribute('role', 'dialog');
            modal.style.cssText = 'padding:20px;background:#172536;color:white';
            modal.innerHTML = '<h3>收藏馆购买</h3><div><label>每名球员尝试次数</label><button>1</button><button>2</button><button>3</button></div><button id="gallery-start">开始购买</button><button>关闭</button>';
            document.body.append(modal);
            modal.querySelector('#gallery-start').onclick = () => {
                __fodder.gallery.run = __fodder.mockFactory([{ resourceId: 9001, price: 1000 }]);
            };
        });
        await page.locator('#fg5m-buy-checkbox').check();
        await page.locator('#gallery-start').click();
        await page.waitForFunction(() => __fodderGalleryRetry5m.status().phase === 'waiting');
        assert.equal(await page.evaluate(() => __mockRuns.length), 6);
        // The clock also advances between protocol calls; keep a one-second margin.
        await page.clock.fastForward(299000);
        assert.equal(await page.evaluate(() => __mockRuns.length), 6);
        await page.evaluate(() => { window.__mockOutcome = 'ok'; });
        await page.clock.fastForward(2000);
        await page.waitForFunction(() => __fodderGalleryRetry5m.status().phase === 'idle');
        assert.equal(await page.evaluate(() => __mockRuns.length), 7);
        assert.equal(await page.evaluate(() => __fodder.gallery.run.bought), 1);
        console.log('PASS original Gallery checkbox: missed cards wait a full 5 minutes, then bought cards leave the retry list');
        await galleryBuying.run(page);
        await checkFodderRanking(page, () => { goldRefreshed = true; });
        await checkSharedBuying(page);
        await checkLatestGalleryList(page);
        await page.screenshot({ path: path.join(root, '.gstack/three-script-browser.png') });
        assert.deepEqual(errors, []);
        // An unknown Gallery structure must leave the other native adapters usable and
        // report a permanent failure instead of displaying a misleading loading message.
        await page.route('**/client.core.js', route => route.fulfill({ contentType: 'application/javascript',
            body: read('test/fixtures/fodder-core.js').replace('gallery: no prices', 'gallery quote anchor changed'),
            headers: { 'access-control-allow-origin': '*' } }));
        await page.goto(eaURL);
        await bootScripts(page);
        assert.deepEqual(await page.evaluate(() => ({ latest: __fodderLatestCards.status().ready,
            gallery: __fodderLatestCards.status().galleryReady, runs: window.__mockRuns?.length || 0, coreLoads: __mockCoreLoads })),
            { latest: true, gallery: false, runs: 0, coreLoads: 1 });
        await page.locator('#fgnew-gallery-tab').click();
        assert.match(await page.locator('.fgnew-bridge-status').innerText(), /自由选购接入失败.*名单接口未唯一匹配/);
        assert.doesNotMatch(await page.locator('.fgnew-bridge-status').innerText(), /正在连接/);
        assert.equal(await page.locator('.fgnew-purchase').isDisabled(), true);
        await page.locator('.fgnew-mode-tabs').getByRole('button', { name: '最新卡', exact: true }).click();
        await page.waitForFunction(() => document.querySelectorAll('.fgnew-card:not(:disabled)').length === 30);
        assert.equal(await page.locator('.fgnew-bridge-status').isHidden(), true);
        assert.equal(await page.evaluate(() => (window.__mockRuns?.length || 0) + __eaCalls.buys + __eaCalls.saves + __eaCalls.submits), 0);
        assert.deepEqual(errors, []);
        console.log('PASS changed Gallery anchors fail closed with a concrete error, preserve latest cards and evaluate the core once without automatic tasks');
    } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
