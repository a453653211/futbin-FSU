const assert = require('node:assert/strict');
const acorn = require('acorn');
const { functions } = require('./helpers.cjs');

// Exercise the hosted purchase loop, risk handoff and native settings component with offline EA services.
module.exports = async function checkPurchaseListing(browser, installer, core, bootScripts, eaURL, publicBody) {
    const helpers = functions(installer, ['fodderBindings', 'createFodderPurchaseListing', 'fodderListingPrices',
        'patchFodderPurchaseListing','patchFodderBuyRun','patchFodderPackStack','patchFodderScoreCandidates']);
    const {patchFodderPurchaseListing:patch,patchFodderBuyRun:buyPatch,patchFodderPackStack:stackPatch,
        patchFodderScoreCandidates:scorePatch} = Function(Object.values(helpers).join('\n') + ';return {' + Object.keys(helpers).join(',') + '}')();
    const modern = core.includes('window.FODDER_GG_VERSION="2.0.0"');
    const observed = modern && core.includes('run:a,buyerSurface:t.buyerSurface,leaveUnassigned:!!t.leaveUnassigned');
    const rebuilt = modern && core.includes('U_(["UTSearchCriteriaDTO","UTDefaultActionPanelView"]).then(fY,');
    const anchor = core.match(/try\{if\(t\.onBought\)t\.onBought\([\w$]+,[\w$]+\.item,[\w$]+\.price(?:,[\w$]+)?\)\}catch\(([\w$]+)\)\{[\w$]+\.warn\("onBought handler failed",\1\)\}[kxP]=!0;break/)?.[0];
    assert.ok(anchor, 'hosted purchase callback');
    const changedAnchor = anchor.replace('onBought handler failed', 'changed callback');

    const prepared = modern ? buyPatch(core, acorn).source : core;
    if (modern) {
        const names = observed
            ? {state:'Un',current:'jp',store:'ja',tile:'P3',key:'_o',hidden:'Lr',cancel:'Ee',fmt:'Me',row:'q',bid:'L'}
            : rebuilt
            ? {state:'jn',current:'Fp',store:'da',tile:'o3',key:'wo',hidden:'_r',cancel:'Ee',fmt:'_e',row:'q',bid:'T'}
            : {state:'Mn',current:'cp',store:'Es',tile:'TU',key:'Co',hidden:'os',cancel:'Je',fmt:'Ie',row:'M',bid:'A'};
        const {state,current,store,tile,key,hidden,cancel,fmt,row,bid} = names;
        assert.throws(() => stackPatch(core.replace(state+'.packView=this,'+state+'.packSetArgs=r',''), acorn), /未唯一匹配/);
        assert.throws(() => stackPatch(core + '/*var '+current+'=(e='+store+'())=>e&&e.getPacks("mypacks")||[];*/', acorn), /未唯一匹配/);
        assert.throws(() => stackPatch(core.replace('let d='+key+'(l),c=s.get(d)', 'let d=Other(l),c=s.get(d)'),acorn),/引用不一致/);
        assert.throws(() => stackPatch(core.replace('let r='+tile+'(e,o.id,!!o.tradable)','let r='+tile+'(e,o.id,!o.tradable)'),acorn),/未唯一匹配/);
        const renamed = core.replace(new RegExp('\\b('+[state,current,store,tile,key,hidden,cancel,fmt,'oe'].join('|')+')\\b','g'),'renamed_$1');
        const updated = scorePatch(buyPatch(renamed,acorn).source,acorn);
        assert.ok(updated.includes('refresh:()=>renamed_oe()'));
        assert.ok(updated.includes(row+'.ok?renamed_'+fmt+'('+row+'.price):'+row+'.why==="coins"'));
        assert.doesNotThrow(() => patch(updated,acorn));
        const mounted = stackPatch(updated,acorn);
        assert.ok(mounted.includes('tile:renamed_'+tile+',current:renamed_'+current+',hidden:__fgP=>renamed_'+hidden+'().has(renamed_'+key+'(__fgP)),busy:()=>renamed_'+state+'.openingViaFlow||renamed_'+cancel+'()'));
        assert.throws(() => stackPatch(mounted,acorn),/重复接入/);
        assert.throws(() => buyPatch(core.replace('carried:n.length', 'carried:0'), acorn), /未唯一匹配/);
        if (observed) {
            for (const [from,to] of [['470:"coins"','470:"other"'],['buyerSurface:"gallery",previousLog','previousLog'],
                ['(n)=>nee(e,t,n)','(n)=>nee(e,n,t)'],['h||=L.stopped','h=L.stopped'],['S?.status==="timeout"','S?.status==="ignored"']]) {
                assert.throws(() => buyPatch(core.replace(from,to),acorn), /未唯一匹配|不匹配/, from);
            }
        } else assert.throws(() => buyPatch(core.replace('if('+bid+'.coins)', 'if('+bid+'.unknown)'), acorn), /分支已变化/);
        assert.throws(() => buyPatch(core.replace('if('+bid+'.failed){','if(otherBid.failed){'), acorn), /引用不一致/);
    }
    assert.doesNotThrow(() => patch(prepared, acorn));
    assert.throws(() => patch(prepared.replace(anchor, changedAnchor), acorn), /未唯一匹配/);
    assert.throws(() => patch(prepared + '/*' + anchor + '*/', acorn), /未唯一匹配/);
    const current = core.includes('$O(),vJ(),eY(),Jq(),_j(),nF(),BU(),MR(),lJ(),GF(),wM(Gp),xJ(),rq()');
    const hostedStartup = {
        '2.0.0-observer':'kq(["UTSearchCriteriaDTO","UTDefaultActionPanelView"]).then(zY,(e)=>console.warn("[fodder-v2]",e.message))',
        '2.0.0-rebuild':'U_(["UTSearchCriteriaDTO","UTDefaultActionPanelView"]).then(fY,(e)=>console.warn("[fodder-v2]",e.message))',
        '2.0.0':'DN(["UTSearchCriteriaDTO","UTDefaultActionPanelView"]).then(_K,(e)=>console.warn("[fodder-v2]",e.message))',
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
        '2.0.0-observer':{ init:'CY', gate:'ia', wait:'Mb', risk:'$y', balance:'n1', buy:'rO', state:'G',
            mount:'qe', gallery:'k9', update:'oe', delay:'be', cancelState:'pr', find:'nt', hook:'T3', reset:'delete lf.gallery;yS',
            suppress:'b2({press:U});jr=()=>true;Vs=()=>true;Nh=async()=>{};fn=async()=>{};Za=()=>{};' },
        '2.0.0-rebuild':{ init:'ZQ', gate:'ds', wait:'nS', risk:'Hy', balance:'GC', buy:'CX', state:'V',
            delay:'he', cancelState:'ur', find:'nt', hook:'r3', reset:'delete tf.gallery;eS',
            mount:'Oe', gallery:'Y7', update:'oe', suppress:'zL({press:j});Rr=()=>true;zs=()=>true;Sh=async()=>{};cn=async()=>{};Ka=()=>{};he=async()=>{};' },
        '2.0.0':{ init:'hK', gate:'Ja', wait:'y0', risk:'dy', balance:'oC', buy:'V$', state:'H',
            delay:'Be', cancelState:'sr', find:'tt', hook:'AU', reset:'delete Np.gallery;h0',
            mount:'Fe', gallery:'yG', update:'oe', suppress:'SK();LM({press:U});Er=()=>true;xs=()=>true;Gm=async()=>{};nn=async()=>{};Zn=()=>{};bt=()=>{};Te=async()=>{};' },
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
        ${mock.delay || 'Be'}=async()=>{};
        services.Item.clearTransferMarketCache=()=>{};
        services.Item.searchTransferMarket=(criteria,page)=>{
            const [id]=criteria.defId;
            if(criteria.defId.length!==1||!Number.isSafeInteger(id)||!criteria.disableOverrides||page!==1)
                throw Error("unexpected search criteria");
            if(!criteria.maxBuy)trace.push("quote:"+id);
            if(window.stopDuringQuote){
                window.quoteRequests++;
                ${modern ? mock.cancelState+".on=true;" : "__fodder.cancel.on=true;"}
            }
            const price=Math.min(window.live||1100,criteria.maxBuy||Infinity);
            const offer=(version,bin,tradeId)=>({definitionId:version,getAuctionData:()=>({buyNowPrice:bin,tradeId})});
            const items=window.emptyQuote===id ? []
                : window.incomplete ? Array.from({length:criteria.count},(_,i)=>offer(id,price,i+1))
                : [offer(id+100000,200,1),offer(id,price,2)];
            return observe({success:true,data:{items}});
        };` : `${mock.search}=async id=>{trace.push("quote:"+id);return {complete:true,lowest:window.emptyQuote===id?null:window.live||1100}};`;
    const offline = core.replace(startup, () => `${mock.init}();
        ${modern ? "" : "window.__fodder={cancel:{on:false}};"} window.trace=[]; window.consent=true;
        const won=[], observe=reply=>({observe(owner,cb){cb(this,reply)},unobserve(){}});
        ${mock.gate}=async()=>{}; ${mock.wait}=async()=>{}; ${mock.suppress}
        ${mock.risk}=async()=>{trace.push("risk");return consent}; ${mock.balance}=()=>window.coins??null;
        window.ItemPile.PURCHASED=6; repositories.Item.setDirty=()=>{};
        window.UTCurrencyInputControl={PRICE_TIERS:[{min:10000,inc:250},{min:1000,inc:100},{min:0,inc:50}]};
        const nativeBid=${mock.buy};
        ${observed ? 'nO=()=>0;' : ''}
        ${mock.buy}=async (id,...args)=>{
            if(id===101&&window.rejectFirst){
                if(${observed}){
                    const status={coins:470,throttled:429,failed:500,refused:403,uncertain:"timeout",captcha:458,session:401,pile:473,locked:494}[window.rejectFirst];
                    services.Item.bid=item=>{
                        trace.push("rejected:"+item.definitionId);
                        return observe({success:false,status});
                    };
                    return nativeBid(id,...args);
                }
                trace.push("rejected:"+id);
                return {[window.rejectFirst]:true}
            }
            if(id===102&&window.pauseSecondBuy)await new Promise(resolve=>window.releaseSecondBuy=resolve);
            const item={id:31+won.length,definitionId:id,tradable:true,isPlayer:()=>true,getPriceLimits:()=>({minimum:150,maximum:10000}),hasPriceLimits:()=>true};
            won.push(item);trace.push("buy:"+id);return {bought:true,price:700,item};
        };
        ${modern ? 'window.installPackHook=controller=>{'+mock.find+'=predicate=>[{getView:()=>null,viewmodel:{getPacks:()=>[]}},controller].find(predicate);if(!'+mock.hook+'())throw Error("pack hook failed")};' : ''}
        ${quotes}
        services.Item.requestUnassignedItems=()=>observe({success:true,response:{items:won}});
        services.Item.list=(item,start,bin,seconds)=>{trace.push([item.id,item.definitionId,start,bin,seconds]);return observe({success:true})};
        window.nativeGallery=()=>{
            ${modern ? mock.reset+"={id:String(services.User.getUser().getSelectedPersona().id),hash:'test'};" : "delete __fodder.gallery;"}
            const gallery=${mock.state}(), cards=[{id:101,name:"First"},{id:102,name:"Second"}];
            Object.assign(gallery,{index:[],topTab:"cats",personaAsked:true,plansAsked:true,foKnown:new Set(),
                levels:[{level:10,points:100}],cardInfo:new Map(cards.map(c=>[c.id,{name:c.name,rating:85}])),
                opp:{base:"test|f|pc",owned:[],data:{upgrades:cards.map(c=>({id:c.id,price:c.id===101&&window.expensive?120000:12000,gain:250}))}}});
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
    let servedCore = offline, expensiveCards = false;
    const diagnostics = [];
    page.on('pageerror', error => diagnostics.push(error.message));
    page.on('console', msg => { if (['warning','error'].includes(msg.type())) diagnostics.push(msg.text()); });
    try {
        await page.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.href === eaURL) return route.fulfill({ body:'<!doctype html><body></body>', contentType:'text/html' });
            if (url.href === 'https://fodder.gg/client.core.js') return route.fulfill({ body:servedCore,
                contentType:'application/javascript', headers:{'access-control-allow-origin':'*'} });
            if (url.pathname === '/public') {
                const target = url.searchParams.get('url');
                let body = publicBody(target);
                if (expensiveCards && target.includes('fetchPlayerInformationMinimal')) {
                    const data = JSON.parse(body);
                    Object.assign(data.data[0], {pc_LCPrice:969000,pc_MaxPrice:2000000});
                    body = JSON.stringify(data);
                }
                return route.fulfill({body});
            }
            return route.abort();
        });
        await page.clock.install(); await page.goto(eaURL); await bootScripts(page);
        let checkedRanking = false;
        async function openScorePurchase() {
            await page.evaluate(() => nativeGallery());
            const gallery = page.locator('#fodder-gg-gallery-screen');
            await gallery.getByText(modern ? '提升分数' : 'Increase Score', {exact:true}).first().click();
            if (modern && !checkedRanking) {
                const panel = gallery.locator('.fgnew-score-ranking');
                await panel.locator('summary').click();
                await panel.locator('tbody tr').first().waitFor();
                assert.equal(await panel.locator('tbody tr').count(), 2);
                await panel.locator('input').fill('25000');
                assert.equal(await gallery.locator('.fdk-cdt-nm').count(), 0);
                await panel.locator('input').fill('10000');
                await panel.locator('summary').click();
                checkedRanking = true;
            }
            for (const name of ['First','Second']) await gallery.locator(hosted ? '.fdk-cdt-nm' : '.fdk-pg-who').filter({hasText:name}).click();
            await gallery.locator('.fdk-gl-dock-open:visible').click();
            await page.getByRole('button', {name:/Auto-buy 2|自动购买/}).click();
            await page.locator('#fodder-gg-gallery-selected .fdk-gl-buy').waitFor();
        }
        if (modern) {
            expensiveCards = true;
            await page.evaluate(() => { window.coins = 900000; });
            await page.locator('#fgnew-latest-tab').click();
            const latest = page.locator('#fgnew-picker-overlay');
            for (let i=0;i<4;i++) await latest.locator('.fgnew-card:not(:disabled)').nth(i).click();
            assert.match(await latest.locator('.fgnew-count').innerText(), /已选 4 种.*3,876,000/);
            assert.equal(await latest.locator('.fgnew-bridge-status').isVisible(),false);
            await latest.locator('.fgnew-purchase').click();
            assert.equal(await page.locator('#fgnew-buy-overlay .fgnew-buy-row').count(),4);
            assert.equal(await page.getByRole('button',{name:'开始购买',exact:true}).isEnabled(),true);
            assert.deepEqual(await page.evaluate(() => trace),[]);
            console.log('PASS four over-budget latest cards can open settings without consent, bids or purchases');
            expensiveCards = false;
            await page.goto(eaURL); await bootScripts(page);
            await require('./fodder-packs-browser.cjs')(page, installer, true);
            await page.goto(eaURL); await bootScripts(page);
            const boundary = await page.evaluate(async () => {
                const run = prices => __fodderLatestBridge.run(prices.map((price,i) => ({resourceId:901+i,price})), {
                    leaveUnassigned:true, __fgLatestBuy:true, __fgLatestPrefs:{minPct:100,maxPct:100,tries:1}
                });
                window.coins=1000;
                const mixed = run([1100,1000,950]); await mixed.done;
                window.coins=0;
                const empty = run([900,950]); await empty.done;
                return {trace,missed:mixed.missed.get(901)?.why,empty:empty.missed.size};
            });
            assert.deepEqual(boundary,{trace:['buy:902','buy:903'],missed:'coins',empty:2});
            await page.goto(eaURL); await bootScripts(page);
        }
        await openScorePurchase();
        const check = page.getByRole('checkbox', {name:/买入后自动挂出/});
        assert.equal(await check.isChecked(), false);
        const retry = page.locator('#fodder-gg-gallery-selected #fg5m-buy-checkbox');
        await retry.check();
        assert.equal(await check.isChecked(), false, 'enabling the five-minute retry must not authorize listing');
        await check.check();
        const start = page.getByRole('button', {name:/Start buying|开始购买/i});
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
        if (modern) {
            const scenarios = ['balance','coins','failed','throttled'];
            if (observed) scenarios.push('refused','uncertain','captcha','session','pile','locked');
            for (const scenario of scenarios) {
                await page.goto(eaURL); await bootScripts(page);
                await page.evaluate(scenario => {
                    window.expensive = scenario === 'balance';
                    window.coins = 30000;
                    window.rejectFirst = window.expensive ? null : scenario;
                }, scenario);
                await openScorePurchase();
                await retry.check();
                await start.click();
                await page.waitForFunction(() => __fodder.gallery.run && !__fodder.gallery.run.running);
                const result = await page.evaluate(() => {
                    const run = __fodder.gallery.run;
                    return {trace,stopped:run.stopped,bought:run.bought,why:run.missed.get(101)?.why,phase:__fodderGalleryRetry5m.status().phase};
                });
                assert.equal(result.phase, 'idle');
                if (scenario === 'balance' || scenario === 'coins') {
                    assert.equal(result.why, 'coins');
                    assert.equal(result.stopped,null);
                    assert.equal(result.bought,1);
                    assert.deepEqual(result.trace,scenario==='balance'?['risk','buy:102']:['risk','rejected:101','buy:102']);
                    await page.clock.fastForward(300000);
                    assert.deepEqual(await page.evaluate(()=>trace),result.trace);
                } else {
                    if (observed) assert.equal(result.stopped,scenario==='failed'?'other':scenario);
                    else assert.ok(result.stopped);
                    assert.deepEqual(result.trace,['risk','rejected:101']);
                }
            }
            console.log('PASS 2.0 Gallery skips local over-budget and explicit coin refusals only, without looping unaffordable versions');
        }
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
        if (modern) {
            servedCore = offline.replace('carried:n.length', 'carried:0');
            await page.goto(eaURL); await bootScripts(page,{expectBuyFailure:true});
            await page.waitForFunction(() => typeof window.installPackHook === 'function');
            assert.equal(await page.evaluate(() => __fodderGalleryRetry5m.status().ready), false);
            assert.equal(await page.evaluate(() => !!window.__fgPackBatch), false);
            await page.locator('#fgnew-latest-tab').click();
            await page.locator('.fgnew-card:not(:disabled)').first().click();
            assert.match(await page.locator('.fgnew-bridge-status').innerText(), /不兼容.*更新增强版.*未下单/);
            assert.equal(await page.locator('.fgnew-purchase').isDisabled(),true);
            assert.deepEqual(await page.evaluate(() => trace), []);
            console.log('PASS an incompatible purchase engine keeps batch opening disabled');
        }
        console.log('PASS hosted Increase Score purchase settings, opt-in with retry, risk cancellation, continued purchases after an empty quote, and fresh three-hour listings for repeated copies');
    } catch (error) {
        console.error(diagnostics.join('\n')); throw error;
    } finally { await page.close(); }
};
