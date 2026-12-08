
const assert = require('node:assert/strict');
const { test } = require('node:test');
const vm = require('node:vm');
const { prepareFutto } = require('../build.cjs');
const { read } = require('./helpers.cjs');

const host = 'https://api.fut.to/futweb_tools/';
const fixtureBundle = version => 'unsafeWindow.fto={info:{release:{version:' + JSON.stringify(version) + '}}};';
const source = prepareFutto(read('src/futto-loader.js'),
    'function installMigratedTools(page,runtime) { page.mounted = runtime.info.release.version; return;\n// @build:tools\n}');
const executable = source;

async function launch({version = '27.5.1', cache, codeUrl, offline, failFirst, sourceVersion, duplicate} = {}) {
    const page = { UTSBCSquadDetailPanelViewController: function () {} };
    if (duplicate) page.fto = {existing: true};
    const requests = [], notices = [], saved = [];
    const context = {
        unsafeWindow: page, location: {hostname:'www.ea.com'}, URL, setTimeout,
        GM_getValue: () => cache, GM_setValue: (_, value) => saved.push(value),
        GM_deleteValue() {}, GM_openInTab() {},
        GM_xmlhttpRequest(options) {
            const url = new URL(options.url);
            requests.push(url.origin + url.pathname);
            queueMicrotask(() => {
                if (offline || (failFirst && requests.length === 1)) return options.onerror();
                const data = url.pathname.endsWith('/version.json')
                    ? JSON.stringify({version, codeUrl:codeUrl || host + version + '/bundle.js'})
                    : fixtureBundle(sourceVersion || version);
                options.onload({status:200, responseText:data, finalUrl:options.url});
            });
        },
        document: {createElement: () => ({style:{}}), body:{append: node => notices.push(node.textContent)}},
        console: {warn() {}, error() {}}
    };
    vm.runInNewContext(executable, context);
    for (let pass = 0; pass < 5 && page.__fc27FuttoRelease.status === 'loading'; pass++)
        await new Promise(resolve => setImmediate(resolve));
    return {page, requests, notices, saved};
}

test('FUTTO loads the current same-origin version and skips a same-version download', async () => {
    const fresh = await launch();
    assert.deepEqual(fresh.requests, [host+'version.json',host+'27.5.1/bundle.js']);
    assert.equal(fresh.page.__fc27FuttoRelease.status, 'ready');
    assert.equal(fresh.page.mounted, '27.5.1');
    assert.equal(fresh.saved.length, 1);
    const cached = await launch({cache:fresh.saved[0]});
    assert.deepEqual(cached.requests, [host+'version.json']);
    assert.equal(cached.page.__fc27FuttoRelease.status, 'ready');
    assert.equal(cached.page.mounted, '27.5.1');
    const upgrade = await launch({version:'27.6.0',cache:fresh.saved[0]});
    assert.equal(upgrade.page.mounted, '27.6.0');
    assert.equal(upgrade.saved.length, 1);
});
test('offline FUTTO startup uses cache and fails visibly when no cache exists', async () => {
    const cache = {version:'27.5.1',code:fixtureBundle('27.5.1')};
    const cached = await launch({offline:true,cache});
    assert.equal(cached.page.__fc27FuttoRelease.status, 'ready');
    assert.equal(cached.page.mounted, '27.5.1');
    assert.equal(cached.page.__fc27FuttoRelease.cached, true);
    const failed = await launch({offline:true});
    assert.equal(failed.page.__fc27FuttoRelease.status, 'unavailable');
    assert.match(failed.notices[0], /连接失败/);
    assert.equal(failed.requests.length, 2);
});
test('first installation retries a failed public download and mounts the current version', async () => {
    const result = await launch({failFirst:true});
    assert.deepEqual(result.requests, [host+'version.json',host+'version.json',host+'27.5.1/bundle.js']);
    assert.equal(result.page.__fc27FuttoRelease.status, 'ready');
});
test('a foreign bundle URL or mismatched runtime cannot initialize project features', async () => {
    const foreign = await launch({codeUrl:'https://example.com/bundle.js'});
    assert.equal(foreign.page.mounted, undefined);
    assert.deepEqual(foreign.requests, [host+'version.json']);
    const withCache = await launch({codeUrl:'https://example.com/bundle.js',cache:{version:'27.5.0',code:fixtureBundle('27.5.0')}});
    assert.equal(withCache.page.mounted, undefined);
    assert.equal(withCache.page.__fc27FuttoRelease.status, 'unavailable');
    const mismatch = await launch({sourceVersion:'27.5.0'});
    assert.equal(mismatch.page.mounted, undefined);
    assert.equal(mismatch.saved.length, 0);
    assert.match(mismatch.notices[0], /版本与清单不一致/);
});
test('an already-installed FUTTO is left alone and the user sees the duplicate warning', async () => {
    const duplicate = await launch({duplicate:true});
    assert.equal(duplicate.page.fto.existing, true);
    assert.equal(duplicate.page.mounted, undefined);
    assert.match(duplicate.notices[0], /另一份 FUTTO/);
});
