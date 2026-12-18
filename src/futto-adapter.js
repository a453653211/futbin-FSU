function installMigratedTools(page, runtime) {
    const { hooks, api, key } = runtime;
    const detail = page.UTSBCSquadDetailPanelViewController;
    const transfer = page.UTTransferListViewController;
    const itemDetail = page.UTItemDetailsViewController;
    const slotDetail = page.UTSlotDetailsViewController;
    const operations = [
        [api?.sbcHelper, 'oneClickSolveSBC'], [api?.sbcHelper, 'smartFillChallenge'],
        [api?.sbcHistory, 'undo'], [api?.marketHelper, 'buyConceptPlayers'], [api?.playerHelper, 'movePlayers']
    ];
    if (!hooks?.hasHook?.(detail.prototype, 'initWithSBCSet') ||
        typeof api?.sbcHelper?.createVirtualChallenge !== 'function' ||
        typeof transfer?.prototype?._renderView !== 'function' ||
        operations.some(([owner, name]) => typeof owner?.[name] !== 'function' || !Object.getOwnPropertyDescriptor(owner, name)?.writable))
        throw new Error('FUTTO 或 EA 的任务接口已改变，迁移功能未启用。');

    const stored = (name, fallback) => {
        const value = JSON.parse(GM_getValue(name, JSON.stringify(fallback)));
        if (!value || typeof value !== 'object' || Array.isArray(value) !== Array.isArray(fallback))
            throw new Error('无法读取原安装项的设置：' + name);
        return value;
    };
    const info = {
        run: {},
        base: {
            get year() { return page.APP_YEAR_SHORT; },
            get platform() {
                const persona = page.services.User.getUser()?.getSelectedPersona?.();
                if (persona?.isPC || (persona?.sku && [page.GameSku?.PC, page.GameSku?.STEAM].includes(persona.sku))) return 'pc';
                if (persona?.isXbox || persona?.isPlaystation) return 'ps';
                return null;
            }
        },
        set: { goldenrange: 83, shield_flag: [], shield_league: [31,16,13,19,53], ...stored('set', {}) },
        build: { league: true, flag: false, untradeable: true, firststorage: true, ...stored('build', {}) },
        lock: stored('lock_26', [])
    };
    if (!Array.isArray(info.set.shield_flag) || !Array.isArray(info.set.shield_league))
        throw new Error('原安装项的卡种或联赛设置无效。');
    let upstreamBusy = false;
    const fodderBusy = () => {
        const retry = page.__fodderGalleryRetry5m?.status();
        return page.__fgPackBatch?.running || page.__fodder?.gallery?.run?.running || page.__fodderLatestCards?.status().running ||
            (retry && retry.phase !== 'idle');
    };
    const events = {
        notice(text, kind) { page.services.Notification.queue([text, kind]); },
        checkUpstream() {
            if (upstreamBusy || operations.some(([owner, name], index) => owner[name] !== guarded[index]))
                throw new Error('FUTTO 有任务正在执行，或任务接口已变化。请结束任务或刷新后再试。');
        },
        createVirtualChallenge: challenge => api.sbcHelper.createVirtualChallenge(challenge),
        createButton(button, label, action, classes = '') {
            button.init();
            button.setText(label);
            for (const cls of classes.split(' ').filter(Boolean)) button.addClass(cls);
            button.addTarget(button, () => action(button), page.EventType.TAP);
            return button;
        },
        popup(title, body) {
            const dialog = document.createElement('dialog');
            const heading = document.createElement('h3');
            heading.textContent = title;
            const details = document.createElement('p');
            details.innerHTML = body;
            const close = document.createElement('button');
            close.textContent = '关闭';
            close.onclick = () => dialog.close();
            dialog.append(heading, details, close);
            dialog.addEventListener('close', () => dialog.remove(), { once: true });
            document.body.append(dialog);
            dialog.showModal();
        },
        ignorePlayerToCriteria(criteria, challenge) {
            const memory = info.set.sbc_league_enabled_memory;
            const key = challenge?.setId && challenge?.id ? challenge.id + '#' + challenge.setId : null;
            if ((key && memory?.[key]) ?? info.build.league) criteria.NEleagueId = info.set.shield_league;
            if (info.build.untradeable) criteria.tradable = false;
            criteria.rareflag = [0, 1, ...(info.build.flag ? info.set.shield_flag : [])];
            return criteria;
        },
        getItemBy(_type, criteria, _insert, inventory) {
            const locked = new Set(info.lock.map(String));
            return inventory.filter(item => item?.isPlayer?.() === true && item.loans === -1 && item.endTime === -1 &&
                !item.isLimitedUse?.() && !item.isEnrolledInAcademy?.() &&
                (criteria.lock !== false || !locked.has(String(item.id))) &&
                (!Object.hasOwn(criteria, 'upgrades') || (item.upgrades == null && item.academy == null && !item.isEvolution?.())) &&
                (criteria.LTrating === undefined || Number(item.rating) <= criteria.LTrating) &&
                (criteria.tradable === undefined || item.tradable === criteria.tradable) &&
                (!criteria.rareflag || criteria.rareflag.includes(Number(item.rareflag))) &&
                (!criteria.NEleagueId || !criteria.NEleagueId.map(Number).includes(Number(item.leagueId))));
        }
    };
    const guarded = operations.map(([owner, name]) => {
        const original = owner[name];
        return async function (...args) {
            if (upstreamBusy || info.run.smartSbc || info.run.highValue || fodderBusy()) {
                events.notice('请先停止当前 FUTTO / 智能 SBC / Fodder 任务。', 2);
                return { skipped: true };
            }
            upstreamBusy = true;
            try { return await original.apply(this, args); }
            finally { upstreamBusy = false; }
        };
    });

    // @build:tools

    const buttons = new WeakMap();
    function updateDetail(controller) {
        const challenge = controller._challenge;
        const exchange = controller.getView()?._btnExchange?.getRootElement();
        if (!exchange?.parentElement || !challenge?.squad || challenge.isCompleted?.()) return;
        let controls = buttons.get(controller);
        if (!controls) {
            const create = (text, action, classes = 'call-to-action') =>
                events.createButton(new page.UTStandardButtonControl(), text, action, classes);
            const fill = create('智能填充（按任务条件）', button => events.smartSbcFill(controller, button));
            const group = create('整组规划 / 缺卡补购', button => events.smartSbcGroup(controller, button));
            const scope = create(events.smartSbcScopeText(), button => {
                if (page.__fc27Tasks.busy) return;
                GM_setValue('smartSbcLegacyFilters', !events.smartSbcLegacyFilters());
                button.setText(events.smartSbcScopeText());
            }, 'mini');
            const settings = create('球员保护设置', () => showSettings(), 'mini');
            controls = [scope, settings, group, fill];
            buttons.set(controller, controls);
        }
        for (const control of controls) exchange.before(control.getRootElement());
        // FUTTO's one-click exchange and its template fill remain separate explicit actions.
        const stockFill = controller[key]?.smartFillBtn;
        if (stockFill?.style) stockFill.style.display = 'none';
    }
    function showSettings() {
        const panel = document.createElement('dialog');
        const input = document.createElement('input');
        input.type = 'number'; input.min = '1'; input.max = '99'; input.required = true;
        input.value = info.set.goldenrange;
        const label = document.createElement('label');
        label.append('新选球员最高评分 ', input);
        const count = document.createElement('p');
        count.textContent = '已锁定 ' + info.lock.length + ' 张卡。可在球员详情中锁定或解锁。';
        const save = document.createElement('button');
        save.textContent = '保存评分设置';
        save.onclick = () => {
            if (!input.reportValidity() || page.__fc27Tasks.busy || !Number.isInteger(input.valueAsNumber)) return;
            info.set.goldenrange = input.valueAsNumber;
            GM_setValue('set', JSON.stringify(info.set));
            panel.close();
        };
        const close = document.createElement('button');
        close.textContent = '关闭';
        close.onclick = () => panel.close();
        panel.append(label, count, save, close);
        panel.addEventListener('close', () => panel.remove(), { once: true });
        document.body.append(panel);
        panel.showModal();
    }
    function lockControl(controller, args) {
        const root = controller.panel?.getRootElement?.() ?? controller.panel?.view?.getRootElement?.() ?? controller.getView?.()?.getRootElement?.();
        const item = args.find(item => item?.isPlayer?.() === true) || controller.panel?.item || controller.item || controller._item;
        root?.querySelector('.fc27-card-lock')?.remove();
        if (!root || item?.isPlayer?.() !== true || !/^\d+$/.test(String(item.id)) ||
            String(item.id) === '0' || item.concept) return;
        const id = String(item.id);
        const button = document.createElement('button');
        button.className = 'btn-standard mini fc27-card-lock';
        const paint = () => button.textContent = info.lock.some(entry => String(entry) === id) ? '解除本项目锁卡' : '保护此球员';
        button.onclick = () => {
            if (page.__fc27Tasks.busy) return;
            const current = stored('lock_26', []);
            info.lock = current.some(entry => String(entry) === id) ? current.filter(entry => String(entry) !== id) : [...current, item.id];
            GM_setValue('lock_26', JSON.stringify(info.lock));
            paint();
        };
        paint();
        root.append(button);
    }

    GM_addStyle(`
        body:has(#fc27-sbc-group, #fsu-high-value) :is(#oaevo-sidebar, #oaevo-float-icon) { visibility: hidden !important; }
        :is(#fc27-sbc-group, #fsu-high-value) button {
            color: #f5f7fa; background-color: #344456; border: 1px solid #8291a2; border-radius: 4px;
        }
        :is(#fc27-sbc-group, #fsu-high-value) button:disabled {
            color: #aab5c2; background-color: #28323e; border-color: #495565; cursor: default;
        }
        .ut-section-header-view:has(> .fsu-high-value-open) { flex-wrap: wrap; row-gap: 6px; }
        .ut-section-header-view:has(> .fsu-high-value-open) > .title { flex: 1 0 auto; max-width: 100%; }
        .ut-squad-pitch-view.sbc .ut-squad-slot-view:has(.fc27-futto-quote) .fodder-gg-item-price,
        .ut-squad-slot-dock-view.sbc .ut-squad-slot-view:has(.fc27-futto-quote) .fodder-gg-item-price,
        .ut-squad-slot-dock-view.sbc .player:has(.fc27-futto-quote) .fodder-gg-item-price { display: none !important; }
    `);
    const quotes = new MutationObserver(records => {
        const roots = new Set();
        for (const record of records) {
            const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
            const label = target?.closest('.fto-price-tag');
            if (label) roots.add(label);
            for (const node of record.addedNodes) if (node.nodeType === 1) {
                if (node.matches('.fto-price-tag')) roots.add(node);
                else for (const tag of node.querySelectorAll('.fto-price-tag')) roots.add(tag);
            }
        }
        for (const tag of roots) {
            const value = tag.querySelector('.fto-price-value')?.textContent?.trim();
            const hasQuote = value ? /^[0-9,.]+[KM]?$/i.test(value) && Number.parseFloat(value.replace(/,/g, '')) > 0 :
                tag.matches('.sbc,.ob,.sp,.tk');
            tag.classList.toggle('fc27-futto-quote', hasQuote);
        }
    });
    quotes.observe(document.body, { childList: true, characterData: true, subtree: true });

    // Attach to FUTTO's current chain; it can dispose the hooks together on a fresh load.
    hooks.hookPrototype(detail, 'initWithSBCSet', function (next, ...args) {
        const result = next(...args);
        updateDetail(this);
        return result;
    });
    hooks.hookPrototype(transfer, '_renderView', function (next, ...args) {
        const result = next(...args);
        events.highValueMount(this.getView());
        return result;
    });
    for (const ctor of [itemDetail, slotDetail]) if (typeof ctor?.prototype?.renderPanel === 'function') {
        hooks.hookPrototype(ctor, 'renderPanel', function (next, ...args) {
            const result = next(...args);
            lockControl(this, args);
            return result;
        });
    }
    for (const [index, [owner, name]] of operations.entries()) owner[name] = guarded[index];
    page.__fc27Tasks = Object.freeze({
        get busy() { return upstreamBusy || !!info.run.smartSbc || !!info.run.highValue; }
    });
}
