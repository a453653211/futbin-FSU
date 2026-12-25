const assert = require('node:assert/strict');

async function checkGallerySearch(page, picker, card, quantity) {
    const category = picker.getByLabel('分类', { exact: true });
    const set = picker.getByLabel('球队 / 套装');
    const field = picker.getByRole('searchbox', { name: '球员姓名' });
    const message = picker.locator('.fgnew-message:not(.fgnew-bridge-status)');
    const results = picker.locator('[data-fgnew-card]');
    const calls = () => page.evaluate(() => [__mockGalleryLoads?.length || 0, __mockGalleryQuotes?.length || 0, __conceptRequests.length]);
    const submit = async query => { await field.fill(query); await field.press('Enter'); };
    assert.equal(await category.inputValue(), '');
    assert.equal(await set.isDisabled(), true);
    assert.equal(await results.count(), 0);
    await category.selectOption('rarities');
    assert.equal(await set.inputValue(), '');
    await picker.getByRole('button', { name: '刷新名单 / 价格' }).click();
    assert.deepEqual(await calls(), [0, 0, 0], 'opening, picking a category and refreshing never fetch the first set');
    await set.selectOption('totw');
    assert.deepEqual(await page.evaluate(() => __mockGalleryLoads), ['/api/gallery/rarities/totw']);
    await picker.getByRole('button', { name: '关闭', exact: true }).click();
    const before = await calls();
    await page.locator('#fgnew-gallery-tab').click();
    assert.equal(await category.inputValue(), '');
    assert.equal(await results.count(), 0, 'even an explicitly chosen TOTW stays closed on re-entry');
    await submit('  ---  ');
    assert.match(await message.innerText(), /请输入/);
    await submit('missing');
    assert.match(await message.innerText(), /没有找到/);
    await field.fill('MENDES');
    await picker.getByRole('button', { name: '搜索', exact: true }).click();
    assert.equal(await picker.locator('.fgnew-player-choice').count(), 2);
    assert.deepEqual(await calls(), before, 'only local name matches, no remote request before choosing a player');
    await picker.getByRole('button', { name: /Núno Mendes/ }).click();
    assert.deepEqual(await results.evaluateAll(nodes => nodes.map(n => n.dataset.fgnewCard)), ['9202', '9201', '9104', '9105']);
    assert.equal(await card(9104).isDisabled(), false);
    assert.match(await card(9104).innerText(), /暂无参考价.*手填最高买价/s);
    assert.equal(await card(9105).isDisabled(), true);
    assert.match(await card(9202).innerText(), /版本 9202/);
    assert.deepEqual(await page.evaluate(() => __conceptRequests.at(-1).defId), [501]);
    assert.deepEqual(await page.evaluate(() => __mockGalleryQuotes.at(-1).ids), [9202, 9201, 9104, 9105]);
    assert.deepEqual(await calls(), [before[0], before[1] + 1, before[2] + 1], 'no repeated lookup of already matched versions');
    await picker.locator('.fgnew-select-visible').click();
    assert.equal(await card(9104).getAttribute('aria-pressed'), 'true');
    await card(9104).click();
    await quantity(9201).fill('2'); await quantity(9201).press('Tab');
    await submit('nuno-men');
    assert.equal(await quantity(9201).inputValue(), '2', 'accent-insensitive partial search keeps exact quantities');
    await picker.getByRole('button', { name: '刷新名单 / 价格' }).click();
    assert.deepEqual(await page.evaluate(() => __conceptRequests.at(-1).defId), [501]);
    await submit('Odegaard');
    assert.equal(await results.count(), 1);
    await card(9203).click();
    await category.selectOption({ label: '荷甲 / Eredivisie' });
    assert.deepEqual(await set.locator('option').allTextContents(), ['请选择', 'Ajax', 'PSV']);
    assert.equal(await field.inputValue(), '');
    await set.selectOption('245');
    assert.deepEqual(await page.evaluate(() => __conceptRequests.at(-1)), { count: 200, type: 'player', league: 10, club: 245, offset: 0 });
    assert.equal(await results.count(), 1, 'ignore a different league and a different club');
    assert.equal(await card(9201).getAttribute('aria-pressed'), 'true');
    assert.equal(await quantity(9201).inputValue(), '2');
    assert.match(await picker.locator('.fgnew-count').innerText(), /3 种.*4 张/);
    await picker.locator('.fgnew-purchase').click();
    const buy = page.locator('#fgnew-buy-overlay');
    assert.deepEqual(await buy.locator('.fgnew-buy-row').evaluateAll(rows => rows.map(n => n.dataset.resourceId)), ['9202', '9201', '9203']);
    await buy.getByRole('button', { name: '关闭', exact: true }).click();
    await picker.getByRole('button', { name: '清空选择' }).click();
    await submit('unmatched');
    assert.match(await message.innerText(), /不匹配/);
    assert.equal(await results.count(), 0);
    const beforeClose = await calls();
    await page.evaluate(() => {
        const original = services.Item.searchConceptItems;
        services.Item.searchConceptItems = criteria => {
            services.Item.searchConceptItems = original;
            return { observe(owner, callback) {
                window.__finishLookup = () => original(criteria).observe(owner, callback);
            }, unobserve() {} };
        };
    });
    await submit('Odegaard');
    assert.equal(await field.isDisabled(), true);
    await picker.getByRole('button', { name: '关闭', exact: true }).click();
    await page.locator('#fgnew-gallery-tab').click();
    await page.evaluate(() => __finishLookup());
    assert.equal(await results.count(), 0);
    assert.equal((await calls())[1], beforeClose[1], 'late concepts cannot trigger a quote or replace a new picker');
    await page.evaluate(() => { repositories.Item.getStaticData = () => []; });
    await submit('mendes');
    assert.match(await message.innerText(), /名录尚未就绪/);
    assert.equal(await page.evaluate(() => __mockGalleryLoads.length), 1);
    assert.equal(await page.evaluate(() => __mockRuns.length), await page.evaluate(() => __galleryBefore.runs));
    console.log('PASS idle Gallery, explicit TOTW, local name search, ambiguous names, exact versions, prices and Eredivisie club matching');
}

async function checkUnquoted(page, picker, card, buy) {
    const refresh = picker.getByRole('button', {name:'刷新名单 / 价格'});
    const open = picker.locator('.fgnew-purchase');
    const start = buy.getByRole('button', {name:'开始购买', exact:true});
    const cap = id => buy.locator(`[data-resource-id="${id}"] .fgnew-cap-input`);
    const count = () => page.evaluate(()=>__mockRuns.length);
    await picker.locator('.fgnew-gallery-category').selectOption('clubs');
    await picker.locator('.fgnew-gallery-set').selectOption('team-a');
    await card(9104).click();
    assert.match(await picker.locator('.fgnew-count').innerText(), /1 种待设限价/);
    assert.doesNotMatch(await picker.locator('.fgnew-count').innerText(), /参考总价 0/);
    await open.click();
    const before = await count();
    assert.equal(await buy.locator('.fgnew-range').isVisible(),false);
    await page.setViewportSize({width:390,height:844});
    assert.ok(await buy.locator('.fgnew-buy-table').evaluate(n=>n.scrollWidth<=n.clientWidth+1), 'manual cap stays in view on mobile');
    await page.setViewportSize({width:1440,height:1000});
    assert.equal(await start.isDisabled(),true);
    for (const value of ['0','199','-700','10.5','1e3','15000001','']) {
        await cap(9104).fill(value);
        assert.equal(await start.isDisabled(),true,value);
    }
    await cap(9104).fill('975');
    assert.equal(await start.isDisabled(),false);
    await cap(9104).press('Enter');
    assert.equal(await count(),before);
    await page.evaluate(()=>{window.__consent=false;});
    await start.click();
    assert.equal(await cap(9104).isEnabled(),true);
    assert.equal(await count(),before);
    await page.evaluate(()=>{window.__consent=true;window.__mockOutcome='bad';});
    const interval = buy.getByLabel('每轮间隔（秒）');
    assert.equal(await interval.inputValue(),'300');
    assert.equal(await interval.isDisabled(),true);
    await buy.locator('#fg5m-buy-checkbox').check();
    const risk = await page.evaluate(()=>__riskCalls);
    for (const raw of ['', '0', '4', '1.5', '1e2', '86401']) {
        await interval.fill(raw);
        assert.equal(await interval.getAttribute('aria-invalid'),'true');
        await start.click();
        assert.equal(await count(),before);
        assert.equal(await page.evaluate(()=>__riskCalls),risk);
    }
    await interval.fill('30');
    await interval.press('Enter');
    assert.equal(await count(),before);
    await start.click();
    await page.waitForFunction(()=>__fodderGalleryRetry5m.status().phase==='waiting');
    assert.equal(await interval.isDisabled(),true);
    assert.match(await buy.locator('.fgnew-current-player').innerText(), /下一轮 0:(30|29)/);
    assert.deepEqual(await page.evaluate(()=>__mockRuns.at(-1).caps),[[975,975]]);
    await page.clock.fastForward(28000);
    assert.equal(await count(),before+1);
    await page.evaluate(()=>{window.__mockOutcome='ok';window.__mockQuotes={9104:4000};});
    await page.clock.fastForward(2100);
    await page.waitForFunction(()=>!__fodderLatestCards.status().running);
    assert.equal(await count(),before+2);
    assert.deepEqual(await page.evaluate(()=>__mockRuns.at(-1).caps),[[975,975]]);
    await buy.getByRole('button',{name:'返回选卡'}).click();
    await refresh.click();
    assert.match(await card(9104).innerText(),/4,000/);
    await card(9104).click();
    await card(9101).click();
    await card(9103).click();
    await page.evaluate(()=>{window.__mockQuotes={9103:0,9104:0,9105:0};});
    await refresh.click();
    assert.equal(await card(9105).isDisabled(),true);
    assert.match(await picker.locator('.fgnew-count').innerText(),/有价卡小计 1,000.*2 种待设限价/);
    await open.click();
    assert.equal(await interval.inputValue(),'300','faster retries apply only to the chosen task');
    assert.equal(await cap(9104).inputValue(),'');
    await cap(9104).fill('1200');
    assert.equal(await start.isDisabled(),true);
    await cap(9103).fill('1500');
    await buy.locator('.fgnew-range-high').evaluate(n=>{n.value='150';n.dispatchEvent(new Event('input'));});
    assert.match(await buy.locator('.fgnew-totals').innerText(),/4,200/);
    await start.click();
    await page.waitForFunction(()=>!__fodderLatestCards.status().running);
    assert.deepEqual(await page.evaluate(()=>__mockRuns.at(-1).caps),[[1200,1200],[600,1500],[1500,1500]]);
    await buy.getByRole('button',{name:'返回选卡'}).click();
    await page.evaluate(()=>{delete window.__mockQuotes;});
    console.log('PASS unquoted cards: manual caps, consent, invalid delays, 30-second retry, fresh defaults, tier rounding and mixed prices');
}

// All services and the remote core are supplied by browser-check's offline fixtures.
async function run(page) {
    await page.evaluate(() => {
        document.querySelector('#mock-gallery-modal')?.remove();
        window.__mockOutcome = 'ok';
        window.__mockGalleryLoads = []; window.__mockGalleryQuotes = []; window.__conceptRequests = [];
        __fodder.gallery.index.unshift({ slug: 'rarities', name: 'Rarities', sets: [{ slug: 'totw', name: 'TOTW' }] });
        repositories.Item.getStaticData = () => [
            { id: 501, firstName: 'Núno', lastName: 'Mendes', rating: 84 }, { id: 502, firstName: 'Ana', lastName: 'Mendes', rating: 79 },
            { id: 503, commonName: 'Ødegaard', rating: 87 }, { id: 504, commonName: 'Unmatched', rating: 78 }
        ];
        repositories.TeamConfig.getTeams = () => [{ id: 247, league: 10, name: 'PSV' }, { id: 245, league: 10, name: 'Ajax' },
            { id: 3, league: 13, name: 'Arsenal' }];
        const search = services.Item.searchConceptItems;
        services.Item.searchConceptItems = criteria => {
            __conceptRequests.push({ ...criteria });
            const byPlayer = criteria.type === 'player' && criteria.defId?.[0];
            const ids = criteria.club ? [9201, 9202, 9203] : byPlayer === 501 ? [9201, 9202, 9202, 9203, 9104, 9105]
                : byPlayer ? [9203] : criteria.defId;
            const obs = search({ ...criteria, defId: ids }), observe = obs.observe;
            obs.observe = (owner, cb) => observe.call(obs, owner, (event, result) => {
                if (criteria.type === 'player') for (const item of result.response.items) {
                    const id = item.definitionId;
                    Object.assign(item, { databaseId: id === 9203 ? 503 : 501, teamId: id === 9202 ? 247 : 245,
                        leagueId: id === 9203 ? 13 : 10, rating: id === 9202 ? 89 : id === 9201 ? 84 : 78 });
                }
                // EA concept entities may have no itemPriceLimits, even when an exact quote exists.
                for (const item of result.response.items) if (item.definitionId >= 9101 && item.definitionId <= 9107)
                    item.getPriceLimits = () => item.definitionId === 9105 ? { minimum: 0, maximum: 0 } : null;
                cb(event, result);
            });
            return obs;
        };
        window.__galleryBefore = { runs: __mockRuns.length, risk: __riskCalls,
            calls: { ...__eaCalls }, persona: services.User.getUser().getSelectedPersona().id };
    });
    await page.waitForFunction(() => !document.querySelector('#fg5m-buy-checkbox'));
    const picker = page.locator('#fgnew-picker-overlay');
    const card = id => picker.locator(`[data-fgnew-card="${id}"]`);
    const quantity = id => card(id).locator('..').locator('input');
    const ready = async id => page.waitForFunction(id => {
        const c = document.querySelector(`[data-fgnew-card="${id}"]`);
        return c && !c.disabled && !document.querySelector('.fgnew-gallery-set')?.disabled;
    }, id);
    await page.locator('#fgnew-gallery-tab').click();
    await checkGallerySearch(page, picker, card, quantity);
    assert.match(await picker.locator('.fgnew-intro').innerText(), new RegExp('v'+require('../release.json').fodder.version.replaceAll('.','\\.')));
    await picker.locator('.fgnew-gallery-category').selectOption('clubs');
    await picker.locator('.fgnew-gallery-set').selectOption('team-a');
    await page.waitForFunction(() => document.querySelector('[data-fgnew-card="9101"] .fgnew-card-price')?.textContent.includes('1,000') &&
        !document.querySelector('.fgnew-gallery-set')?.disabled);
    assert.equal(await card(9101).isDisabled(), false, 'an exact quote must remain selectable when EA concept price limits are null');
    await ready(9101);
    assert.match(await card(9101).innerText(), /已收藏.*仍可购买/);
    assert.equal(await card(9104).isDisabled(), false, 'a missing quote allows an explicit manual cap');
    assert.equal(await card(9105).isDisabled(), true, 'unmarketable reward is not purchasable');
    await card(9101).click(); await quantity(9101).fill('2'); await quantity(9101).press('Tab');
    await card(9103).click();
    await picker.locator('.fgnew-gallery-set').selectOption('team-b'); await ready(9102);
    assert.equal(await card(9103).getAttribute('aria-pressed'), 'true', 'same version in another team stays selected once');
    await card(9102).click();
    await picker.locator('.fgnew-gallery-category').selectOption('other');
    await picker.locator('.fgnew-gallery-set').selectOption('team-a'); await ready(9107);
    await card(9107).click();
    assert.match(await picker.locator('.fgnew-count').innerText(), /4 种.*5 张/);
    await picker.locator('.fgnew-review').click();
    assert.deepEqual(await picker.locator('[data-fgnew-card]').evaluateAll(nodes => nodes.map(n => Number(n.dataset.fgnewCard)).sort()), [9101, 9102, 9103, 9107]);
    assert.equal(await quantity(9101).inputValue(), '2');
    for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 1000 }]) {
        await page.setViewportSize(viewport);
        const layout = await picker.locator('.fgnew-grid').evaluate(n => ({ width: n.clientWidth, scrollWidth: n.scrollWidth, height: n.clientHeight }));
        assert.ok(layout.height > 0 && layout.scrollWidth <= layout.width + 1, JSON.stringify(layout));
        assert.ok(await picker.locator('.fgnew-gallery-filters').evaluate(n => n.scrollWidth <= n.clientWidth + 1 &&
            [...n.querySelectorAll('input, select')].every(field => field.getBoundingClientRect().width >= 100)));
    }
    await picker.locator('.fgnew-mode-tabs').getByRole('button', { name: '最新卡', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.fgnew-select-visible').disabled);
    await picker.locator('.fgnew-mode-tabs').getByRole('button', { name: '自由选购', exact: true }).click();
    assert.equal(await picker.locator('[data-fgnew-card]').count(), 0, 'switching back never reopens a roster');
    assert.match(await picker.locator('.fgnew-count').innerText(), /4 种.*5 张/, 'source switching preserves a separate Gallery selection');
    await page.clock.fastForward(300001);
    await picker.locator('.fgnew-purchase').click();
    assert.equal(await page.locator('#fgnew-buy-overlay').count(), 0);
    assert.match(await picker.locator('.fgnew-message:not(.fgnew-bridge-status)').innerText(), /超过5分钟/);
    await picker.getByRole('button', { name: '刷新名单 / 价格', exact: true }).click();
    assert.equal(await picker.locator('.fgnew-gallery-category').inputValue(), '');
    const quote = await page.evaluate(() => __mockGalleryQuotes.at(-1));
    assert.deepEqual(quote.ids.sort(), [9101, 9102, 9103, 9107]); assert.equal(quote.platform, 'pc');
    assert.equal(await page.evaluate(() => __mockRuns.length), await page.evaluate(() => __galleryBefore.runs), 'navigation and refresh never start buying');
    await picker.locator('.fgnew-purchase').click();
    const buy = page.locator('#fgnew-buy-overlay');
    assert.equal(await buy.locator('.fgnew-buy-row').count(), 4);
    await page.evaluate(() => { window.__consent = false; });
    await buy.getByRole('button', { name: '开始购买', exact: true }).click();
    await page.waitForFunction(() => __riskCalls === __galleryBefore.risk + 1 && !__fodderLatestCards.status().running);
    assert.equal(await page.evaluate(() => __mockRuns.length), await page.evaluate(() => __galleryBefore.runs));
    await page.evaluate(() => { window.__consent = true; });
    const seconds = buy.getByLabel('每轮间隔（秒）');
    assert.equal(await seconds.isEnabled(), true, 'quantity retries need no checkbox');
    await seconds.fill('5');
    await buy.getByRole('button', { name: '开始购买', exact: true }).click();
    await page.waitForFunction(() => __mockRuns.length === __galleryBefore.runs + 1 && document.querySelector('.fgnew-phase').textContent.includes('等待'));
    const first = await page.evaluate(() => __mockRuns.at(-1));
    assert.deepEqual(first.targets.map(c => c.resourceId).sort(), [9101, 9102, 9103, 9107]);
    assert.deepEqual([first.options.leaveUnassigned, first.options.keepDuplicates], [true, true]);
    assert.deepEqual(first.prefs, { minPct: 60, maxPct: 90, tries: 2 });
    assert.equal(await seconds.isDisabled(), true);
    await page.clock.fastForward(3000);
    assert.equal(await page.evaluate(() => __mockRuns.length), await page.evaluate(() => __galleryBefore.runs + 1));
    await page.clock.fastForward(2100);
    await page.waitForFunction(() => !__fodderLatestCards.status().running);
    assert.deepEqual(await page.evaluate(() => __mockRuns.at(-1).targets.map(t => t.resourceId)), [9101]);
    assert.match(await buy.locator('.fgnew-progress-count').innerText(), /5\s*\/\s*5/);
    assert.equal(await page.evaluate(() => __fodder.gallery.sets.get('clubs:team-a').cards.find(c => c.id === 9101).collected), true);
    assert.equal(await page.evaluate(() => __fodder.gallery.sets.get('clubs:team-b').cards.find(c => c.id === 9102).collected), false);
    await buy.getByRole('button', { name: '返回选卡', exact: true }).click();
    await checkUnquoted(page, picker, card, buy);
    await picker.locator('.fgnew-gallery-category').selectOption('other');
    await picker.locator('.fgnew-gallery-set').selectOption('team-a'); await ready(9107);
    await card(9107).click(); await quantity(9107).fill('2'); await quantity(9107).press('Tab');
    await picker.getByRole('button', { name: '刷新名单 / 价格', exact: true }).click(); await ready(9107);
    await picker.locator('.fgnew-purchase').click();
    await buy.getByRole('button', { name: '开始购买', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.fgnew-phase').textContent.includes('等待'));
    const count = await page.evaluate(() => __mockRuns.length);
    await page.evaluate(() => { services.User.getUser().getSelectedPersona().id = 99; });
    await page.clock.fastForward(300000);
    await page.waitForFunction(() => !__fodderLatestCards.status().running);
    assert.equal(await page.evaluate(() => __mockRuns.length), count, 'account change must prevent a later buying round');
    assert.match(await buy.locator('.fgnew-run-info').innerText(), /账号或平台已改变/);
    await buy.getByRole('button', { name: '返回选卡', exact: true }).click();
    await picker.locator('.fgnew-mode-tabs').getByRole('button', { name: '收藏馆', exact: true }).click();
    await page.evaluate(() => { services.User.getUser().getSelectedPersona().id = __galleryBefore.persona; });
    console.log('PASS Gallery cross-team/category selections, historical ownership, exact-version deduplication, 5-second quantity retries, fresh quotes and account isolation');
}
module.exports = { run };
