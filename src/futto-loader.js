// ==UserScript==
// @name         【FSU】EAFC FUT WEB 增强器 plus · 智能SBC
// @name:zh-CN   FUTTO · 智能 SBC
// @name:en      FUTTO · Smart SBC
// @namespace    https://futcd.com/
// @version      27.2.3
// @description  FUTTO 最新公开版及本项目的智能 SBC、整组规划和高价值移卡
// @match        https://www.ea.com/ea-sports-fc/ultimate-team/web-app/*
// @match        https://www.ea.com/*/ea-sports-fc/ultimate-team/web-app/*
// @match        https://www.easports.com/*/ea-sports-fc/ultimate-team/web-app/*
// @match        https://www.futbin.com/27/squad-building-challenges/cheapest*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_xmlhttpRequest
// @grant        GM_openInTab
// @grant        GM_addStyle
// @grant        unsafeWindow
// @connect      fut.to
// @connect      futbin.org
// @connect      futbin.com
// @connect      easysbc.io
// @connect      fut.gg
// @connect      *
// @run-at       document-end
// @noframes
// @updateURL    none
// @downloadURL  none
// ==/UserScript==

(function () {
    'use strict';
    // @build:shared
    if (location.hostname === 'www.futbin.com') {
        // @build:futbin
        return;
    }

    const page = unsafeWindow;
    if (page.__fc27FuttoRelease) return;
    const state = { status: 'loading', version: null, cached: false };
    page.__fc27FuttoRelease = state;
    const manifest = 'https://api.fut.to/futweb_tools/version.json';
    const cacheKey = 'fc27.futto.bundle.v1';

    const download = url => new Promise((resolve, reject) => {
        const unavailable = message => reject(Object.assign(new Error(message), { unavailable: true }));
        GM_xmlhttpRequest({
            method: 'GET', url, timeout: 15000, anonymous: true,
            onload: response => {
                if (response.finalUrl && new URL(response.finalUrl, url).origin !== new URL(url).origin)
                    reject(new Error('FUTTO 下载地址已改变。'));
                else if (response.status === 200)
                    resolve(response.responseText);
                else unavailable('FUTTO 下载失败（HTTP ' + response.status + '）');
            },
            onerror: () => unavailable('FUTTO 连接失败。'),
            ontimeout: () => unavailable('FUTTO 下载超时。'),
            onabort: () => reject(new Error('FUTTO 下载已取消。'))
        });
    });
    const versionPattern = /^27\.\d+\.\d+$/;
    const usable = record => versionPattern.test(record?.version) && typeof record.code === 'string' && !!record.code.trim();

    async function load() {
        const saved = GM_getValue(cacheKey, null);
        const get = async url => {
            try { return await download(url); }
            catch (error) {
                if (!error.unavailable || usable(saved)) throw error;
                return download(url);
            }
        };
        let bundle;
        try {
            const remote = JSON.parse(await get(manifest + '?_t=' + Date.now()));
            const expected = 'https://api.fut.to/futweb_tools/' + remote.version + '/bundle.js';
            if (!versionPattern.test(remote.version) || remote.codeUrl !== expected)
                throw new Error('FUTTO 版本清单格式已改变。');
            bundle = usable(saved) && saved.version === remote.version ? saved :
                { version: remote.version, code: await get(expected + '?v=' + remote.version) };
            if (!usable(bundle)) throw new Error('FUTTO 发布文件为空。');
        } catch (error) {
            if (!error.unavailable || !usable(saved)) throw error;
            bundle = saved;
            console.warn('[FUTTO 迁移] 使用上次已加载的公开版。', error.message);
        }
        for (let attempts = 0; !page.UTSBCSquadDetailPanelViewController; attempts++) {
            if (attempts >= 120) throw new Error('EA 客户端尚未就绪，请刷新网页。');
            await new Promise(resolve => setTimeout(resolve, 250));
        }
        if (page.fto) throw new Error('检测到另一份 FUTTO。请仅启用 FUTTO · 智能 SBC 后刷新。');
        // Keep the execution context used by the upstream loader, including Tampermonkey grants.
        const execute = new Function('GM_getValue','GM_setValue','GM_deleteValue','GM_xmlhttpRequest','GM_openInTab','unsafeWindow', bundle.code);
        execute(GM_getValue, GM_setValue, GM_deleteValue, GM_xmlhttpRequest, GM_openInTab, page);
        const runtime = page.fto;
        if (runtime?.info?.release?.version !== bundle.version)
            throw new Error('FUTTO 实际版本与清单不一致。');
        state.version = bundle.version;
        state.cached = bundle === saved;
        installMigratedTools(page, runtime);
        if (bundle !== saved) GM_setValue(cacheKey, bundle);
        state.status = 'ready';
    }
    void load().catch(error => {
        state.status = 'unavailable';
        state.error = error.message;
        console.error('[FUTTO 迁移]', error);
        const status = document.createElement('button');
        status.type = 'button';
        status.textContent = 'FUTTO · 智能 SBC 未就绪：' + error.message;
        status.style.cssText = 'position:fixed;bottom:16px;right:16px;max-width:min(400px,90vw);z-index:10000;padding:10px;background:#682822;color:white';
        status.onclick = () => status.remove();
        document.body.append(status);
    });

    // @build:adapter
})();
