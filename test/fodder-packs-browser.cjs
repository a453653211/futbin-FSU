const assert = require('node:assert/strict');
const {functions} = require('./helpers.cjs');

// Same inventory and EA observables for the regular offline run and the real hosted stack hook.
async function checkPacks(page, installer, hosted = false) {
    const batch = functions(installer, ['createFodderPackBatch']).createFodderPackBatch;
    const imagePath = '**/__mock_portrait/*';
    const mockPhoto = route => route.request().url().endsWith('/2018')
        ? route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle r="15" cx="16" cy="16"/></svg>'})
        : route.fulfill({status:404,body:''});
    await page.route(imagePath, mockPhoto);
    await page.evaluate(({batch,hosted}) => {
        if (!hosted) window.__fgPackBatch = Function('return (' + batch + ')(window)')();
        const observe = reply => ({observe(owner,cb) { queueMicrotask(() => cb(this,reply)); }, unobserve() {}});
        const root = document.createElement('section');
        root.id = 'test-store'; document.body.append(root);
        window.ItemPile.TRANSFER = 5; window.ItemPile.PURCHASED = 6;
        let remaining, items, mode, opened, serial;
        const log = text => packTrace.push([text,Date.now()]);
        window.packPriorAssets=window.AssetLocationUtils;
        window.AssetLocationUtils={getPortraitImageUri:(id,guid)=>{
            packPhotos.push([id,guid || '']);
            return location.origin+'/__mock_portrait/'+id;
        }};
        window.packPriorBridge=window.__fodderGalleryBridge;
        window.__fodderGalleryBridge={prices:async(ids,platform)=>{
            packQuotes.push([ids,platform]);
            if (mode==='missing-price') throw Error('price offline');
            if (mode==='timeout-price') return new Promise(()=>{});
            return Object.fromEntries(ids.filter(id=>id!==1014).map(id=>[id,id===1018?15000:id*10]));
        }};
        class Pack {
            constructor(id,tradable=false) { Object.assign(this,{id,tradable,isMyPack:true,itemQuantity:10}); }
            open() {
                log('open:' + this.id + ':' + this.tradable);
                if (mode === 'timeout') return {observe(){},unobserve(){}};
                if (mode === 'limited') return observe({success:false,status:429});
                opened++;
                items = Array.from({length:this.itemQuantity}, (_,i) => ({
                    id:++serial, definitionId:i+1010, databaseId:i+2010, pile:6, tradable:i === 9,
                    guidAssetId:i===8?'alt':'',isSpecial:()=>i===8,
                    isPlayer:()=>this.itemQuantity===5 || i!==0, isDuplicate:()=>i >= 8,
                    rating:[92,84,82,83,80,85,80,81,73,82][i], getStaticData:()=>({name:'Player '+i}),
                    isTradeableDuplicate:()=>i === 9, isStorable:()=>i === 8
                }));
                if (!hosted) {
                    this.__fodderOpened = true;
                    const render = () => view.setPacks(remaining);
                    if (!__fgPackBatch.deferRedraw(this,view,render)) render();
                }
                return observe({success:true,response:{items:[...items]}});
            }
            purchase() { throw Error('cannot buy packs'); }
        }
        window.UTStoreView = class UTStoreView {
            constructor() {
                this.checkPackShineStates = () => {
                    packPaint.shinePasses++;
                    for (const tile of this.storePacks) {
                        const shine = tile.getPackShine();
                        if (shine.pixiApplication) continue;
                        shine.pixiApplication = {
                            ticker:{started:true}, view:tile.getRootElement(),
                            stop(){ this.ticker.started=false; packPaint.stops++; },
                            start(){ this.ticker.started=true; packPaint.starts++; }
                        };
                    }
                };
            }
            getRootElement() { return root; }
            setPacks(packs) {
                packPaint.lists++;
                for (const tile of this.storePacks || []) tile.getPackShine().pixiApplication = null;
                root.replaceChildren();
                const groups = new Set();
                this.storePacks = [];
                for (const pack of packs) {
                    const key = pack.id + ':' + pack.tradable;
                    if (groups.has(key) || pack.__fodderOpened) continue;
                    groups.add(key);
                    const el = document.createElement('div');
                    el.classList.toggle('is-untradeable',!pack.tradable);
                    el.dataset.key = key;
                    el.innerHTML = '<h2>组合包 ' + pack.id + '</h2><div class="ut-pack-graphic-view"></div><div class="ut-store-pack-details-view--footer"><button>打开</button>' +
                        (hosted ? '' : '<button class="fodder-gg-quick-open">快速开包</button>') + '</div>';
                    const shine = {};
                    this.storePacks.push({getRootElement:()=>el,getArticleId:()=>pack.id,getPackShine:()=>shine});
                    root.append(el);
                }
                this.checkPackShineStates();
                if (!hosted) __fgPackBatch.mount(this,packs,{
                    tile:(_,id,t) => root.querySelector('[data-key="'+id+':'+t+'"]'),
                    hidden:()=>false,busy:()=>false,current:()=>remaining,ea:window,controller:()=>controller
                });
            }
        };
        const view = new UTStoreView();
        const checkShines = view.checkPackShineStates;
        window.packEffectsRestored = () => view.checkPackShineStates === checkShines;
        const controller = {
            viewmodel:{getPacks:()=>remaining}, getView:()=>view,
            getStorePacks(refresh) {
                if (!refresh) throw Error('expected a fresh inventory request');
                log('reload');
                remaining = remaining.map(p=>Object.assign(new Pack(p.id,p.tradable),p));
                if (mode==='changed') remaining.push(new Pack(7582));
                if (mode==='wrong') remaining[0].itemQuantity=15;
                if (mode==='hidden') remaining[0].tradable=true;
                view.setPacks(remaining);
                this.packLoadObservable=observe({success:mode!=='reload-failed',status:503,response:{packs:remaining}});
                queueMicrotask(()=>{this.packLoadObservable=null;});
            }
        };
        if (hosted) window.installPackHook(controller);
        window.manualThenBatch = async () => {
            resetPacks();
            const make = () => Object.assign(new Pack(7582),{itemQuantity:5});
            remaining=Array.from({length:7},make);
            view.setPacks(remaining);
            const first=remaining[0];
            await new Promise(resolve=>first.open().observe({},resolve));
            // The user put away the first five and returned to a six-pack list.
            // EA replaced the underlying model before the next click.
            items=[]; remaining=remaining.filter(p=>p!==first);
            view.setPacks(remaining);
            remaining=Array.from({length:6},make);
        };
        window.redraw = change => {
            if (change === 'replace') remaining[1] = new Pack(84);
            if (change === 'add') remaining.push(new Pack(84));
            view.setPacks(remaining);
        };
        window.replacePendingPack = () => {
            const index = remaining.findIndex(p=>p.id===7582 && p.tradable);
            remaining[index] = new Pack(7582,true);
        };
        window.resetPacks = (kind='normal') => {
            window.packTrace=[]; window.packQuotes=[]; window.packPhotos=[]; opened=0; serial=100; mode=kind;
            window.packPaint={lists:0,shinePasses:0,starts:0,stops:0};
            services.User.getUser().getSelectedPersona().id=12;
            items=mode==='pending' ? [{id:88}] : [];
            remaining = [new Pack(7582),new Pack(84),new Pack(7582),new Pack(7582,true),new Pack(7582),
                Object.assign(new Pack(555),{isMyPack:false}),Object.assign(new Pack(555),{isMyPack:false}),
                Object.assign(new Pack(777),{isPlayerPickPack:true}),Object.assign(new Pack(777),{isPlayerPickPack:true})];
            view.setPacks(remaining);
            if (['stale','changed','wrong','hidden','reload-failed'].includes(mode)) {
                for (const p of remaining) p.open=()=>{throw Error('stale pack invoked');};
                remaining=remaining.map(p=>{const clone=Object.assign(new Pack(p.id,p.tradable),p);delete clone.open;return clone;});
            }
        };
        Object.assign(repositories.Item, {
            setDirty(){}, getPileSize:()=>100, getUnassignedItems:()=>items
        });
        Object.assign(services.Item, {
            requestUnassignedItems() {
                log('read');
                const rows = [...items];
                if (mode==='foreign' && opened) rows.push({id:888});
                return observe({success:true,response:{items:rows}});
            },
            searchStorageItems() {
                log('storage');
                return observe({success:true,response:{items:Array(mode==='full'?100:0),endOfList:true}});
            },
            requestTransferItems() { log('transfer'); return observe({success:true,response:{items:[]}}); },
            move(cards,pile,extra) {
                log('move:'+pile+':'+cards.length+':'+!!extra);
                items=items.filter(c=>!cards.includes(c));
                return observe({success:true,data:{itemIds:mode==='partial'?[]:cards.map(c=>c.id)}});
            },
            discard(){log('discard');}, list(){log('list');}
        });
        resetPacks();
    }, {batch,hosted});
    const all = page.locator('#test-store .fg-pack-all');
    const trace = () => page.evaluate(() => packTrace.map(t=>t[0]));
    const run = async (mode='normal') => {
        await page.evaluate(mode=>resetPacks(mode),mode);
        assert.equal(await all.count(),1);
        assert.equal(await all.innerText(),'全部开完 ×3');
        assert.deepEqual(await trace(),[]);
        await all.click();
        await page.waitForFunction(() => packTrace.length || !__fgPackBatch.running);
    };
    const advance = async () => {
        for (let i=0; i<38 && await page.evaluate(()=>__fgPackBatch.running); i++) await page.clock.fastForward(5100);
        assert.equal(await page.evaluate(()=>__fgPackBatch.running),false);
        assert.equal(await page.evaluate(()=>packEffectsRestored()),true, 'restore the original view after success, stop or failure');
    };
    const panel = page.locator('.fg-pack-progress');
    const report = panel.locator('.fg-pack-report');
    const checkReport = async (title,players,quantities,tiers) => {
        const total = quantities.reduce((n,q)=>n+q,0);
        const pct = (n,base) => +(n*100/base).toFixed(1)+'%';
        assert.equal(await panel.locator('.fg-pack-subtitle').textContent(),title);
        assert.equal(await panel.locator('progress,.fg-pack-stage').count(),0);
        assert.match(await panel.innerText(),/未分配区已清空/);
        assert.equal(await report.locator('.fg-pack-total').textContent(),String(total));
        assert.deepEqual(await report.locator('.fg-pack-legend .fg-pack-key').allTextContents(),['俱乐部','SBC 仓库','转会列表']);
        assert.deepEqual(await report.locator('.fg-pack-legend .fg-pack-number').allTextContents(),quantities.map(String));
        assert.deepEqual(await report.locator('.fg-pack-legend .fg-pack-pct').allTextContents(),quantities.map(n=>pct(n,total)));
        assert.equal(await report.locator('.fg-pack-scores .fg-pack-label .fg-pack-note').textContent(),'共 '+players+' 张');
        assert.deepEqual(await report.locator('.fg-pack-tiers .fg-pack-key').allTextContents(),tiers.map((_,i)=>i+83+'+'));
        assert.deepEqual(await report.locator('.fg-pack-tiers .fg-pack-number').allTextContents(),tiers.map(n=>n+' 张'));
        assert.deepEqual(await report.locator('.fg-pack-tiers .fg-pack-pct').allTextContents(),tiers.map(n=>pct(n,players)));
    };
    const close = async () => { await panel.getByText('关闭').click(); await panel.waitFor({state:'detached'}); };
    await run();
    assert.equal(await page.evaluate(() => {
        try { events.smartSbcCheckIdle(); return false; } catch { return true; }
    }),true);
    await advance();
    const round = ['open:7582:false','read','storage','transfer','move:7:8:false','move:10:1:true','move:5:1:false','read'];
    assert.deepEqual(await trace(), ['read',...round,...round,...round], await panel.innerText());
    assert.deepEqual(await page.evaluate(()=>packPaint), {lists:2,shinePasses:1,stops:5,starts:0}, 'one initial paint and one final redraw without new effects');
    await checkReport('1 类 · 3 包',27,[24,3,3],[9,6,3]);
    assert.deepEqual(await report.locator('.fg-pack-player').allTextContents(),['Player 8','Player 8','Player 8','Player 9','Player 9']);
    assert.equal(await report.locator('.fg-pack-value').first().innerText(),'15,000');
    await page.waitForFunction(()=>document.querySelectorAll('.fg-pack-photo img:not([hidden])').length===3 &&
        document.querySelectorAll('.fg-pack-photo img').length===3);
    assert.equal(await report.locator('.fg-pack-initial').count(),2);
    assert.deepEqual(await page.evaluate(()=>packPhotos.slice(0,3)),[[1018,'alt'],[2018,''],[1018,'alt']]);
    const viewport = page.viewportSize();
    if (viewport) {
        for (const width of [390,640,1024]) {
            await page.setViewportSize({width,height:740});
            assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1), 'report overflow at '+width);
        }
        await page.setViewportSize(viewport);
    }
    assert.match(await report.innerText(),/3 张暂无报价/);
    assert.deepEqual(await page.evaluate(()=>packQuotes),[[[1011,1012,1013,1014,1015,1016,1017,1018,1019],
        await page.evaluate(()=>services.User.getUser().getSelectedPersona().isPC?'PC':'PS')]]);
    assert.ok(await page.evaluate(()=>packTrace.every((row,i)=>!i||row[1]-packTrace[i-1][1]>=5000)));
    await close();
    for (const mode of ['missing-price','timeout-price']) {
        await run(mode);
        await advance();
        if (mode==='timeout-price') await page.clock.fastForward(8100);
        assert.match(await report.innerText(),/暂无参考价.*按总评展示/);
        assert.equal(await report.locator('.fg-pack-player').first().innerText(),'Player 5');
        assert.deepEqual(await trace(), ['read',...round,...round,...round]);
        await close();
    }
    console.log('PASS price top five by exact version, cumulative rating counts, duplicates, missing prices, timeout fallback and nonplayers');
    for (const mode of ['stale','changed','wrong','hidden','reload-failed']) {
        await run(mode);
        await advance();
        assert.deepEqual(await trace(),mode==='stale'?['reload','read',...round,...round,...round]:['reload'],await panel.innerText());
        if(mode!=='stale') assert.match(await panel.innerText(),/列表已变化|503/);
        await close();
    }
    console.log('PASS scope to active Store view, stale manual pack list refreshed once, changed counts, contents, tradability and reload failure stop before opening');
    await page.evaluate(()=>manualThenBatch());
    assert.equal(await all.innerText(),'全部开完 ×6');
    assert.equal(await page.evaluate(()=>packPaint.lists),4, 'manual opening still redraws the list immediately');
    assert.deepEqual(await trace(),['open:7582:false']);
    await all.click();
    await page.waitForFunction(()=>packTrace.length>1 || !__fgPackBatch.running);
    await advance();
    assert.deepEqual(await trace(),['open:7582:false','reload','read',
        ...Array.from({length:6},()=>['open:7582:false','read','move:7:5:false','read']).flat()],await panel.innerText());
    await checkReport('1 类 · 6 包',30,[30,0,0],[18,12,6,6,6,6,6,6,6,6]);
    assert.equal(await page.evaluate(()=>packPaint.lists),6, 'one inventory sync and one final redraw for all six');
    await close();
    console.log('PASS manual 1 of 7, rebuilt Store inventory, one refresh, exactly 6 remaining packs and no prior items in summary');
    for (const [mode,reason] of [['pending','原有未分配'],['foreign','不一致'],['full','空间不足'],['partial','未确认全部'],['limited','429'],['timeout','超时'],['user','已停止'],['account','账号或平台']]) {
        await run(mode);
        if (mode==='user') await panel.getByText('停止').click();
        if (mode==='account') await page.evaluate(()=>{services.User.getUser().getSelectedPersona().id=99;});
        await advance();
        const calls = await trace();
        assert.equal(calls.filter(c=>c.startsWith('open')).length, ['pending','user','account'].includes(mode)?0:1,mode);
        assert.equal(calls.filter(c=>c.startsWith('move')).length, mode==='partial'?1:0, mode);
        assert.ok((await panel.innerText()).includes(reason),mode);
        if (mode==='pending') assert.equal(await page.evaluate(()=>packPaint.starts),5,'no opening means the original tickers resume');
        if (mode==='full') assert.equal(await page.evaluate(()=>packPaint.lists),2,'a confirmed open redraws once even on routing failure');
        await close();
    }
    const bar = page.locator('#test-store .fg-pack-bar');
    const choice = key => page.locator('#test-store [data-key="' + key + '"] .fg-pack-choice input');
    const select = async (mode='normal', keys=['84:false','7582:false']) => {
        await page.evaluate(kind=>resetPacks(kind),mode);
        assert.equal(await page.locator('#test-store .fg-pack-choice input').count(),3);
        assert.equal(await bar.isVisible(),false);
        for (const key of keys) await choice(key).check();
        assert.equal(await bar.isVisible(),true);
        assert.deepEqual(await trace(),[]);
    };
    const launch = async () => {
        await bar.getByText('打开所选').click();
        await page.waitForFunction(() => packTrace.length || !__fgPackBatch.running);
    };
    await select();
    assert.match(await bar.innerText(),/已选 2 类 · 4 包/);
    await page.evaluate(()=>redraw());
    assert.equal(await page.locator('#test-store .fg-pack-selected').count(),2);
    await page.evaluate(()=>redraw('replace'));
    assert.equal(await choice('84:false').isChecked(),false);
    assert.match(await bar.innerText(),/已选 1 类 · 3 包/);
    await bar.getByText('清空').click();
    assert.equal(await bar.isVisible(),false);
    await choice('7582:true').check();
    await page.locator('[data-key="7582:true"]').evaluate(el=>el.classList.add('fd-pack-away'));
    assert.equal(await choice('7582:true').count(),0);
    assert.equal(await bar.isVisible(),false);
    await page.locator('[data-key="7582:true"]').evaluate(el=>el.classList.remove('fd-pack-away'));
    assert.equal(await choice('7582:true').isChecked(),false);
    assert.deepEqual(await trace(),[]);
    await select();
    await launch();
    assert.match(await panel.innerText(),/2 类 · 共 4 包/);
    for(let i=0;i<24;i++) await page.clock.fastForward(5100);
    assert.match(await panel.innerText(),/第 2\/2 类 · 组合包 84/);
    assert.equal(await page.evaluate(()=>packPaint.lists),1, 'the three completed packs have not rebuilt the initial Store');
    await advance();
    const singleRound = ['open:84:false',...round.slice(1)];
    assert.deepEqual(await trace(),['read',...round,...round,...round,...singleRound],await panel.innerText());
    await checkReport('2 类 · 4 包',36,[32,4,4],[12,8,4]);
    assert.deepEqual(await page.evaluate(()=>packPaint), {lists:2,shinePasses:1,stops:5,starts:0});
    assert.equal(await report.locator('canvas').count(),0);
    assert.equal(await panel.evaluate(el=>el.getAnimations({subtree:true}).length),0);
    assert.equal(await report.locator('img').evaluateAll(images=>images.every(img=>getComputedStyle(img).filter==='none')),true);
    assert.equal(await choice('84:false').count(),0);
    assert.equal(await choice('7582:false').count(),0);
    assert.equal(await choice('7582:true').isChecked(),false);
    assert.ok(await page.evaluate(()=>packTrace.every((row,i)=>!i||row[1]-packTrace[i-1][1]>=5000)));
    await close();
    for (const [kind,reason] of [['add','列表已变化'],['replace','列表已变化'],['silent','列表已变化'],['full','空间不足'],['stop','已停止'],['persona','账号或平台']]) {
        await select(kind,['84:false','7582:true']);
        if (kind==='persona') await page.evaluate(()=>{services.User.getUser().getSelectedPersona().id=29;});
        await launch();
        if (kind==='stop' || kind==='silent') {
            for (let i=0; i<8; i++) await page.clock.fastForward(5100);
            assert.deepEqual(await trace(),['read',...singleRound]);
            assert.equal(await page.evaluate(()=>packPaint.lists),1);
            if (kind==='stop') await panel.getByText('停止').click();
            else await page.evaluate(()=>replacePendingPack());
        }
        if (kind==='add' || kind==='replace') await page.evaluate(change=>redraw(change),kind);
        await advance();
        assert.deepEqual((await trace()).filter(t=>t.startsWith('open:')), ['full','stop','silent'].includes(kind) ? ['open:84:false'] : []);
        assert.ok((await panel.innerText()).includes(reason),await panel.innerText());
        if(kind==='stop') {
            assert.equal(await page.evaluate(()=>packPaint.lists),2);
            assert.equal(await choice('84:false').count(),0);
            assert.equal(await choice('7582:true').count(),1);
            assert.deepEqual(await page.evaluate(()=>packQuotes),[]);
            assert.match(await report.innerText(),/已核对 9 张/);
            assert.equal(await report.locator('.fg-pack-ring').count(),0);
        }
        await close();
    }
    await page.unroute(imagePath,mockPhoto);
    await page.evaluate(()=>{resetPacks();window.__fodderGalleryBridge=window.packPriorBridge;window.AssetLocationUtils=window.packPriorAssets;});
    console.log('PASS one final Store redraw, no new shine passes or report animations, silent inventory change, manual refresh, stop and failure cleanup');
    console.log('PASS multi-select owned packs only, clear, redraw, hidden groups, exact list order, variants, replacement, cancellation and cross-group stops');
    console.log('PASS same-type 3×10 packs, exact duplicate routing, no listing, capacity, pending items, partial moves, failure, timeout, stop and account switch');
}
module.exports = checkPacks;
