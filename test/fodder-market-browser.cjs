const assert = require('node:assert/strict');
const vm = require('node:vm');
const acorn = require('acorn');
const { functions } = require('./helpers.cjs');

// Exercise the real component, event handlers, and async query loop from a supplied core.
// Replace startup and external services inside a network-isolated browser context.
module.exports = async function checkMarketPreview(browser, installer, core) {
    const adapters = functions(installer, ['useFodderMatchCheck', 'patchFodderMarketPreview']);
    const patch = vm.runInNewContext(Object.values(adapters).join('\n') + '\npatchFodderMarketPreview');
    const anchor = 'me.live!=null?me.live:H.known';
    assert.throws(() => patch(core.replace(anchor, 'H.known'), acorn), /未唯一匹配/);
    assert.throws(() => patch(core + '/*' + anchor + '*/', acorn), /未唯一匹配/);
    const adapted = patch(core, acorn);
    const startup = 'WO(),mJ(),X$(),$q(),xj(),eF(),qU(),AR(),iJ(),VF(),yL(Hp),vJ(),tq()';
    assert.equal(adapted.split(startup).length, 2);
    const offline = adapted.replace(startup, `mJ();
        window.__fodder = {};
        window.persona = 'test'; Fg = () => window.persona; Ge = () => 'pc';
        window.UTCurrencyInputControl = {PRICE_TIERS:[{min:0,inc:50}]};
        on = async () => ({91:43000,92:20000}); Ro = () => ({coins:30750}); Un = item => item;
        wa = async () => {}; fa = () => {};
        window.calls = [];
        Ns = id => new Promise(resolve => { calls.push(id); window.reply = resolve; });
        window.openPreview = async () => {
            const cards = [[1,91,'Signature',45250],[2,91,'Duplicate',45000],[3,92,'Base',20750]];
            await Wg(cards.map(([id,definitionId,name,listed]) => ({id,definitionId,name,rating:89,
                rarity:'TOTW',isPlayer:()=>true,getAuctionData:()=>({buyNowPrice:listed})})),()=>{},{relist:true});
            window.control = __fodder.bulkList.ctl;
        };
        window.finalCheck = () => sR({defId:91,hints:[]},new Map());`);
    const page = await browser.newPage();
    try {
        const url = 'https://ea.test/';
        await page.route('**/*', route => route.request().url() === url
            ? route.fulfill({ contentType:'text/html', body:'<!doctype html><body></body>' }) : route.abort());
        await page.goto(url);
        await page.addScriptTag({ content:offline });
        await page.evaluate(() => openPreview());
        const button = name => page.getByRole('button', { name, exact:true });
        const price = name => page.locator('.fdk-bl-row').filter({ has:page.getByText(name, {exact:true}) }).locator('input');
        const submit = page.locator('#fodder-gg-bulk-list .fodder-gg-mbtn--primary');
        const waiting = count => page.waitForFunction(n => calls.length === n, count);
        const finish = () => page.waitForFunction(() => control.reading === false);
        const answer = (lowest, complete = true) => page.evaluate(result => reply(result), {lowest,complete});
        assert.deepEqual(await page.evaluate(() => calls), []);
        await button('Match lowest').click();
        await waiting(1);
        assert.equal(await price('Signature').inputValue(), '');
        assert.equal(await submit.isDisabled(), true);
        await answer(29000); await waiting(2); await answer(19750); await finish();
        assert.deepEqual(await page.evaluate(() => calls), [91,92]);
        assert.deepEqual(await Promise.all(['Signature','Duplicate','Base'].map(name => price(name).inputValue())),
            ['29,000','29,000','19,750']);
        assert.equal(await submit.isEnabled(), true);
        await page.locator('.fdk-bl-check-row button').click();
        await waiting(3);
        assert.equal(await price('Signature').inputValue(), '');
        await answer(43000, false); await waiting(4); await answer(null); await finish();
        assert.equal(await price('Signature').inputValue(), '');
        assert.equal(await price('Base').inputValue(), '');
        assert.equal(await submit.isDisabled(), true);
        await button('Last listed').click();
        await button('Match lowest').click(); await waiting(5);
        await button('Last listed').click(); await answer(50000); await finish();
        assert.equal(await price('Signature').inputValue(), '45,250');
        await button('Match lowest').click(); await waiting(6);
        await page.keyboard.press('Escape'); await answer(33000); await finish();
        assert.equal(await submit.count(), 0);
        await page.evaluate(() => openPreview());
        await button('Match lowest').click(); await waiting(7);
        await page.evaluate(() => { window.persona = 'changed'; });
        await answer(29000); await finish();
        assert.equal(await price('Signature').inputValue(), '');
        assert.equal(await submit.isDisabled(), true);
        for (const [complete,expected] of [[false,0],[true,29500]]) {
            const checked = page.evaluate(() => finalCheck());
            await waiting(complete ? 9 : 8); await answer(29500, complete);
            assert.equal(await checked, expected);
        }
        console.log('PASS native match-lowest preview, same-version grouping, missing or incomplete answers, cancellation, account isolation and fresh final check');
    } finally { await page.close(); }
};
