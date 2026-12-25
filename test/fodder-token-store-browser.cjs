const assert = require('node:assert/strict');
const acorn = require('acorn');
const {functions} = require('./helpers.cjs');

// Run the hosted token tab, its confirmation dialogs and the regular pack stack.
// Only the EA service responses, store controller and article views are simulated.
module.exports = async function checkTokenStore(browser, installer, core, bootScripts, url) {
    const helpers = functions(installer, ['fodderBindings','createFodderTokenReturn','patchFodderTokenReturn']);
    const patch = Function(Object.values(helpers).join('\n') + ';return patchFodderTokenReturn')();
    const patched = patch(core, acorn);
    assert.throws(() => patch(patched, acorn), /重复接入/);
    assert.throws(() => patch(core.replace('!s&&n.isConnected)', 'n.isConnected)'), acorn), /未唯一匹配/);
    assert.throws(() => patch(core + '/*' + core.match(/l=[\w$]+\.UTStorePackViewController\?\.prototype,d=[\w$]+\.UTStoreView\?\.prototype;/)[0] + '*/', acorn), /未唯一匹配/);
    const startup = 'lM(["UTSearchCriteriaDTO","UTDefaultActionPanelView"]).then(lJ,(e)=>console.warn("[fodder-v2]",e.message))';
    assert.equal(core.split(startup).length, 2, 'expected the 2.0.4 startup');
    const offline = core.replace(startup, 'window.installStore=()=>{z2({press:U});return Y3()&&t8()}');
    const page = await browser.newPage();
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (/代币商店|Error/.test(msg.text())) errors.push(msg.text()); });
    try {
        await page.route('**/*', route => {
            const href = route.request().url();
            if (href === url) return route.fulfill({contentType:'text/html', body:'<!doctype html><body></body>'});
            if (href === 'https://fodder.gg/client.core.js') return route.fulfill({body:offline,
                contentType:'application/javascript', headers:{'access-control-allow-origin':'*'}});
            return route.abort();
        });
        await page.goto(url);
        await bootScripts(page);
        await page.evaluate(mockStore);
        const store = page.locator('#store');
        await store.locator('.fd-token-tab').click();
        await page.locator('#fodder-token-notice button').last().click();
        await store.getByRole('tab', {name:'Blue'}).click();
        const price = store.locator('[data-id="21"] .fodder-token-price');
        const dialog = page.locator('#fodder-token-confirm button');
        const position = () => page.evaluate(() => {
            const grid = document.querySelector('#store .fodder-token-grid');
            const tile = grid?.querySelector('[data-id="21"]');
            return {selected:document.querySelector('.fodder-token-tabs [aria-selected="true"]')?.textContent,
                left:document.querySelector('#store nav').scrollLeft, top:grid?.scrollTop,
                offset:tile && tile.getBoundingClientRect().top - grid.getBoundingClientRect().top};
        });
        await price.scrollIntoViewIfNeeded();
        const start = await position();
        assert.ok(start.top > 300 && start.left > 0);
        assert.equal(start.selected, 'Blue');
        await price.click();
        await dialog.first().click();
        assert.deepEqual(await page.evaluate(() => calls), []);
        const confirm = async (outcome = 'success') => {
            await page.evaluate(value => { window.outcome = value; }, outcome);
            await price.click();
            await dialog.last().click();
        };
        await confirm();
        await page.locator('#unassigned').waitFor();
        await page.evaluate(() => returnToStore('insert'));
        const after = await position();
        assert.equal(after.selected, start.selected);
        assert.equal(after.left, start.left);
        assert.ok(after.top > start.top && Math.abs(after.offset - start.offset) <= 1);
        assert.equal(await store.locator('.fd-token-tab.selected').count(), 1);
        await confirm();
        await page.locator('#unassigned').waitFor();
        await page.evaluate(() => returnToStore('remove'));
        const removed = await position();
        assert.equal(removed.selected, start.selected);
        assert.equal(removed.top, after.top);
        assert.equal(await price.count(), 0);
        await store.locator('nav button').first().click();
        await page.evaluate(() => returnToStore());
        assert.equal(await store.locator('.fodder-token-grid').count(), 0);
        assert.deepEqual(await page.evaluate(() => calls), ['21:EVENT_TOKEN_BLUE','unassigned','21:EVENT_TOKEN_BLUE','unassigned']);
        for (const outcome of ['failed','timeout','changed-account','expired','cached','reset']) {
            await store.locator('.fd-token-tab').click();
            await store.getByRole('tab', {name:'Blue'}).click();
            const success = outcome !== 'failed' && outcome !== 'timeout';
            const restore = outcome === 'cached' || outcome === 'reset';
            await price.scrollIntoViewIfNeeded();
            const before = await position();
            await confirm(success ? 'success' : outcome);
            if (success) await page.locator('#unassigned').waitFor();
            else assert.equal(await page.locator('#unassigned').isVisible(), false);
            await page.evaluate(mode => {
                if (mode === 'changed-account') services.User.getUser().getSelectedPersona().id++;
                returnToStore(mode);
            }, outcome);
            if (restore) {
                assert.deepEqual(await position(), before, outcome);
                await store.locator('nav button').first().click();
            } else assert.equal(await store.locator('.fodder-token-grid').count(), 0, outcome);
            await page.evaluate(() => returnToStore());
        }
        assert.deepEqual(await page.evaluate(() => calls.slice(4)), ['21:EVENT_TOKEN_BLUE','21:EVENT_TOKEN_BLUE',
            ...Array(4).fill(['21:EVENT_TOKEN_BLUE','unassigned']).flat()]);
        assert.deepEqual(errors, []);
        console.log('PASS hosted token store: cancel, repeat, unassigned, currency, tab, scroll, changed rewards, manual exit, failure, timeout, account switch and expired group');
    } catch (error) {
        console.error(errors, await page.locator('body').innerText().then(text => text.slice(0,500)));
        throw error;
    } finally { await page.close(); }
};

function mockStore() {
    document.body.innerHTML = '<section id="store"><nav style="width:400px;overflow:auto;display:flex"></nav>' +
        '<div class="ut-store-hub-view--content" style="height:420px"></div></section><section id="unassigned" hidden>Unassigned</section>';
    const store = document.querySelector('#store'), nav = store.querySelector('nav'), grid = store.querySelector('div');
    const unassigned = document.querySelector('#unassigned');
    window.calls = [];
    Object.assign(services.User, {requestCurrencies() {}});
    services.EventToken = {getBalance:()=>6000, getDefinition:id=>({displayName:id.endsWith('BLUE')?'Blue Tokens':'Amber Tokens'})};
    repositories.Store = {setDirty() {}};
    repositories.Item.setDirty = () => {};
    window.UTStoreDAO = {supportedStoreArticles:[]};
    window.UTStoreArticlePackGraphicView = {Styles:{DEFAULT:0}};
    window.UTStoreArticleEntityFactory = class {
        createStoreArticles(articles) { return articles; }
        createStoreBundle({id,currency,sortPriority}) {
            return {id,sortPriority,prices:new Map([[currency,200]]),getPrice:key=>key===currency?200:0,
                isArticleExpired:()=>false,getPreviewItem:()=>null,purchase(key) {
                    calls.push(id+':'+key);
                    return {observe(owner,callback) {
                        queueMicrotask(()=>callback(this,{success:outcome==='success',status:outcome}));
                    }, unobserve() {}};
                }};
        }
    };
    window.UTStoreViewModel = class {
        constructor(change) {
            const ids = Array.from({length:39},(_,i)=>i+1).filter(id=>change!=='remove'||id!==21);
            if (change==='insert'||change==='remove') ids.unshift(80,81,82);
            if (change==='expired') ids.length = 1;
            this.articles = new UTStoreArticleEntityFactory().createStoreArticles([
                {id:100,packName:'Gold',packDesc:'Gold pack'},
                ...ids.map((id,sortPriority)=>({packType:'EVENTTOKENBUNDLE',bundleItems:[{id:100}],id,sortPriority,
                    currency:id===1?'EVENT_TOKEN_AMBER':'EVENT_TOKEN_BLUE'}))
            ]);
            this.categories = ['mypacks','promo','classic','supply'];
        }
        getAllPurchaseablePacks() { return this.articles; }
        getPacks() { return []; }
    };
    window.UTStoreView = class {
        _navigation = {
            items:[],getRootElement:()=>nav,
            addTab(id,label) {
                const el = document.createElement('button'), item = {id,getRootElement:()=>el};
                el.style.minWidth = '140px'; el.textContent = label;
                const tap = this.onItemTapped;
                el.onclick = () => tap.call(this,item);
                this.items.push(item); nav.append(el);
                if (this.items.length === 1) this.selected = id;
            },
            onItemTapped(item) { grid.scrollTop = 0; controller.setCategory(item.id); },
            updateFilterItemState() {
                for (const item of this.items) {
                    item.getRootElement().classList.toggle('selected',item.id===this.selected);
                    if (item.id===this.selected) item.getRootElement().scrollIntoView({inline:'nearest'});
                }
            }
        };
        getRootElement() { return store; }
        getStoreCategory() { return this._navigation.selected; }
        setPacks(packs) {
            grid.replaceChildren(); this.storePacks = [];
            for (const pack of packs) this.generateBundle(pack);
        }
        generateBundle(pack) {
            const el = document.createElement('div');
            el.className = 'ut-store-bundle-details-view'; el.style.height = '190px'; el.dataset.id = pack.id;
            const footer = document.createElement('div');
            el.append(footer); grid.append(el);
            this.storePacks.push({getArticleId:()=>pack.id,getRootElement:()=>el,__articleActionContainer:footer,
                setName(name) { el.prepend(name); },setDescription() {},_articleGraphic:{clearSingle(){},setStyle(){},setPackBackground(){}}});
        }
    };
    window.UTStorePackViewController = class {
        startingCategory = 'mypacks';
        view = new UTStoreView();
        getView() { return this.view; }
        setCategory(id) {
            const bar = this.view._navigation;
            if (bar.selected !== id) { bar.selected = id; bar.updateFilterItemState(); }
            this.view.setPacks(this.viewmodel.getPacks(id));
        }
        updateViewCategories() {
            const previous = this.view.getStoreCategory(), bar = this.view._navigation;
            nav.replaceChildren(); bar.items = [];
            for (const id of this.viewmodel.categories) bar.addTab(id,id);
            this.setCategory(previous);
        }
        gotoUnassigned() { calls.push('unassigned'); store.hidden = true; unassigned.hidden = false; }
    };
    if (!installStore()) throw Error('Store installation failed');
    const controller = new UTStorePackViewController();
    window.returnToStore = change => {
        store.hidden = false; unassigned.hidden = true;
        controller.viewmodel = new UTStoreViewModel(change);
        if (change === 'reset') controller.view._navigation.selected = controller.startingCategory;
        if (change !== 'cached') controller.updateViewCategories();
        controller.setCategory(controller.startingCategory);
    };
    returnToStore();
}
