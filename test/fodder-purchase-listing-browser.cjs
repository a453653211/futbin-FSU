const assert = require('node:assert/strict');
const acorn = require('acorn');
const { functions } = require('./helpers.cjs');

// Exercise the hosted purchase loop, risk handoff and native settings component with offline EA services.
module.exports = async function checkPurchaseListing(browser, installer, core, bootScripts, eaURL, publicBody) {
    const helpers = functions(installer, ['createFodderPurchaseListing', 'fodderListingPrices', 'patchFodderPurchaseListing']);
    const patch = Function(Object.values(helpers).join('\n') + ';return patchFodderPurchaseListing')();
    const anchor = core.match(/try\{if\(t\.onBought\)t\.onBought\([\w$]+,[\w$]+\.item,[\w$]+\.price\)\}catch\(([\w$]+)\)\{[\w$]+\.warn\("onBought handler failed",\1\)\}k=!0;break/)?.[0];
    assert.ok(anchor, 'hosted purchase callback');
    const changedAnchor = anchor.replace('onBought handler failed', 'changed callback');
    assert.doesNotThrow(() => patch(core, acorn));
    assert.throws(() => patch(core.replace(anchor, changedAnchor), acorn), /未唯一匹配/);
    assert.throws(() => patch(core + '/*' + anchor + '*/', acorn), /未唯一匹配/);
    const current = core.includes('$O(),vJ(),eY(),Jq(),_j(),nF(),BU(),MR(),lJ(),GF(),wM(Gp),xJ(),rq()');
    const hostedStartup = {
        '1.3.26':'tO(),ZJ(),MY(),i5(),Uj(),h4(),J3(),V5(),VJ(),rD(),EO(Qp),nQ(),uq()',
        '1.3.28':'SO(),NQ(),cJ(),TR(),cV(),B4(),vU(),c5(),yQ(),CD(),YO(Zp),LQ(),Bq()'
    };
    const version = Object.keys(hostedStartup).find(version => core.includes(hostedStartup[version]));
    if (version === '1.3.28') {
        const quoteWithCopies = /return\{lowest:[\w$]+,item:[\w$]+,prices:[\w$]+,offers:[\w$]+,listings:[\w$]+,complete:[\w$]+,copies:[\w$]+\}/g;
        assert.equal([...core.matchAll(quoteWithCopies)].length, 1);
        const missingCompletion = core.replace(quoteWithCopies, result => result.replace('complete:', 'done:'));
        assert.throws(() => patch(missingCompletion, acorn), /未唯一匹配/);
    }
    const hosted = Boolean(version);
    const startup = hostedStartup[version] ?? (current ? '$O(),vJ(),eY(),Jq(),_j(),nF(),BU(),MR(),lJ(),GF(),wM(Gp),xJ(),rq()'
        : 'WO(),mJ(),X$(),$q(),xj(),eF(),qU(),AR(),iJ(),VF(),yL(Hp),vJ(),tq()');
    assert.equal(core.split(startup).length, 2);
    const hostedMocks = {
        '1.3.26':{ init:'ZJ', gate:'_a', wait:'hk', risk:'J0', balance:'K0', buy:'kq', state:'Z',
            mount:'Dt', gallery:'XA', update:'fe', suppress:'hr=()=>{}; lr=async()=>{}; ko=()=>true; ba=()=>{}; VO=()=>{};' },
        '1.3.28':{ init:'NQ', gate:'Ds', wait:'Sk', risk:'sx', balance:'ox', buy:'Kq', state:'Y',
            mount:'Dt', gallery:'wL', update:'pe', suppress:'mr=()=>{}; Mn=async()=>{}; So=()=>true; cg=()=>{}; fM=()=>{};' }
    };
    const mock = hostedMocks[version] ?? {
            init:current ? 'vJ' : 'mJ', gate:'wa', wait:current ? 'sk' : 'ak', risk:current ? 'G0' : 'H0',
            balance:'Gl', buy:current ? 'pq' : 'uq', search:'Ns', mount:'Bt', gallery:current ? 'GA' : 'VA',
            state:'Z', update:current ? 'fe' : 'ce',
            suppress:`ys=()=>true; wo=async()=>{}; ${current ? 'Ip' : 'Cp'}=async()=>{}; fa=()=>{}; ${current ? 'qM' : 'LL'}=()=>{}; pr=()=>{};`
    };
    const quotes = hosted ? `
        Be=async()=>{};
        services.Item.clearTransferMarketCache=()=>{};
        services.Item.searchTransferMarket=(criteria,page)=>{
            const [id]=criteria.defId;
            if(criteria.defId.length!==1||!Number.isSafeInteger(id)||!criteria.disableOverrides||page!==1)
                throw Error("unexpected search criteria");
            if(!criteria.maxBuy)trace.push("quote:"+id);
            if(window.stopDuringQuote){
                window.quoteRequests++;
                __fodder.cancel.on=true;
            }
            const price=Math.min(window.live||1100,criteria.maxBuy||Infinity);
            const offer=(version,bin,tradeId)=>({definitionId:version,getAuctionData:()=>({buyNowPrice:bin,tradeId})});
            const items=window.emptyQuote===id ? []
                : window.incomplete ? Array.from({length:criteria.count},(_,i)=>offer(id,price,i+1))
                : [offer(id+100000,200,1),offer(id,price,2)];
            return observe({success:true,data:{items}});
        };` : `${mock.search}=async id=>{trace.push("quote:"+id);return {complete:true,lowest:window.emptyQuote===id?null:window.live||1100}};`;
    const offline = core.replace(startup, () => `${mock.init}();
        window.__fodder={cancel:{on:false}}; window.trace=[]; window.consent=true;
        const won=[], observe=reply=>({observe(owner,cb){cb(this,reply)},unobserve(){}});
        ${mock.gate}=async()=>{}; ${mock.wait}=async()=>{}; ${mock.suppress}
        ${mock.risk}=async()=>{trace.push("risk");return consent}; ${mock.balance}=()=>null;
        window.ItemPile.PURCHASED=6; repositories.Item.setDirty=()=>{};
        window.UTCurrencyInputControl={PRICE_TIERS:[{min:10000,inc:250},{min:1000,inc:100},{min:0,inc:50}]};
        ${mock.buy}=async id=>{
            if(id===102&&window.pauseSecondBuy)await new Promise(resolve=>window.releaseSecondBuy=resolve);
            const item={id:31+won.length,definitionId:id,tradable:true,isPlayer:()=>true,getPriceLimits:()=>({minimum:150,maximum:10000}),hasPriceLimits:()=>true};
            won.push(item);trace.push("buy:"+id);return {bought:true,price:700,item};
        };
        ${quotes}
        services.Item.requestUnassignedItems=()=>observe({success:true,response:{items:won}});
        services.Item.list=(item,start,bin,seconds)=>{trace.push([item.id,item.definitionId,start,bin,seconds]);return observe({success:true})};
        window.nativeGallery=()=>{
            delete __fodder.gallery;
            const gallery=${mock.state}(), cards=[{id:101,name:"First"},{id:102,name:"Second"}];
            Object.assign(gallery,{index:[],topTab:"cats",personaAsked:true,plansAsked:true,foKnown:new Set(),
                levels:[{level:10,points:100}],cardInfo:new Map(cards.map(c=>[c.id,{name:c.name,rating:85}])),
                opp:{base:"test|f|pc",owned:[],data:{upgrades:cards.map(c=>({id:c.id,price:12000,gain:250}))}}});
            const screen=document.createElement("section"); screen.id="fodder-gg-gallery-screen";document.body.append(screen);
            const view=${mock.mount}(${mock.gallery}());screen.append(view.element);
            ${mock.update}=()=>view.update(${mock.gallery}());
            window.unmountNative=()=>{view.destroy();screen.remove();${mock.update}=()=>{}};
        };
        const nav=document.createElement("nav");
        for(const title of ["全部套装","获取代币","提升分数"]){const b=document.createElement("button");b.textContent=title;nav.append(b)}
        document.body.append(nav);`);
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    let servedCore = offline;
    const diagnostics = [];
    page.on('pageerror', error => diagnostics.push(error.message));
    page.on('console', msg => { if (['warning','error'].includes(msg.type())) diagnostics.push(msg.text()); });
    try {
        await page.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.href === eaURL) return route.fulfill({ body:'<!doctype html><body></body>', contentType:'text/html' });
            if (url.href === 'https://fodder.gg/client.core.js') return route.fulfill({ body:servedCore,
                contentType:'application/javascript', headers:{'access-control-allow-origin':'*'} });
            if (url.pathname === '/public') return route.fulfill({ body:publicBody(url.searchParams.get('url')) });
            return route.abort();
        });
        await page.clock.install(); await page.goto(eaURL); await bootScripts(page);
        async function openScorePurchase() {
            await page.evaluate(() => nativeGallery());
            const gallery = page.locator('#fodder-gg-gallery-screen');
            await gallery.getByText('Increase Score', {exact:true}).first().click();
            for (const name of ['First','Second']) await gallery.locator(hosted ? '.fdk-cdt-nm' : '.fdk-pg-who').filter({hasText:name}).click();
            await gallery.locator('.fdk-gl-dock-open:visible').click();
            await page.getByRole('button', {name:/Auto-buy 2/}).click();
            await page.locator('#fodder-gg-gallery-selected .fdk-gl-buy').waitFor();
        }
        await openScorePurchase();
        const check = page.getByRole('checkbox', {name:/买入后自动挂出/});
        assert.equal(await check.isChecked(), false);
        const retry = page.locator('#fodder-gg-gallery-selected #fg5m-buy-checkbox');
        await retry.check();
        assert.equal(await check.isChecked(), false, 'enabling the five-minute retry must not authorize listing');
        await check.check();
        const start = page.getByRole('button', {name:/Start buying/i});
        await page.evaluate(() => { window.consent = false; });
        await start.click(); assert.deepEqual(await page.evaluate(() => trace), ['risk']);
        await page.evaluate(() => { window.consent = true; window.emptyQuote = 101; window.pauseSecondBuy = true; });
        await start.click();
        await page.waitForFunction(() => typeof window.releaseSecondBuy === 'function');
        assert.deepEqual(await page.evaluate(() => trace), ['risk','risk','buy:101','quote:101']);
        assert.match(await page.locator('[data-fg-native-list] output').innerText(), /已挂出 0 张.*1 张留在未分配区.*First.*未查到同版本有效一口价/);
        await page.evaluate(() => { window.pauseSecondBuy = false; window.releaseSecondBuy(); });
        await page.waitForFunction(() => !__fodder.gallery.run?.running && __fodder.gallery.bought.length === 2);
        assert.deepEqual(await page.evaluate(() => trace), ['risk','risk','buy:101','quote:101',
            'buy:102','quote:102',[32,102,1000,1100,10800]]);
        await page.evaluate(() => { unmountNative(); window.emptyQuote=null; window.trace=[]; });
        await openScorePurchase();
        assert.equal(await check.isChecked(), false);
        await check.check(); await start.click();
        await page.waitForFunction(() => !__fodder.gallery.run?.running && __fodder.gallery.bought.length === 2);
        assert.deepEqual(await page.evaluate(() => trace), ['risk','buy:101','quote:101',[33,101,1000,1100,10800],
            'buy:102','quote:102',[34,102,1000,1100,10800]]);
        await page.evaluate(() => { unmountNative(); window.trace=[]; });
        await openScorePurchase();
        await start.click();
        await page.waitForFunction(() => !__fodder.gallery.run?.running && __fodder.gallery.bought.length === 2);
        assert.deepEqual(await page.evaluate(() => trace), ['risk','buy:101','buy:102']);
        await page.evaluate(() => { unmountNative(); window.trace=[]; });
        await page.locator('#fgnew-latest-tab').click();
        const picker = page.locator('#fgnew-picker-overlay');
        const card = picker.locator('.fgnew-card:not(:disabled)').first();
        await card.click();
        const version = Number(await card.getAttribute('data-fgnew-card'));
        const quantity = picker.locator('.fgnew-card-tile').first().locator('.fgnew-qty-input');
        await quantity.fill('2'); await quantity.press('Tab');
        await picker.locator('.fgnew-purchase').click();
        assert.equal(await check.isChecked(), false);
        await check.check();
        await page.getByRole('button', {name:'开始购买',exact:true}).click();
        await page.waitForFunction(() => document.querySelector('.fgnew-list-option output')?.textContent.includes('已挂出 1 张'));
        await page.waitForFunction(() => document.querySelector('.fgnew-phase')?.textContent.includes('等待'));
        await page.evaluate(() => { window.live=650; });
        await page.clock.fastForward(300000);
        await page.waitForFunction(() => document.querySelector('.fgnew-list-option output')?.textContent.includes('已挂出 2 张'));
        assert.deepEqual(await page.evaluate(() => trace), ['risk','buy:'+version,'quote:'+version,[37,version,1000,1100,10800],
            'buy:'+version,'quote:'+version,[38,version,700,750,10800]]);
        if (hosted) {
            await page.goto(eaURL); await bootScripts(page); await openScorePurchase();
            await page.evaluate(() => { window.incomplete=true; window.stopDuringQuote=true; window.quoteRequests=0; });
            await check.check(); await start.click();
            await page.waitForFunction(() => __fodder.gallery.run?.stopped === 'listing');
            assert.equal(await page.evaluate(() => quoteRequests), 1, 'stop before the next market-search request');
            assert.deepEqual(await page.evaluate(() => trace), ['risk','buy:101','quote:101']);
        }
        servedCore = offline.replace(anchor, changedAnchor);
        await page.goto(eaURL); await bootScripts(page); await openScorePurchase();
        await page.locator('#fodder-gg-gallery-selected #fg5m-list-unavailable').waitFor();
        assert.equal(await check.count(), 0);
        assert.deepEqual(await page.evaluate(() => trace), []);
        console.log('PASS hosted Increase Score purchase settings, opt-in with retry, risk cancellation, continued purchases after an empty quote, and fresh three-hour listings for repeated copies');
    } catch (error) {
        console.error(diagnostics.join('\n')); throw error;
    } finally { await page.close(); }
};
